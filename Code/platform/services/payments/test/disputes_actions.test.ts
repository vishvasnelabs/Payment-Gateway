import { describe, it, expect, beforeEach } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { seedKey } from "../src/auth.js";
import { EngineError } from "../src/engine_client.js";

/**
 * Dispute actions.
 *
 * Two things are worth pinning: accepting concedes money and must be refused to roles that
 * cannot refund, and evidence must reach the engine as a file id — a submission carrying a
 * URL where the bank expects a document is a shaped non-answer.
 */

const OWNER = "key_disp_owner";
const OPERATOR = "key_disp_operator";
const VIEWER = "key_disp_viewer";

seedKey(OWNER, "tnt_a", "owner", "dispute owner");
seedKey(OPERATOR, "tnt_a", "operator", "dispute operator");
seedKey(VIEWER, "tnt_a", "viewer", "dispute viewer");

class FakeEngine {
  calls: Array<{ path: string; body?: unknown }> = [];
  uploads = 0;
  failWith: Error | null = null;

  async listDisputes(q: Record<string, unknown>) { this.calls.push({ path: "/disputes/list", body: q }); return { data: [{ dispute_id: "dp_1", dispute_status: "needs_response" }] }; }
  async acceptDispute(id: string) { this.calls.push({ path: `/disputes/${id}/accept` }); if (this.failWith) throw this.failWith; return { dispute_status: "disputed" }; }
  async uploadFile(input: { filename: string }) {
    this.uploads += 1;
    this.calls.push({ path: "/files", body: input.filename });
    if (this.failWith) throw this.failWith;
    return { fileId: "file_" + this.uploads };
  }
  async submitDisputeEvidence(id: string, fields: Record<string, string>) {
    this.calls.push({ path: `/disputes/${id}/evidence`, body: fields });
    if (this.failWith) throw this.failWith;
    return { dispute_status: "under_review" };
  }
}

const appWith = (engine: FakeEngine | null) => createApp({ engine: engine as never });
const pdf = Buffer.from("%PDF-1.4 fake").toString("base64");

