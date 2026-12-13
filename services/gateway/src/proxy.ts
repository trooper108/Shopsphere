/**
 * REVERSE PROXY
 *
 * The gateway doesn't implement any business logic. For each request it decides
 * WHICH service should handle it, forwards the request there, and streams the
 * service's response back to the client. That's a "reverse proxy".
 *
 *   Browser --> Gateway :4000 --/api/products/42--> Product service :4002  (/42)
 *
 * PATH HANDLING: we mount each proxy with app.use("/api/products", ...). Express
 * strips that prefix, so the product service receives just "/42" or "/?page=2".
 * Services therefore don't need to know about the public "/api/..." URL scheme.
 */

import type { ServerResponse } from "node:http";
import type { Socket } from "node:net";
import { createProxyMiddleware } from "http-proxy-middleware";
import type { RequestHandler } from "express";
import { config } from "./config";
import { logger } from "./logger";

/** Builds a proxy middleware that forwards to one downstream service. */
export function proxyTo(serviceName: string, target: string): RequestHandler {
  const proxy = createProxyMiddleware({
    target,
    // Rewrite the Host header to the target's host (some servers route by Host).
    changeOrigin: true,
    // Add X-Forwarded-For/-Proto/-Host, so the service knows the ORIGINAL client.
    xfwd: true,
    // Give up if the service hasn't answered in time - never hang forever.
    proxyTimeout: config.proxyTimeoutMs,

    on: {
      // Called when the service can't be reached or times out.
      error(err, req, res) {
        const code = (err as NodeJS.ErrnoException).code ?? "UNKNOWN";
        logger.error(
          { service: serviceName, code, requestId: req.headers["x-request-id"] },
          "proxy error",
        );

        // For WebSocket upgrades `res` is a raw socket - just close it.
        if (!("writeHead" in res)) {
          (res as Socket).destroy();
          return;
        }

        const response = res as ServerResponse;
        if (response.headersSent) {
          response.end(); // service died mid-response; nothing better we can do
          return;
        }

        // 503 = service is down (nobody listening), 504 = it was too slow,
        // 502 = it answered with garbage / dropped the connection.
        const status =
          code === "ECONNREFUSED" || code === "ENOTFOUND"
            ? 503
            : code === "ETIMEDOUT" || code === "ECONNRESET"
              ? 504
              : 502;

        response.writeHead(status, { "Content-Type": "application/json" });
        response.end(
          JSON.stringify({
            error: {
              code: "UPSTREAM_ERROR",
              // Don't leak internal hostnames/ports to clients - name the service only.
              message: `The ${serviceName} service is currently unavailable`,
            },
          }),
        );
      },
    },
  });

  // http-proxy-middleware uses Node's plain req/res types; Express' are compatible.
  return proxy as unknown as RequestHandler;
}
