/**
 * API GATEWAY - Phase 1 skeleton.
 *
 * Right now this is a tiny "hello world" server whose only job is to PROVE our
 * monorepo plumbing works:
 *   - TypeScript compiles,
 *   - the service can import code from another workspace (@shopsphere/shared),
 *   - env vars are loaded from the root .env file.
 *
 * In Phase 2 this grows into the real gateway (routing, rate limiting, JWT, CORS, logging).
 */

import express from "express";
import { loadEnv, numberEnv, optionalEnv } from "@shopsphere/shared";

// 1. Load .env BEFORE reading any setting.
loadEnv();

// 2. Read settings from the environment (with safe defaults for local dev).
const PORT = numberEnv("GATEWAY_PORT", 4000);
const NODE_ENV = optionalEnv("NODE_ENV", "development");

// 3. Create the Express app. Express = a minimal web framework: you register
//    "routes" (METHOD + URL path -> handler function) and it calls your handler.
const app = express();

// Parse JSON request bodies into req.body.
app.use(express.json());

// A health check: a cheap endpoint that answers "I'm alive".
// Docker, load balancers and Render will call this to know if the service is up.
// The "_req" underscore tells ESLint "I know I'm not using this parameter".
app.get("/health", (_req, res) => {
  res.json({ service: "gateway", status: "ok", env: NODE_ENV });
});

// 4. Start listening for HTTP requests.
app.listen(PORT, () => {
  console.log(`[gateway] listening on http://localhost:${PORT} (${NODE_ENV})`);
});
