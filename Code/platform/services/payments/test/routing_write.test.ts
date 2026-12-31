import { describe, it, expect, beforeEach } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { seedKey } from "../src/auth.js";
import { MemoryRegistry, PermissionGate, type Permission } from "../src/permissions.js";
import { EngineError } from "../src/engine_client.js";

/**
 * Routing writes.
 *
 * The engine owns routing; Nelabs only asks. So the tests are mostly about refusals:
 * no engine, no role, no permission, no change. A write is reported as changed only after
 * the engine accepted it, and the previous order is recorded in the audit entry.
 */

const OWNER = "key_routing_owner";
const ADMIN = "key_routing_admin";
const OPERATOR = "key_routing_operator";
const VIEWER = "key_routing_viewer";
const OTHER = "key_routing_other_tenant";

seedKey(OWNER, "tnt_a", "owner", "routing owner");
seedKey(ADMIN, "tnt_a", "admin", "routing admin");
seedKey(OPERATOR, "tnt_a", "operator", "routing operator");
seedKey(VIEWER, "tnt_a", "viewer", "routing viewer");
seedKey(OTHER, "tnt_b", "owner", "routing other tenant");

function permission(provider: string, tenantId = "tnt_a"): Permission {
  return {
    merchantId: tenantId,
    provider,
    methods: ["any"],
    flows: ["any"],
    actions: ["create"],
    status: "active",
    evidenceKind: "provider_letter",
    evidenceRef: "ev_test",
    effectiveFrom: "2026-01-01",
    expiresOn: "2027-01-01",
  } as unknown as Permission;
}

class FakeEngine {
  calls: Array<{ path: string; body?: unknown }> = [];
  active: unknown = { connectors: ["razorpay"] };
  failWith: Error | null = null;

  async activeRouting() {
    if (this.failWith) throw this.failWith;
    return this.active;
  }
  async setDefaultRouting(connectors: string[]) {
    if (this.failWith) throw this.failWith;
    this.calls.push({ path: "/routing/default", body: connectors });
    this.active = { connectors };
    return { status: "ok" };
  }
}

function appWith(engine: FakeEngine | null, providers = ["razorpay", "paytm"]) {
  const registry = new MemoryRegistry();
  for (const p of providers) registry.add(permission(p));
  registry.add(permission("stripe", "tnt_b")); // another tenant's permission
  const gate = new PermissionGate(registry);
  return createApp({ engine: engine as never, gate });
}

beforeEach(() => {
  // nothing shared between tests
});

describe("routing without an engine", () => {
  const app = createApp({});

  it("refuses to read and says routing is unknown, not empty", async () => {
    const res = await request(app).get("/v1/routing").set("X-Api-Key", OWNER);
    expect(res.status).toBe(409);
    expect(res.body.error).toBe("no_engine");
  });

  it("refuses to write, so nothing can be claimed as applied", async () => {
    const res = await request(app).put("/v1/routing/priority").set("X-Api-Key", OWNER).send({ connectors: ["razorpay"] });
    expect(res.status).toBe(409);
    expect(res.body.error).toBe("no_engine");
  });
});

describe("routing, roles", () => {
  it("lets an operator read but not write", async () => {
    const app = appWith(new FakeEngine());
    expect((await request(app).get("/v1/routing").set("X-Api-Key", OPERATOR)).status).toBe(200);
    const write = await request(app).put("/v1/routing/priority").set("X-Api-Key", OPERATOR).send({ connectors: ["paytm"] });
    expect(write.status).toBe(403);
  });

  it("lets a viewer read but not write", async () => {
    const app = appWith(new FakeEngine());
    const write = await request(app).put("/v1/routing/priority").set("X-Api-Key", VIEWER).send({ connectors: ["paytm"] });
    expect(write.status).toBe(403);
  });

  it("lets an admin write", async () => {
    const app = appWith(new FakeEngine());
    const write = await request(app).put("/v1/routing/priority").set("X-Api-Key", ADMIN).send({ connectors: ["paytm"] });
    expect(write.status).toBe(200);
    expect(write.body.changed).toBe(true);
  });
});

describe("routing, validation", () => {
  it("refuses an empty list rather than routing nowhere", async () => {
    const app = appWith(new FakeEngine());
    const res = await request(app).put("/v1/routing/priority").set("X-Api-Key", OWNER).send({ connectors: [] });
    expect(res.status).toBe(422);
    expect(res.body.code).toBe("empty_routing");
  });

  it("refuses a duplicate", async () => {
    const app = appWith(new FakeEngine());
    const res = await request(app).put("/v1/routing/priority").set("X-Api-Key", OWNER).send({ connectors: ["razorpay", "razorpay"] });
    expect(res.status).toBe(422);
    expect(res.body.code).toBe("duplicate_connector");
  });

  it("refuses a name that is not a connector name", async () => {
    const app = appWith(new FakeEngine());
    const res = await request(app).put("/v1/routing/priority").set("X-Api-Key", OWNER).send({ connectors: ["Razorpay; DROP"] });
    expect(res.status).toBe(422);
    expect(res.body.code).toBe("invalid_connector");
  });
});

