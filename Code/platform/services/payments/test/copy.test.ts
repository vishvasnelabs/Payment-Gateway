import { describe, it, expect } from "vitest";
import { COPY, copyFor, allCodes, type Audience } from "../src/copy.js";
import { STATUS, RETRIABLE, type ErrorCode } from "../src/errors.js";

const codes = allCodes();

/** Syllables, near enough for a readability score. */
function syllables(word: string): number {
  const w = word.toLowerCase().replace(/[^a-z]/g, "");
  if (!w) return 0;
  if (w.length <= 3) return 1;
  const groups = w.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, "").match(/[aeiouy]{1,2}/g);
  return Math.max(1, groups?.length ?? 1);
}

/** Flesch reading ease — higher is easier. 60+ is plain English. */
function flesch(text: string): number {
  const sentences = Math.max(1, (text.match(/[.!?]+/g) ?? []).length);
  const words = text.trim().split(/\s+/).filter(Boolean);
  const syl = words.reduce((n, w) => n + syllables(w), 0);
  if (words.length === 0) return 100;
  return 206.835 - 1.015 * (words.length / sentences) - 84.6 * (syl / words.length);
}

const MAX_CHARS = 180;

describe("every code has both audiences, and says which one it is for", () => {
  it("covers every API code the service can emit", () => {
    for (const code of Object.keys(STATUS) as ErrorCode[]) expect(codes).toContain(code);
  });

  it("names an audience for every code", () => {
    for (const code of codes) {
      expect(["payer", "merchant"], code).toContain(COPY[code].audience);
    }
  });

  it("has a customer sentence and an operator action for every code", () => {
    for (const code of codes) {
      expect(copyFor(code).customer.length, code).toBeGreaterThan(20);
      expect(copyFor(code).operator.length, code).toBeGreaterThan(20);
    }
  });

  it("never repeats a customer sentence across two codes", () => {
    const seen = new Map<string, string>();
    for (const code of codes) {
      const prev = seen.get(COPY[code].customer);
      expect(prev, `${code} duplicates ${prev}`).toBeUndefined();
      seen.set(COPY[code].customer, code);
    }
  });
});

describe("payer copy — the person who may have lost money", () => {
  const payer = codes.filter((c) => COPY[c].audience === "payer");

  it("uses no API vocabulary", () => {
    const jargon = /\b(api|endpoint|payload|idempotency|tenant|engine|connector|parameter|json|request id|status code|4\d\d|5\d\d)\b/i;
    for (const code of payer) expect(COPY[code].customer, code).not.toMatch(jargon);
  });

  it("never blames the payer", () => {
    const blame = /\b(you entered|you made|you failed|you must|invalid|incorrect|too quickly|your fault)\b/i;
    for (const code of payer) expect(COPY[code].customer, code).not.toMatch(blame);
  });

  it("reads at plain-English level", () => {
    for (const code of payer) {
      const score = flesch(COPY[code].customer);
      expect(score, `${code} scored ${score.toFixed(1)}: ${COPY[code].customer}`).toBeGreaterThan(55);
    }
  });

  it("states what happened to the money whenever money may be in doubt", () => {
    // A truthful answer to "did I get charged?" may also be "we do not know yet"
    // or "do not pay twice". False certainty is what this rejects, not uncertainty.
    const money = /(was charged|were charged|are charged|has been charged|unchanged|not changed|not confirmed|do not pay again)/i;
    for (const code of payer) {
      if (COPY[code].moneyAtRisk) expect(COPY[code].customer, code).toMatch(money);
    }
  });

  it("does not promise a refund timing we cannot control", () => {
    const promise = /\b(refunded within|will be refunded|money back in|instantly refunded)\b/i;
    for (const code of payer) expect(COPY[code].customer, code).not.toMatch(promise);
  });
});

describe("merchant copy — someone who can actually fix it", () => {
  const merchant = codes.filter((c) => COPY[c].audience === "merchant");

  it("tells them which thing to look at, not just that something failed", () => {
    const specific = /(key|status|field|payment id|amount|currency|method|reference|tenant|role|seconds|digits)/i;
    for (const code of merchant) expect(COPY[code].customer, code).toMatch(specific);
  });

  it("does not talk to them like a shopper", () => {
    for (const code of merchant) {
      expect(COPY[code].customer, code).not.toMatch(/your card|your bank|checkout|cart/i);
    }
  });
});

describe("house style, applied to all 18", () => {
  it("stays short enough to read on a phone", () => {
    for (const code of codes) {
      expect(COPY[code].customer.length, `${code}: ${COPY[code].customer.length} chars`).toBeLessThanOrEqual(MAX_CHARS);
    }
  });

  it("is at most two sentences", () => {
    for (const code of codes) {
      const sentences = (COPY[code].customer.match(/[.!?]+/g) ?? []).length;
      expect(sentences, code).toBeGreaterThan(0);
      expect(sentences, code).toBeLessThanOrEqual(2);
    }
  });

  it("ends with a full stop and never shouts", () => {
    for (const code of codes) {
      expect(COPY[code].customer.endsWith("."), code).toBe(true);
      expect(COPY[code].customer, code).not.toContain("!");
      // Acronyms a reader already knows are fine; shouting is not.
      const allowed = new Set(["API", "UPI", "QR", "ID"]);
      const shouting = (COPY[code].customer.match(/\b[A-Z]{3,}\b/g) ?? []).filter((w) => !allowed.has(w));
      expect(shouting, code).toEqual([]);
    }
  });

  it("uses one word for the thing the payer is making", () => {
    for (const code of codes) {
      expect(COPY[code].customer, code).not.toMatch(/\btransaction\b/i);
    }
  });

  it("agrees with the retry policy the API enforces", () => {
    for (const code of Object.keys(RETRIABLE) as ErrorCode[]) {
      expect(copyFor(code).retriable, code).toBe(RETRIABLE[code]);
    }
  });

  it("a retriable code gives the reader the right next step for their audience", () => {
    for (const code of codes) {
      if (!COPY[code].retriable) continue;
      if (COPY[code].audience === "payer") {
        // A payer re-paying a payment that may have succeeded is a double charge.
        // Telling them to retry is only correct when we know nothing was taken.
        expect(COPY[code].customer, code).toMatch(/try again|trying again|wait|refresh|do not pay again|keep checking/i);
      } else {
        expect(COPY[code].customer, code).toMatch(/try again|wait|refresh/i);
      }
    }
  });

  it("every operator action says what to do", () => {
    const actionable = /check|inspect|read|verify|confirm|reconcil|investigate|review|re-create|refresh|look/i;
    for (const code of codes) expect(copyFor(code).operator, code).toMatch(actionable);
  });
});

describe("audience split is real, not cosmetic", () => {
  const byAudience = (a: Audience) => codes.filter((c) => COPY[c].audience === a);

  it("both audiences are actually in use", () => {
    expect(byAudience("payer").length).toBeGreaterThan(4);
    expect(byAudience("merchant").length).toBeGreaterThan(4);
  });

  it("every money-at-risk code is payer-facing", () => {
    // A merchant reading an API error is not wondering whether their card was charged.
    for (const code of codes) {
      if (COPY[code].moneyAtRisk) expect(COPY[code].audience, code).toBe("payer");
    }
  });
});
