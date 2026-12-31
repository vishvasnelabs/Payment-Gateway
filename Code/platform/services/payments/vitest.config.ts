import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // One file at a time: the Postgres suites share a database and truncate it
    // between tests, so parallel workers would tread on each other. Sequential
    // is honest; a flaky isolation test is worse than a slow one.
    fileParallelism: false,
    testTimeout: 20_000,
  },
});
