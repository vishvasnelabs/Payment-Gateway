import { describe, it, expect, beforeEach } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { seedKey } from "../src/auth.js";
import { list, resetAudit } from "../src/audit.js";
import {
  MemoryUpiRoutingPolicyStore,
  defaultUpiRoutingPolicy,
  validateUpiRoutingPolicyInput,
} from "../src/upi_routing_policy.js";

const OWNER = "key_policy_owner";
const ADMIN = "key_policy_admin";
const OPERATOR = "key_policy_operator";
const VIEWER = "key_policy_viewer";
const TENANT = "tnt_route_policy";

seedKey(OWNER, TENANT, "owner", "policy owner");
seedKey(ADMIN, TENANT, "admin", "policy admin");
seedKey(OPERATOR, TENANT, "operator", "policy operator");
seedKey(VIEWER, TENANT, "viewer", "policy viewer");

beforeEach(() => {
  resetAudit();
});

function appWithStore() {
  return createApp({ upiRoutingPolicy: new MemoryUpiRoutingPolicyStore() });
}

describe("UPI routing policy validation", () => {
  it("normalizes defaults and rejects ambiguous or malformed policies", () => {
    expect(validateUpiRoutingPolicyInput({ mode: "auto_balanced" })).toEqual(defaultUpiRoutingPolicy());
    expect(validateUpiRoutingPolicyInput({ mode: "priority", priority: ["provider:razorpay"] })).toMatchObject({
      mode: "priority", priority: ["provider:razorpay"], minimumSample: 30, allowDegraded: false,
    });
    expect(validateUpiRoutingPolicyInput({ mode: "manual", manualRouteKey: "upi_vpa:v1" })).toMatchObject({
      mode: "manual", manualRouteKey: "upi_vpa:v1",
    });
    expect(() => validateUpiRoutingPolicyInput({ mode: "priority", priority: [] }))
      .toThrow(/at least one route key/i);
    expect(() => validateUpiRoutingPolicyInput({ mode: "manual" }))
      .toThrow(/manualRouteKey/i);
    expect(() => validateUpiRoutingPolicyInput({ mode: "auto_balanced", priority: ["not-a-route"] }))
      .toThrow(/priority/i);
    expect(() => validateUpiRoutingPolicyInput({ mode: "auto_balanced", minimumSample: 0 }))
      .toThrow(/minimumSample/i);
    expect(() => validateUpiRoutingPolicyInput({ mode: "bogus" }))
      .toThrow(/mode must be/i);
  });
});

describe("UPI routing policy store", () => {
  it("stores versions per merchant and returns copies rather than mutable internal state", async () => {
    const store = new MemoryUpiRoutingPolicyStore();
    expect(await store.get("tnt_policy_a")).toBeNull();
    const first = await store.save("tnt_policy_a", { mode: "auto_balanced", priority: [], minimumSample: 30, allowDegraded: false }, "owner");
    expect(first.version).toBe(1);
    first.priority.push("mutated");
    const second = await store.save("tnt_policy_a", { mode: "manual", priority: [], manualRouteKey: "provider:razorpay", minimumSample: 30, allowDegraded: false }, "admin");
    expect(second.version).toBe(2);
    expect(second.manualRouteKey).toBe("provider:razorpay");
    expect((await store.get("tnt_policy_a"))?.priority).toEqual([]);
    expect(await store.get("tnt_policy_b")).toBeNull();
  });
});

describe("UPI routing policy API — shadow-only, permission-gated, audited", () => {
  it("returns the approved default when no policy is saved", async () => {
    const res = await request(appWithStore()).get("/v1/upi-routing-policy").set("X-Api-Key", OWNER);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      applies_to: "live_provider_selection",
      live_effect: "active_when_live_provider_connections_exist",
      configured: false,
      version: 0,
      policy: { mode: "auto_balanced", priority: [], minimum_sample: 30, allow_degraded: false },
    });
  });

  it("saves, versions and audits a policy without touching live routing", async () => {
    const app = appWithStore();
    const put = await request(app).put("/v1/upi-routing-policy").set("X-Api-Key", ADMIN).send({
      mode: "priority",
      priority: ["provider:razorpay", "upi_vpa:v1"],
      minimumSample: 30,
    });
    expect(put.status).toBe(200);
    expect(put.body).toMatchObject({
      applies_to: "live_provider_selection", configured: true, version: 1,
      policy: { mode: "priority", priority: ["provider:razorpay", "upi_vpa:v1"], minimum_sample: 30, allow_degraded: false },
    });
    const second = await request(app).put("/v1/upi-routing-policy").set("X-Api-Key", OWNER).send({
      mode: "manual", manualRouteKey: "provider:razorpay",
    });
    expect(second.status).toBe(200);
    expect(second.body.version).toBe(2);
    expect(second.body.policy.manual_route_key).toBe("provider:razorpay");
    const audit = list(TENANT).filter((e) => e.action === "upi_routing_policy.updated");
    expect(audit).toHaveLength(2);
    expect(audit[1]?.after).toMatchObject({ mode: "manual", version: 2 });
  });

  it("refuses invalid policies with 422 and leaves the stored policy unchanged", async () => {
    const app = appWithStore();
    const invalid = await request(app).put("/v1/upi-routing-policy").set("X-Api-Key", OWNER).send({
      mode: "manual",
    });
    expect(invalid.status).toBe(422);
    expect(invalid.body.code).toBe("manual_route_required");
    const read = await request(app).get("/v1/upi-routing-policy").set("X-Api-Key", OWNER);
    expect(read.body.configured).toBe(false);
    expect(read.body.policy.mode).toBe("auto_balanced");
  });

  it("requires routing:manage for read and write", async () => {
    const app = appWithStore();
    expect((await request(app).get("/v1/upi-routing-policy").set("X-Api-Key", OPERATOR)).status).toBe(403);
    expect((await request(app).put("/v1/upi-routing-policy").set("X-Api-Key", VIEWER).send({ mode: "auto_balanced" })).status).toBe(403);
  });
});
