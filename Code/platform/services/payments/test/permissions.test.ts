import { describe, it, expect, beforeEach } from "vitest";
import request from "supertest";
import { app, resetForTests, getPermissionGate, permissionRegistryForTests } from "../src/app.js";
import { list as auditList, resetAudit } from "../src/audit.js";
import {
  MemoryRegistry, PermissionGate, BrokenRegistry, PermissionRegistryUnavailable,
  type Permission,
} from "../src/permissions.js";

const at = new Date("2026-12-08T10:00:00Z");

const perm = (over: Partial<Permission> = {}): Permission => ({
  id: "pp_" + Math.random().toString(36).slice(2, 8),
  provider: "razorpay",
  method: "upi_collect",
  flow: "one_time",
  action: "create",
  status: "active",
  effectiveFrom: "2026-12-01",
  expiresOn: "2027-12-01",
  evidenceRef: "NELABS-PERM-RZP-01",
  evidenceKind: "merchant_authorisation",
  ...over,
});

let reg: MemoryRegistry;
let gate: PermissionGate;

beforeEach(() => {
  reg = new MemoryRegistry();
  gate = new PermissionGate(reg, () => at);
});

describe("a permission is a scope, not a flag", () => {
  it("permits exactly the method, flow and action granted", () => {
    reg.add(perm());
    expect(gate.isPermitted("razorpay", "upi_collect", "one_time", "create", at)).toBe(true);
    expect(gate.isPermitted("razorpay", "card", "one_time", "create", at)).toBe(false);
    expect(gate.isPermitted("razorpay", "upi_collect", "mandate", "create", at)).toBe(false);
    expect(gate.isPermitted("razorpay", "upi_collect", "one_time", "refund", at)).toBe(false);
    expect(gate.isPermitted("cashfree", "upi_collect", "one_time", "create", at)).toBe(false);
  });

  it("honours a wildcard scope where the provider granted one", () => {
    reg.add(perm({ method: "any", flow: "any" }));
    expect(gate.isPermitted("razorpay", "card", "mandate", "create", at)).toBe(true);
  });

  it("treats an expired permission exactly like a revoked one", () => {
    reg.add(perm({ expiresOn: "2026-12-07" }));
    expect(gate.isPermitted("razorpay", "upi_collect", "one_time", "create", at)).toBe(false);
  });

  it("refuses a permission that has not started yet", () => {
    reg.add(perm({ effectiveFrom: "2026-12-09" }));
    expect(gate.isPermitted("razorpay", "upi_collect", "one_time", "create", at)).toBe(false);
  });

  it("refuses a pending or suspended permission", () => {
    reg.add(perm({ id: "a", status: "pending" }));
    expect(gate.isPermitted("razorpay", "upi_collect", "one_time", "create", at)).toBe(false);
    reg.add(perm({ id: "b", status: "suspended", provider: "cashfree" }));
    expect(gate.isPermitted("cashfree", "upi_collect", "one_time", "create", at)).toBe(false);
  });
});

describe("revocation is immediate, not next-deploy", () => {
  it("stops permitting the moment the epoch changes", () => {
    const p = reg.add(perm());
    expect(gate.isPermitted("razorpay", "upi_collect", "one_time", "create", at)).toBe(true);
    const epochBefore = reg.epoch();
    reg.revoke(p.id);
    expect(reg.epoch()).toBeGreaterThan(epochBefore);
    expect(gate.isPermitted("razorpay", "upi_collect", "one_time", "create", at)).toBe(false);
  });

  it("a stale cache does not survive a write, even inside the TTL", () => {
    reg.add(perm());
    gate.isPermitted("razorpay", "upi_collect", "one_time", "create", at); // warm the cache
    reg.add(perm({ id: "second", provider: "payu" }));
    // Same millisecond, well inside the 2 s TTL, but the epoch moved.
    expect(gate.isPermitted("payu", "upi_collect", "one_time", "create", at)).toBe(true);
  });
});

describe("candidates list every exclusion by reason", () => {
  it("returns only permitted providers and names why the rest were dropped", () => {
    reg.add(perm({ provider: "razorpay" }));
    reg.add(perm({ id: "x", provider: "cashfree", status: "revoked" }));
    const { eligible, excluded } = gate.candidates(
      ["razorpay", "cashfree", "payu"], "upi_collect", "one_time", "create");
    expect(eligible).toEqual(["razorpay"]);
    expect(excluded.map((e) => e.provider)).toEqual(["cashfree", "payu"]);
    expect(excluded.every((e) => e.reason === "no_active_permission")).toBe(true);
  });
});

