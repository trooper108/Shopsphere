/**
 * UNIT TESTS: validation + the centralized error handler.
 *
 * SUPERTEST sends real HTTP requests to an Express app IN MEMORY - no port, no
 * network. Perfect for testing middleware exactly as a client would see it.
 *
 * Test structure used everywhere ("Arrange - Act - Assert"):
 *   arrange: build the input/app
 *   act:     call the code
 *   assert:  expect(...) the result
 */

import express from "express";
import request from "supertest";
import { z } from "zod";
import pino from "pino";
import {
  AppError,
  NotFoundError,
  ValidationError,
  createErrorHandler,
  notFoundHandler,
  parseOrThrow,
  requireAdmin,
  requireUser,
  validateBody,
} from "../../src";

const silentLogger = pino({ level: "silent" });

describe("parseOrThrow", () => {
  const schema = z.object({ name: z.string().min(1), price: z.number().int().min(0) }).strict();

  it("returns typed data when the input is valid", () => {
    expect(parseOrThrow(schema, { name: "Pen", price: 10 })).toEqual({ name: "Pen", price: 10 });
  });

  it("throws a ValidationError listing EVERY invalid field", () => {
    expect.assertions(3);
    try {
      parseOrThrow(schema, { name: "", price: -1 });
    } catch (err) {
      expect(err).toBeInstanceOf(ValidationError);
      const details = (err as ValidationError).details as { field: string }[];
      expect(details.map((d) => d.field).sort()).toEqual(["name", "price"]);
      expect((err as AppError).statusCode).toBe(400);
    }
  });

  it("rejects unknown fields on strict schemas (mass assignment)", () => {
    expect(() => parseOrThrow(schema, { name: "Pen", price: 1, role: "admin" })).toThrow(
      ValidationError,
    );
  });
});

describe("centralized error handler", () => {
  function buildApp() {
    const app = express();
    app.use(express.json({ limit: "1kb" }));
    app.post("/validate", validateBody(z.object({ n: z.number() })), (req, res) => {
      res.json(req.body);
    });
    app.get("/not-found", () => {
      throw new NotFoundError("Product not found");
    });
    app.get("/bug", () => {
      throw new Error("connect ECONNREFUSED 10.0.0.5:5432 password=secret");
    });
    app.get("/async-bug", async () => {
      await Promise.resolve();
      throw new Error("async failure");
    });
    app.use(notFoundHandler);
    app.use(createErrorHandler(silentLogger));
    return app;
  }
  const app = buildApp();

  it("turns an AppError into its status code and error code", async () => {
    const res = await request(app).get("/not-found");
    expect(res.status).toBe(404);
    expect(res.body.error).toMatchObject({ code: "NOT_FOUND", message: "Product not found" });
  });

  it("returns 400 VALIDATION_ERROR with details from validateBody", async () => {
    const res = await request(app).post("/validate").send({ n: "not a number" });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
    expect(res.body.error.details[0].field).toBe("n");
  });

  it("returns 400 INVALID_JSON for a malformed body", async () => {
    const res = await request(app)
      .post("/validate")
      .set("Content-Type", "application/json")
      .send("{bad json");
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("INVALID_JSON");
  });

  it("returns 413 PAYLOAD_TOO_LARGE for an oversized body", async () => {
    const res = await request(app)
      .post("/validate")
      .send({ n: 1, padding: "x".repeat(5000) });
    expect(res.status).toBe(413);
    expect(res.body.error.code).toBe("PAYLOAD_TOO_LARGE");
  });

  it("hides internal details of unexpected errors and returns the request id", async () => {
    const res = await request(app).get("/bug").set("x-request-id", "req-12345678");
    expect(res.status).toBe(500);
    expect(res.body.error).toEqual({
      code: "INTERNAL_ERROR",
      message: "Something went wrong",
      requestId: "req-12345678",
    });
    // The secret-looking internals must NOT leak to the client.
    expect(JSON.stringify(res.body)).not.toContain("ECONNREFUSED");
    expect(JSON.stringify(res.body)).not.toContain("password");
  });

  it("catches errors thrown in ASYNC handlers too (Express 5)", async () => {
    const res = await request(app).get("/async-bug");
    expect(res.status).toBe(500);
  });

  it("returns a JSON 404 for unknown routes", async () => {
    const res = await request(app).get("/nope");
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe("NOT_FOUND");
  });
});

describe("identity helpers (headers set by the gateway)", () => {
  const fakeReq = (headers: Record<string, string>) =>
    ({ get: (name: string) => headers[name.toLowerCase()] }) as unknown as express.Request;

  it("requireUser returns the forwarded user", () => {
    const user = requireUser(fakeReq({ "x-user-id": "u1", "x-user-role": "user" }));
    expect(user).toEqual({ id: "u1", role: "user" });
  });

  it("requireUser throws 401 without identity headers", () => {
    expect(() => requireUser(fakeReq({}))).toThrow(expect.objectContaining({ statusCode: 401 }));
  });

  it("requireUser rejects an unknown role", () => {
    expect(() => requireUser(fakeReq({ "x-user-id": "u1", "x-user-role": "superuser" }))).toThrow(
      expect.objectContaining({ statusCode: 401 }),
    );
  });

  it("requireAdmin throws 403 for a normal user", () => {
    expect(() => requireAdmin(fakeReq({ "x-user-id": "u1", "x-user-role": "user" }))).toThrow(
      expect.objectContaining({ statusCode: 403 }),
    );
  });
});
