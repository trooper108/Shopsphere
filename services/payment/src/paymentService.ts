/**
 * PAYMENT LOGIC with a MOCK payment provider.
 *
 * A real integration (Stripe/Razorpay) works the same way at this level:
 *   1. load the order -> the AMOUNT comes from our order service, never the client
 *   2. ask the provider to charge
 *   3. record the result + publish an event, atomically (outbox)
 *
 * Mock payment methods (instead of card numbers - we never handle raw card data):
 *   "mock_success" -> approved      "mock_decline" -> declined by the "bank"
 */

import {
  AppError,
  ConflictError,
  INTERNAL_TOKEN_HEADER,
  NotFoundError,
  ServiceUnavailableError,
  addToOutbox,
  callService,
  createEvent,
  type AuthUser,
  type Queryable,
} from "@shopsphere/shared";
import { config } from "./config";
import { pool, withTransaction } from "./db";
import type { StoredResponse } from "./idempotency";
import { logger } from "./logger";

const SOURCE = "payment-service";
const PG_UNIQUE_VIOLATION = "23505";

export const PAYMENT_METHODS = ["mock_success", "mock_decline"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export interface Payment {
  id: string;
  orderId: string;
  amountCents: number;
  currency: string;
  status: "succeeded" | "failed";
  method: string;
  failureReason: string | null;
  createdAt: string;
}

interface PaymentRow {
  id: string;
  order_id: string;
  amount_cents: string;
  currency: string;
  status: "succeeded" | "failed";
  method: string;
  failure_reason: string | null;
  created_at: Date;
}

function toPayment(row: PaymentRow): Payment {
  return {
    id: row.id,
    orderId: row.order_id,
    amountCents: Number(row.amount_cents),
    currency: row.currency,
    status: row.status,
    method: row.method,
    failureReason: row.failure_reason,
    createdAt: row.created_at.toISOString(),
  };
}

/** Pretends to be a bank/card network. */
async function chargeWithMockProvider(
  method: PaymentMethod,
): Promise<{ approved: true } | { approved: false; reason: string }> {
  await new Promise((resolve) => setTimeout(resolve, config.mockProviderDelayMs));
  return method === "mock_success"
    ? { approved: true }
    : { approved: false, reason: "Card declined by issuer (mock)" };
}

/** Reads the order from the order service (internal, shared-secret endpoint). */
async function loadOrder(orderId: string) {
  const { status, data } = await callService<{
    id: string;
    userId: string;
    status: string;
    totalCents: number;
    currency: string;
  }>({
    service: "order",
    baseUrl: config.orderServiceUrl,
    path: `/internal/orders/${encodeURIComponent(orderId)}`,
    headers: { [INTERNAL_TOKEN_HEADER]: config.internalToken },
  });
  if (status === 404) return null;
  if (status !== 200) throw new ServiceUnavailableError("order");
  return data;
}

/**
 * Pays for an order. `finalize` stores the idempotency response INSIDE the same
 * transaction as the payment row - so "payment recorded" and "response remembered"
 * can never get out of sync.
 */
export async function pay(
  user: AuthUser,
  orderId: string,
  method: PaymentMethod,
  finalize: (db: Queryable, response: StoredResponse) => Promise<void>,
): Promise<StoredResponse> {
  const order = await loadOrder(orderId);
  // Not found OR not yours -> 404 (don't reveal other users' orders).
  if (!order || order.userId !== user.id) throw new NotFoundError("Order not found");
  if (order.status !== "pending") {
    throw new ConflictError(`Order is "${order.status}" and cannot be paid`, "ORDER_NOT_PAYABLE");
  }

  const result = await chargeWithMockProvider(method);

  try {
    return await withTransaction(async (db) => {
      const { rows } = await db.query<PaymentRow>(
        `INSERT INTO payments (order_id, user_id, amount_cents, currency, status, method, failure_reason)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING *`,
        [
          order.id,
          user.id,
          order.totalCents,
          order.currency,
          result.approved ? "succeeded" : "failed",
          method,
          result.approved ? null : result.reason,
        ],
      );
      const payment = toPayment(rows[0]!);

      // Event in the SAME transaction (outbox): the order service marks the order
      // paid, the notification service tells the customer.
      await addToOutbox(
        db,
        result.approved
          ? createEvent("payment.succeeded", SOURCE, {
              paymentId: payment.id,
              orderId: order.id,
              userId: user.id,
              amountCents: payment.amountCents,
              currency: payment.currency,
            })
          : createEvent("payment.failed", SOURCE, {
              paymentId: payment.id,
              orderId: order.id,
              userId: user.id,
              amountCents: payment.amountCents,
              reason: result.reason,
            }),
      );

      // 201 for a successful charge; 402 "Payment Required" for a decline
      // (the standard status Stripe uses for card errors).
      const response: StoredResponse = result.approved
        ? { status: 201, body: payment }
        : {
            status: 402,
            body: { error: { code: "PAYMENT_DECLINED", message: result.reason }, payment },
          };
      await finalize(db, response);
      logger.info(
        { paymentId: payment.id, orderId: order.id, status: payment.status },
        "payment processed",
      );
      return response;
    });
  } catch (err) {
    // The partial unique index fired: this order already has a successful payment.
    if ((err as { code?: string }).code === PG_UNIQUE_VIOLATION) {
      throw new AppError(409, "ALREADY_PAID", "This order has already been paid");
    }
    throw err;
  }
}

export async function listPayments(userId: string, orderId?: string): Promise<Payment[]> {
  const { rows } = await pool.query<PaymentRow>(
    `SELECT * FROM payments
     WHERE user_id = $1 AND ($2::uuid IS NULL OR order_id = $2::uuid)
     ORDER BY created_at DESC LIMIT 50`,
    [userId, orderId ?? null],
  );
  return rows.map(toPayment);
}