describe("fail closed", () => {
  it("throws rather than returning an empty or a full candidate list", () => {
    const broken = new PermissionGate(new BrokenRegistry(), () => at);
    expect(() => broken.isPermitted("razorpay", "upi_collect", "one_time", "create", at))
      .toThrow(PermissionRegistryUnavailable);
    expect(() => broken.candidates(["razorpay"], "upi_collect", "one_time", "create"))
      .toThrow(PermissionRegistryUnavailable);
  });

  it("a permission with no evidence reference permits nothing", () => {
    reg.add(perm({ evidenceRef: undefined }));
    expect(gate.isPermitted("razorpay", "upi_collect", "one_time", "create", at)).toBe(false);
  });

  it("a merchant authorisation and a captured terms version are enough (D8)", () => {
    reg.add(perm({ evidenceKind: "merchant_authorisation", evidenceRef: "MA-2026-001" }));
    reg.add(perm({ id: "tos", provider: "cashfree", evidenceKind: "provider_terms", tosVersion: "2026-11-01" }));
    expect(gate.isPermitted("razorpay", "upi_collect", "one_time", "create", at)).toBe(true);
    expect(gate.isPermitted("cashfree", "upi_collect", "one_time", "create", at)).toBe(true);
  });

  it("an empty registry permits nobody — it does not permit everybody", () => {
    expect(gate.isPermitted("razorpay", "upi_collect", "one_time", "create", at)).toBe(false);
    expect(gate.candidates(["razorpay", "cashfree"], "card", "one_time", "create").eligible).toEqual([]);
  });
});

describe("activation route — a permission needs a signature behind it", () => {
  const valid = {
    provider: "razorpay", method: "upi_collect", flow: "one_time", action: "create",
    evidence_kind: "merchant_authorisation", evidence_ref: "MA-2026-001",
    expires_on: "2027-12-01",
  };

  beforeEach(() => {
    resetForTests();
    resetAudit();
    permissionRegistryForTests().reset();
  });

  it("activates a permission, records it, and opens routing to that scope", async () => {
    const r = await request(app).post("/v1/permissions").set("X-Api-Key", "key_tenant_a").send(valid);
    expect(r.status).toBe(201);
    expect(r.body.status).toBe("active");

    // The permission belongs to the merchant that granted it (migration 023), so every question is
    // asked for a tenant — and only that tenant gets a yes.
    expect(getPermissionGate().isPermitted("razorpay", "upi_collect", "one_time", "create", undefined, undefined, "tnt_a")).toBe(true);
    // …and only that scope.
    expect(getPermissionGate().isPermitted("razorpay", "card", "one_time", "create", undefined, undefined, "tnt_a")).toBe(false);
    // …and only that merchant.
    expect(getPermissionGate().isPermitted("razorpay", "upi_collect", "one_time", "create", undefined, undefined, "tnt_b")).toBe(false);

    const audit = auditList("tnt_a").find((e) => e.action === "permission.activated");
    expect(audit?.after).toMatchObject({ provider: "razorpay", evidence: "MA-2026-001" });
  });

  it("refuses a permission with no evidence reference", async () => {
    const r = await request(app).post("/v1/permissions").set("X-Api-Key", "key_tenant_a")
      .send({ ...valid, evidence_ref: "" });
    expect(r.status).toBe(422);
    expect(r.body.code).toBe("evidence_required");
  });

  it("refuses terms-as-evidence without a version", async () => {
    const r = await request(app).post("/v1/permissions").set("X-Api-Key", "key_tenant_a")
      .send({ ...valid, evidence_kind: "provider_terms" });
    expect(r.status).toBe(422);
    expect(r.body.code).toBe("tos_version_required");
  });

  it("refuses an expiry that does not follow the effective date", async () => {
    const r = await request(app).post("/v1/permissions").set("X-Api-Key", "key_tenant_a")
      .send({ ...valid, effective_from: "2027-01-01", expires_on: "2026-01-01" });
    expect(r.status).toBe(422);
    expect(r.body.code).toBe("invalid_expiry");
  });

  it("keeps activation away from operators and viewers", async () => {
    const op = await request(app).post("/v1/permissions").set("X-Api-Key", "key_operator_a").send(valid);
    expect(op.status).toBe(403);
    const vw = await request(app).get("/v1/permissions").set("X-Api-Key", "key_viewer_a");
    expect(vw.status).toBe(403);
  });
});
