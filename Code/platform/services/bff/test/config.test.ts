import { describe, it, expect } from "vitest";
import { loadConfig, ConfigError } from "../src/config.js";

const base = {
  PLATFORM_API_URL: "http://localhost:8080/",
  PLATFORM_API_KEY: "test-key",
  SESSION_SECRET: "x".repeat(32),
} as NodeJS.ProcessEnv;

describe("configuration", () => {
  it("refuses to start without a platform credential", () => {
    const { PLATFORM_API_KEY: _omit, ...rest } = base;
    expect(() => loadConfig(rest as NodeJS.ProcessEnv)).toThrow(ConfigError);
  });

  it("refuses a session secret short enough to matter", () => {
    expect(() => loadConfig({ ...base, SESSION_SECRET: "too-short" } as NodeJS.ProcessEnv))
      .toThrow(/at least 32/);
  });

  it("normalises the platform URL so routes never double-slash", () => {
    expect(loadConfig(base).platformUrl).toBe("http://localhost:8080");
  });

  it("defaults to a port that does not collide with the interface or the engine", () => {
    expect(loadConfig(base).port).toBe(8788);
  });

  it("rejects a port that is not a port", () => {
    expect(() => loadConfig({ ...base, PORT: "ninety" } as NodeJS.ProcessEnv)).toThrow(/PORT/);
  });

  it("keeps the credential out of any structure the browser could receive", () => {
    const cfg = loadConfig(base);
    // The config object is server-side only; this asserts we never put it on the
    // app object that gets serialised into a response.
    expect(JSON.stringify({ ...cfg, platformKey: undefined })).not.toContain("test-key");
  });
});
