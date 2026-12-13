/**
 * UNIT TESTS: which events produce which notifications.
 */

import { createEvent } from "@shopsphere/shared";
import { describeEvent } from "../../src/messages";

const ORDER_ID = "8da5b4f3-93f6-493a-b1c0-e3baae8b383a";

describe("describeEvent", () => {
  it("order.created -> 'Order placed' with the amount in rupees", () => {
    const event = createEvent("order.created", "order", {
      orderId: ORDER_ID,
      userId: "u1",
      totalCents: 69900,
      currency: "INR",
      items: [],
    });
    const result = describeEvent(event);
    expect(result?.userId).toBe("u1");
    expect(result?.notification).toMatchObject({ id: event.id, title: "Order placed" });
    expect(result?.notification.message).toContain("#8da5b4f3");
    expect(result?.notification.message).toContain("699.00");
  });

  it("payment.failed includes the reason", () => {
    const event = createEvent("payment.failed", "payment", {
      paymentId: "p1",
      orderId: ORDER_ID,
      userId: "u1",
      amountCents: 100,
      reason: "card declined",
    });
    expect(describeEvent(event)?.notification.message).toContain("card declined");
  });

  it.each([
    ["shipped", "Order shipped"],
    ["delivered", "Order delivered"],
    ["cancelled", "Order cancelled"],
  ])("order.status_changed to %s -> '%s'", (to, title) => {
    const event = createEvent("order.status_changed", "order", {
      orderId: ORDER_ID,
      userId: "u1",
      from: "paid",
      to,
      items: [],
    } as never);
    expect(describeEvent(event)?.notification.title).toBe(title);
  });

  it("order.status_changed to paid -> no notification (avoids a duplicate)", () => {
    const event = createEvent("order.status_changed", "order", {
      orderId: ORDER_ID,
      userId: "u1",
      from: "pending",
      to: "paid",
      items: [],
    } as never);
    expect(describeEvent(event)).toBeNull();
  });
});
