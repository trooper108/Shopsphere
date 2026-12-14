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
  // ENV_FILE picks a specific file instead, e.g. ENV_FILE=.env.production to run the
  // seed scripts from your laptop against the cloud databases (Phase 9).
  const explicitFile = process.env.ENV_FILE?.trim();
  if (explicitFile) {
    const file = path.resolve(explicitFile);
    if (!fs.existsSync(file)) throw new Error(`ENV_FILE not found: ${file}`);
    applyEnvFile(file);
    return file;
  }

  let dir = path.resolve(startDir);

  while (true) {
    const candidate = path.join(dir, ".env");
    if (fs.existsSync(candidate)) {
      applyEnvFile(candidate);
      return candidate;
    }

    const parent = path.dirname(dir);
    if (parent === dir) return undefined; // reached the root (e.g. "D:\"), stop.
    dir = parent;
  }
}

function applyEnvFile(file: string): void {
  // util.parseEnv is built into Node.js - no `dotenv` package needed.
  // We do NOT overwrite variables that are already set, so real platform
  // env vars (and test overrides) always win over the file.
  // (We copy values ourselves instead of using process.loadEnvFile because
  // Jest gives each test file its own sandboxed process.env object.)
  // Strip a UTF-8 "byte order mark": Windows PowerShell 5.1 writes one with
  // `Set-Content -Encoding utf8`, and it would silently turn the first key into
  // an invisible BOM character followed by NODE_ENV - so NODE_ENV would never be set.
  const parsed = parseEnv(stripBom(fs.readFileSync(file, "utf8")));
  for (const [key, value] of Object.entries(parsed)) {
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

/** Removes a leading UTF-8 byte order mark (U+FEFF), if there is one. */
export function stripBom(text: string): string {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

/**
 * Which network interface the INTERNAL services (everything except the gateway)
 * listen on.
 *
 *   unset       -> all interfaces (local development, as before)
 *   127.0.0.1   -> only reachable from inside the same machine/container
 *
 * SECURITY: internal services trust the x-user-* headers the gateway adds. If they
 * were reachable from the internet, anyone could send "x-user-role: admin". In the
 * single-container deployment (Phase 9) we bind them to 127.0.0.1, so the gateway
 * is the ONLY door in.
 */
export function internalBindHost(): string | undefined {
  const value = process.env.INTERNAL_BIND_HOST?.trim();
  return value ? value : undefined;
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
