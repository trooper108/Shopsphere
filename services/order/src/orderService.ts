/**
 * ORDER BUSINESS LOGIC: checkout, viewing orders, status changes, payment events.
 */

import type { Request } from "express";
import {
  AppError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  REQUEST_ID_HEADER,
  addToOutbox,
  claimEvent,
  createEvent,
  type AuthUser,
  type EventOf,
  type Queryable,
} from "@shopsphere/shared";
import * as clients from "./clients";
import { withTransaction } from "./db";
import { logger } from "./logger";
import { orderRepository, type Order } from "./orderRepository";
import { canTransition, type OrderStatus } from "./orderStatus";

const SOURCE = "order-service";

/**
 * CHECKOUT - a SAGA across three services.
 *
 *   step                         compensation if a LATER step fails
 *   1. read cart                 (nothing to undo - read only)
 *   2. reserve stock (product)   release stock
 *   3. save order + EVENT        -
 *      (one Postgres transaction: the order AND its "order.created" outbox row)
 *   4. clear cart                (failure is harmless: order exists, cart just stays)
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

  // 3. Save the order, its items, the first history entry AND the event - atomically.
  let orderId: string;
  try {
    orderId = await withTransaction(async (db) => {
      const id = await orderRepository.create({ userId: user.id, totalCents, items: reserved }, db);
      await orderRepository.addHistory(
        { orderId: id, from: null, to: "pending", changedBy: user.id, reason: "order placed" },
        db,
      );
      // TRANSACTIONAL OUTBOX: the event is committed together with the order.
      await addToOutbox(
        db,
        createEvent("order.created", SOURCE, {
          orderId: id,
          userId: user.id,
          totalCents,
          currency: "INR",
          items: wanted,
        }),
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
 * Users may only see THEIR OWN orders. Someone else's order -> 404 (not 403), so
 * attackers can't even learn the id exists. (IDOR / Broken Object Level Authorization.)
 */
export async function getOrder(id: string, user: AuthUser): Promise<Order> {
  const order = await orderRepository.findById(id);
  if (!order || (user.role !== "admin" && order.userId !== user.id)) {
    throw new NotFoundError("Order not found");
  }
  return order;
}

/** For OTHER SERVICES (payment): no ownership check here - the caller does that. */
export async function getOrderInternal(id: string): Promise<Order> {
  const order = await orderRepository.findById(id);
  if (!order) throw new NotFoundError("Order not found");
  return order;
}

export async function listOrders(
  user: AuthUser,
  query: { page: number; limit: number; status?: OrderStatus; scope: "mine" | "all" },
) {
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
 * Applies a status change INSIDE an existing transaction: update the row, record
 * the audit entry, and queue an "order.status_changed" event in the outbox.
 * Other services react to that event - e.g. the product service returns stock
 * when an order is cancelled, the notification service tells the customer.
 */
async function applyTransition(
  db: Queryable,
  order: { id: string; userId: string; status: OrderStatus },
  to: OrderStatus,
  changedBy: string,
  reason?: string,
): Promise<void> {
  await orderRepository.updateStatus(order.id, to, db);
  await orderRepository.addHistory(
    { orderId: order.id, from: order.status, to, changedBy, reason },
    db,
  );
  const full = await orderRepository.findById(order.id, db);
  await addToOutbox(
    db,
    createEvent("order.status_changed", SOURCE, {
      orderId: order.id,
      userId: order.userId,
      from: order.status,
      to,
      items: (full?.items ?? []).map(({ productId, quantity }) => ({ productId, quantity })),
    }),
  );
}

/**
 * Moves an order to a new status (via HTTP). Validated by the state machine,
 * with the order row LOCKED for the whole transaction.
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
  await withTransaction(async (db) => {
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
    await applyTransition(db, order, to, actor.id, reason);
    logger.info({ orderId: id, from: order.status, to, by: actor.id }, "order status changed");
  });

  return (await orderRepository.findById(id))!;
}

/**
 * EVENT HANDLER: "payment.succeeded" -> mark the order as paid.
 *
 * IDEMPOTENT: RabbitMQ may deliver this event twice. `claimEvent` records the
 * event id in the same transaction as the status change, so a duplicate finds
 * its id already there and is skipped. The order is marked paid exactly once.
 */
export async function handlePaymentSucceeded(event: EventOf<"payment.succeeded">): Promise<void> {
  await withTransaction(async (db) => {
    if (!(await claimEvent(db, "order.payment-succeeded", event.id))) {
      logger.info({ eventId: event.id }, "duplicate payment.succeeded ignored");
      return;
    }

    const order = await orderRepository.findForUpdate(event.data.orderId, db);
    if (!order) {
      logger.error({ orderId: event.data.orderId }, "payment for unknown order");
      return;
    }
    if (!canTransition(order.status, "paid")) {
      // e.g. the order was cancelled while the payment was processing. A real
      // system would now trigger a REFUND - flagged loudly for follow-up.
      logger.error(
        { orderId: order.id, status: order.status, paymentId: event.data.paymentId },
        "payment succeeded for an order that cannot be paid - needs refund",
      );
      return;
    }

    await applyTransition(db, order, "paid", "system", `payment ${event.data.paymentId} succeeded`);
    logger.info({ orderId: order.id, paymentId: event.data.paymentId }, "order marked as paid");
  });
}
