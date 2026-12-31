import { describe, it, expect, vi, afterEach } from "vitest";
import { verifyCredentials, supportedProviders } from "../src/provider_verify.js";
import { MemoryRegistry, PermissionGate } from "../src/permissions.js";

/**
 * Verified credentials.
 *
 * The point of these tests is the refusal side: a provider that cannot confirm the keys
 * must never produce a verification, and a test credential must never authorise live money.
 */

const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; vi.restoreAllMocks(); });

function mockFetch(status: number, body: unknown = {}) {
  globalThis.fetch = vi.fn(async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
}

describe("provider credential verification", () => {
  it("rejects credentials the provider refuses", async () => {
    mockFetch(401);
    const out = await verifyCredentials("razorpay", { key_id: "rzp_test_abc", key_secret: "nope" });
    expect(out.ok).toBe(false);
    expect(out.ok === false && out.reason).toBe("invalid_credentials");
  });

  it("verifies a test key and reports test mode, not live", async () => {
    mockFetch(200, { entity: "collection", count: 0 });
    const out = await verifyCredentials("razorpay", { key_id: "rzp_test_abc123456", key_secret: "s3cret" });
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.result.mode).toBe("test");
    expect(out.result.keyFingerprint).toHaveLength(12);
    // The secret must not appear in anything we keep.
    expect(JSON.stringify(out.result)).not.toContain("s3cret");
  });

  it("verifies a live key and reports live mode", async () => {
    mockFetch(200);
    const out = await verifyCredentials("razorpay", { key_id: "rzp_live_xyz98765", key_secret: "k" });
    expect(out.ok && out.result.mode).toBe("live");
  });

  it("refuses a key id whose environment cannot be read", async () => {
    mockFetch(200);
    const out = await verifyCredentials("razorpay", { key_id: "something_else", key_secret: "k" });
    expect(out.ok).toBe(false);
    expect(out.ok === false && out.reason).toBe("malformed_credentials");
  });

  it("treats an unreachable provider as unknown, never as success", async () => {
    globalThis.fetch = vi.fn(async () => { throw new Error("ENOTFOUND"); }) as unknown as typeof fetch;
    const out = await verifyCredentials("razorpay", { key_id: "rzp_test_abc", key_secret: "k" });
    expect(out.ok).toBe(false);
    expect(out.ok === false && out.reason).toBe("unreachable");
  });

  it("does not claim support for providers it cannot verify", async () => {
    expect(supportedProviders()).toContain("razorpay");
    const out = await verifyCredentials("payu", { key_id: "a", key_secret: "b" });
    expect(out.ok === false && out.reason).toBe("unsupported_provider");
  });
});

describe("a test permission never authorises live money", () => {
  const base = {
    id: "pp_1", provider: "razorpay", method: "upi_collect" as const, flow: "one_time" as const,
    action: "create" as const, status: "active" as const,
    effectiveFrom: "2026-01-01", expiresOn: "2027-01-01",
    evidenceRef: "test:rzp_test_abc#abc123", evidenceKind: "provider_verification" as const,
  };

  it("grants the mode it was verified in and refuses the other", () => {
    const reg = new MemoryRegistry();
    reg.add({ ...base, mode: "test" });
    const gate = new PermissionGate(reg);

    expect(gate.isPermitted("razorpay", "upi_collect", "one_time", "create", undefined, "test")).toBe(true);
    expect(gate.isPermitted("razorpay", "upi_collect", "one_time", "create", undefined, "live")).toBe(false);
  });

  it("refuses a test permission when the caller names no mode", () => {
    const reg = new MemoryRegistry();
    reg.add({ ...base, mode: "test" });
    const gate = new PermissionGate(reg);
    // The dangerous case: routing asks without a mode, and a test key must not charge.
    expect(gate.isPermitted("razorpay", "upi_collect", "one_time", "create")).toBe(false);
  });

  it("still refuses a permission with no evidence", () => {
    const reg = new MemoryRegistry();
    reg.add({ ...base, mode: "live", evidenceRef: undefined });
    const gate = new PermissionGate(reg);
    expect(gate.isPermitted("razorpay", "upi_collect", "one_time", "create", undefined, "live")).toBe(false);
  });
});
