import { randomUUID } from "node:crypto";
import { systemQuery } from "./db.js";
import { InvalidUtr, UTR_PATTERN, type UtrOutcome } from "./utr.js";

/**
 * The UTR submission log, as a store rather than a field.
 *
 * Two problems with keeping this in memory, both real:
 *   - a claim vanished on restart, so a customer's reference was evidence until the next deploy;
 *   - the store lived inside `createApp()`, so each app instance had its own history and a duplicate
 *     UTR looked brand new.
 *
 * What the log is *for* is the review: how many times has this payment been claimed paid, with which
 * references, by whom. So it is append-only, one row per (payment, UTR), and the cap is a count over
 * it rather than a counter that can drift.
 *
 * It is still structurally incapable of paying anyone: a `matched` row records that a provider read
 * agreed, and the status change happens in the verify path.
 */

/** After this many distinct claims, a payment stops accepting new UTRs and needs a human. */
export const MAX_UTR_SUBMISSIONS = 5;

export class UtrLimitReached extends Error {
  constructor(paymentId: string, max: number) {
    super(`${paymentId} already has ${max} UTR submissions; further claims need a human review`);
    this.name = "UtrLimitReached";
  }
}

export interface UtrSubmission {
  id: string;
  paymentId: string;
  utr: string;
  submittedBy: string;
  submittedAt: string;
  outcome: UtrOutcome;
  note: string;
}

export interface UtrSubmitResult extends UtrSubmission {
  /** Distinct claims on this payment, after this submission. */
  attempts: number;
  remaining: number;
  /** Other payments this same reference has been used on. A red flag, not a duplicate. */
  reusedOn: string[];
}

export interface UtrSubmissionStore {
  submit(input: {
    tenantId: string; paymentId: string; utr: string; submittedBy: string; now?: Date;
  }): Promise<UtrSubmitResult>;
  forPayment(tenantId: string, paymentId: string): Promise<UtrSubmission[]>;
}

const note = (reusedOn: string[]): string => reusedOn.length > 0
  ? `the same UTR is already attached to ${reusedOn.join(", ")}`
  : "recorded as evidence; resolution requires a provider read";

export class PgUtrSubmissionStore implements UtrSubmissionStore {
  constructor(private max = MAX_UTR_SUBMISSIONS) {}

  private validate(raw: string): string {
    const utr = raw.trim();
    if (!UTR_PATTERN.test(utr)) throw new InvalidUtr(raw);
    return utr;
  }

