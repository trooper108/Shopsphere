/**
 * SEED SCRIPT - creates (or resets) the admin and demo accounts.
 *
 *   npm run seed -w @shopsphere/auth
 *
 * Why a script instead of a "make me admin" API? Admin rights should NEVER be
 * obtainable through the public API. Only someone with access to the server/DB
 * environment can create an admin. Safe to run many times (it "upserts").
 *
 * Phase 9 uses this to create the demo account interviewers will log in with.
 */

import bcrypt from "bcryptjs";
import { optionalEnv } from "@shopsphere/shared";
import { config } from "../src/config";
import { runMigrations } from "../src/db/migrate";
import { pool } from "../src/db/pool";
import { userRepository } from "../src/repositories/userRepository";

/** Dev defaults are fine locally; in production the real values MUST come from env vars. */
function seedValue(name: string, devDefault: string): string {
  const value = optionalEnv(name, config.env === "production" ? "" : devDefault);
  if (!value) throw new Error(`${name} must be set when seeding in production`);
  return value;
}

const accounts = [
  {
    email: seedValue("SEED_ADMIN_EMAIL", "admin@shopsphere.dev"),
    password: seedValue("SEED_ADMIN_PASSWORD", "Admin@12345"),
    name: "ShopSphere Admin",
    role: "admin" as const,
  },
  {
    email: seedValue("SEED_DEMO_EMAIL", "demo@shopsphere.dev"),
    password: seedValue("SEED_DEMO_PASSWORD", "Demo@12345"),
    name: "Demo Shopper",
    role: "user" as const,
  },
];

async function main(): Promise<void> {
  await runMigrations();
  for (const account of accounts) {
    const passwordHash = await bcrypt.hash(account.password, config.bcryptRounds);
    const user = await userRepository.upsert({
      email: account.email.toLowerCase(),
      passwordHash,
      name: account.name,
      role: account.role,
    });
    console.log(`seeded ${user.role.padEnd(5)} ${user.email}`);
  }
}

main()
  .catch((err: unknown) => {
    console.error("seed failed:", err);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
