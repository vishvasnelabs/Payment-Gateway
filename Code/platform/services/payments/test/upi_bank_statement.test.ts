import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { seedKey } from "../src/auth.js";
import { list, resetAudit } from "../src/audit.js";
import { MemoryRegistry, PermissionGate } from "../src/permissions.js";
import {
  BANK_STATEMENT_CREDIT_WINDOW_DAYS, HUMAN_CONFIRMATION_LABEL,
  parseBankStatementCsv, reconcileBankStatementRows,
  type DirectUpiPayment,
} from "../src/upi_bank_statement.js";
import { PgUpiShadowReader } from "../src/upi_routing_shadow.js";
import { testDatabaseUrl } from "../src/config.js";
import { poolFor, closePool, migrate, truncateAll, systemQuery } from "../src/db.js";

const OWNER = "key_bank_owner";
const VIEWER = "key_bank_viewer";
const TENANT = "tnt_bank_api";
seedKey(OWNER, TENANT, "owner", "bank owner");
seedKey(VIEWER, TENANT, "viewer", "bank viewer");

describe("bank statement CSV parsing", () => {
  it("parses credit rows, quoted narration commas and debit skipping", () => {
    const csv = [
      "utr,amount,currency,credited_on,narration,reference,type",
      '401234567890,"1,499.00",INR,2026-12-20,"UPI credit, order one",ORDER-1001,credit',
      ",500.00,inr,2026-12-21,Payment ORDER-1002,,credit",
      "401234567891,250.00,INR,2026-12-21,Debit line,,debit",
    ].join("\n");
    const parsed = parseBankStatementCsv(csv);
    expect(parsed.issues).toEqual([]);
    expect(parsed.ignoredDebitRows).toBe(1);
    expect(parsed.rows).toHaveLength(2);
    expect(parsed.rows[0]).toMatchObject({
      utr: "401234567890", amountMinor: 149900, currency: "INR", creditedOn: "2026-12-20",
      narration: "UPI credit, order one", reference: "ORDER-1001",
    });
    expect(parsed.rows[1]).toMatchObject({ utr: null, amountMinor: 50000, narration: "Payment ORDER-1002" });
  });

  it("rejects malformed rows, bad currency/date/amount/UTR and duplicate UTRs", () => {
    const bad = [
      "utr,amount,currency,credited_on,narration",
      "401234567890,100.00,USD,2026-12-20,x",
      "401234567890,1.234,INR,2026-12-20,x",
      "123,100.00,INR,2026-12-20,x",
      "401234567890,100.00,INR,2026-13-40,x",
      "401234567890,100.00,INR,2026-12-20,x",
      "401234567890,100.00,INR,2026-12-20,y",
    ].join("\n");
    const parsed = parseBankStatementCsv(bad);
    expect(parsed.issues.length).toBeGreaterThanOrEqual(5);
    expect(parsed.rows).toHaveLength(1); // one valid row remains, but any issue rejects the whole import
    expect(parsed.issues.some((i) => /currency must be INR/i.test(i.reason))).toBe(true);
    expect(parsed.issues.some((i) => /12 digits/i.test(i.reason))).toBe(true);
    expect(parsed.issues.some((i) => /duplicate UTR/i.test(i.reason))).toBe(true);
  });
});

