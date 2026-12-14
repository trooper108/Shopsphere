# ShopSphere API reference

Every request goes through the gateway (`http://localhost:4000` locally). Interactive Swagger
UI is at `/docs` and the raw OpenAPI 3 document at `/openapi.json`: log in with
`POST /auth/login`, click **Authorize**, paste the `accessToken`, then use "Try it out".

## Gateway routes

| Public path            | Service      | Access                                     |
| ---------------------- | ------------ | ------------------------------------------ |
| `/api/auth/*`          | auth         | public (login/register: 10 req/min per IP) |
| `/api/products/*`      | product      | public reads; writes require `admin` role  |
| `/api/cart/*`          | cart         | logged-in users                            |
| `/api/orders/*`        | order        | logged-in users                            |
| `/api/payments/*`      | payment      | logged-in users                            |
| `/api/notifications/*` | notification | logged-in users                            |
| `/health`              | gateway      | public (reports Redis status)              |

Gateway features: Redis-backed rate limiting (100 req/min per user or IP), JWT verification
(HS256, pinned algorithm), CORS allowlist, Helmet security headers, structured request logging
with `x-request-id` tracing, and JSON errors for unreachable services (503/504). The gateway
strips any client-supplied `x-user-*` headers and sets them from the verified token.

## Auth service

| Endpoint                  | Body                        | Result                                    |
| ------------------------- | --------------------------- | ----------------------------------------- |
| `POST /api/auth/register` | `{ email, password, name }` | `201 { user, accessToken, refreshToken }` |
| `POST /api/auth/login`    | `{ email, password }`       | `200 { user, accessToken, refreshToken }` |
| `POST /api/auth/refresh`  | `{ refreshToken }`          | `200` new token pair (old one is revoked) |
| `POST /api/auth/logout`   | `{ refreshToken }`          | `204`                                     |
| `GET /api/auth/me`        | Bearer access token         | `200 { user }`                            |

Security: bcrypt password hashing (cost 12 locally, 10 on the free production CPU), 15-minute
HS256 access tokens, opaque refresh tokens stored as SHA-256 hashes with rotation and reuse
detection, strict zod validation, parameterized SQL, timing-safe login, and roles enforced by a
database `CHECK`. Admins can only be created by the seed script, never through the API.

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
caching (versioned list keys, `X-Cache: HIT/MISS` header), and admin checks at both the gateway
and the service (defense in depth).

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
- **Checkout** is a saga: read cart → reserve stock atomically in MongoDB (with compensation if
  any item fails) → save order, items and history in one Postgres transaction → clear cart.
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

- **Transactional outbox**: events are saved in the same Postgres transaction as the data and
  published by a background relay, so nothing is lost if RabbitMQ is down.
- **Idempotent consumers**: duplicate deliveries are ignored (Postgres inbox table, MongoDB
  unique marker, atomic Redis Lua script).
- **Idempotency keys** on payments: retries replay the stored response; a partial unique index
  allows only one successful payment per order.
- **Retries and dead-letter queues**: failing messages are retried 3 times, then moved to
  `<queue>.dlq` for inspection in the RabbitMQ UI (http://localhost:15672).

## Health checks

Every service (and the gateway) exposes:

| Endpoint        | Meaning                                                                          |
| --------------- | -------------------------------------------------------------------------------- |
| `/health/live`  | Process is alive. Never checks dependencies (used for restarts).                 |
| `/health/ready` | Dependencies checked: `ok`, `degraded` (non-critical down, 200) or `down` (503). |
| `/health`       | Alias of `/health/ready`.                                                        |
