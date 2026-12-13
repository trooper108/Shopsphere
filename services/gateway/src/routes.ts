/**
 * ROUTING TABLE - which public URL goes to which service, and who may call it.
 *
 *   Public path        Service    Who may call it
 *   ----------------   --------   ----------------------------------------------
 *   /api/auth/*        auth       anyone (login/register get a STRICT rate limit)
 *   /api/products/*    product    anyone may READ (GET); only admins may WRITE
 *   /api/cart/*        cart       logged-in users
 *   /api/orders/*      order      logged-in users
 *   /api/payments/*    payment    logged-in users
 *   /api/notifications notification logged-in users
 *
 * DEFENSE IN DEPTH: the services will ALSO check permissions themselves (Phase 3-5).
 * If one layer has a bug, the other still protects us. Never rely on a single check.
 */

import { Router, type RequestHandler } from "express";
import { config } from "./config";
import { requireAuth, requireRole } from "./middleware/auth";
import { rateLimit } from "./middleware/rateLimit";
import { proxyTo } from "./proxy";

/** HTTP methods that only READ data. Everything else changes data. */
const READ_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/** Only admins may create/update/delete products; reading is public. */
const adminForWrites: RequestHandler = (req, res, next) => {
  if (READ_METHODS.has(req.method)) {
    next();
    return;
  }
  requireRole("admin")(req, res, next);
};

/** Stricter limit for endpoints attackers love to brute-force. */
const authLimiter = rateLimit({
  name: "auth",
  windowSeconds: config.rateLimit.windowSeconds,
  max: config.rateLimit.authMax,
});

/**
 * Services expose /internal/* endpoints for EACH OTHER (e.g. "reserve stock").
 * They must never be reachable from the internet, so the gateway refuses any
 * path containing an "internal" segment - even URL-encoded tricks like
 * /api/products/%69nternal/... (we decode before checking).
 * The services ALSO require a secret token: two independent layers.
 */
const blockInternalPaths: RequestHandler = (req, res, next) => {
  let path = req.path;
  try {
    path = decodeURIComponent(path);
  } catch {
    // malformed encoding: check the raw path
  }
  if (/(^|\/)internal(\/|$)/i.test(path)) {
    res.status(404).json({ error: { code: "NOT_FOUND", message: "Route not found" } });
    return;
  }
  next();
};

export function buildApiRouter(): Router {
  const router = Router();

  router.use(blockInternalPaths);

  // Credential endpoints: extra rate limit BEFORE proxying.
  router.post(["/auth/login", "/auth/register"], authLimiter);

  router.use("/auth", proxyTo("auth", config.services.auth));
  router.use("/products", adminForWrites, proxyTo("product", config.services.product));
  router.use("/cart", requireAuth, proxyTo("cart", config.services.cart));
  router.use("/orders", requireAuth, proxyTo("order", config.services.order));
  router.use("/payments", requireAuth, proxyTo("payment", config.services.payment));
  router.use("/notifications", requireAuth, proxyTo("notification", config.services.notification));

  return router;
}
