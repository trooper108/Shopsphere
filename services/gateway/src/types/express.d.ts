/**
 * TYPE AUGMENTATION
 *
 * Express' Request type doesn't know about the fields WE add in middleware
 * (req.id, req.user). This file "merges" extra fields into Express' own type,
 * so TypeScript understands `req.user.role` everywhere in the gateway.
 */

import type { AuthUser } from "@shopsphere/shared";

declare global {
  // A "namespace" merge is how Express' own type definitions are extended.
  namespace Express {
    interface Request {
      /** Unique id of this request (set by requestId middleware). */
      id: string;
      /** The logged-in user, if a valid access token was sent (set by authenticate). */
      user?: AuthUser;
    }
  }
}

// This empty export turns the file into a "module", which `declare global` requires.
export {};
