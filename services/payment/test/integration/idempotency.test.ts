/**
 * INTEGRATION TEST: idempotency keys and the "one successful payment per order"
 * rule, against a REAL Postgres. These guarantees live in SQL (atomic INSERT,
 * partial unique index), so only a real database can prove them.
 */

import { randomUUID } from "node:crypto";
import { AppError, ConflictError } from "@shopsphere/shared";
import { pool, runMigrations } from "../../src/db";
import { hashRequest, idempotency } from "../../src/idempotency";

const USER = `it-user-${randomUUID()}`;
const newKey = () => `it-key-${randomUUID()}`;
const body = { orderId: randomUUID(), method: "mock_success" };

beforeAll(() => runMigrations());
afterAll(async () => {
  await pool.query(`DELETE FROM idempotency_keys WHERE user_id = $1`, [USER]);
  await pool.query(`DELETE FROM payments WHERE user_id = $1`, [USER]);
  await pool.end();
});

describe("idempotency keys", () => {
  it("first use of a key is NEW", async () => {
    await expect(idempotency.begin(USER, newKey(), hashRequest(body))).resolves.toEqual({
      kind: "new",
    });
  });

  it("a concurrent duplicate (first still processing) -> 409 REQUEST_IN_PROGRESS", async () => {
    const key = newKey();
    await idempotency.begin(USER, key, hashRequest(body));
    await expect(idempotency.begin(USER, key, hashRequest(body))).rejects.toMatchObject({
      statusCode: 409,
      code: "REQUEST_IN_PROGRESS",
    });
  });

  it("only ONE of many simultaneous requests with the same key wins", async () => {
    const key = newKey();
    const results = await Promise.allSettled(
      Array.from({ length: 10 }, () => idempotency.begin(USER, key, hashRequest(body))),
    );
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  });

  it("after completion, a retry REPLAYS the stored response", async () => {
    const key = newKey();
    await idempotency.begin(USER, key, hashRequest(body));
    await idempotency.complete(pool, USER, key, { status: 201, body: { id: "pay_1" } });

    await expect(idempotency.begin(USER, key, hashRequest(body))).resolves.toEqual({
      kind: "replay",
      response: { status: 201, body: { id: "pay_1" } },
    });
  });

  it("the same key with a DIFFERENT body -> 422 IDEMPOTENCY_KEY_REUSED", async () => {
    const key = newKey();
    await idempotency.begin(USER, key, hashRequest(body));
    await expect(
      idempotency.begin(USER, key, hashRequest({ ...body, method: "mock_decline" })),
    ).rejects.toMatchObject({ statusCode: 422, code: "IDEMPOTENCY_KEY_REUSED" });
  });

  it("a 4xx failure is stored and replayed", async () => {
    const key = newKey();
    await idempotency.begin(USER, key, hashRequest(body));
    await idempotency.fail(USER, key, new ConflictError("Order already paid", "ALREADY_PAID"));
    const claim = await idempotency.begin(USER, key, hashRequest(body));
    expect(claim).toMatchObject({ kind: "replay", response: { status: 409 } });
  });

  it("a 5xx failure RELEASES the key so the client can retry", async () => {
    const key = newKey();
    await idempotency.begin(USER, key, hashRequest(body));
    await idempotency.fail(USER, key, new AppError(503, "SERVICE_UNAVAILABLE", "down"));
    await expect(idempotency.begin(USER, key, hashRequest(body))).resolves.toEqual({
      kind: "new",
    });
  });
});

describe("partial unique index: one successful payment per order", () => {
  const insertPayment = (orderId: string, status: "succeeded" | "failed") =>
    pool.query(
      `INSERT INTO payments (order_id, user_id, amount_cents, status, method)
       VALUES ($1, $2, 100, $3, 'mock')`,
      [orderId, USER, status],
    );

  it("allows many FAILED attempts but rejects a SECOND success", async () => {
    const orderId = randomUUID();
    await insertPayment(orderId, "failed");
    await insertPayment(orderId, "failed");
    await insertPayment(orderId, "succeeded");
    await expect(insertPayment(orderId, "succeeded")).rejects.toMatchObject({ code: "23505" });
  });
});
