/**
 * UNIT TESTS: health checks. Dependencies are FAKED with simple functions -
 * that's the point of a unit test: test OUR logic, not Postgres.
 */

import express from "express";
import request from "supertest";
import { registerHealthChecks } from "../../src";

const up = async () => "ok";
const down = async () => {
  throw new Error("connect ECONNREFUSED 10.0.0.5:5432");
};

function appWith(checks: Parameters<typeof registerHealthChecks>[2]) {
  const app = express();
  registerHealthChecks(app, "test", checks);
  return app;
}

describe("registerHealthChecks", () => {
  it("reports ok (200) when every dependency is up", async () => {
    const res = await request(
      appWith({ db: { critical: true, check: up }, cache: { critical: false, check: up } }),
    ).get("/health/ready");
    expect(res.status).toBe(200);
    expect(res.body.status).toBe("ok");
    expect(res.body.checks.db.status).toBe("up");
  });

  it("reports degraded (still 200) when only a NON-critical dependency is down", async () => {
    const res = await request(
      appWith({ db: { critical: true, check: up }, cache: { critical: false, check: down } }),
    ).get("/health");
    expect(res.status).toBe(200);
    expect(res.body.status).toBe("degraded");
    expect(res.body.checks.cache.status).toBe("down");
  });

  it("reports down (503) when a critical dependency is down", async () => {
    const res = await request(appWith({ db: { critical: true, check: down } })).get(
      "/health/ready",
    );
    expect(res.status).toBe(503);
    expect(res.body.status).toBe("down");
  });

  it("does not leak internal error details", async () => {
    const res = await request(appWith({ db: { critical: true, check: down } })).get("/health");
    expect(JSON.stringify(res.body)).not.toContain("ECONNREFUSED");
  });

  it("liveness does NOT depend on dependencies", async () => {
    const res = await request(appWith({ db: { critical: true, check: down } })).get("/health/live");
    expect(res.status).toBe(200);
    expect(res.body.status).toBe("ok");
  });

  it("times out a hung dependency instead of hanging forever", async () => {
    const hang = () => new Promise(() => undefined); // never settles
    const started = Date.now();
    const res = await request(appWith({ db: { critical: true, check: hang } })).get("/health");
    expect(res.status).toBe(503);
    expect(Date.now() - started).toBeLessThan(5_000);
  });
});
