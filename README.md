# ShopSphere

An e-commerce platform built with Node.js + TypeScript microservices.

> Work in progress. Built in phases; the full README (architecture diagram, live demo, screenshots) comes in Phase 10.

## Repository layout

```
shopsphere/
├── packages/
│   └── shared/          # code shared by all services (env helpers, later: errors, events)
├── services/
│   └── gateway/         # API gateway (single entry point for clients)
├── docker/postgres/init # SQL run once when Postgres is first created
├── docker-compose.yml   # local infrastructure: Postgres, MongoDB, Redis, RabbitMQ
├── tsconfig.base.json   # TypeScript settings every workspace extends
├── eslint.config.mjs    # lint rules
└── .env.example         # template for environment variables
```

## Prerequisites

- Node.js 22+
- Docker Desktop (for local databases)

## Getting started

```powershell
Copy-Item .env.example .env   # create your local env file
npm install                   # installs all workspaces + builds @shopsphere/shared
npm run infra:up              # start Postgres, MongoDB, Redis, RabbitMQ
npm run seed                  # admin + demo accounts, sample products
npm run dev:auth              # auth service on :4001
npm run dev:product           # product service on :4002
npm run dev:cart              # cart service on :4003
npm run dev:order             # order service on :4004
npm run dev:payment           # payment service on :4005
npm run dev:notification      # notification service on :4006
npm run dev:gateway           # gateway on :4000 -> http://localhost:4000/health
```

Seeded local accounts: `admin@shopsphere.dev` / `Admin@12345` (admin) and
`demo@shopsphere.dev` / `Demo@12345` (user).

## API gateway routes

All client traffic goes through the gateway on `:4000`.

| Public path       | Service | Access                                     |
| ----------------- | ------- | ------------------------------------------ |
| `/api/auth/*`     | auth    | public (login/register: 10 req/min per IP) |
| `/api/products/*` | product | public reads; writes require `admin` role  |
| `/api/cart/*`     | cart    | logged-in users                            |
| `/api/orders/*`   | order   | logged-in users                            |
| `/api/payments/*` | payment | logged-in users                            |
| `/health`         | gateway | public (reports Redis status)              |

Gateway features: Redis-backed rate limiting (100 req/min per user or IP), JWT verification
(HS256, pinned algorithm), CORS allowlist, Helmet security headers, structured request
logging with `x-request-id` tracing, and JSON errors for unreachable services (503/504).

Get a dev token for testing before the auth service exists:

```powershell
npm run token -w @shopsphere/gateway -- admin
```

## Auth service

| Endpoint                  | Body                        | Result                                    |
| ------------------------- | --------------------------- | ----------------------------------------- |
| `POST /api/auth/register` | `{ email, password, name }` | `201 { user, accessToken, refreshToken }` |
| `POST /api/auth/login`    | `{ email, password }`       | `200 { user, accessToken, refreshToken }` |
| `POST /api/auth/refresh`  | `{ refreshToken }`          | `200` new token pair (old one is revoked) |
| `POST /api/auth/logout`   | `{ refreshToken }`          | `204`                                     |
| `GET /api/auth/me`        | Bearer access token         | `200 { user }`                            |

Security: bcrypt (cost 12) password hashing, 15-min HS256 access tokens, opaque refresh
tokens stored as SHA-256 hashes with rotation and reuse detection, zod validation with
strict schemas, parameterized SQL, timing-safe login, and roles enforced by a DB `CHECK`.

## Product service

| Endpoint                       | Access | Notes                                                             |
| ------------------------------ | ------ | ----------------------------------------------------------------- |
| `GET /api/products`            | public | `?q=&category=&minPriceCents=&maxPriceCents=&sort=&page=&limit=`  |
| `GET /api/products/categories` | public | distinct categories                                               |
| `GET /api/products/:id`        | public |                                                                   |
| `POST /api/products`           | admin  | `{ name, priceCents, category, description?, imageUrl?, stock? }` |
| `PATCH /api/products/:id`      | admin  | any subset of fields, plus `isActive`                             |
| `DELETE /api/products/:id`     | admin  | soft delete (`isActive=false`) to keep order history intact       |

