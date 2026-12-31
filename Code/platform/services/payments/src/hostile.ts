import { UnknownOutcome, type StatusReader, type StatusReading } from "./engine.js";
import type { Status } from "./machine.js";

/**
 * A provider that misbehaves on demand.
 *
 * Six scenarios, each one a thing a real provider does on a bad day. They are
 * reproducible by name, so a failure in production has somewhere to be
 * replayed, and a new team member has something to break on purpose.
 */
export type Scenario =
  | "timeout"          // accepts the request, never answers
  | "duplicate"        // answers the same thing forever
  | "out_of_order"     // sends a newer state, then an older one
  | "slow_success"     // pending, then success, then quiet
  | "error_then_success" // 500 once, then behaves
  | "silent_drop";     // takes the payment, never confirms, never fails

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class HostileProvider implements StatusReader {
  calls = 0;
  constructor(
    public scenario: Scenario,
    private opts: { delayMs?: number; paymentId?: string } = {},
  ) {}

  async read(paymentId: string): Promise<StatusReading> {
    this.calls += 1;
    const n = this.calls;
    const delay = this.opts.delayMs ?? 0;
    if (delay) await wait(delay);

    switch (this.scenario) {
      case "timeout":
        // The worst kind: no error, no answer. A client that waits forever is
        // how a thread pool dies.
        throw new UnknownOutcome(`timeout reading ${paymentId}`);

      case "duplicate":
        return { status: "SUCCEEDED" as Status, stateVersion: 1 };

      case "out_of_order":
        return n === 1
          ? { status: "PROCESSING" as Status, stateVersion: 5 }
          : { status: "CREATED" as Status, stateVersion: 2 };

      case "slow_success":
        if (n === 1) return { status: "PROCESSING" as Status, stateVersion: 1 };
        return { status: "SUCCEEDED" as Status, stateVersion: 2 };

      case "error_then_success":
        // Note what happens on the second call: the provider says PROCESSING
        // after we already moved to PENDING_VERIFICATION. The machine refuses to
        // go backwards, so the platform keeps "we do not know" until a
        // definitive answer arrives. That refusal is the point.
        if (n === 1) throw new UnknownOutcome(`503 from ${paymentId}`);
        if (n === 2) return { status: "PROCESSING" as Status, stateVersion: 1 };
        return { status: "SUCCEEDED" as Status, stateVersion: 3 };

      case "silent_drop":
        // Never confirms, never fails. The customer's money may or may not have
        // moved, and the only correct answer is "we do not know yet".
        throw new UnknownOutcome(`no confirmation for ${paymentId}`);
    }
  }
}

export const SCENARIOS: Scenario[] = [
  "timeout", "duplicate", "out_of_order", "slow_success", "error_then_success", "silent_drop",
];
