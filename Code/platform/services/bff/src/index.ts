import { createApp } from "./app.js";
import { loadConfig, ConfigError } from "./config.js";
import { createLogger } from "./log.js";

const log = createLogger((process.env.LOG_LEVEL as "debug" | "info" | "warn" | "error") ?? "info");

let config;
try {
  config = loadConfig();
} catch (error) {
  if (error instanceof ConfigError) {
    // Fail before listening. A BFF that starts without a session secret or a
    // platform credential would appear healthy and serve nobody's data correctly.
    log.error({ code: "config", message: error.message });
    process.exit(1);
  }
  throw error;
}

const app = createApp({ config, log });

const server = app.listen(config.port, "127.0.0.1", () => {
  log.info({ message: "listening", port: config.port, env: config.env });
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    log.info({ message: "shutting down", signal });
    server.close(() => process.exit(0));
  });
}
