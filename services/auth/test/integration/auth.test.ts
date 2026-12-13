/**
 * INTEGRATION TEST: the auth service's HTTP API against a REAL Postgres.
 *
 * We call createApp() with supertest - the full stack (validation, bcrypt, SQL,
 * transactions, error handler) runs, just without opening a network port.
 *
 * Test users get a unique "it-...@test.shopsphere.dev" email and are deleted
 * afterwards (their refresh tokens go too: ON DELETE CASCADE).
 */

import { randomUUID } from "node:crypto";
import request from "supertest";
import { createApp } from "../../src/app";
import { runMigrations } from "../../src/db/migrate";
import { pool } from "../../src/db/pool";

const app = createApp();
const EMAIL_SUFFIX = "@test.shopsphere.dev";
const newEmail = () => `it-${randomUUID().slice(0, 8)}${EMAIL_SUFFIX}`;
const PASSWORD = "Integration#123";

beforeAll(() => runMigrations());
afterAll(async () => {
  await pool.query(`DELETE FROM users WHERE email LIKE $1`, [`it-%${EMAIL_SUFFIX}`]);
  await pool.end();
});

async function register(email = newEmail()) {
  const res = await request(app)
    .post("/register")
    .send({ email, password: PASSWORD, name: "Integration" });
  return { res, email };
}

describe("register + login", () => {
  it("registers a user and never returns the password hash", async () => {
    const { res, email } = await register();
    expect(res.status).toBe(201);
    expect(res.body.user).toMatchObject({ email, role: "user" });
    expect(JSON.stringify(res.body)).not.toMatch(/passwordHash|password_hash|\$2[aby]\$/);
    expect(res.body.accessToken).toBeTruthy();
    expect(res.body.refreshToken).toBeTruthy();
  });

  it("stores a bcrypt hash, not the plain password", async () => {
    const { email } = await register();
    const { rows } = await pool.query(`SELECT password_hash FROM users WHERE email = $1`, [email]);
    expect(rows[0].password_hash).toMatch(/^\$2[aby]\$12\$/);
  });

  it("rejects a duplicate email with 409 EMAIL_TAKEN", async () => {
    const { email } = await register();
    const { res } = await register(email);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("EMAIL_TAKEN");
  });

  it("logs in with the right password", async () => {
    const { email } = await register();
    const res = await request(app).post("/login").send({ email, password: PASSWORD });
    expect(res.status).toBe(200);
    expect(res.body.accessToken).toBeTruthy();
  });

  it("gives the SAME error for a wrong password and an unknown email (no user enumeration)", async () => {
    const { email } = await register();
    const wrongPassword = await request(app).post("/login").send({ email, password: "nope" });
    const unknownUser = await request(app)
      .post("/login")
      .send({ email: newEmail(), password: PASSWORD });
    expect(wrongPassword.status).toBe(401);
    expect(unknownUser.status).toBe(401);
    expect(wrongPassword.body).toEqual(unknownUser.body);
  });
});

describe("refresh token rotation", () => {
  it("rotates: a refresh token works exactly once", async () => {
    const { res } = await register();
    const first = res.body.refreshToken;

    const rotated = await request(app).post("/refresh").send({ refreshToken: first });
    expect(rotated.status).toBe(200);
    expect(rotated.body.refreshToken).not.toBe(first);
  });

  it("REUSE of an old token revokes the whole session (stolen-token defence)", async () => {
    const { res } = await register();
    const stolen = res.body.refreshToken;

    // The real user refreshes normally...
    const legit = await request(app).post("/refresh").send({ refreshToken: stolen });
    const newest = legit.body.refreshToken;

    // ...then the attacker replays the old token: rejected,
    const replay = await request(app).post("/refresh").send({ refreshToken: stolen });
    expect(replay.status).toBe(401);
    expect(replay.body.error.code).toBe("INVALID_REFRESH_TOKEN");

    // ...and the WHOLE family is revoked, so even the newest token stops working.
    const afterReuse = await request(app).post("/refresh").send({ refreshToken: newest });
    expect(afterReuse.status).toBe(401);
  });

  it("logout revokes the refresh token", async () => {
    const { res } = await register();
    const token = res.body.refreshToken;
    expect((await request(app).post("/logout").send({ refreshToken: token })).status).toBe(204);
    expect((await request(app).post("/refresh").send({ refreshToken: token })).status).toBe(401);
  });
});

describe("profile + health", () => {
  it("GET /me reads the identity forwarded by the gateway", async () => {
    const { res, email } = await register();
    const me = await request(app)
      .get("/me")
      .set("x-user-id", res.body.user.id)
      .set("x-user-role", "user");
    expect(me.status).toBe(200);
    expect(me.body.user.email).toBe(email);
  });

  it("GET /me without forwarded identity -> 401", async () => {
    expect((await request(app).get("/me")).status).toBe(401);
  });

  it("readiness reports Postgres up", async () => {
    const res = await request(app).get("/health/ready");
    expect(res.status).toBe(200);
    expect(res.body.checks.postgres.status).toBe("up");
  });
});
