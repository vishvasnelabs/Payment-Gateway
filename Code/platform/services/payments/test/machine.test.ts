import { describe, it, expect } from "vitest";
import {
  STATUSES, ALLOWED, applyEvidence, commit, isLegal, isTerminal,
  type Status, type Stateful,
} from "../src/machine.js";

const ALL = STATUSES as readonly Status[];
const row = (status: Status, stateVersion = 1): Stateful => ({ status, stateVersion });

describe("exhaustive transition matrix — all 49 pairs", () => {
  it("allows exactly the transitions in ALLOWED, and refuses every other pair", () => {
    const allowed: string[] = [];
    const refused: string[] = [];
    for (const from of ALL) {
      for (const to of ALL) {
        const p = row(from, 1);
        // A later version, so the stale rule cannot mask a legal/illegal answer.
        try {
          const out = applyEvidence(p, { status: to, stateVersion: 2 });
          expect(["applied", "correction"]).toContain(out.kind);
          allowed.push(`${from}→${to}`);
          const permitted = from === to || ALLOWED[from].includes(to) || (from === "FAILED" && to === "SUCCEEDED");
          expect(permitted).toBe(true);
        } catch {
          refused.push(`${from}→${to}`);
          const permitted = from === to || ALLOWED[from].includes(to) || (from === "FAILED" && to === "SUCCEEDED");
          expect(permitted).toBe(false);
        }
      }
    }
    // 13 legal moves + 7 same-status version bumps + 1 late-success correction
    expect(allowed).toHaveLength(21);
    expect(refused).toHaveLength(28);
  });

  it("never allows a transition into CREATED", () => {
    for (const from of ALL) expect(isLegal(from, "CREATED")).toBe(false);
  });

  it("treats SUCCEEDED, FAILED and REVERSED as terminal, PENDING_VERIFICATION as not", () => {
    expect(isTerminal("SUCCEEDED")).toBe(true);
    expect(isTerminal("FAILED")).toBe(true);
    expect(isTerminal("REVERSED")).toBe(true);
    expect(isTerminal("PENDING_VERIFICATION")).toBe(false);
    expect(ALLOWED.PENDING_VERIFICATION).toEqual(["SUCCEEDED", "FAILED"]);
  });

  it("refuses SUCCEEDED → FAILED outright — a reversal is REVERSED", () => {
    expect(() => applyEvidence(row("SUCCEEDED"), { status: "FAILED", stateVersion: 9 }))
      .toThrow(/illegal transition SUCCEEDED → FAILED/);
  });

  it("refuses a return from REVERSED to anything", () => {
    for (const to of ALL.filter((s) => s !== "REVERSED")) {
      expect(() => applyEvidence(row("REVERSED", 5), { status: to, stateVersion: 6 })).toThrow();
    }
  });
});

describe("versioning", () => {
  it("ignores a stale event instead of applying it", () => {
    const p = row("PROCESSING", 7);
    const out = applyEvidence(p, { status: "SUCCEEDED", stateVersion: 6 });
    expect(out.kind).toBe("stale");
    expect(p.status).toBe("PROCESSING");
    expect(p.stateVersion).toBe(7);
  });

  it("treats an identical status at the same version as a duplicate, not an error", () => {
    const p = row("PROCESSING", 3);
    expect(applyEvidence(p, { status: "PROCESSING", stateVersion: 3 }).kind).toBe("duplicate");
  });

  it("applies a later version of the same status without moving the status", () => {
    const p = row("PROCESSING", 3);
    const out = applyEvidence(p, { status: "PROCESSING", stateVersion: 4 });
    expect(out.kind).toBe("applied");
    commit(p, { status: "PROCESSING", stateVersion: 4 });
    expect(p.stateVersion).toBe(4);
  });
});

describe("late success after failure", () => {
  it("is applied as a correction and flagged as an incident, never silently", () => {
    const p = row("FAILED", 2);
    const out = commit(p, { status: "SUCCEEDED", stateVersion: 3 });
    expect(out).toEqual({ kind: "correction", from: "FAILED", to: "SUCCEEDED", incident: true });
    expect(p.status).toBe("SUCCEEDED");
    expect(p.stateVersion).toBe(3);
  });

  it("is refused when the evidence is not newer", () => {
    const p = row("FAILED", 5);
    expect(applyEvidence(p, { status: "SUCCEEDED", stateVersion: 4 }).kind).toBe("stale");
    expect(p.status).toBe("FAILED");
  });
});

describe("unknown outcome is not failure", () => {
  it("has a status for it, and that status is not terminal", () => {
    expect(ALL).toContain("PENDING_VERIFICATION");
    expect(isTerminal("PENDING_VERIFICATION")).toBe(false);
    expect(isLegal("PROCESSING", "PENDING_VERIFICATION")).toBe(true);
  });

  it("can still resolve to success or failure, unlike FAILED itself", () => {
    expect(ALLOWED.PENDING_VERIFICATION).toEqual(["SUCCEEDED", "FAILED"]);
    expect(ALLOWED.FAILED).toEqual([]);
  });
});
