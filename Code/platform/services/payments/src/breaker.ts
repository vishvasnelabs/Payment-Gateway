import { UnknownOutcome } from "./engine.js";

/**
 * Circuit breaker for the engine boundary.
 *
 * Without it, every request during an engine outage pays the full timeout. Ten
 * thousand requests means ten thousand 30-second waits and a queue that never
 * drains.
 *
 * Opening the breaker produces an UNKNOWN outcome, not a failure — the same thing
 * a timeout produces. That is deliberate: the rest of the system already knows
 * how to handle "we do not know", and nothing else needs to learn a new state.
 */
export type BreakerState = "closed" | "open" | "half_open";

export interface BreakerOptions {
  failureThreshold?: number;   // consecutive failures before opening
  cooldownMs?: number;         // how long to stay open before a probe
  now?: () => number;
}

export class CircuitBreaker {
  private failures = 0;
  private openedAt = 0;
  private state: BreakerState = "closed";
  private threshold: number;
  private cooldownMs: number;
  private now: () => number;

  constructor(opts: BreakerOptions = {}) {
    this.threshold = opts.failureThreshold ?? 3;
    this.cooldownMs = opts.cooldownMs ?? 30_000;
    this.now = opts.now ?? (() => Date.now());
  }

  get current(): BreakerState {
    if (this.state === "open" && this.now() - this.openedAt >= this.cooldownMs) return "half_open";
    return this.state;
  }

  /** Throws before the call when the breaker is open — that is the saving. */
  guard(): void {
    const s = this.current;
    if (s === "open") {
      throw new UnknownOutcome("engine circuit open: not attempted");
    }
    if (s === "half_open") this.state = "half_open";
  }

  recordSuccess(): void {
    this.failures = 0;
    this.state = "closed";
  }

  /** Only unknown outcomes count: a 4xx is a healthy engine saying no. */
  recordFailure(): void {
    this.failures += 1;
    if (this.state === "half_open" || this.failures >= this.threshold) {
      this.state = "open";
      this.openedAt = this.now();
    }
  }

  get consecutiveFailures(): number { return this.failures; }
}
