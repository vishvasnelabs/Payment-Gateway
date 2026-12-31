import { describe, it, expect } from "vitest";
import {
  createSessionStore, cookieFor, clearedCookie, sameId,
  IDLE_MS, ABSOLUTE_MS, COOKIE_NAME,
} from "../src/session.js";

const identity = { tenant: "tnt_demo", actor: "vishvas", roles: ["operator"] as const };

describe("session lifecycle", () => {
  it("mints an identifier that cannot be guessed from the merchant", () => {
    const store = createSessionStore();
    const s = store.create({ ...identity, roles: ["operator"] });
    expect(s.id).toHaveLength(43);              // 32 bytes base64url
    expect(s.id).not.toContain("tnt_demo");     // identity never travels in the token
    expect(s.id).not.toContain("vishvas");
  });

  it("issues a different identifier every time", () => {
    const store = createSessionStore();
    const ids = new Set(Array.from({ length: 50 }, () => store.create({ ...identity, roles: ["viewer"] }).id));
    expect(ids.size).toBe(50);
  });

  it("expires after 30 minutes of inactivity", () => {
    const store = createSessionStore();
    const t0 = 1_000_000;
    const s = store.create({ ...identity, roles: ["operator"] }, t0);
    // untouched for the full window
    expect(store.resolve(s.id, t0 + IDLE_MS)).toBeNull();
  });

  it("activity inside the window extends it, up to the absolute cap", () => {
    const store = createSessionStore();
    const t0 = 1_000_000;
    const s = store.create({ ...identity, roles: ["operator"] }, t0);
    expect(store.resolve(s.id, t0 + IDLE_MS - 1)).not.toBeNull();   // touches
    expect(store.resolve(s.id, t0 + 2 * IDLE_MS - 2)).not.toBeNull(); // still alive
  });

  it("expires at 12 hours even if used continuously", () => {
    const store = createSessionStore();
    const t0 = 5_000_000;
    const s = store.create({ ...identity, roles: ["admin"] }, t0);
    // keep it busy right up to the absolute limit
    for (let t = t0; t < t0 + ABSOLUTE_MS; t += IDLE_MS / 2) store.resolve(s.id, t);
    expect(store.resolve(s.id, t0 + ABSOLUTE_MS)).toBeNull();
  });

  it("a touched session does not expire, but the absolute cap still applies", () => {
    const store = createSessionStore();
    const t0 = 9_000_000;
    const s = store.create({ ...identity, roles: ["operator"] }, t0);
    const touched = store.resolve(s.id, t0 + IDLE_MS - 1);
    expect(touched).not.toBeNull();
    expect(store.resolve(s.id, t0 + IDLE_MS + 1000)).not.toBeNull();
  });

  it("an unknown identifier resolves to nothing rather than to a default identity", () => {
    const store = createSessionStore();
    expect(store.resolve("x".repeat(43))).toBeNull();
    expect(store.resolve("short")).toBeNull();
    expect(store.resolve("")).toBeNull();
  });

  it("destroy makes the session unusable immediately", () => {
    const store = createSessionStore();
    const s = store.create({ ...identity, roles: ["operator"] });
    store.destroy(s.id);
    expect(store.resolve(s.id)).toBeNull();
  });
});

describe("rotation", () => {
  it("keeps the identity but changes the identifier", () => {
    const store = createSessionStore();
    const first = store.create({ ...identity, roles: ["viewer"] });
    const second = store.rotate(first.id)!;
    expect(second.id).not.toBe(first.id);
    expect(second.tenant).toBe(first.tenant);
    expect(second.roles).toEqual(first.roles);
    expect(second.rotatedFrom).toBe(first.id);
  });

  it("the old identifier stops working the moment it is rotated", () => {
    const store = createSessionStore();
    const first = store.create({ ...identity, roles: ["viewer"] });
    store.rotate(first.id);
    expect(store.resolve(first.id)).toBeNull();
  });

  it("cannot rotate an expired session into a live one", () => {
    const store = createSessionStore();
    const t0 = 3_000_000;
    const s = store.create({ ...identity, roles: ["viewer"] }, t0);
    expect(store.rotate(s.id, t0 + ABSOLUTE_MS + 1)).toBeNull();
  });
});

describe("cookie", () => {
  it("is HttpOnly and SameSite, so script cannot read it and it is not sent cross-site", () => {
    const store = createSessionStore();
    const s = store.create({ ...identity, roles: ["operator"] });
    const c = cookieFor(s, true);
    expect(c).toContain(`${COOKIE_NAME}=${s.id}`);
    expect(c).toContain("HttpOnly");
    expect(c).toContain("SameSite=Lax");
    expect(c).toContain("Path=/");
    expect(c).toContain("Secure");
  });

  it("omits Secure only where the transport is not https (local development)", () => {
    const store = createSessionStore();
    const s = store.create({ ...identity, roles: ["operator"] });
    expect(cookieFor(s, false)).not.toContain("Secure");
  });

  it("clears with an empty value and zero age", () => {
    expect(clearedCookie(true)).toContain("Max-Age=0");
    expect(clearedCookie(true)).toMatch(new RegExp(`^${COOKIE_NAME}=;`));
  });
});

describe("identifier comparison", () => {
  it("is true only for equal identifiers", () => {
    expect(sameId("abc", "abc")).toBe(true);
    expect(sameId("abc", "abd")).toBe(false);
    expect(sameId("abc", "abcd")).toBe(false);
  });
});