MongoDB with text and compound indexes, prices stored as integer cents, Redis cache-aside
caching (versioned list keys, `X-Cache: HIT/MISS` header), and admin checks at both the
gateway and the service (defense in depth). Seed sample data with `npm run seed`.

## Cart and order services

| Endpoint                          | Access        | Notes                                                 |
| --------------------------------- | ------------- | ----------------------------------------------------- |
| `GET /api/cart`                   | user          | cart with live prices and stock flags                 |
| `POST /api/cart/items`            | user          | `{ productId, quantity }` adds to existing quantity   |
| `PUT /api/cart/items/:productId`  | user          | `{ quantity }` exact quantity, `0` removes            |
| `DELETE /api/cart/items/:id`, `/` | user          | remove one product / empty the cart                   |
| `POST /api/orders`                | user          | checkout: cart becomes a `pending` order              |
| `GET /api/orders`                 | user / admin  | own orders; admins can pass `?scope=all`              |
| `GET /api/orders/:id`             | owner / admin | items + status history (others get 404)               |
| `POST /api/orders/:id/cancel`     | owner / admin | users may cancel only `pending` orders                |
| `PATCH /api/orders/:id/status`    | admin         | `{ status, reason? }`, validated by the state machine |

Order status flow: `pending → paid → shipped → delivered`, with `pending/paid → cancelled`.

- **Cart** lives in a Redis hash per user (ids and quantities only, 30-day expiry).
- **Checkout** is a saga: read cart → reserve stock atomically in MongoDB (with compensation
  if any item fails) → save order, items and history in one Postgres transaction → clear cart.
  Prices come from the product service, never from the client.
- **Orders** use row locks (`SELECT … FOR UPDATE`) for status changes, an append-only audit
  trail, price snapshots per item, and 404 responses for other users' orders (IDOR protection).
- **Internal endpoints** (`/internal/*`) require a shared secret and are blocked by the gateway.

## Payments, events and notifications

| Endpoint                 | Access | Notes                                                                              |
| ------------------------ | ------ | ---------------------------------------------------------------------------------- |
| `POST /api/payments`     | user   | `{ orderId, method: "mock_success" \| "mock_decline" }` + `Idempotency-Key` header |
| `GET /api/payments`      | user   | own payments, `?orderId=` filter                                                   |
| `GET /api/notifications` | user   | newest 50 in-app notifications                                                     |

Event flow over RabbitMQ (topic exchange `shopsphere.events`):

| Event                  | Published by | Consumed by                                     |
| ---------------------- | ------------ | ----------------------------------------------- |
| `order.created`        | order        | notification                                    |
| `payment.succeeded`    | payment      | order (marks order `paid`), notification        |
| `payment.failed`       | payment      | notification                                    |
| `order.status_changed` | order        | product (returns stock on cancel), notification |

Reliability and idempotency:

- **Transactional outbox**: events are saved in the same Postgres transaction as the data
  and published by a background relay, so nothing is lost if RabbitMQ is down.
- **Idempotent consumers**: duplicate deliveries are ignored (Postgres inbox table, MongoDB
  unique marker, atomic Redis Lua script).
- **Idempotency keys** on payments: retries replay the stored response; a partial unique index
  allows only one successful payment per order.
