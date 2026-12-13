/**
 * ENVIRONMENT VARIABLES - helpers used by every service.
 *
 * WHY env vars?  The same code runs on your laptop, in Docker, in CI and on Render.
 * Only the *settings* change (database URL, secrets, ports). So we keep settings
 * OUT of the code and read them from the environment at startup.
 * This is rule III of the famous "12-Factor App" methodology.
 *
 * Security angle (InfoSec!): secrets in code end up in Git history forever.
 * Secrets in env vars stay on the machine/platform that needs them.
 */

import fs from "node:fs";
import path from "node:path";
import { parseEnv } from "node:util";

/**
 * Finds the nearest `.env` file by walking UP from `startDir` toward the disk root,
 * and loads it into `process.env`.
 *
 * Why walk up? When you run `npm run dev -w @shopsphere/gateway`, npm starts the
 * process INSIDE services/gateway, but our single .env lives at the repo root.
 *
 * In Docker / production there is usually no .env file at all - the platform
 * injects real env vars - so "not found" is perfectly fine, not an error.
 */
export function loadEnv(startDir: string = process.cwd()): string | undefined {
  let dir = path.resolve(startDir);

  while (true) {
    const candidate = path.join(dir, ".env");
    if (fs.existsSync(candidate)) {
      // util.parseEnv is built into Node.js - no `dotenv` package needed.
      // We do NOT overwrite variables that are already set, so real platform
      // env vars (and test overrides) always win over the file.
      // (We copy values ourselves instead of using process.loadEnvFile because
      // Jest gives each test file its own sandboxed process.env object.)
      const parsed = parseEnv(fs.readFileSync(candidate, "utf8"));
      for (const [key, value] of Object.entries(parsed)) {
        if (process.env[key] === undefined) process.env[key] = value;
      }
      return candidate;
    }

    const parent = path.dirname(dir);
    if (parent === dir) return undefined; // reached the root (e.g. "D:\"), stop.
    dir = parent;
  }
}

/**
 * Reads a REQUIRED env var. If it's missing we crash immediately at startup
 * with a clear message. "Fail fast" is much better than discovering at 2 a.m.
 * that the JWT secret was `undefined` and every login silently broke.
 */
export function requireEnv(name: string): string {
  const value = process.env[name];
  if (value === undefined || value.trim() === "") {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

/** Reads an OPTIONAL env var, falling back to a default value. */
export function optionalEnv(name: string, fallback: string): string {
  const value = process.env[name];
  return value === undefined || value.trim() === "" ? fallback : value;
}

/** Reads an env var that must be a number (e.g. a PORT). */
export function numberEnv(name: string, fallback?: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === "") {
    if (fallback !== undefined) return fallback;
    throw new Error(`Missing required environment variable: ${name}`);
  }
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) {
    throw new Error(`Environment variable ${name} must be a number, got "${raw}"`);
  }
  return parsed;
}
