import type { Status } from "./machine.js";

/** What a status read from the engine looks like. */
export interface StatusReading {
  status: Status;
  stateVersion: number;
}

/**
 * The platform never asserts payment state. It asks, and it applies what it is
 * told. This interface is the only way state enters the system.
 */
export interface StatusReader {
  read(paymentId: string): Promise<StatusReading>;
}

/**
 * No answer is not a "no". A timeout, a 5xx, a connection reset — all of them
 * mean the platform does not know, which is PENDING_VERIFICATION, never FAILED.
 */
export class UnknownOutcome extends Error {
  constructor(public reason: string) {
    super(`outcome unknown: ${reason}`);
  }
}

export class FixedReader implements StatusReader {
  calls: string[] = [];
  constructor(private responses: Map<string, StatusReading | Error>) {}

  async read(paymentId: string): Promise<StatusReading> {
    this.calls.push(paymentId);
    const r = this.responses.get(paymentId);
    if (!r) throw new UnknownOutcome("no response registered");
    if (r instanceof Error) throw r;
    return r;
  }
}
