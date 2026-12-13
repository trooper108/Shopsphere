/**
 * IDEMPOTENCY KEYS for HTTP requests.
 *
 * IDEMPOTENT = doing it twice has the same effect as doing it once.
 * GET/PUT/DELETE are naturally idempotent; POST "charge the card" is NOT.
 *
 * Scenario: the user clicks "Pay", the request reaches us, we charge the card...
 * and the response is lost (flaky mobile network). The app retries. Without
 * protection: CHARGED TWICE. With an idempotency key:
 *
 *   1st request, key K:  claim K -> process -> store response under K -> respond
 *   retry,       key K:  K already completed -> return the STORED response
 *                        (header Idempotent-Replayed: true), no second charge
 *   concurrent,  key K:  K claimed but not completed -> 409 "in progress"
 *   same K, other body:  422 - a key must never be reused for a different request
 */

import { createHash } from "node:crypto";
import { AppError, type Queryable } from "@shopsphere/shared";
import { pool } from "./db";

export interface StoredResponse {
  status: number;
  body: unknown;
}

export type Claim = { kind: "new" } | { kind: "replay"; response: StoredResponse };

/**
 * CANONICAL JSON: object keys sorted (recursively), so {a,b} and {b,a} - the SAME
 * request - always produce the same text and therefore the same hash.
 */
function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

/** Fingerprint of a request body, stored with the idempotency key. */
export function hashRequest(body: unknown): string {
  return createHash("sha256").update(canonicalJson(body)).digest("hex");
}

export const idempotency = {
  /**
   * Tries to CLAIM the key. The INSERT is atomic: if two identical requests
   * arrive at the same moment, exactly one insert succeeds (PRIMARY KEY), the
   * other sees the existing row.
   */
  async begin(userId: string, key: string, requestHash: string): Promise<Claim> {
    const inserted = await pool.query(
      `INSERT INTO idempotency_keys (user_id, key, request_hash) VALUES ($1, $2, $3)
       ON CONFLICT DO NOTHING`,
      [userId, key, requestHash],
    );
    if (inserted.rowCount === 1) return { kind: "new" };

    const { rows } = await pool.query<{
      request_hash: string;
      status_code: number | null;
      response: unknown;
    }>(
      `SELECT request_hash, status_code, response FROM idempotency_keys WHERE user_id = $1 AND key = $2`,
      [userId, key],
    );
    const row = rows[0]!;

    if (row.request_hash !== requestHash) {
      throw new AppError(
        422,
        "IDEMPOTENCY_KEY_REUSED",
        "This Idempotency-Key was already used with a different request",
      );
    }
    if (row.status_code === null) {
      throw new AppError(
        409,
        "REQUEST_IN_PROGRESS",
        "A request with this Idempotency-Key is still being processed",
      );
    }
    return { kind: "replay", response: { status: row.status_code, body: row.response } };
  },

  /** Stores the final response. Called INSIDE the payment's transaction. */
  async complete(
    db: Queryable,
    userId: string,
    key: string,
    response: StoredResponse,
  ): Promise<void> {
    await db.query(
      `UPDATE idempotency_keys SET status_code = $3, response = $4 WHERE user_id = $1 AND key = $2`,
      [userId, key, response.status, JSON.stringify(response.body)],
    );
  },

  /**
   * The request failed. Expected client errors (4xx, e.g. "order already paid")
   * are STORED so retries get the same answer. Unexpected errors (5xx) RELEASE
   * the key so the client can safely retry once we've recovered.
   */
  async fail(userId: string, key: string, err: unknown): Promise<void> {
    if (err instanceof AppError && err.statusCode < 500) {
      await this.complete(pool, userId, key, {
        status: err.statusCode,
        body: { error: { code: err.code, message: err.message } },
      });
    } else {
      await pool.query(`DELETE FROM idempotency_keys WHERE user_id = $1 AND key = $2`, [
        userId,
        key,
      ]);
    }
  },
};
