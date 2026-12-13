/**
 * UNIT TESTS: auth input validation and token helpers.
 */

import jwt from "jsonwebtoken";
import { loginSchema, registerSchema } from "../../src/schemas";
import { hashToken, signAccessToken } from "../../src/services/tokenService";
import { config } from "../../src/config";

describe("registerSchema", () => {
  const valid = { email: "  Alice@Example.COM ", password: "Str0ngPass!", name: "Alice" };

  it("trims and lowercases the email", () => {
    expect(registerSchema.parse(valid).email).toBe("alice@example.com");
  });

  it("rejects passwords shorter than 8 characters", () => {
    expect(registerSchema.safeParse({ ...valid, password: "short" }).success).toBe(false);
  });

  it("measures the 72 limit in BYTES (bcrypt), not characters", () => {
    // 18 emoji = 18 characters but 72 bytes -> OK; 19 emoji = 76 bytes -> rejected.
    expect(registerSchema.safeParse({ ...valid, password: "😀".repeat(18) }).success).toBe(true);
    expect(registerSchema.safeParse({ ...valid, password: "😀".repeat(19) }).success).toBe(false);
  });

  it("rejects extra fields such as role (mass assignment)", () => {
    expect(registerSchema.safeParse({ ...valid, role: "admin" }).success).toBe(false);
  });

  it("rejects an invalid email", () => {
    expect(registerSchema.safeParse({ ...valid, email: "not-an-email" }).success).toBe(false);
  });
});

describe("loginSchema", () => {
  it("does not apply registration rules (any non-empty password)", () => {
    expect(loginSchema.safeParse({ email: "a@b.co", password: "x" }).success).toBe(true);
    expect(loginSchema.safeParse({ email: "a@b.co", password: "" }).success).toBe(false);
  });
});

describe("tokenService", () => {
  it("signs an HS256 access token with the shared payload contract", () => {
    const token = signAccessToken({ id: "u1", role: "admin" });
    const decoded = jwt.verify(token, config.jwt.accessSecret, {
      algorithms: ["HS256"],
    }) as jwt.JwtPayload;
    expect(decoded).toMatchObject({ sub: "u1", role: "admin", type: "access" });
    expect(decoded.exp! - decoded.iat!).toBeGreaterThan(0);
  });

  it("hashToken is deterministic SHA-256 hex and never returns the token itself", () => {
    const hash = hashToken("my-refresh-token");
    expect(hash).toBe(hashToken("my-refresh-token"));
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).not.toContain("my-refresh-token");
    expect(hashToken("other")).not.toBe(hash);
  });
});
