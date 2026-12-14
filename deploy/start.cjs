/**
 * ALL-IN-ONE PRODUCTION ENTRY POINT  (used by the Dockerfile, Phase 9)
 *
 * WHY run all 7 services in ONE process for the demo?
 *   - Render's free web services can't talk to each other over a private network.
 *     Seven separate services would each need a PUBLIC URL, and our internal
 *     services trust the x-user-* headers the gateway adds - so anyone on the
 *     internet could call them directly and claim to be an admin.
 *   - The free tier gives 750 instance-hours a month and ~512 MB RAM. Seven
 *     services would each sleep and cold-start separately (a request could wait
 *     for several of them to wake up one after another).
 *   - One Node process shares a single copy of Express, pg, ioredis... in memory.
 *
 * What does NOT change: the code is still 7 independent services. Each one has its
 * own port, its own database, its own config, and they still talk to each other
 * only over HTTP and RabbitMQ - just via 127.0.0.1 instead of a network. Moving any
 * service to its own machine later is a deployment change, not a code change.
 * Interview phrase: "microservice architecture, single-container deployment".
 */

"use strict";

// 1. Settings that only make sense for this deployment shape. `??=` keeps any
//    value the platform already set, so you can still override them on Render.

// Render tells us which port to listen on via PORT. Only the gateway gets it.
process.env.GATEWAY_PORT ??= process.env.PORT ?? "4000";

// Internal services listen ONLY on the loopback interface: unreachable from the
// internet, reachable by the gateway (and each other) inside the container.
process.env.INTERNAL_BIND_HOST ??= "127.0.0.1";

// 2. Start every service. Each service's index.js runs its own startup on load
//    (migrations, RabbitMQ, HTTP server). Internal services first, gateway last.
//    If any of them fails to start it exits the process, and Render restarts the
//    container - "crash loudly" beats "half the app silently missing".
const services = ["auth", "product", "cart", "order", "payment", "notification", "gateway"];

for (const name of services) {
  // A plain CommonJS file: require() loads each compiled service at runtime.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require(`../services/${name}/dist/index.js`);
}
