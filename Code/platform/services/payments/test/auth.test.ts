import { describe, it, expect, beforeEach } from "vitest";
import request from "supertest";
import { app, resetForTests, setClockForTests } from "../src/app.js";
import {
  can, MATRIX, ROLES, ACTIONS, createApiKey, listApiKeys, revokeApiKey, resolveKey,
  hashKey, totp, verifyTotp, generateSecret,
} from "../src/auth.js";

const OWNER = "key_tenant_a";
const ADMIN = "key_admin_a";
const OPERATOR = "key_operator_a";
const VIEWER = "key_viewer_a";

beforeEach(() => {
  resetForTests(); // also re-seeds the local API keys
  setClockForTests(() => new Date("2026-12-08T10:00:00Z"));
});

describe("role matrix — every role/action pair", () => {
  it("permits exactly the pairs in the matrix and denies the rest", () => {
    let allowed = 0;
    let denied = 0;
    for (const role of ROLES) {
      for (const action of ACTIONS) {
        const expected = MATRIX[role].includes(action);
        expect(can(role, action), `${role} ${action}`).toBe(expected);
        expected ? allowed++ : denied++;
      }
    }
    // owner 12 · admin 11 · operator 4 · viewer 1 · platform_admin 3
    expect(allowed).toBe(32);
    expect(denied).toBe(ROLES.length * ACTIONS.length - 32);
  });

  it("gives permission management to owner and admin only", () => {
    expect(can("owner", "permission:manage")).toBe(true);
    expect(can("admin", "permission:manage")).toBe(true);
    expect(can("operator", "permission:manage")).toBe(false);
    expect(can("viewer", "permission:manage")).toBe(false);
  });

  it("denies an unknown action rather than defaulting to allow", () => {
    expect(can("owner", "payment:delete_everything" as never)).toBe(false);
  });

  it("gives the owner strictly more than everyone else", () => {
    for (const role of ROLES.filter((r) => r !== "owner")) {
      expect(MATRIX.owner.length).toBeGreaterThan(MATRIX[role].length);
    }
  });

  it("keeps key management away from operator and viewer", () => {
    expect(can("operator", "key:manage")).toBe(false);
    expect(can("viewer", "key:manage")).toBe(false);
    expect(can("admin", "key:manage")).toBe(true);
  });
});

describe("role enforcement on real routes", () => {
  it("viewer can read but cannot create a payment", async () => {
    const read = await request(app).get("/v1/payments").set("X-Api-Key", VIEWER);
    expect(read.status).toBe(200);
    const write = await request(app).post("/v1/payments").set("X-Api-Key", VIEWER)
      .send({ amount: 100, currency: "INR", method: "card" });
    expect(write.status).toBe(403);
    expect(write.body.code).toBe("forbidden");
  });

  it("operator can create payments but cannot manage webhooks or read the audit log", async () => {
    const create = await request(app).post("/v1/payments").set("X-Api-Key", OPERATOR)
      .set("Idempotency-Key", "op-1").send({ amount: 100, currency: "INR", method: "card" });
    expect(create.status).toBe(201);
    const hooks = await request(app).get("/v1/webhooks/deliveries").set("X-Api-Key", OPERATOR);
    expect(hooks.status).toBe(403);
    const audit = await request(app).get("/v1/audit").set("X-Api-Key", OPERATOR);
    expect(audit.status).toBe(403);
  });

  it("an admin manages keys and members, but cannot mint an owner", async () => {
    expect((await request(app).get("/v1/api-keys").set("X-Api-Key", ADMIN)).status).toBe(200);
    const operator = await request(app).post("/v1/users").set("X-Api-Key", ADMIN)
      .send({ email: "a@b.com", name: "A", role: "operator" });
    expect(operator.status).toBe(201);
    // Escalation is the line an admin cannot cross.
    const owner = await request(app).post("/v1/users").set("X-Api-Key", ADMIN)
      .send({ email: "own@b.com", name: "O", role: "owner" });
    expect(owner.status).toBe(403);
    expect(owner.body.code).toBe("forbidden_role");
  });

  it("a viewer cannot even list deliveries", async () => {
    expect((await request(app).get("/v1/webhooks/deliveries").set("X-Api-Key", VIEWER)).status).toBe(403);
  });
});

