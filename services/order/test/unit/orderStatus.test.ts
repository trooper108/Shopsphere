/**
 * UNIT TESTS: the order state machine.
 *
 * TABLE-DRIVEN TEST: we list EVERY (from, to) pair - 5 x 5 = 25 cases - with the
 * expected answer. If someone later edits the transition table by mistake,
 * exactly the broken pair fails, with a readable name.
 */

import { ORDER_STATUSES, canTransition, type OrderStatus } from "../../src/orderStatus";

const ALLOWED = new Set([
  "pending->paid",
  "pending->cancelled",
  "paid->shipped",
  "paid->cancelled",
  "shipped->delivered",
]);

const allPairs = ORDER_STATUSES.flatMap((from) =>
  ORDER_STATUSES.map((to) => [from, to, ALLOWED.has(`${from}->${to}`)] as const),
);

describe("canTransition", () => {
  it.each(allPairs)("%s -> %s is allowed: %s", (from, to, expected) => {
    expect(canTransition(from as OrderStatus, to as OrderStatus)).toBe(expected);
  });

  it("final states have no way out", () => {
    for (const to of ORDER_STATUSES) {
      expect(canTransition("delivered", to)).toBe(false);
      expect(canTransition("cancelled", to)).toBe(false);
    }
  });

  it("a shipped order can no longer be cancelled", () => {
    expect(canTransition("shipped", "cancelled")).toBe(false);
  });
});
