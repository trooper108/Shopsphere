/**
 * UNIT TESTS: JWT authentication at the gateway - the SECURITY core.
 *
 * Each test is an attack (or a mistake) we want to be sure is blocked:
 * tampered tokens, alg "none", expired tokens, refresh tokens used as access
 * tokens, and spoofed x-user-* headers.
 */

import express from "express";
import jwt from "jsonwebtoken";
import request from "supertest";
import { config } from "../../src/config";
import { authenticate, requireAuth, requireRole } from "../../src/middleware/auth";

const SECRET = config.jwtAccessSecret;
const sign = (payload: object, options: jwt.SignOptions = {}) =>
  jwt.sign(payload, SECRET, { algorithm: "HS256", expiresIn: "5m", ...options });
const userToken = sign({ sub: "user-1", role: "user", type: "access" });
const adminToken = sign({ sub: "admin-1", role: "admin", type: "access" });

/** A tiny app that echoes what a downstream service would receive. */
const app = express();
app.use(authenticate);
const echo: express.RequestHandler = (req, res) => {
  res.json({ userId: req.get("x-user-id") ?? null, role: req.get("x-user-role") ?? null });
};
app.get("/public", echo);
app.get("/private", requireAuth, echo);
app.get("/admin", requireRole("admin"), echo);

describe("authenticate", () => {
  it("lets anonymous requests through without identity", async () => {
    const res = await request(app).get("/public");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ userId: null, role: null });
  });

  it("STRIPS spoofed x-user-* headers sent by the client", async () => {
    const res = await request(app)
      .get("/public")
      .set("x-user-id", "victim")
      .set("x-user-role", "admin");
    expect(res.body).toEqual({ userId: null, role: null });
  });

  it("forwards the identity from a valid token", async () => {
    const res = await request(app).get("/private").set("Authorization", `Bearer ${userToken}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ userId: "user-1", role: "user" });
  });

  it("a valid token overrides spoofed headers", async () => {
    const res = await request(app)
      .get("/private")
      .set("Authorization", `Bearer ${userToken}`)
      .set("x-user-role", "admin");
    expect(res.body.role).toBe("user");
  });

  it("rejects a token whose payload was TAMPERED with (role user -> admin)", async () => {
    const [header, , signature] = userToken.split(".");
    const forgedPayload = Buffer.from(
      JSON.stringify({ sub: "user-1", role: "admin", type: "access" }),
    ).toString("base64url");
    const res = await request(app)
      .get("/public")
      .set("Authorization", `Bearer ${header}.${forgedPayload}.${signature}`);
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("INVALID_TOKEN");
  });

  it('rejects an unsigned token with alg "none"', async () => {
    const none = jwt.sign({ sub: "x", role: "admin", type: "access" }, "", {
      algorithm: "none",
    });
    const res = await request(app).get("/public").set("Authorization", `Bearer ${none}`);
    expect(res.status).toBe(401);
  });

  it("rejects a token signed with a different secret", async () => {
    const foreign = jwt.sign({ sub: "x", role: "user", type: "access" }, "attacker-secret");
    const res = await request(app).get("/public").set("Authorization", `Bearer ${foreign}`);
    expect(res.status).toBe(401);
  });

  it("returns TOKEN_EXPIRED for an expired token (so the client can refresh)", async () => {
    const expired = sign({ sub: "user-1", role: "user", type: "access" }, { expiresIn: -10 });
    const res = await request(app).get("/public").set("Authorization", `Bearer ${expired}`);
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("TOKEN_EXPIRED");
  });

  it("rejects a correctly signed token that is not an ACCESS token", async () => {
    const wrongType = sign({ sub: "user-1", role: "user", type: "refresh" });
    const res = await request(app).get("/public").set("Authorization", `Bearer ${wrongType}`);
    expect(res.status).toBe(401);
  });

  it("rejects a non-Bearer Authorization header", async () => {
    const res = await request(app).get("/public").set("Authorization", "Basic dXNlcjpwYXNz");
    expect(res.status).toBe(401);
    expect(res.headers["www-authenticate"]).toContain("Bearer");
  });
});

describe("route guards", () => {
  it("requireAuth -> 401 for anonymous users", async () => {
    const res = await request(app).get("/private");
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("UNAUTHENTICATED");
  });

  it("requireRole('admin') -> 403 for a normal user", async () => {
    const res = await request(app).get("/admin").set("Authorization", `Bearer ${userToken}`);
    expect(res.status).toBe(403);
  });

  it("requireRole('admin') -> 200 for an admin", async () => {
    const res = await request(app).get("/admin").set("Authorization", `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
  });
});
