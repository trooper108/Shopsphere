/**
 * UNIT TESTS: internal-endpoint guard and event creation.
 */

import type { Request } from "express";
import { createEvent, requireInternalCaller } from "../../src";

const reqWithToken = (token?: string) =>
  ({
    get: (name: string) => (name.toLowerCase() === "x-internal-token" ? token : undefined),
  }) as unknown as Request;

describe("requireInternalCaller", () => {
  const SECRET = "s3cret-internal-token";

  it("accepts the correct token", () => {
    expect(() => requireInternalCaller(reqWithToken(SECRET), SECRET)).not.toThrow();
  });

  it.each([
    ["missing", undefined],
    ["empty", ""],
    ["wrong", "guess"],
    ["prefix of the secret", "s3cret"],
  ])("rejects a %s token with 403", (_label, token) => {
    expect(() => requireInternalCaller(reqWithToken(token), SECRET)).toThrow(
      expect.objectContaining({ statusCode: 403 }),
    );
  });
});

describe("createEvent", () => {
  it("builds an event envelope with a unique id and ISO timestamp", () => {
    const data = {
      paymentId: "p1",
      orderId: "o1",
      userId: "u1",
      amountCents: 100,
      currency: "INR",
    };
    const a = createEvent("payment.succeeded", "payment", data);
    const b = createEvent("payment.succeeded", "payment", data);

    expect(a).toMatchObject({ type: "payment.succeeded", source: "payment", data });
    expect(a.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(a.id).not.toBe(b.id); // every event gets its own id (used for dedup)
    expect(new Date(a.occurredAt).toISOString()).toBe(a.occurredAt);
  });
});
