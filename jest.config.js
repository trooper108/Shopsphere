/**
 * JEST CONFIGURATION (one config for the whole monorepo)
 *
 * Jest = test runner: finds *.test.ts files, runs them, reports pass/fail.
 * ts-jest = lets Jest run TypeScript directly (no build step needed for tests).
 *
 * "projects": each workspace is its own test project, so output is grouped by
 * service and you can run one with:  npx jest --selectProjects auth
 *
 * TWO KINDS OF TESTS:
 *   test/unit/**         - pure logic, no databases. Milliseconds. Run constantly.
 *   test/integration/**  - real Postgres/Mongo/Redis/RabbitMQ (Docker locally,
 *                          service containers in CI). Slower, but prove the pieces
 *                          really work together.
 */

/** @type {import('jest').Config['projects'][number]} */
const base = {
  testEnvironment: "node",
  transform: {
    // diagnostics: false -> Jest only TRANSPILES (fast; isolatedModules is set in
    // tsconfig.base.json). Types are checked by `npm run typecheck` instead.
    "^.+\\.ts$": ["ts-jest", { diagnostics: false }],
  },
  moduleFileExtensions: ["ts", "js", "json"],
  setupFiles: ["<rootDir>/../../jest.setup.js"],
};

const workspaces = [
  "packages/shared",
  "services/gateway",
  "services/auth",
  "services/product",
  "services/cart",
  "services/order",
  "services/payment",
  "services/notification",
];

/** @type {import('jest').Config} */
module.exports = {
  // Global option (ignored inside "projects"): integration tests talk to real
  // databases, so allow more than Jest's default 5 s per test/hook.
  testTimeout: 30_000,
  projects: workspaces.map((dir) => ({
    ...base,
    displayName: dir.split("/")[1],
    rootDir: dir,
    testMatch: ["<rootDir>/test/**/*.test.ts"],
    // http-proxy-middleware is ESM-only and Jest's module loader can't require()
    // it. Gateway tests never proxy (that's covered by the end-to-end run), so
    // they use a tiny stand-in that answers 502 like an unreachable service.
    ...(dir === "services/gateway" && {
      moduleNameMapper: {
        "^http-proxy-middleware$": "<rootDir>/test/stubs/httpProxyMiddleware.ts",
      },
    }),
  })),
  coverageDirectory: "coverage",
  collectCoverageFrom: ["<rootDir>/**/src/**/*.ts", "!**/*.d.ts", "!**/index.ts"],
};
