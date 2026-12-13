/**
 * Turns a zod schema into Express middleware: validates req.body and REPLACES it
 * with the parsed (trimmed, lowercased, typed) version. Route handlers can then
 * trust req.body completely.
 */

import type { RequestHandler } from "express";
import type { ZodType } from "zod";
import { ValidationError } from "@shopsphere/shared";

export function validateBody(schema: ZodType): RequestHandler {
  return (req, _res, next) => {
    const result = schema.safeParse(req.body ?? {});
    if (!result.success) {
      // Return a friendly list: [{ field: "email", message: "Must be a valid email" }]
      const details = result.error.issues.map((issue) => ({
        field: issue.path.join(".") || "(body)",
        message: issue.message,
      }));
      throw new ValidationError(details);
    }
    req.body = result.data;
    next();
  };
}