describe("disputes", () => {
  let engine: FakeEngine;
  beforeEach(() => { engine = new FakeEngine(); });

  it("refuses everything with no engine, and says so", async () => {
    const app = appWith(null);
    expect((await request(app).get("/v1/disputes").set("X-Api-Key", OWNER)).status).toBe(409);
    expect((await request(app).post("/v1/disputes/dp_1/accept").set("X-Api-Key", OWNER)).status).toBe(409);
    expect((await request(app).post("/v1/disputes/dp_1/evidence").set("X-Api-Key", OWNER).send({ items: [] })).status).toBe(409);
  });

  it("lists disputes for a reader", async () => {
    const app = appWith(engine);
    const res = await request(app).get("/v1/disputes?limit=5").set("X-Api-Key", VIEWER);
    expect(res.status).toBe(200);
    expect(engine.calls[0]!.body).toMatchObject({ limit: 5, offset: 0 });
  });

  it("lets an operator accept, because accepting is conceding funds", async () => {
    const app = appWith(engine);
    const res = await request(app).post("/v1/disputes/dp_1/accept").set("X-Api-Key", OPERATOR);
    expect(res.status).toBe(200);
    expect(res.body.accepted).toBe(true);
    expect(engine.calls.some((c) => c.path === "/disputes/dp_1/accept")).toBe(true);
  });

  it("refuses accept to a viewer", async () => {
    const app = appWith(engine);
    expect((await request(app).post("/v1/disputes/dp_1/accept").set("X-Api-Key", VIEWER)).status).toBe(403);
    expect(engine.calls).toHaveLength(0);
  });

  it("uploads each item and submits the resulting file ids", async () => {
    const app = appWith(engine);
    const res = await request(app).post("/v1/disputes/dp_1/evidence").set("X-Api-Key", OWNER).send({
      items: [
        { field: "receipt", filename: "receipt.pdf", contentType: "application/pdf", base64: pdf },
        { field: "service_documentation", filename: "logs.pdf", contentType: "application/pdf", base64: pdf },
      ],
    });
    expect(res.status).toBe(200);
    expect(res.body.submitted).toBe(true);
    expect(engine.uploads).toBe(2);
    const submit = engine.calls.find((c) => c.path === "/disputes/dp_1/evidence")!;
    expect(submit.body).toEqual({ receipt: "file_1", service_documentation: "file_2" });
  });

  it("refuses an unknown evidence field, a duplicate, and an empty file", async () => {
    const app = appWith(engine);
    const unknown = await request(app).post("/v1/disputes/dp_1/evidence").set("X-Api-Key", OWNER)
      .send({ items: [{ field: "my_own_idea", base64: pdf }] });
    expect(unknown.body.code).toBe("unknown_evidence_field");

    const dup = await request(app).post("/v1/disputes/dp_1/evidence").set("X-Api-Key", OWNER)
      .send({ items: [{ field: "receipt", base64: pdf }, { field: "receipt", base64: pdf }] });
    expect(dup.body.code).toBe("duplicate_evidence_field");

    const empty = await request(app).post("/v1/disputes/dp_1/evidence").set("X-Api-Key", OWNER)
      .send({ items: [{ field: "receipt", base64: "" }] });
    expect(empty.body.code).toBe("empty_evidence");

    expect(engine.uploads).toBe(0);
  });

  it("refuses a submission of more than five items, and more than 5 MB of evidence", async () => {
    const app = appWith(engine);
    const many = await request(app).post("/v1/disputes/dp_1/evidence").set("X-Api-Key", OWNER)
      .send({ items: Array.from({ length: 6 }, (_, i) => ({ field: ["receipt", "refund_policy", "product_description", "customer_communication", "shipping_documentation", "cancellation_policy"][i], base64: pdf })) });
    expect(many.status).toBe(422);
    expect(many.body.code).toBe("too_much_evidence");

    const big = Buffer.alloc(5 * 1024 * 1024 + 10, 1).toString("base64");
    const huge = await request(app).post("/v1/disputes/dp_1/evidence").set("X-Api-Key", OWNER)
      .send({ items: [{ field: "receipt", base64: big }] });
    expect(huge.status).toBe(413);
    expect(huge.body.code).toBe("evidence_too_large");
    expect(engine.uploads).toBe(0);
  });

  it("reports an engine refusal as a refusal, on both actions", async () => {
    engine.failWith = new EngineError(400, "dispute already closed");
    const app = appWith(engine);
    const accept = await request(app).post("/v1/disputes/dp_1/accept").set("X-Api-Key", OWNER);
    expect(accept.status).toBe(502);
    expect(accept.body.message).toContain("already closed");

    const evidence = await request(app).post("/v1/disputes/dp_1/evidence").set("X-Api-Key", OWNER)
      .send({ items: [{ field: "receipt", base64: pdf }] });
    expect(evidence.status).toBe(502);
  });

  it("records both actions with the actor who took them", async () => {
    const app = appWith(engine);
    await request(app).post("/v1/disputes/dp_1/accept").set("X-Api-Key", OWNER);
    await request(app).post("/v1/disputes/dp_1/evidence").set("X-Api-Key", OWNER)
      .send({ items: [{ field: "receipt", base64: pdf }] });

    const audit = await request(app).get("/v1/audit").set("X-Api-Key", OWNER);
    const actions = audit.body.data.map((e: { action: string }) => e.action);
    expect(actions).toEqual(expect.arrayContaining(["dispute.accepted", "dispute.evidence_submitted"]));
    const submitted = audit.body.data.filter((e: { action: string }) => e.action === "dispute.evidence_submitted").at(-1);
    expect(submitted.after.fields).toEqual(["receipt"]);
    expect(submitted.actor).toMatch(/^key_/);
  });
});
