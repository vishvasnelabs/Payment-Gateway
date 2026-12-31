import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import request from "supertest";
import { testDatabaseUrl } from "../src/config.js";
import { poolFor, closePool, migrate, truncateAll } from "../src/db.js";
import { merchantRepo, paymentRepo } from "../src/repo.js";
import { PgPaymentStore } from "../src/store.js";
import { createApp } from "../src/app.js";
import { seedKey } from "../src/auth.js";

/**
 * Reconciliation runs.
 *
 * A settlement file may describe what a provider paid, but it may not decide what a payment
 * was: matching is automated, and the only path from a match to a status change is a person
 * approving a proposal. These tests hold that line in both directions — the proposal exists,
 * and nothing happens until someone signs it.
 */

const url = testDatabaseUrl();
const describeDb = url ? describe : describe.skip;

const OWNER = "key_recon_owner";
const VIEWER = "key_recon_viewer";
const OTHER = "key_recon_other";

seedKey(OWNER, "tnt_a", "owner", "recon owner");
seedKey(VIEWER, "tnt_a", "viewer", "recon viewer");
seedKey(OTHER, "tnt_b", "owner", "recon other");

const app = createApp({ store: new PgPaymentStore() });

// The settlement file below is dated, and the weak "same amount, nearby date" rule compares it with
// the payment's creation date. Creating payments "now" made these tests age: on 2026-12-14 the file
// was four days stale and the nearby-date case stopped matching. The dates are part of the fixture,
// so the payments are dated where the fixture says they are.
const SETTLED_ON = "2026-12-10";

async function payment(id: string, over: Record<string, unknown> = {}) {
  await paymentRepo.insert({
    tenantId: "tnt_a", id, status: "PENDING_VERIFICATION", amount: 100000, currency: "INR",
    method: "upi_collect", reference: `ref-${id}`, createdAt: `${SETTLED_ON}T09:00:00.000Z`,
    stateVersion: 1, utr: `UTR${id}`, ...over,
  } as never);
}

const CSV = (rows: string[]) => ["provider_ref,utr,amount,currency,settled_on,status", ...rows].join("\n");