describe("API keys", () => {
  it("shows the key once and stores only a hash and a prefix", async () => {
    const r = await request(app).post("/v1/api-keys").set("X-Api-Key", OWNER)
      .send({ label: "ci", role: "operator" });
    expect(r.status).toBe(201);
    expect(r.body.key).toMatch(/^nlbs_/);

    const list = await request(app).get("/v1/api-keys").set("X-Api-Key", OWNER);
    const row = list.body.data.find((k: { id: string }) => k.id === r.body.id)!;
    expect(row.key).toBeUndefined();
    expect(row.hash).toBeUndefined();
    expect(row.prefix).toHaveLength(12);
    expect(JSON.stringify(row)).not.toContain(r.body.key.slice(12));
  });

  it("a newly minted key works, and stops working when revoked", async () => {
    const r = await request(app).post("/v1/api-keys").set("X-Api-Key", OWNER)
      .send({ label: "ops", role: "operator" });
    const raw = r.body.key as string;

    expect((await request(app).get("/v1/payments").set("X-Api-Key", raw)).status).toBe(200);

    const del = await request(app).delete(`/v1/api-keys/${r.body.id}`).set("X-Api-Key", OWNER);
    expect(del.status).toBe(204);
    expect((await request(app).get("/v1/payments").set("X-Api-Key", raw)).status).toBe(401);
  });

  it("refuses to mint an owner key through the API", async () => {
    const r = await request(app).post("/v1/api-keys").set("X-Api-Key", OWNER)
      .send({ label: "sneaky", role: "owner" });
    expect(r.status).toBe(422);
    expect(r.body.code).toBe("invalid_role");
  });

  it("cannot revoke another tenant's key", async () => {
    const r = await request(app).post("/v1/api-keys").set("X-Api-Key", OWNER).send({ label: "x", role: "viewer" });
    const other = await request(app).delete(`/v1/api-keys/${r.body.id}`).set("X-Api-Key", "key_tenant_b");
    expect(other.status).toBe(404);
  });

  it("stores hashes, never the key itself", () => {
    const { record, key } = createApiKey("tnt_z", "unit", "viewer");
    expect(record.hash).toBe(hashKey(key));
    expect(record.hash).not.toContain(key);
    expect(resolveKey(key)?.tenantId).toBe("tnt_z");
    expect(revokeApiKey("tnt_z", record.id)).toBe(true);
    expect(resolveKey(key)).toBeNull();
    expect(listApiKeys("tnt_z")[0]!.status).toBe("revoked");
  });
});

describe("MFA", () => {
  it("enrols a user with a TOTP secret and an otpauth URL", async () => {
    const r = await request(app).post("/v1/users").set("X-Api-Key", OWNER)
      .send({ email: "ops@merchant.example", name: "Ops", role: "operator" });
    expect(r.status).toBe(201);
    expect(r.body.secret).toMatch(/^[A-Z2-7]+$/);
    expect(r.body.otpauth).toContain("otpauth://totp/");
  });

  it("accepts the current code and refuses the same code twice", async () => {
    const created = await request(app).post("/v1/users").set("X-Api-Key", OWNER)
      .send({ email: "mfa@merchant.example", name: "MFA", role: "admin" });
    const secret = created.body.secret as string;
    const code = totp(secret, Math.floor(new Date("2026-12-08T10:00:00Z").getTime() / 1000));

    const first = await request(app).post("/v1/auth/mfa/verify")
      .send({ email: "mfa@merchant.example", code, tenant: "tnt_a" });
    expect(first.status).toBe(200);
    expect(first.body.role).toBe("admin");

    const replay = await request(app).post("/v1/auth/mfa/verify")
      .send({ email: "mfa@merchant.example", code, tenant: "tnt_a" });
    expect(replay.status).toBe(401);
    expect(replay.body.code).toBe("unauthenticated");
  });

  it("refuses a wrong code, and a code from outside the window", async () => {
    const created = await request(app).post("/v1/users").set("X-Api-Key", OWNER)
      .send({ email: "win@merchant.example", name: "Win", role: "viewer" });
    const secret = created.body.secret as string;

    expect((await request(app).post("/v1/auth/mfa/verify")
      .send({ email: "win@merchant.example", code: "000000", tenant: "tnt_a" })).status).toBe(401);

    const oldCode = totp(secret, Math.floor(new Date("2026-12-08T10:00:00Z").getTime() / 1000) - 300);
    expect((await request(app).post("/v1/auth/mfa/verify")
      .send({ email: "win@merchant.example", code: oldCode, tenant: "tnt_a" })).status).toBe(401);
  });

  it("refuses an unknown user without revealing whether the tenant exists", async () => {
    const r = await request(app).post("/v1/auth/mfa/verify")
      .send({ email: "nobody@nowhere.example", code: "123456", tenant: "tnt_a" });
    expect(r.status).toBe(401);
    expect(r.body.message).toBe("unknown user");
  });

  it("generates secrets that are unique and base32", () => {
    const a = generateSecret();
    const b = generateSecret();
    expect(a).not.toBe(b);
    expect(a).toMatch(/^[A-Z2-7]{32}$/);
  });

  it("verifyTotp returns the matching step and refuses replay at the function level", () => {
    const s = generateSecret();
    const at = 1_800_000_000;
    const step = verifyTotp(s, totp(s, at), at);
    expect(step).toBe(Math.floor(at / 30));
    expect(verifyTotp(s, totp(s, at), at)).toBeNull();
  });
});
