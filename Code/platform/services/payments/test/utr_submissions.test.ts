import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { testDatabaseUrl } from "../src/config.js";
import { poolFor, closePool, migrate, truncateAll, systemQuery } from "../src/db.js";
import { PgUtrSubmissionStore, MemoryUtrSubmissionStore, UtrLimitReached, MAX_UTR_SUBMISSIONS } from "../src/utr_store.js";
import { InvalidUtr } from "../src/utr.js";

/**
 * The UTR submission log.
 *
 * The rules that matter: a claim survives a restart; re-sending the same reference costs no attempt
 * (it is a repeat, not a new claim); a sixth distinct claim is refused rather than absorbed; the same
 * UTR on another payment is surfaced as a red flag; and no code path here can settle a payment.
 */

const url = testDatabaseUrl();
const describeDb = url ? describe : describe.skip;

describe("the submission rules, in memory", () => {
  it("counts distinct claims and refuses the one past the cap", async () => {
    const store = new MemoryUtrSubmissionStore(3);
    for (let i = 1; i <= 3; i += 1) {
      const r = await store.submit({ tenantId: "tnt_a", paymentId: "pay_1", utr: String(100000000000 + i), submittedBy: "api" });
      expect(r.attempts).toBe(i);
      expect(r.remaining).toBe(3 - i);
    }
    await expect(store.submit({ tenantId: "tnt_a", paymentId: "pay_1", utr: "100000000099", submittedBy: "api" }))
      .rejects.toBeInstanceOf(UtrLimitReached);
  });

  it("re-sending the same reference is a repeat, not an attempt", async () => {
    const store = new MemoryUtrSubmissionStore();
    const first = await store.submit({ tenantId: "tnt_a", paymentId: "pay_1", utr: "123456789012", submittedBy: "api" });
    const again = await store.submit({ tenantId: "tnt_a", paymentId: "pay_1", utr: "123456789012", submittedBy: "api" });
    expect(first.attempts).toBe(1);
    expect(again.attempts).toBe(1);
    expect(again.outcome).toBe("duplicate");
    expect(again.note).toMatch(/no new attempt/i);
  });

  it("flags a reference already used on another payment", async () => {
    const store = new MemoryUtrSubmissionStore();
    await store.submit({ tenantId: "tnt_a", paymentId: "pay_1", utr: "123456789012", submittedBy: "api" });
    const second = await store.submit({ tenantId: "tnt_a", paymentId: "pay_2", utr: "123456789012", submittedBy: "api" });
    expect(second.outcome).toBe("duplicate");
    expect(second.reusedOn).toEqual(["pay_1"]);
  });

  it("refuses anything that is not twelve digits", async () => {
    const store = new MemoryUtrSubmissionStore();
    await expect(store.submit({ tenantId: "tnt_a", paymentId: "pay_1", utr: "12345", submittedBy: "api" }))
      .rejects.toBeInstanceOf(InvalidUtr);
  });

  it("keeps merchants apart", async () => {
    const store = new MemoryUtrSubmissionStore();
    await store.submit({ tenantId: "tnt_a", paymentId: "pay_1", utr: "123456789012", submittedBy: "api" });
    expect(await store.forPayment("tnt_b", "pay_1")).toEqual([]);
  });
});

describeDb("the same rules, in a table", () => {
  beforeAll(async () => {
    poolFor(url!);
    await migrate();
  });
  beforeEach(async () => {
    await truncateAll();
    await systemQuery("INSERT INTO merchant (id, name) VALUES ('tnt_a','A'), ('tnt_b','B')");
  });
  afterAll(async () => { await closePool(); });

  const store = new PgUtrSubmissionStore(3);

  it("survives a restart — a second store over the same rows sees the claims", async () => {
    await store.submit({ tenantId: "tnt_a", paymentId: "pay_1", utr: "123456789012", submittedBy: "api" });
    const fresh = new PgUtrSubmissionStore(3);
    const rows = await fresh.forPayment("tnt_a", "pay_1");
    expect(rows).toHaveLength(1);
    expect(rows[0]!.utr).toBe("123456789012");
    expect(rows[0]!.submittedBy).toBe("api");
  });

  it("refuses the claim past the cap, at the database", async () => {
    for (let i = 1; i <= 3; i += 1) {
      await store.submit({ tenantId: "tnt_a", paymentId: "pay_1", utr: String(200000000000 + i), submittedBy: "api" });
    }
    await expect(store.submit({ tenantId: "tnt_a", paymentId: "pay_1", utr: "200000000099", submittedBy: "api" }))
      .rejects.toBeInstanceOf(UtrLimitReached);
    expect(await store.forPayment("tnt_a", "pay_1")).toHaveLength(3);
  });

  it("does not double-count a repeated reference, enforced by the unique constraint", async () => {
    const a = await store.submit({ tenantId: "tnt_a", paymentId: "pay_1", utr: "123456789012", submittedBy: "api" });
    const b = await store.submit({ tenantId: "tnt_a", paymentId: "pay_1", utr: "123456789012", submittedBy: "someone" });
    expect(a.attempts).toBe(1);
    expect(b.attempts).toBe(1);
    expect(b.outcome).toBe("duplicate");
    expect(await store.forPayment("tnt_a", "pay_1")).toHaveLength(1);
  });

  it("surfaces the same reference on two payments", async () => {
    await store.submit({ tenantId: "tnt_a", paymentId: "pay_1", utr: "123456789012", submittedBy: "api" });
    const second = await store.submit({ tenantId: "tnt_a", paymentId: "pay_2", utr: "123456789012", submittedBy: "api" });
    expect(second.outcome).toBe("duplicate");
    expect(second.reusedOn).toEqual(["pay_1"]);
  });

  it("cannot see another merchant's claims", async () => {
    await store.submit({ tenantId: "tnt_a", paymentId: "pay_1", utr: "123456789012", submittedBy: "api" });
    expect(await store.forPayment("tnt_b", "pay_1")).toEqual([]);
    const other = await store.submit({ tenantId: "tnt_b", paymentId: "pay_1", utr: "123456789012", submittedBy: "api" });
    expect(other.reusedOn).toEqual([]);
    expect(other.outcome).toBe("recorded");
  });
});