describeDb("reconciliation runs", () => {
  beforeAll(async () => { poolFor(url!); await migrate(); });
  afterAll(async () => { await closePool(); });
  beforeEach(async () => {
    await truncateAll();
    await merchantRepo.upsert("tnt_a", "Tenant A");
    await merchantRepo.upsert("tnt_b", "Tenant B");
  });

  it("classifies every line and proposes only where a decision is owed", async () => {
    await payment("pay_u1");                                        // pending, will match
    await payment("pay_u2", { status: "SUCCEEDED", utr: "UTRU2", amount: 50000 }); // already decided
    await payment("pay_u3", { status: "CREATED", utr: "" });
    await payment("pay_u4", { utr: "UTRpay_u4", amount: 100000 });   // will be a mismatch

    const res = await request(app).post("/v1/reconciliation/runs").set("X-Api-Key", OWNER).send({
      source_name: "Example PSP",
      file_name: "settlement-2026-12-10.csv",
      csv: CSV([
        "PR-1,UTRpay_u1,1000.00,INR,2026-12-10,settled",  // matches pay_u1 by UTR
        "PR-2,UTRpay_u2,500.00,INR,2026-12-10,settled",   // matches pay_u2 (already succeeded)
        "PR-3,UTRX,999.00,INR,2026-12-10,settled",     // no such payment
        "PR-4,UTRpay_u4,900.00,INR,2026-12-10,settled",   // same UTR, different amount
      ]),
    });

    expect(res.status).toBe(201);
    expect(res.body.run.matched).toBe(2);
    expect(res.body.run.mismatched).toBe(1);
    expect(res.body.run.unmatched).toBeGreaterThanOrEqual(1);
    expect(res.body.proposals).toHaveLength(1);
    expect(res.body.proposals[0].paymentId).toBe("pay_u1");
    expect(res.body.proposals[0].proposedStatus).toBe("SUCCEEDED");
  });

  it("never proposes from a guess: an amount-only match stays a match, not a decision", async () => {
    // Same amount, nearby date, no UTR and no reference — reconcile() reports this as a weak
    // match, and a weak match is a guess. It must not become a proposal.
    await payment("pay_weak", { utr: "", reference: "ref-that-appears-nowhere" });
    const res = await request(app).post("/v1/reconciliation/runs").set("X-Api-Key", OWNER).send({
      source_name: "Example PSP",
      csv: CSV(["PR-W,UTRUNKNOWN,1000.00,INR,2026-12-10,settled"]),
    });
    expect(res.status).toBe(201);
    expect(res.body.run.matched).toBe(1);
    expect(res.body.rows[0].note).toMatch(/amount and date/i);
    expect(res.body.proposals).toHaveLength(0);
    expect((await paymentRepo.findById("tnt_a", "pay_weak"))!.status).toBe("PENDING_VERIFICATION");
  });

  it("changes nothing until the proposal is approved", async () => {
    await payment("pay_wait");
    const run = await request(app).post("/v1/reconciliation/runs").set("X-Api-Key", OWNER)
      .send({ source_name: "Example PSP", csv: CSV(["PR-9,UTRU9,1000.00,INR,2026-12-10,settled"]).replace("UTRU9", "UTRpay_wait") });
    expect(run.status).toBe(201);

    const before = await paymentRepo.findById("tnt_a", "pay_wait");
    expect(before!.status).toBe("PENDING_VERIFICATION");

    const pending = await request(app).get("/v1/reconciliation/proposals").set("X-Api-Key", OWNER);
    expect(pending.body.data).toHaveLength(1);
  });

  it("approving applies the change with a name on it, and records why", async () => {
    await payment("pay_ok");
    const run = await request(app).post("/v1/reconciliation/runs").set("X-Api-Key", OWNER)
      .send({ source_name: "Example PSP", csv: CSV(["PR-7,UTRpay_ok,1000.00,INR,2026-12-10,settled"]) });
    const proposalId = run.body.proposals[0].id;

    const ok = await request(app).post(`/v1/reconciliation/proposals/${proposalId}/approve`).set("X-Api-Key", OWNER);
    expect(ok.status).toBe(200);
    expect(ok.body.applied).toBe(true);

    const after = await paymentRepo.findById("tnt_a", "pay_ok");
    expect(after!.status).toBe("SUCCEEDED");
    expect(after!.stateVersion).toBe(2);

    const audit = await request(app).get("/v1/audit").set("X-Api-Key", OWNER);
    const entry = audit.body.data.find((e: { action: string }) => e.action === "reconciliation.approved");
    expect(entry).toBeTruthy();
    expect(entry.after.applied).toBe(true);
    expect(entry.actor).toMatch(/^key_/);
  });

  it("cannot approve the same proposal twice", async () => {
    await payment("pay_twice");
    const run = await request(app).post("/v1/reconciliation/runs").set("X-Api-Key", OWNER)
      .send({ source_name: "Example PSP", csv: CSV(["PR-1,UTRpay_twice,1000.00,INR,2026-12-10,settled"]) });
    const id = run.body.proposals[0].id;
    expect((await request(app).post(`/v1/reconciliation/proposals/${id}/approve`).set("X-Api-Key", OWNER)).status).toBe(200);
    const again = await request(app).post(`/v1/reconciliation/proposals/${id}/approve`).set("X-Api-Key", OWNER);
    expect(again.status).toBe(409);
    expect(again.body.code).toBe("already_decided");
  });

  it("refuses a proposal made against a status that has since moved", async () => {
    await payment("pay_stale");
    const run = await request(app).post("/v1/reconciliation/runs").set("X-Api-Key", OWNER)
      .send({ source_name: "Example PSP", csv: CSV(["PR-1,UTRpay_stale,1000.00,INR,2026-12-10,settled"]) });
    const id = run.body.proposals[0].id;

    // Someone verified it in the meantime.
    await paymentRepo.updateState("tnt_a", { ...(await paymentRepo.findById("tnt_a", "pay_stale"))!, status: "FAILED", stateVersion: 2 } as never);

    const res = await request(app).post(`/v1/reconciliation/proposals/${id}/approve`).set("X-Api-Key", OWNER);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("stale_proposal");
  });

  it("rejecting leaves the payment exactly as it was", async () => {
    await payment("pay_no");
    const run = await request(app).post("/v1/reconciliation/runs").set("X-Api-Key", OWNER)
      .send({ source_name: "Example PSP", csv: CSV(["PR-1,UTRpay_no,1000.00,INR,2026-12-10,settled"]) });
    const id = run.body.proposals[0].id;

    const res = await request(app).post(`/v1/reconciliation/proposals/${id}/reject`).set("X-Api-Key", OWNER);
    expect(res.status).toBe(200);
    expect(res.body.applied).toBe(false);
    expect((await paymentRepo.findById("tnt_a", "pay_no"))!.status).toBe("PENDING_VERIFICATION");
  });

  it("keeps runs and proposals inside their merchant", async () => {
    await payment("pay_iso");
    const run = await request(app).post("/v1/reconciliation/runs").set("X-Api-Key", OWNER)
      .send({ source_name: "Example PSP", csv: CSV(["PR-1,UTRpay_iso,1000.00,INR,2026-12-10,settled"]) });

    expect((await request(app).get("/v1/reconciliation/runs").set("X-Api-Key", OTHER)).body.data).toEqual([]);
    expect((await request(app).get(`/v1/reconciliation/runs/${run.body.run.id}`).set("X-Api-Key", OTHER)).status).toBe(404);

    const steal = await request(app).post(`/v1/reconciliation/proposals/${run.body.proposals[0].id}/approve`).set("X-Api-Key", OTHER);
    expect(steal.status).toBe(404);
  });

  it("records verified fees only from certain matched settlement rows", async () => {
    await payment("pay_fee", { provider: "upi_vpa" });
    await payment("pay_fee_weak", { utr: "", reference: "no-match-here" });
    const feeCsv = [
      "provider_ref,utr,amount,currency,settled_on,status,fee,gst",
      "PR-FEE,UTRpay_fee,1000.00,INR,2026-12-10,settled,20.00,3.60",
      "PR-WEAK,UTRUNKNOWN,1000.00,INR,2026-12-10,settled,99.00,0.00",
      "PR-NONE,UTRNOPE,500.00,INR,2026-12-10,settled,5.00,0.90",
    ].join("\n");
    const run = await request(app).post("/v1/reconciliation/runs").set("X-Api-Key", OWNER)
      .send({ source_name: "Example PSP", csv: feeCsv });
    expect(run.status).toBe(201);
    expect(run.body.run.feesRecorded).toBe(1);
    const feeRow = run.body.rows.find((r: { paymentId: string | null }) => r.paymentId === "pay_fee");
    expect(feeRow).toMatchObject({ verdict: "matched", feeMinor: 2000, gstMinor: 360 });

    const verified = await request(app).get("/v1/fees/verified").set("X-Api-Key", OWNER);
    expect(verified.status).toBe(200);
    expect(verified.body.count).toBe(1);
    expect(verified.body.data[0]).toMatchObject({
      paymentId: "pay_fee", provider: "upi_vpa", feeMinor: 2000, gstMinor: 360, totalFeeMinor: 2360,
    });
    // Weak and unmatched rows may be reported but never become fee evidence.
    expect(verified.body.data.some((f: { paymentId: string }) => f.paymentId === "pay_fee_weak")).toBe(false);
    // Payment status was not changed by importing fee evidence.
    expect((await paymentRepo.findById("tnt_a", "pay_fee"))!.status).toBe("PENDING_VERIFICATION");
  });

  it("refuses ingest from a viewer and an empty file", async () => {
    const viewer = await request(app).post("/v1/reconciliation/runs").set("X-Api-Key", VIEWER).send({ csv: CSV(["PR-1,X,1.00,INR,2026-12-10,settled"]) });
    expect(viewer.status).toBe(403);

    const empty = await request(app).post("/v1/reconciliation/runs").set("X-Api-Key", OWNER).send({ csv: "provider_ref,utr,amount\n" });
    expect(empty.status).toBe(422);
    expect(empty.body.code).toBe("empty_file");
  });
});