describe("pure bank statement reconciliation rules", () => {
  const payments: DirectUpiPayment[] = [
    { id: "p1", amountMinor: 149900, status: "PENDING_VERIFICATION", reference: "ORDER-1001", utr: "401234567890", createdAt: "2026-12-20T10:00:00.000Z", vpaId: "v1" },
    { id: "p2", amountMinor: 50000, status: "PENDING_VERIFICATION", reference: "ORDER-1002", utr: null, createdAt: "2026-12-20T10:00:00.000Z", vpaId: "v1" },
    { id: "p3", amountMinor: 75000, status: "PENDING_VERIFICATION", reference: "ORDER-1003", utr: null, createdAt: "2026-12-20T10:00:00.000Z", vpaId: "v1" },
    { id: "p4", amountMinor: 30000, status: "FAILED", reference: "ORDER-1004", utr: "401234567891", createdAt: "2026-12-20T10:00:00.000Z", vpaId: "v1" },
    { id: "p5", amountMinor: 20000, status: "PENDING_VERIFICATION", reference: "SAME-REF", utr: null, createdAt: "2026-12-20T10:00:00.000Z", vpaId: "v1" },
    { id: "p6", amountMinor: 20000, status: "PENDING_VERIFICATION", reference: "SAME-REF", utr: null, createdAt: "2026-12-20T10:00:00.000Z", vpaId: "v1" },
  ];
  const row = (over: Partial<Parameters<typeof reconcileBankStatementRows>[0][number]>) => ({
    rowNumber: 1, utr: null, amountMinor: 50000, currency: "INR" as const, creditedOn: "2026-12-20",
    narration: "", reference: null, ...over,
  });

  it("verifies exact UTR+amount and unique reference+amount, never amount-only", () => {
    const result = reconcileBankStatementRows([
      row({ rowNumber: 1, utr: "401234567890", amountMinor: 149900, reference: "ORDER-1001" }),
      row({ rowNumber: 2, narration: "NEFT credit ORDER-1002", amountMinor: 50000 }),
      row({ rowNumber: 3, narration: "no reference", amountMinor: 75000 }),
      row({ rowNumber: 4, narration: "ORDER-1003", amountMinor: 70000 }),
      row({ rowNumber: 5, narration: "ORDER-1004", amountMinor: 30000 }),
      row({ rowNumber: 6, narration: "ORDER-1002 late", amountMinor: 50000, creditedOn: "2026-12-24" }),
    ], payments, new Set());
    expect(result.verified.map((v) => ({ paymentId: v.paymentId, rule: v.rule }))).toEqual([
      { paymentId: "p1", rule: "utr_and_amount" },
      { paymentId: "p2", rule: "reference_and_amount" },
    ]);
    expect(result.rows.map((r) => r.state)).toEqual([
      "matched", "matched", "unmatched", "amount_mismatch", "unmatched", "unmatched",
    ]);
    expect(result.summary).toMatchObject({ matched: 2, unmatched: 3, amountMismatch: 1 });
    expect(BANK_STATEMENT_CREDIT_WINDOW_DAYS).toBe(3);
  });

  it("marks duplicate/ambiguous matches instead of guessing", () => {
    const result = reconcileBankStatementRows([
      row({ rowNumber: 1, narration: "SAME-REF", amountMinor: 20000 }),
      row({ rowNumber: 2, narration: "ORDER-1002", amountMinor: 50000 }),
      row({ rowNumber: 3, utr: "401234567891", amountMinor: 30000 }),
    ], payments, new Set(["p2"]));
    expect(result.rows[0]?.state).toBe("ambiguous");
    expect(result.rows[1]?.state).toBe("already_matched");
    expect(result.rows[2]?.state).toBe("unmatched"); // failed payment is not a candidate
    expect(result.verified).toEqual([]);
  });
});

const url = testDatabaseUrl();
const describeDb = url ? describe : describe.skip;

