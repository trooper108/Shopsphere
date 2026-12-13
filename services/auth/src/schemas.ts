/**
 * INPUT VALIDATION with zod
 *
 * Rule #1 of backend security: NEVER trust input from the client. Anyone can send
 * anything with curl - wrong types, missing fields, 10 MB strings, extra fields.
 *
 * A zod SCHEMA describes what valid input looks like. `schema.parse(data)` either
 * returns clean, TYPED data or throws with a list of what's wrong. And
 * `z.infer<typeof schema>` gives us the TypeScript type for free - one source of truth.
 */

import { z } from "zod";

/** Emails are case-insensitive in practice: store them trimmed + lowercase. */
const email = z
  .string()
  .trim()
  .toLowerCase()
  .max(254) // the maximum length of a valid email address
  .pipe(z.email({ message: "Must be a valid email address" }));

/**
 * Passwords: at least 8 characters (NIST guideline) and at most 72 BYTES -
 * bcrypt silently ignores everything after byte 72, so "aaaa...(72)...X" and
 * "aaaa...(72)...Y" would be the SAME password. We reject instead of truncating.
 * We measure bytes, not characters, because emoji/non-Latin characters take 2-4 bytes.
 */
const password = z
  .string()
  .min(8, "Password must be at least 8 characters")
  .refine((value) => Buffer.byteLength(value, "utf8") <= 72, "Password is too long");

// .strict() rejects unknown fields - e.g. a sneaky {"role":"admin"} in the body
// gets a 400 instead of being silently ignored. Makes attacks visible.
export const registerSchema = z
  .object({
    email,
    password,
    name: z.string().trim().min(1, "Name is required").max(100),
  })
  .strict();

export const loginSchema = z
  .object({
    email,
    // No length rules on login: just "non-empty". Rules belong to registration.
    password: z.string().min(1, "Password is required").max(1024),
  })
  .strict();

export const refreshSchema = z
  .object({
    refreshToken: z.string().min(1, "refreshToken is required").max(512),
  })
  .strict();

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
