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

## Useful scripts

| Command                           | What it does                             |
| --------------------------------- | ---------------------------------------- |
| `npm run build`                   | Compile every workspace with `tsc`       |
| `npm run typecheck`               | Type-check without emitting files        |
| `npm run lint` / `lint:fix`       | Run ESLint (and auto-fix)                |
| `npm run format` / `format:check` | Format with Prettier / verify formatting |
| `npm run infra:up` / `infra:down` | Start / stop local infrastructure        |

RabbitMQ management UI: http://localhost:15672 (credentials from `.env`).