describeDb("bank statement import/reconciliation API, audit and shadow outcome integration", () => {
  const tenant = TENANT;
  const app = createApp();

  beforeAll(async () => {
    poolFor(url!);
    await migrate();
  });
  afterAll(async () => { await closePool(); });
  beforeEach(async () => {
    resetAudit();
    await truncateAll();
    await systemQuery("INSERT INTO merchant (id, name) VALUES ($1, $2)", [tenant, "Bank API Merchant"]);
    await systemQuery(`INSERT INTO upi_vpa
      (id, merchant_id, vpa, label, holder_name, evidence_kind, evidence_ref, status, accepting)
      VALUES ('vpa_bank_1', $1, 'bank@okaxis', 'Bank store', 'Bank Merchant', 'bank_statement', 'ev-bank', 'active', true)`, [tenant]);
    await systemQuery(`INSERT INTO payment
      (id, merchant_id, status, amount, currency, method, provider, vpa_id, reference, utr, created_at)
      VALUES
      ('p1', $1, 'PENDING_VERIFICATION', 149900, 'INR', 'upi_collect', 'upi_vpa', 'vpa_bank_1', 'ORDER-1001', '401234567890', '2026-12-20T10:00:00Z'),
      ('p2', $1, 'PENDING_VERIFICATION', 50000, 'INR', 'upi_collect', 'upi_vpa', 'vpa_bank_1', 'ORDER-1002', NULL, '2026-12-20T10:00:00Z'),
      ('p3', $1, 'PENDING_VERIFICATION', 75000, 'INR', 'upi_collect', 'upi_vpa', 'vpa_bank_1', 'ORDER-1003', NULL, '2026-12-20T10:00:00Z'),
      ('p4', $1, 'PENDING_VERIFICATION', 60000, 'INR', 'upi_collect', 'upi_vpa', 'vpa_bank_1', 'ORDER-1004', NULL, '2026-12-20T10:00:00Z'),
      ('p5', $1, 'FAILED', 30000, 'INR', 'upi_collect', 'upi_vpa', 'vpa_bank_1', 'ORDER-1005', '401234567891', '2026-12-20T10:00:00Z')`,
      [tenant]);
  });

  const csv = [
    "utr,amount,currency,credited_on,narration,reference",
    "401234567890,1499.00,INR,2026-12-20,UPI credit,ORDER-1001",
    ",500.00,INR,2026-12-20,Payment for ORDER-1002,",
    ",700.00,INR,2026-12-20,Payment for ORDER-1003,",
    "401234567891,300.00,INR,2026-12-20,credit for failed payment,ORDER-1005",
    ",888.00,INR,2026-12-20,No matching payment,",
    ",600.00,INR,2026-12-20,Unmatched direct credit,",
  ].join("\n");

  it("imports, reconciles verified credits, audits, and rejects duplicate statement import", async () => {
    const res = await request(app).post("/v1/upi/bank-statements/import").set("X-Api-Key", OWNER)
      .send({ file_name: "hdfc-dec-2026.csv", source_label: "HDFC current account", csv });
    expect(res.status).toBe(201);
    expect(res.body.imported).toMatchObject({
      fileName: "hdfc-dec-2026.csv", rowsTotal: 6, matchedCount: 2, mismatchCount: 1,
      unmatchedCount: 3,
    });
    expect(res.body.imported.importedBy).toMatch(/^key_/);
    expect(res.body.summary).toMatchObject({ verifiedCredits: 2, humanConfirmations: 0 });
    expect(res.body.matches).toHaveLength(2);
    expect(res.body.matches.every((m: { verified: boolean; label: string }) => m.verified && /Verified bank-statement match/.test(m.label))).toBe(true);
    const states = Object.fromEntries(res.body.rows.map((r: { amountMinor: number; matchState: string }) => [r.amountMinor, r.matchState]));
    expect(states[149900]).toBe("matched");
    expect(states[50000]).toBe("matched");
    expect(states[70000]).toBe("amount_mismatch");
    expect(states[30000]).toBe("unmatched");
    expect(states[88800]).toBe("unmatched");
    expect(states[60000]).toBe("unmatched");

    const auditEvents = list(tenant).filter((e) => e.action === "upi.bank_statement_imported");
    expect(auditEvents).toHaveLength(1);
    expect(auditEvents[0]?.after).toMatchObject({ matched_count: 2, verified_credits: 2, rows_total: 6 });

    const listed = await request(app).get("/v1/upi/bank-statements").set("X-Api-Key", VIEWER);
    expect(listed.status).toBe(200);
    expect(listed.body.data).toHaveLength(1);
    const detail = await request(app).get(`/v1/upi/bank-statements/${res.body.imported.id}`).set("X-Api-Key", VIEWER);
    expect(detail.status).toBe(200);
    expect(detail.body.matches).toHaveLength(2);

    const duplicate = await request(app).post("/v1/upi/bank-statements/import").set("X-Api-Key", OWNER)
      .send({ file_name: "again.csv", csv });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.code).toBe("duplicate_statement_file");
    expect(duplicate.body.message).toMatch(/already imported/i);
  });

  it("records human confirmation as labelled unverified evidence without changing payment status or routing outcomes", async () => {
    const imported = await request(app).post("/v1/upi/bank-statements/import").set("X-Api-Key", OWNER)
      .send({ file_name: "hdfc-dec-2026.csv", csv });
    const importId = imported.body.imported.id as string;
    const row600 = imported.body.rows.find((r: { amountMinor: number }) => r.amountMinor === 60000);
    const row700 = imported.body.rows.find((r: { amountMinor: number }) => r.amountMinor === 70000);

    const denied = await request(app).post(`/v1/upi/bank-statements/rows/${row600.id}/human-confirm`)
      .set("X-Api-Key", VIEWER).send({ payment_id: "p4" });
    expect(denied.status).toBe(403);

    const mismatch = await request(app).post(`/v1/upi/bank-statements/rows/${row700.id}/human-confirm`)
      .set("X-Api-Key", OWNER).send({ payment_id: "p3" });
    expect(mismatch.status).toBe(422);
    expect(mismatch.body.code).toBe("amount_mismatch");

    const confirmed = await request(app).post(`/v1/upi/bank-statements/rows/${row600.id}/human-confirm`)
      .set("X-Api-Key", OWNER).send({ payment_id: "p4", note: "Checked against bank statement" });
    expect(confirmed.status).toBe(201);
    expect(confirmed.body).toMatchObject({
      human_confirmation: true, verified: false, applied_to_payment_status: false,
      label: HUMAN_CONFIRMATION_LABEL,
      match: { verified: false, matchRule: "human_confirmation", label: HUMAN_CONFIRMATION_LABEL },
      row: { matchState: "human_confirmed", matchedPaymentId: "p4" },
    });
    expect(confirmed.body.message ?? "").not.toMatch(/mark.*paid/i);
    const audit = list(tenant).filter((e) => e.action === "upi.bank_statement_human_confirmed");
    expect(audit).toHaveLength(1);
    expect(audit[0]?.after).toMatchObject({ verified: false, human_confirmation: true, applied_to_payment_status: false });

    // Payment status stayed pending; only the two verified bank credits count as direct successes.
    const p4 = await systemQuery<{ status: string }>("SELECT status FROM payment WHERE merchant_id=$1 AND id='p4'", [tenant]);
    expect(p4[0]?.status).toBe("PENDING_VERIFICATION");

    const gate = new PermissionGate((() => {
      const reg = new MemoryRegistry();
      reg.add({
        id: "pp_upi", merchantId: tenant, provider: "upi_vpa", method: "upi_collect", flow: "one_time",
        action: "create", status: "active", effectiveFrom: "2026-01-01", expiresOn: "2099-12-31",
        evidenceRef: "ev", evidenceKind: "bank_statement",
      } as never);
      return reg;
    })());
    const source = await new PgUpiShadowReader(gate).read(tenant, "live", new Date("2026-12-22T10:00:00.000Z"));
    expect(source.vpaOutcomes.vpa_bank_1).toEqual({ succeeded: 2, failed: 0, pending: 2 });
    expect(await (async () => {
      const detail = await request(app).get(`/v1/upi/bank-statements/${importId}`).set("X-Api-Key", VIEWER);
      return detail.body.matches.find((m: { rowId: string }) => m.rowId === row600.id) as { verified: boolean; label: string };
    })()).toMatchObject({ verified: false, label: HUMAN_CONFIRMATION_LABEL });
  });
});
