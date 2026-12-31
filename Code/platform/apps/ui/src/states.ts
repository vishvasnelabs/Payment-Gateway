/**
 * P8 8.1 — the five-state contract.
 *
 * The M8 sign-off check is "every screen has five states". A screen that only
 * implements the happy path is not 80% done, it is unfinished in the four
 * situations a merchant actually meets: no data yet, waiting, broken, and
 * partly loaded.
 *
 * This file is the contract the screens are tested against, so "five states" is a
 * build error rather than a review opinion.
 */

export const STATES = ["empty", "loading", "error", "partial", "full"] as const;
export type ScreenState = (typeof STATES)[number];

export interface StateSpec {
  /** What has to be true for this state to be shown. */
  when: string;
  /** What the reader must be able to see. */
  mustShow: string[];
  /** What must never appear in this state — the claims that would be lies. */
  mustNotShow: string[];
  /** How a screen proves it handles it. */
  testHint: string;
}

export const STATE_SPEC: Record<ScreenState, StateSpec> = {
  empty: {
    when: "The request succeeded and there is genuinely nothing to show.",
    mustShow: [
      "A sentence saying there is nothing yet, in this merchant's terms",
      "The one action that would create something, if one exists",
    ],
    mustNotShow: ["A zero total presented as a result", "A blank panel with no explanation", "A spinner that never ends"],
    testHint: "Render with zero rows and assert the empty sentence and the action are present.",
  },
  loading: {
    when: "A request is in flight and nothing has been returned yet.",
    mustShow: [
      "A skeleton with the same geometry as the final content, so the page does not jump",
      "A description for screen readers that something is loading",
    ],
    mustNotShow: ["Zeroes standing in for unknown numbers", "A total, count or status that has not arrived"],
    testHint: "Render with a pending promise and assert no numeric text and an aria-busy region.",
  },
  error: {
    when: "The request failed, or returned something we cannot interpret.",
    mustShow: [
      "Plain language: what happened and whether money is affected",
      "A retry that re-runs the same request",
      "The trace id, so support can find it",
    ],
    mustNotShow: ["A stack trace", "An empty table that looks like 'no payments'", "A success-coloured anything"],
    testHint: "Reject the request and assert the message, retry control and trace id are present.",
  },
  partial: {
    when: "Some data loaded and some did not — one card failed, a second page is still coming, a joined field is missing.",
    mustShow: [
      "The data that did load",
      "A per-section marker of what is missing or stale",
    ],
    mustNotShow: [
      "Totals that silently exclude the missing rows",
      "A chart drawn as if the series were complete",
    ],
    testHint: "Resolve one section and reject another; assert the loaded section renders and the failed one is marked.",
  },
  full: {
    when: "Everything asked for has loaded.",
    mustShow: ["The data", "The moment it was fetched"],
    mustNotShow: ["Stale numbers without a timestamp"],
    testHint: "Resolve everything and assert the rows plus the fetched-at time.",
  },
};

export interface ScreenSpec {
  id: string;
  /** Where it lives: merchant dashboard or checkout. */
  surface: "merchant" | "checkout";
  /** The five states this screen owes. Absent states are a build failure. */
  states: ScreenState[];
  /** What the screen is for, in one line. */
  purpose: string;
}

/**
 * Screens P8 owes. Declared here rather than discovered in a ticket, so the
 * milestone check can be computed instead of argued.
 */
export const SCREENS: ScreenSpec[] = [
  { id: "merchant.overview", surface: "merchant", states: [...STATES], purpose: "Today's volume, success rate and what needs attention, each drilling to a filtered list" },
  { id: "merchant.payments.list", surface: "merchant", states: [...STATES], purpose: "Every payment, filterable, sortable, paged" },
  { id: "merchant.payments.detail", surface: "merchant", states: [...STATES], purpose: "One payment: timeline, attempts, refunds, actions" },
  { id: "merchant.refunds", surface: "merchant", states: [...STATES], purpose: "Refund a payment and follow it to a terminal state" },
  { id: "merchant.providers", surface: "merchant", states: [...STATES], purpose: "Which providers are enabled, and their permission evidence" },
  { id: "merchant.keys", surface: "merchant", states: [...STATES], purpose: "API keys: create, rotate, revoke" },
  { id: "merchant.webhooks", surface: "merchant", states: [...STATES], purpose: "Endpoint, deliveries, failures, replay" },
  { id: "merchant.team", surface: "merchant", states: [...STATES], purpose: "People, roles and invitations" },
  { id: "checkout.payment", surface: "checkout", states: [...STATES], purpose: "The payer's journey through the seven payment states" },
];

export class IncompleteScreen extends Error {
  constructor(id: string, missing: ScreenState[]) {
    super(`${id} is missing states: ${missing.join(", ")}`);
    this.name = "IncompleteScreen";
  }
}

/** Throws when a screen does not implement all five. */
export function assertScreenComplete(spec: ScreenSpec): void {
  const missing = STATES.filter((s) => !spec.states.includes(s));
  if (missing.length > 0) throw new IncompleteScreen(spec.id, missing);
}

/**
 * The one rule checkout must never break: success is a server fact, never a URL
 * parameter, a client flag or a timeout that elapsed without an answer.
 */
export const CHECKOUT_SUCCESS_RULE =
  "A payment is shown as succeeded only when the platform reports SUCCEEDED for this " +
  "payment id. A return URL, a client callback or an elapsed timer never produces success.";