- **Retries and dead-letter queues**: failing messages are retried 3 times, then moved to
  `<queue>.dlq` for inspection in the RabbitMQ UI (http://localhost:15672).

## Web app (frontend)

React 19 + Vite + Tailwind CSS v4, with TanStack Query for server data and React Router.

```bash
npm run dev:frontend          # http://localhost:5173 (needs the gateway on :4000)
```

Pages: product list (search, category, sort, pagination), cart, checkout, order page with
simulated payment and cancellation, order history, notifications, and an admin page (add
products, move orders through their status flow). Log in with the demo account button.

- In development the Vite server proxies `/api` to the gateway, so no CORS is involved.
  Set `API_PROXY_TARGET` to use a gateway on another port.
- Access tokens are kept in memory only. Refresh tokens are stored in `localStorage` and
  rotated. Refreshes are shared between requests and coordinated between tabs with the Web
  Locks API, so rotation never triggers reuse detection.
- Each payment attempt sends its own `Idempotency-Key`, so double clicks and retries can't
  charge twice.

## API documentation

Interactive Swagger UI: http://localhost:4000/docs (raw OpenAPI 3 document at `/openapi.json`).
Log in with `POST /auth/login`, click **Authorize**, paste the `accessToken`, then use
"Try it out" on any endpoint.

## Health checks

Every service (and the gateway) exposes:

| Endpoint        | Meaning                                                                          |
| --------------- | -------------------------------------------------------------------------------- |
| `/health/live`  | Process is alive. Never checks dependencies (used for restarts).                 |
| `/health/ready` | Dependencies checked: `ok`, `degraded` (non-critical down, 200) or `down` (503). |
| `/health`       | Alias of `/health/ready`.                                                        |

## Testing

| Command                    | What it runs                                                      |
| -------------------------- | ----------------------------------------------------------------- |
| `npm test`                 | All Jest tests                                                    |
| `npm run test:unit`        | Unit tests: pure logic, no infrastructure needed (`test/unit`)    |
| `npm run test:integration` | Integration tests against real Postgres, MongoDB, Redis, RabbitMQ |
| `npm run test:coverage`    | Jest with a coverage report                                       |

Integration tests need `npm run infra:up`. They create their own uniquely named test data
and delete it afterwards. The MongoDB stock tests run with Node's built-in test runner
(`npm run test:mongo`), because the MongoDB driver's handshake fails inside Jest's sandbox.

**CI:** [GitHub Actions](.github/workflows/ci.yml) runs format check, lint, typecheck, build and
unit tests, and in parallel the integration tests against service containers and a build of the
production Docker image, on every push and pull request.

## Deployment

The live demo runs entirely on free tiers: the frontend on Vercel, the backend on Render, and
Neon, MongoDB Atlas, Upstash and CloudAMQP for data. **[Step-by-step guide →](docs/DEPLOYMENT.md)**

- **One container, seven services.** [`deploy/start.cjs`](deploy/start.cjs) starts every service
  in one Node process (about 50 MB of RAM). Only the gateway listens on a public port; the
  internal services bind to `127.0.0.1` (`INTERNAL_BIND_HOST`), so the headers they trust can't
  be forged from outside.
- **Multi-stage [`Dockerfile`](Dockerfile).** The runtime image contains only the compiled
  JavaScript and production dependencies, and runs as a non-root user.
- **Infrastructure as code.** [`render.yaml`](render.yaml) is a Render Blueprint. Secrets are
  generated by Render or entered once; none are in Git.
- **Frontend hardening.** [`frontend/vercel.json`](frontend/vercel.json) sets a strict
  Content-Security-Policy and other security headers, plus the SPA rewrite.
- **Production scripts.** `npm run seed:prod` seeds the cloud databases using
  `.env.production`, and `node scripts/smoke-test.mjs <api-url> [site-url]` checks a deployment
  end to end.

To run the production image locally:

```bash
docker build -t shopsphere-api .
docker run --rm -p 4000:4000 --env-file .env.production shopsphere-api
```

## Useful scripts

| Command                           | What it does                             |
| --------------------------------- | ---------------------------------------- |
| `npm run build`                   | Compile every workspace with `tsc`       |
| `npm run typecheck`               | Type-check sources and tests             |
| `npm run lint` / `lint:fix`       | Run ESLint (and auto-fix)                |
| `npm run format` / `format:check` | Format with Prettier / verify formatting |
| `npm run infra:up` / `infra:down` | Start / stop local infrastructure        |
| `npm run seed`                    | Seed local accounts and products         |
| `npm run seed:prod`               | Seed the cloud databases (Phase 9)       |

RabbitMQ management UI: http://localhost:15672 (credentials from `.env`).