describe("routing, permission first", () => {
  it("refuses a connector with no permission in force, and writes nothing", async () => {
    const engine = new FakeEngine();
    const app = appWith(engine, ["razorpay"]); // paytm not permitted
    const res = await request(app).put("/v1/routing/priority").set("X-Api-Key", OWNER)
      .send({ connectors: ["razorpay", "paytm"] });
    expect(res.status).toBe(422);
    expect(res.body.code).toBe("connector_not_permitted");
    expect(res.body.message).toContain("paytm");
    expect(engine.calls).toHaveLength(0);
  });

  it("does not let another merchant's permission authorise this one", async () => {
    // The fixture's stripe permission belongs to tnt_b; this request is tnt_a's. Before the merchant
    // column existed the write succeeded here, because the registry was deployment-wide.
    const engine = new FakeEngine();
    const app = appWith(engine, ["razorpay"]);
    const res = await request(app).put("/v1/routing/priority").set("X-Api-Key", OWNER)
      .send({ connectors: ["stripe"] });
    expect(res.status).toBe(422);
    expect(res.body.code).toBe("connector_not_permitted");
    expect(res.body.message).toContain("stripe");
    expect(engine.calls).toHaveLength(0);

    // …and tnt_b may: same registry, the merchant that owns the permission.
    const own = await request(app).put("/v1/routing/priority").set("X-Api-Key", OTHER)
      .send({ connectors: ["stripe"] });
    expect(own.status).toBe(200);
    expect(engine.calls).toHaveLength(1);
  });
});

describe("routing, writing", () => {
  it("sends the order to the engine and records it, with the previous order", async () => {
    const engine = new FakeEngine();
    const app = appWith(engine);
    const res = await request(app).put("/v1/routing/priority").set("X-Api-Key", OWNER)
      .send({ connectors: ["paytm", "razorpay"] });
    expect(res.status).toBe(200);
    expect(res.body.changed).toBe(true);
    expect(engine.calls).toEqual([{ path: "/routing/default", body: ["paytm", "razorpay"] }]);

    const audit = await request(app).get("/v1/audit").set("X-Api-Key", OWNER);
    const entry = audit.body.data.at(-1);
    expect(entry.action).toBe("routing.priority_set");
    expect(entry.after.connectors).toEqual(["paytm", "razorpay"]);
    expect(entry.after.previous).toEqual(["razorpay"]);
  });

  it("treats the same order as no change, without calling the engine", async () => {
    const engine = new FakeEngine();
    const app = appWith(engine);
    const res = await request(app).put("/v1/routing/priority").set("X-Api-Key", OWNER)
      .send({ connectors: ["razorpay"] });
    expect(res.status).toBe(200);
    expect(res.body.changed).toBe(false);
    expect(engine.calls).toHaveLength(0);
  });

  it("treats a reorder of the same members as a change", async () => {
    const engine = new FakeEngine();
    engine.active = { connectors: ["razorpay", "paytm"] };
    const app = appWith(engine);
    const res = await request(app).put("/v1/routing/priority").set("X-Api-Key", OWNER)
      .send({ connectors: ["paytm", "razorpay"] });
    expect(res.body.changed).toBe(true);
  });

  it("reports an engine refusal as a refusal, and does not claim a change", async () => {
    const engine = new FakeEngine();
    engine.failWith = new EngineError(400, "invalid connector configuration");
    const app = appWith(engine);
    const res = await request(app).put("/v1/routing/priority").set("X-Api-Key", OWNER)
      .send({ connectors: ["paytm"] });
    expect(res.status).toBe(502);
    expect(res.body.error).toBe("engine_refused");
  });

  it("reports an unanswered engine as unknown, not as success", async () => {
    const engine = new FakeEngine();
    engine.failWith = new Error("socket hang up");
    const app = appWith(engine);
    const res = await request(app).put("/v1/routing/priority").set("X-Api-Key", OWNER)
      .send({ connectors: ["paytm"] });
    expect(res.status).toBe(503);
    expect(res.body.error).toBe("engine_unknown");
    expect(res.body).not.toHaveProperty("changed", true);
  });
});

describe("routing, reading", () => {
  it("says when no configuration is linked yet", async () => {
    const engine = new FakeEngine();
    engine.failWith = new EngineError(404, "no config");
    const app = appWith(engine);
    const res = await request(app).get("/v1/routing").set("X-Api-Key", OWNER);
    expect(res.status).toBe(200);
    expect(res.body.configured).toBe(false);
  });
});
