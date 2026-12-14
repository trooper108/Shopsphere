# =====================================================================
# ShopSphere backend image - all 7 services in one container (Phase 9)
# ---------------------------------------------------------------------
# MULTI-STAGE BUILD:
#   stage "build"   has the TypeScript compiler and all dev tools, compiles TS -> JS
#   stage "runtime" starts from a clean image and copies ONLY the compiled JS and
#                   production dependencies. Smaller image, faster deploys, and less
#                   attack surface (no compilers or test tools in production).
#
# Build & run locally:
#   docker build -t shopsphere-api .
#   docker run --rm -p 4000:4000 --env-file .env.production shopsphere-api
# =====================================================================

ARG NODE_VERSION=24

# ---------------------------------------------------------------- build stage
FROM node:${NODE_VERSION}-alpine AS build
WORKDIR /app

# 1. Copy ONLY the package manifests first, then install. Docker caches each step:
#    as long as no package.json / lockfile changed, the slow `npm ci` is reused
#    from cache even when you edit source code.
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY services/auth/package.json services/auth/
COPY services/cart/package.json services/cart/
COPY services/gateway/package.json services/gateway/
COPY services/notification/package.json services/notification/
COPY services/order/package.json services/order/
COPY services/payment/package.json services/payment/
COPY services/product/package.json services/product/
COPY frontend/package.json frontend/

# --ignore-scripts: our root "postinstall" builds the shared package, but its source
# isn't copied yet. We run the build ourselves below.
RUN npm ci --ignore-scripts --no-audit --no-fund

# 2. Now the source code, and compile shared + every backend service (not the frontend:
#    that's deployed separately to Vercel).
COPY tsconfig.base.json ./
COPY packages/shared packages/shared
COPY services services
RUN npm run build \
      -w @shopsphere/shared \
      -w @shopsphere/auth -w @shopsphere/product -w @shopsphere/cart \
      -w @shopsphere/order -w @shopsphere/payment -w @shopsphere/notification \
      -w @shopsphere/gateway

# ---------------------------------------------------------------- runtime stage
FROM node:${NODE_VERSION}-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production

# Production dependencies only (no jest, tsc, eslint, vite...), backend workspaces only.
COPY package.json package-lock.json ./
COPY --from=build /app/packages/shared/package.json packages/shared/
COPY --from=build /app/services/auth/package.json services/auth/
COPY --from=build /app/services/cart/package.json services/cart/
COPY --from=build /app/services/gateway/package.json services/gateway/
COPY --from=build /app/services/notification/package.json services/notification/
COPY --from=build /app/services/order/package.json services/order/
COPY --from=build /app/services/payment/package.json services/payment/
COPY --from=build /app/services/product/package.json services/product/
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund \
      -w @shopsphere/shared \
      -w @shopsphere/auth -w @shopsphere/product -w @shopsphere/cart \
      -w @shopsphere/order -w @shopsphere/payment -w @shopsphere/notification \
      -w @shopsphere/gateway \
    && npm cache clean --force

# Compiled JavaScript + the SQL migration files the services run at startup.
COPY --from=build /app/packages/shared/dist packages/shared/dist
COPY --from=build /app/services/auth/dist services/auth/dist
COPY --from=build /app/services/auth/migrations services/auth/migrations
COPY --from=build /app/services/cart/dist services/cart/dist
COPY --from=build /app/services/gateway/dist services/gateway/dist
COPY --from=build /app/services/notification/dist services/notification/dist
COPY --from=build /app/services/order/dist services/order/dist
COPY --from=build /app/services/order/migrations services/order/migrations
COPY --from=build /app/services/payment/dist services/payment/dist
COPY --from=build /app/services/payment/migrations services/payment/migrations
COPY --from=build /app/services/product/dist services/product/dist
COPY deploy/start.cjs deploy/start.cjs

# SECURITY: don't run as root. The official Node image ships a "node" user.
# If an attacker ever got code execution in our app, they'd have no root rights.
USER node

# Documentation only: Render sets PORT itself (10000); locally we default to 4000.
EXPOSE 4000
CMD ["node", "deploy/start.cjs"]
