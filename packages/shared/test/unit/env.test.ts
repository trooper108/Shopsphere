/**
 * Unit tests for the env helpers used by every service (Phase 9 additions:
 * ENV_FILE, byte-order-mark handling, INTERNAL_BIND_HOST).
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { internalBindHost, loadEnv } from "../../src/env";

const KEYS = ["ENV_FILE", "SS_TEST_FIRST", "SS_TEST_SECOND", "INTERNAL_BIND_HOST"];
let dir: string;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "ss-env-"));
  for (const key of KEYS) delete process.env[key];
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
  for (const key of KEYS) delete process.env[key];
});

describe("loadEnv", () => {
  it("loads ONLY the file named by ENV_FILE, ignoring .env files on the way up", () => {
    fs.writeFileSync(path.join(dir, ".env"), "SS_TEST_FIRST=from-dot-env\n");
    const prod = path.join(dir, "prod.env");
    fs.writeFileSync(prod, "SS_TEST_SECOND=from-prod\n");
    process.env.ENV_FILE = prod;

    expect(loadEnv(dir)).toBe(prod);
    expect(process.env.SS_TEST_SECOND).toBe("from-prod");
    expect(process.env.SS_TEST_FIRST).toBeUndefined();
  });

  it("fails loudly when ENV_FILE points to a missing file", () => {
    process.env.ENV_FILE = path.join(dir, "nope.env");
    expect(() => loadEnv(dir)).toThrow(/ENV_FILE not found/);
  });

  it("ignores a UTF-8 byte order mark (Windows PowerShell 5.1 writes one)", () => {
    fs.writeFileSync(
      path.join(dir, ".env"),
      String.fromCharCode(0xfeff) + "SS_TEST_FIRST=yes\nSS_TEST_SECOND=also\n",
    );
    loadEnv(dir);
    expect(process.env.SS_TEST_FIRST).toBe("yes");
    expect(process.env.SS_TEST_SECOND).toBe("also");
  });

  it("never overwrites variables that are already set (platform values win)", () => {
    fs.writeFileSync(path.join(dir, ".env"), "SS_TEST_FIRST=file\n");
    process.env.SS_TEST_FIRST = "platform";
    loadEnv(dir);
    expect(process.env.SS_TEST_FIRST).toBe("platform");
  });
});

describe("internalBindHost", () => {
  it("is undefined (all interfaces) when unset or blank", () => {
    expect(internalBindHost()).toBeUndefined();
    process.env.INTERNAL_BIND_HOST = "  ";
    expect(internalBindHost()).toBeUndefined();
  });

  it("returns the configured host", () => {
    process.env.INTERNAL_BIND_HOST = "127.0.0.1";
    expect(internalBindHost()).toBe("127.0.0.1");
  });
});
