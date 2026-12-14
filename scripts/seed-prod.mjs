/**
 * SEED THE CLOUD DATABASES FROM YOUR LAPTOP (Phase 9)
 *
 *   npm run seed:prod
 *
 * Runs the normal seed scripts (accounts + product catalog), but with settings
 * loaded ONLY from .env.production instead of your local .env. Both seeds are
 * "upserts", so running this again is safe: it resets the demo/admin passwords,
 * refreshes the catalog and refills stock, and never creates duplicates.
 *
 * Why from the laptop? Render's free plan has no shell or one-off jobs, and a
 * seed that runs on every server start could silently reset data in production.
 * A deliberate, manual step is safer.
 */

import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { parseEnv } from "node:util";

// Windows PowerShell 5.1 may save the file with an invisible byte order mark.
const stripBom = (text) => (text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);

const envFile = path.resolve(".env.production");
if (!fs.existsSync(envFile)) {
  console.error("Missing .env.production - copy .env.production.example and fill it in first.");
  process.exit(1);
}

// Show WHERE we're about to write (hosts only, never passwords), so a wrong
// connection string is noticed before anything happens.
const env = parseEnv(stripBom(fs.readFileSync(envFile, "utf8")));
if (env.NODE_ENV !== "production") {
  console.error("Refusing to run: .env.production must contain NODE_ENV=production.");
  process.exit(1);
}
const host = (url) => {
  try {
    return new URL(url).host;
  } catch {
    return "(not set or invalid)";
  }
};
console.log("Seeding production databases:");
console.log(`  auth  (Postgres) -> ${host(env.AUTH_DATABASE_URL)}`);
console.log(`  product (Mongo)  -> ${host(env.PRODUCT_MONGO_URL)}`);
console.log(`  cache   (Redis)  -> ${host(env.REDIS_URL)}\n`);

const run = (command) =>
  execSync(command, {
    stdio: "inherit",
    // ENV_FILE makes loadEnv() read ONLY this file (see packages/shared/src/env.ts).
    env: { ...process.env, ENV_FILE: envFile },
  });

run("npm run seed -w @shopsphere/auth");
run("npm run seed -w @shopsphere/product");
console.log("\nDone. Log in on the live site with the demo account to check.");