  async submit(input: {
    tenantId: string; paymentId: string; utr: string; submittedBy: string; now?: Date;
  }): Promise<UtrSubmitResult> {
    const utr = this.validate(input.utr);
    const at = input.now ?? new Date();

    const existing = await systemQuery<{ id: string; outcome: UtrOutcome; submitted_at: Date | string }>(
      `SELECT id, outcome, submitted_at FROM upi_utr_submission
        WHERE merchant_id = $1 AND payment_id = $2 AND utr = $3`,
      [input.tenantId, input.paymentId, utr],
    );
    const counts = await systemQuery<{ count: number }>(
      `SELECT count(*)::int AS count FROM upi_utr_submission WHERE merchant_id = $1 AND payment_id = $2`,
      [input.tenantId, input.paymentId],
    );
    const before = counts[0]?.count ?? 0;
    const reused = await systemQuery<{ payment_id: string }>(
      `SELECT DISTINCT payment_id FROM upi_utr_submission
        WHERE merchant_id = $1 AND utr = $2 AND payment_id <> $3 ORDER BY payment_id`,
      [input.tenantId, utr, input.paymentId],
    );
    const reusedOn = reused.map((r) => r.payment_id);

    // Re-sending the same reference is a repeat, not a new claim: it costs no attempt.
    if (existing[0]) {
      return {
        id: existing[0].id, paymentId: input.paymentId, utr,
        submittedBy: input.submittedBy,
        submittedAt: existing[0].submitted_at instanceof Date
          ? existing[0].submitted_at.toISOString() : String(existing[0].submitted_at),
        outcome: "duplicate",
        note: "already recorded for this payment; no new attempt was counted",
        attempts: before,
        remaining: Math.max(0, this.max - before),
        reusedOn,
      };
    }

    if (before >= this.max) throw new UtrLimitReached(input.paymentId, this.max);

    const id = "utr_" + randomUUID().replace(/-/g, "").slice(0, 16);
    const outcome: UtrOutcome = reusedOn.length > 0 ? "duplicate" : "recorded";
    await systemQuery(
      `INSERT INTO upi_utr_submission (id, merchant_id, payment_id, utr, submitted_by, submitted_at, outcome, note)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [id, input.tenantId, input.paymentId, utr, input.submittedBy, at.toISOString(), outcome, note(reusedOn)],
    );

    const attempts = before + 1;
    return {
      id, paymentId: input.paymentId, utr, submittedBy: input.submittedBy,
      submittedAt: at.toISOString(), outcome, note: note(reusedOn),
      attempts, remaining: Math.max(0, this.max - attempts), reusedOn,
    };
  }

  async forPayment(tenantId: string, paymentId: string): Promise<UtrSubmission[]> {
    const rows = await systemQuery<{
      id: string; payment_id: string; utr: string; submitted_by: string;
      submitted_at: Date | string; outcome: UtrOutcome; note: string | null;
    }>(
      `SELECT id, payment_id, utr, submitted_by, submitted_at, outcome, note
         FROM upi_utr_submission WHERE merchant_id = $1 AND payment_id = $2
        ORDER BY submitted_at DESC`,
      [tenantId, paymentId],
    );
    return rows.map((r) => ({
      id: r.id, paymentId: r.payment_id, utr: r.utr, submittedBy: r.submitted_by,
      submittedAt: r.submitted_at instanceof Date ? r.submitted_at.toISOString() : String(r.submitted_at),
      outcome: r.outcome, note: r.note ?? "",
    }));
  }
}

/**
 * In-memory twin, for tests and for a service running without a database. Same rules, same cap —
 * a demo that accepts a sixth UTR teaches the merchant something the platform will refuse.
 */
export class MemoryUtrSubmissionStore implements UtrSubmissionStore {
  private rows = new Map<string, UtrSubmission & { tenantId: string }>();

  constructor(private max = MAX_UTR_SUBMISSIONS) {}

  async submit(input: {
    tenantId: string; paymentId: string; utr: string; submittedBy: string; now?: Date;
  }): Promise<UtrSubmitResult> {
    const utr = input.utr.trim();
    if (!UTR_PATTERN.test(utr)) throw new InvalidUtr(input.utr);

    const mine = [...this.rows.values()].filter((r) => r.tenantId === input.tenantId && r.paymentId === input.paymentId);
    const reusedOn = [...new Set([...this.rows.values()]
      .filter((r) => r.tenantId === input.tenantId && r.utr === utr && r.paymentId !== input.paymentId)
      .map((r) => r.paymentId))];
    const same = mine.find((r) => r.utr === utr);

    if (same) {
      return { ...same, outcome: "duplicate", note: "already recorded for this payment; no new attempt was counted",
        attempts: mine.length, remaining: Math.max(0, this.max - mine.length), reusedOn };
    }
    if (mine.length >= this.max) throw new UtrLimitReached(input.paymentId, this.max);

    const row: UtrSubmission & { tenantId: string } = {
      id: "utr_" + Math.random().toString(36).slice(2, 12),
      tenantId: input.tenantId,
      paymentId: input.paymentId,
      utr,
      submittedBy: input.submittedBy,
      submittedAt: (input.now ?? new Date()).toISOString(),
      outcome: reusedOn.length > 0 ? "duplicate" : "recorded",
      note: note(reusedOn),
    };
    this.rows.set(row.id, row);
    const attempts = mine.length + 1;
    return { ...row, attempts, remaining: Math.max(0, this.max - attempts), reusedOn };
  }

  async forPayment(tenantId: string, paymentId: string): Promise<UtrSubmission[]> {
    return [...this.rows.values()]
      .filter((r) => r.tenantId === tenantId && r.paymentId === paymentId)
      .sort((a, b) => b.submittedAt.localeCompare(a.submittedAt))
      .map(({ tenantId: _t, ...r }) => r);
  }
}

/**
 * A review is what a verifier said about a claim.
 *
 * Separate from the claim itself for the same reason an audit row is separate from a payment: the
 * evidence and the judgement about it must not overwrite each other, and the same claim can be asked
 * about more than once.
 */
export interface UtrReview {
  id: string;
  claimId: string;
  verifier: string;
  verdict: "verified" | "not_found" | "ambiguous" | "not_configured" | "unreachable";
  detail: string;
  providerRef?: string | undefined;
  reviewedBy: string;
  reviewedAt: string;
}

export class PgUtrReviewStore {
  async record(input: {
    tenantId: string; claimId: string; verifier: string; verdict: UtrReview["verdict"];
    detail: string; providerRef?: string | undefined; reviewedBy: string; now?: Date;
  }): Promise<UtrReview> {
    const id = "utrr_" + randomUUID().replace(/-/g, "").slice(0, 16);
    const at = input.now ?? new Date();
    await systemQuery(
      `INSERT INTO upi_utr_review (id, merchant_id, claim_id, verifier, verdict, detail, provider_ref, reviewed_by, reviewed_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [id, input.tenantId, input.claimId, input.verifier, input.verdict, input.detail,
       input.providerRef ?? null, input.reviewedBy, at.toISOString()],
    );
    return { id, claimId: input.claimId, verifier: input.verifier, verdict: input.verdict,
      detail: input.detail, providerRef: input.providerRef, reviewedBy: input.reviewedBy,
      reviewedAt: at.toISOString() };
  }

  /** The newest review per claim, for the queue and the payment page. */
  async latest(tenantId: string, claimIds: string[]): Promise<Map<string, UtrReview>> {
    if (claimIds.length === 0) return new Map();
    const rows = await systemQuery<{
      id: string; claim_id: string; verifier: string; verdict: UtrReview["verdict"]; detail: string;
      provider_ref: string | null; reviewed_by: string; reviewed_at: Date | string;
    }>(
      `SELECT DISTINCT ON (claim_id) id, claim_id, verifier, verdict, detail, provider_ref, reviewed_by, reviewed_at
         FROM upi_utr_review
        WHERE merchant_id = $1 AND claim_id = ANY($2::text[])
        ORDER BY claim_id, reviewed_at DESC, id DESC`,
      [tenantId, claimIds],
    );
    const out = new Map<string, UtrReview>();
    for (const r of rows) {
      out.set(r.claim_id, {
        id: r.id, claimId: r.claim_id, verifier: r.verifier, verdict: r.verdict, detail: r.detail,
        providerRef: r.provider_ref ?? undefined, reviewedBy: r.reviewed_by,
        reviewedAt: r.reviewed_at instanceof Date ? r.reviewed_at.toISOString() : String(r.reviewed_at),
      });
    }
    return out;
  }
}
