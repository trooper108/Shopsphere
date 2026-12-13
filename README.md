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

## Useful scripts

| Command                           | What it does                             |
| --------------------------------- | ---------------------------------------- |
| `npm run build`                   | Compile every workspace with `tsc`       |
| `npm run typecheck`               | Type-check without emitting files        |
| `npm run lint` / `lint:fix`       | Run ESLint (and auto-fix)                |
| `npm run format` / `format:check` | Format with Prettier / verify formatting |
| `npm run infra:up` / `infra:down` | Start / stop local infrastructure        |

RabbitMQ management UI: http://localhost:15672 (credentials from `.env`).
