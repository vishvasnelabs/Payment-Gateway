import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import request from "supertest";
import { testDatabaseUrl } from "../src/config.js";
import { poolFor, closePool, migrate, truncateAll, systemQuery } from "../src/db.js";
import { createApp } from "../src/app.js";
import { sessionRepo } from "../src/console_session.js";

/**
 * One person, several workspaces.
 *
 * The dangerous version of this feature trusts a merchant id in the request. These tests hold the line:
 * membership decides, the old token dies on switch, and a suspended merchant ends every session in it.
 */

const url = testDatabaseUrl();
const describeDb = url ? describe : describe.skip;

async function member(merchantId: string, email: string, role = "admin") {
  const id = `usr_${merchantId}_${role}`;
  await systemQuery(
    `INSERT INTO console_user (id, merchant_id, email, name, role, status, totp_secret)
     VALUES ($1,$2,$3,'',$4,'active','secret') ON CONFLICT (id) DO NOTHING`,
    [id, merchantId, email, role]);
  return id;
}

describeDb("console sessions", () => {
  beforeAll(async () => { poolFor(url!); await migrate(); });
  beforeEach(async () => {
    await truncateAll();
    await systemQuery(`INSERT INTO merchant (id, name) VALUES ('tnt_a','A'), ('tnt_b','B'), ('tnt_c','C')`);
  });
  afterAll(async () => { await closePool(); });

  const app = () => createApp();

  it("resolves a token to a person and a workspace", async () => {
    const userId = await member("tnt_a", "owner@example.com");
    const issued = await sessionRepo.issue(userId, "tnt_a", "admin");
    expect(issued.token.startsWith("cs_")).toBe(true);

    const res = await request(app()).get("/v1/whoami").set("X-Console-Session", issued.token);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ tenantId: "tnt_a", role: "admin" });
  });

  it("lists every workspace the person belongs to, and only those", async () => {
    const userId = await member("tnt_a", "owner@example.com");
    await member("tnt_b", "owner@example.com", "operator");
    await member("tnt_c", "someone.else@example.com");
    const issued = await sessionRepo.issue(userId, "tnt_a", "admin");

    const res = await request(app()).get("/v1/session/workspaces").set("X-Console-Session", issued.token);
    expect(res.status).toBe(200);
    expect((res.body.data as Array<{ merchantId: string }>).map((w) => w.merchantId)).toEqual(["tnt_a", "tnt_b"]);
    expect(res.body.current).toBe("tnt_a");
  });

  it("switches by re-issuing, and the old token stops working", async () => {
    const userId = await member("tnt_a", "owner@example.com");
    await member("tnt_b", "owner@example.com", "operator");
    const first = await sessionRepo.issue(userId, "tnt_a", "admin");

    const switched = await request(app()).post("/v1/session/switch").set("X-Console-Session", first.token)
      .send({ merchantId: "tnt_b" });
    expect(switched.status).toBe(200);
    expect(switched.body).toMatchObject({ tenantId: "tnt_b", role: "operator" });

    const old = await request(app()).get("/v1/whoami").set("X-Console-Session", first.token);
    expect(old.status).toBe(401);

    const next = await request(app()).get("/v1/whoami").set("X-Console-Session", switched.body.session.token);
    expect(next.body.tenantId).toBe("tnt_b");
  });

  it("refuses a workspace the person is not a member of", async () => {
    const userId = await member("tnt_a", "owner@example.com");
    const issued = await sessionRepo.issue(userId, "tnt_a", "admin");
    const res = await request(app()).post("/v1/session/switch").set("X-Console-Session", issued.token)
      .send({ merchantId: "tnt_c" });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe("not_a_member");
  });

  it("ends every session in a workspace that gets suspended", async () => {
    const userId = await member("tnt_a", "owner@example.com");
    const issued = await sessionRepo.issue(userId, "tnt_a", "admin");
    expect((await request(app()).get("/v1/whoami").set("X-Console-Session", issued.token)).status).toBe(200);

    await systemQuery(`UPDATE merchant SET status = 'suspended' WHERE id = 'tnt_a'`);
    const after = await request(app()).get("/v1/whoami").set("X-Console-Session", issued.token);
    expect(after.status).toBe(401);
    expect(after.body.code).toBe("session_expired");
  });

  it("refuses an expired or revoked token", async () => {
    const userId = await member("tnt_a", "owner@example.com");
    const issued = await sessionRepo.issue(userId, "tnt_a", "admin");
    await sessionRepo.revoke(issued.token);
    const res = await request(app()).get("/v1/whoami").set("X-Console-Session", issued.token);
    expect(res.status).toBe(401);
  });

  it("ends a session on request", async () => {
    const userId = await member("tnt_a", "owner@example.com");
    const issued = await sessionRepo.issue(userId, "tnt_a", "admin");
    const out = await request(app()).delete("/v1/session").set("X-Console-Session", issued.token);
    expect(out.status).toBe(200);
    const after = await request(app()).get("/v1/whoami").set("X-Console-Session", issued.token);
    expect(after.status).toBe(401);
  });

  it("lists only live sessions, marks the current one, and can end another", async () => {
    const userId = await member("tnt_a", "owner@example.com");
    const first = await sessionRepo.issue(userId, "tnt_a", "admin");
    const second = await sessionRepo.issue(userId, "tnt_a", "admin");

    const listed = await request(app()).get("/v1/sessions").set("X-Console-Session", second.token);
    expect(listed.status).toBe(200);
    const rows = listed.body.data as Array<{ id: string; current: boolean }>;
    expect(rows).toHaveLength(2);
    expect(rows.filter((r) => r.current)).toHaveLength(1);
    const other = rows.find((r) => !r.current)!;

    const ended = await request(app()).delete(`/v1/sessions/${other.id}`).set("X-Console-Session", second.token);
    expect(ended.status).toBe(200);
    const after = await request(app()).get("/v1/sessions").set("X-Console-Session", second.token);
    expect((after.body.data as unknown[]).length).toBe(1);
    // The ended session really stops working, rather than disappearing from a list.
    expect((await request(app()).get("/v1/whoami").set("X-Console-Session", first.token)).status).toBe(401);
  });

  it("cannot end a session belonging to someone else", async () => {
    const mine = await member("tnt_a", "owner@example.com");
    const theirs = await member("tnt_a", "other@example.com", "viewer");
    const theirSession = await sessionRepo.issue(theirs, "tnt_a", "viewer");
    const mySession = await sessionRepo.issue(mine, "tnt_a", "admin");
    const theirId = (await request(app()).get("/v1/sessions").set("X-Console-Session", theirSession.token))
      .body.data[0].id;

    const res = await request(app()).delete(`/v1/sessions/${theirId}`).set("X-Console-Session", mySession.token);
    expect(res.status).toBe(404);
    expect(res.body.code).toBe("not_found");
  });
});
