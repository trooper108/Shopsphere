/**
 * ORDER STATUS FLOW - a FINITE STATE MACHINE.
 *
 *                 ┌──────────> cancelled <──────┐
 *                 │                             │
 *   (checkout) pending ──(payment)──> paid ──> shipped ──> delivered
 *
 * An order can only move along the arrows. Writing the allowed transitions down
 * as DATA (the table below) instead of scattered if-statements means:
 *   - the rules live in ONE place and are easy to read, test and change,
 *   - impossible jumps (delivered -> pending, cancelled -> shipped) are rejected
 *     automatically, so no bug or malicious request can produce them.
 */

export const ORDER_STATUSES = ["pending", "paid", "shipped", "delivered", "cancelled"] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

const TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  pending: ["paid", "cancelled"],
  paid: ["shipped", "cancelled"], // cancelling a paid order will trigger a refund (Phase 6)
  shipped: ["delivered"],
  delivered: [], // final state
  cancelled: [], // final state
};

export function canTransition(from: OrderStatus, to: OrderStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

/** Statuses after which stock has NOT been consumed, so cancelling returns it. */
export function releasesStockOnCancel(from: OrderStatus): boolean {
  return from === "pending" || from === "paid";
}
