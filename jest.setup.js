/**
 * Runs before every test file.
 *
 * NODE_ENV=test: no pretty-printing log transport (it runs in a worker thread
 * that would keep Jest from exiting). LOG_LEVEL=silent keeps test output clean;
 * set LOG_LEVEL=debug when you need to see service logs while debugging a test.
 */
process.env.NODE_ENV = "test";
process.env.LOG_LEVEL = process.env.TEST_LOG_LEVEL ?? "silent";
