/**
 * ORDER BUSINESS LOGIC: checkout, viewing orders, status changes.
 */

import type { Request } from "express";
import {
  AppError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  REQUEST_ID_HEADER,
  type AuthUser,
} from "@shopsphere/shared";
import * as clients from "./clients";
import { withTransaction } from "./db";
import { logger } from "./logger";
import { orderRepository, type Order } from "./orderRepository";
import { canTransition, releasesStockOnCancel, type OrderStatus } from "./orderStatus";

/**
 * CHECKOUT - a SAGA across three services.
 *
 * We can't wrap Redis (cart), MongoDB (stock) and Postgres (orders) in ONE
 * database transaction - they're different databases owned by different services.
 * A SAGA is a sequence of LOCAL steps; if a later step fails, we run
 * COMPENSATING actions that undo the earlier steps:
 *
 *   step                         compensation if a LATER step fails
 *   1. read cart                 (nothing to undo - read only)
 *   2. reserve stock (product)   release stock
 *   3. save order (Postgres tx)  -
 *   4. clear cart                (failure is harmless: order exists, cart just stays)
 *
 * This version is ORCHESTRATED: one service (us) calls each step in turn.
 * Phase 6 adds events, where services react to each other ("choreography").
 */
export async function checkout(req: Request, user: AuthUser): Promise<Order> {
  // 1. What does the user want to buy?
  const cart = await clients.getCart(req);
  if (cart.items.length === 0) throw new AppError(400, "CART_EMPTY", "Your cart is empty");
  const outOfStock = cart.items.find((item) => !item.inStock);
  if (outOfStock) {
    throw new ConflictError(`Not enough stock for "${outOfStock.name}"`, "OUT_OF_STOCK");
  }

  const wanted = cart.items.map(({ productId, quantity }) => ({ productId, quantity }));

  // 2. Reserve stock atomically; get authoritative names + prices.
  const reserved = await clients.reserveStock(wanted, req.get(REQUEST_ID_HEADER));
  const totalCents = reserved.reduce((sum, item) => sum + item.priceCents * item.quantity, 0);

  // 3. Save the order, its items and the first history entry in ONE transaction.
  let orderId: string;
  try {
    orderId = await withTransaction(async (db) => {
      const id = await orderRepository.create({ userId: user.id, totalCents, items: reserved }, db);
      await orderRepository.addHistory(
        { orderId: id, from: null, to: "pending", changedBy: user.id, reason: "order placed" },
        db,
      );
      return id;
    });
  } catch (err) {
    // COMPENSATE step 2: the order wasn't saved, so give the stock back.
    logger.error({ err }, "saving order failed - releasing reserved stock");
    await clients
      .releaseStock(wanted)
      .catch((releaseErr: unknown) =>
        logger.error({ err: releaseErr, items: wanted }, "COMPENSATION FAILED - stock leaked"),
      );
    throw err;
  }

  // 4. Empty the cart. If this fails, the order is still valid - just log it.
  await clients
    .clearCart(req)
    .catch((err: unknown) => logger.warn({ err, orderId }, "could not clear cart after checkout"));

  logger.info({ orderId, userId: user.id, totalCents }, "order placed");
  return (await orderRepository.findById(orderId))!;
}

/**
 * Users may only see THEIR OWN orders. If the order belongs to someone else we
 * answer 404 - not 403 - so attackers can't even learn that the id exists.
 * Accessing other users' objects by changing an id in the URL is called
 * IDOR (Insecure Direct Object Reference), one of the most common API bugs
 * (OWASP API Security #1: Broken Object Level Authorization).
 */
export async function getOrder(id: string, user: AuthUser): Promise<Order> {
  const order = await orderRepository.findById(id);
  if (!order || (user.role !== "admin" && order.userId !== user.id)) {
    throw new NotFoundError("Order not found");
  }
  return order;
}

export async function listOrders(
  user: AuthUser,
  query: { page: number; limit: number; status?: OrderStatus; scope: "mine" | "all" },
) {
  // Only admins may list everyone's orders.
  if (query.scope === "all" && user.role !== "admin") {
    throw new ForbiddenError("Only admins can list all orders");
  }
  const { orders, total } = await orderRepository.list({
    userId: query.scope === "all" ? undefined : user.id,
    status: query.status,
    page: query.page,
    limit: query.limit,
  });
  return {
    items: orders,
    page: query.page,
    limit: query.limit,
    total,
    totalPages: Math.ceil(total / query.limit),
  };
}

/**
 * Moves an order to a new status - validated by the state machine, inside a
 * transaction with the order row LOCKED, and recorded in the audit trail.
 *
 * Permissions: a USER may only cancel their own PENDING order.
 *              An ADMIN may make any transition the state machine allows.
 */
export async function changeStatus(
  id: string,
  to: OrderStatus,
  actor: AuthUser,
  reason?: string,
): Promise<Order> {
  const { from, items } = await withTransaction(async (db) => {
    const order = await orderRepository.findForUpdate(id, db);
    if (!order || (actor.role !== "admin" && order.userId !== actor.id)) {
      throw new NotFoundError("Order not found");
    }
    if (actor.role !== "admin" && !(to === "cancelled" && order.status === "pending")) {
      throw new ForbiddenError("You can only cancel orders that are still pending");
    }
    if (!canTransition(order.status, to)) {
      throw new ConflictError(
        `Cannot change order from "${order.status}" to "${to}"`,
        "INVALID_STATUS_TRANSITION",
      );
    }

    await orderRepository.updateStatus(id, to, db);
    await orderRepository.addHistory(
      { orderId: id, from: order.status, to, changedBy: actor.id, reason },
      db,
    );
    const full = await orderRepository.findById(id, db);
    return { from: order.status, items: full?.items ?? [] };
  });

  logger.info({ orderId: id, from, to, by: actor.id }, "order status changed");

  // Give stock back AFTER the transaction committed. If this call fails the order
  // is still correctly cancelled, but stock is too low until fixed - Phase 6 makes
  // this reliable with events and retries.
  if (to === "cancelled" && releasesStockOnCancel(from)) {
    await clients
      .releaseStock(items.map(({ productId, quantity }) => ({ productId, quantity })))
      .catch((err: unknown) =>
        logger.error({ err, orderId: id }, "failed to release stock for cancelled order"),
      );
  }

  return (await orderRepository.findById(id))!;
}
