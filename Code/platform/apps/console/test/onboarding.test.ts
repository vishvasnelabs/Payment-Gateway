import { describe, it, expect } from "vitest";
import { validatePermission, expiryIsUsable, toPlatformPermission } from "../server/onboarding.js";

const TODAY = "2026-12-09";
const ACTOR = "Priya Shah";

const good = {
  provider: "razorpay",
  method: "upi_collect",
  flow: "one_time",
  action: "create",
  evidenceKind: "provider_terms",
  evidenceRef: "RZP-CONTRACT-2026-114",
  tosVersion: "2026-11-01",
  expiresOn: "2027-11-01",
  authorised: true,
};

describe("permission evidence", () => {
  it("refuses a permission with no evidence reference", () => {
    const v = validatePermission({ ...good, evidenceRef: "" }, TODAY, ACTOR);
    expect(v.ok).toBe(false);
    expect(v.issues.some((i) => i.code === "evidence_required")).toBe(true);
  });

  it("does not accept a placeholder as evidence", () => {
    // A registry full of "TBD" is worse than an empty one: it looks granted.
    for (const ref of ["", "tbd", "n/a", "-"]) {
      expect(validatePermission({ ...good, evidenceRef: ref }, TODAY, ACTOR).ok, ref).toBe(false);
    }
  });

  it("requires the terms version when the evidence is provider terms", () => {
    const v = validatePermission({ ...good, tosVersion: "" }, TODAY, ACTOR);
    expect(v.ok).toBe(false);
    expect(v.issues.some((i) => i.code === "tos_version_required")).toBe(true);
  });

  it("does not invent a terms version, and drops the field for other evidence kinds", () => {
    const v = validatePermission({ ...good, evidenceKind: "merchant_authorisation", tosVersion: "" }, TODAY, ACTOR);
    expect(v.ok).toBe(true);
    expect(toPlatformPermission(v.value!)).not.toHaveProperty("tos_version");
  });

  it("requires an expiry strictly after today", () => {
    expect(validatePermission({ ...good, expiresOn: TODAY }, TODAY, ACTOR).ok).toBe(false);
    expect(validatePermission({ ...good, expiresOn: "2026-12-08" }, TODAY, ACTOR).ok).toBe(false);
    expect(validatePermission({ ...good, expiresOn: "" }, TODAY, ACTOR).ok).toBe(false);
    expect(validatePermission({ ...good, expiresOn: "2027-01-01" }, TODAY, ACTOR).ok).toBe(true);
    expect(expiryIsUsable("2027-01-01", TODAY)).toBe(true);
  });

  it("requires the merchant authorisation to be affirmed", () => {
    const v = validatePermission({ ...good, authorised: false }, TODAY, ACTOR);
    expect(v.ok).toBe(false);
    expect(v.issues.some((i) => i.code === "authorisation_required")).toBe(true);
  });

  it("requires a named person, and records that person as the granter", () => {
    expect(validatePermission(good, TODAY, "").ok).toBe(false);
    const v = validatePermission(good, TODAY, ACTOR);
    expect(v.value!.grantedBy).toBe(ACTOR);
  });

  it("rejects a provider, method or flow it does not know", () => {
    expect(validatePermission({ ...good, provider: "" }, TODAY, ACTOR).ok).toBe(false);
    expect(validatePermission({ ...good, method: "cash" }, TODAY, ACTOR).ok).toBe(false);
    expect(validatePermission({ ...good, flow: "subscription" }, TODAY, ACTOR).ok).toBe(false);
    expect(validatePermission({ ...good, evidenceKind: "verbal" }, TODAY, ACTOR).ok).toBe(false);
  });

  it("sends the platform exactly its field names and nothing else", () => {
    const v = validatePermission({ ...good, provider: "razorpay", extra: "ignored" }, TODAY, ACTOR);
    const body = toPlatformPermission(v.value!);
    expect(Object.keys(body).sort()).toEqual([
      "action", "effective_from", "evidence_kind", "evidence_ref",
      "expires_on", "flow", "method", "provider", "tos_version",
    ]);
    expect(body.effective_from).toBe(TODAY);
    expect(body).not.toHaveProperty("grantedBy");
    expect(body).not.toHaveProperty("extra");
  });
});
