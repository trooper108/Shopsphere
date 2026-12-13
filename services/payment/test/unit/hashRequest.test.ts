/**
 * UNIT TESTS: the request fingerprint stored with an Idempotency-Key.
 */

import { hashRequest } from "../../src/idempotency";

describe("hashRequest", () => {
  it("is the same for the same content, whatever the key order", () => {
    expect(hashRequest({ orderId: "o1", method: "mock_success" })).toBe(
      hashRequest({ method: "mock_success", orderId: "o1" }),
    );
  });

  it("changes when any value changes", () => {
    expect(hashRequest({ orderId: "o1", method: "mock_success" })).not.toBe(
      hashRequest({ orderId: "o1", method: "mock_decline" }),
    );
  });

  it("handles nested objects and arrays", () => {
    expect(hashRequest({ a: [{ y: 1, x: 2 }] })).toBe(hashRequest({ a: [{ x: 2, y: 1 }] }));
    expect(hashRequest({ a: [1, 2] })).not.toBe(hashRequest({ a: [2, 1] })); // order matters in arrays
  });

  it("returns a 64-character hex SHA-256 digest", () => {
    expect(hashRequest({})).toMatch(/^[0-9a-f]{64}$/);
  });
});
