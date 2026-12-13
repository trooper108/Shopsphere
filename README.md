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
npm run dev:gateway           # http://localhost:4000/health
```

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

## Useful scripts

| Command                           | What it does                             |
| --------------------------------- | ---------------------------------------- |
| `npm run build`                   | Compile every workspace with `tsc`       |
| `npm run typecheck`               | Type-check without emitting files        |
| `npm run lint` / `lint:fix`       | Run ESLint (and auto-fix)                |
| `npm run format` / `format:check` | Format with Prettier / verify formatting |
| `npm run infra:up` / `infra:down` | Start / stop local infrastructure        |

RabbitMQ management UI: http://localhost:15672 (credentials from `.env`).
