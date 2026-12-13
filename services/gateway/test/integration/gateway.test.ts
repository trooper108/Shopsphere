/**
 * INTEGRATION TEST: the assembled gateway (real Redis for rate limiting).
 *
 * Downstream services are NOT needed: every case here is answered by the gateway
 * itself before any proxying happens.
 */

import request from "supertest";
import { waitForRedis } from "@shopsphere/shared";
import { createApp } from "../../src/app";
import { redis } from "../../src/redis";

const app = createApp();

beforeAll(() => waitForRedis(redis)); // rate limiting uses Redis
afterAll(async () => {
  await redis.quit();
});

describe("gateway", () => {
  it("health check answers and adds security headers", async () => {
    const res = await request(app).get("/health");
    expect(res.status).toBe(200);
    expect(res.body.service).toBe("gateway");
    expect(res.headers["x-content-type-options"]).toBe("nosniff"); // helmet
    expect(res.headers["x-powered-by"]).toBeUndefined();
  });

  it("gives every response a request id", async () => {
    const res = await request(app).get("/health");
    expect(res.headers["x-request-id"]).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("rejects an unsafe client-supplied request id (log injection)", async () => {
    // (Node won't even SEND a newline in a header, so we use other unsafe characters.)
    const res = await request(app).get("/health").set("x-request-id", "bad id <script>INJECTED");
    expect(res.headers["x-request-id"]).not.toContain("INJECTED");
    expect(res.headers["x-request-id"]).toMatch(/^[0-9a-f-]{36}$/);
  });

  it.each([
    "/api/orders/internal/orders/123",
    "/api/products/internal/stock/reserve",
    "/api/products/%69nternal/stock/reserve", // URL-encoded "i"
    "/api/products/INTERNAL/stock/reserve",
  ])("blocks internal endpoints from the internet: %s", async (path) => {
    const res = await request(app).post(path).send({});
    expect(res.status).toBe(404);
  });

  it.each(["/api/cart", "/api/orders", "/api/payments", "/api/notifications"])(
    "%s requires login",
    async (path) => {
      const res = await request(app).get(path);
      expect(res.status).toBe(401);
    },
  );

  it("anonymous product WRITES are rejected before reaching the service", async () => {
    const res = await request(app).post("/api/products").send({ name: "x" });
    expect(res.status).toBe(401);
  });

  it("returns JSON 404 for unknown routes", async () => {
    const res = await request(app).get("/api/does-not-exist");
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe("NOT_FOUND");
  });

  it("serves the OpenAPI document and Swagger UI", async () => {
    const spec = await request(app).get("/openapi.json");
    expect(spec.status).toBe(200);
    expect(spec.body.openapi).toMatch(/^3\./);
    expect(Object.keys(spec.body.paths)).toEqual(
      expect.arrayContaining(["/auth/login", "/products", "/orders", "/payments"]),
    );
    // Internal endpoints must never appear in public docs.
    expect(JSON.stringify(spec.body.paths)).not.toContain("internal");

    const ui = await request(app).get("/docs/");
    expect(ui.status).toBe(200);
    expect(ui.text).toContain("swagger-ui");
  });

  it("answers CORS preflight only for the allowed origin", async () => {
    const allowed = await request(app)
      .options("/api/products")
      .set("Origin", "http://localhost:5173")
      .set("Access-Control-Request-Method", "POST");
    expect(allowed.headers["access-control-allow-origin"]).toBe("http://localhost:5173");

    const evil = await request(app)
      .options("/api/products")
      .set("Origin", "https://evil.example")
      .set("Access-Control-Request-Method", "POST");
    expect(evil.headers["access-control-allow-origin"]).toBeUndefined();
  });
});
