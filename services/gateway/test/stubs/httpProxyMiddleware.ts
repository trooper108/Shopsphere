/**
 * TEST STAND-IN for http-proxy-middleware (see jest.config.js).
 * Behaves like a proxy whose target service is down: 502 Bad Gateway.
 */

import type { RequestHandler } from "express";

export function createProxyMiddleware(): RequestHandler {
  return (_req, res) => {
    res.status(502).json({ error: { code: "BAD_GATEWAY", message: "stub proxy" } });
  };
}
