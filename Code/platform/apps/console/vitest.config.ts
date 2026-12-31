import { defineConfig } from "vitest/config";

// Tests run in jsdom and never touch the network: every test stubs fetch.
export default defineConfig({
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./test/setup.ts"],
    include: ["test/**/*.test.tsx", "test/**/*.test.ts"],
  },
});
