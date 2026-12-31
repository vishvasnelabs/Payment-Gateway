/**
 * P7 7.1 — UPI capability, as three separate claims.
 *
 * A capability question has three different answers and conflating them is how a
 * roadmap promises something the stack cannot do:
 *
 *   DECLARED  — what the engine says it supports (GET /feature_matrix, checked
 *               against crates/connector_configs/toml/*.toml).
 *   IMPLEMENTED — where the payment code actually lives: in-tree, or behind the
 *               Unified Connector Service (a separate gRPC deployment).
 *   USABLE    — what THIS deployment can serve today. Everything else has a
 *               reason, and the reason is data, not a comment.
 *
 * The matrix in docs/UPI_CAPABILITY_MATRIX.csv is generated from the running
 * engine; a test fails if this file drifts from it.
 */

export type UpiFlow = "collect" | "intent" | "qr";

/** Where the code that serves the flow lives. */
export type ImplPath = "in-tree" | "ucs" | "none";

export interface FlowFacts {
  /** Engine feature matrix (runtime authority). */
  declared: boolean;
  /** Config file `crates/connector_configs/toml/*.toml`. */
  configured: boolean;
  implemented: ImplPath;
  /** Usable in this deployment, now. */
  usable: boolean;
  /** Why not, when unusable. Never empty if usable is false. */
  blockedBy: string;
}

export interface ConnectorFacts {
  collect: FlowFacts;
  intent: FlowFacts;
  qr: FlowFacts;
}

const ok = (implemented: ImplPath): FlowFacts => ({
  declared: true, configured: true, implemented, usable: true, blockedBy: "",
});

const blocked = (
  implemented: ImplPath,
  blockedBy: string,
  opts: { declared?: boolean; configured?: boolean } = {},
): FlowFacts => ({
  declared: opts.declared ?? true,
  configured: opts.configured ?? true,
  implemented,
  usable: false,
  blockedBy,
});

export const CONNECTORS: Record<string, ConnectorFacts> = {
  // The provider we actually run today. Collect only, in every source.
  razorpay: {
    collect: ok("in-tree"),
    intent: blocked("none", "razorpay returns ConnectorError::NotImplemented for UpiIntent (razorpay/transformers.rs:176)", { declared: false, configured: false }),
    qr: blocked("none", "razorpay returns ConnectorError::NotImplemented for UpiQr (razorpay/transformers.rs:176)", { declared: false, configured: false }),
  },

  // Declared intent in the feature matrix, implemented in-tree — but onboarding
  // is IATA Pay, which is an airline/IATA programme, not a merchant PSP.
  iatapay: {
    collect: ok("in-tree"),
    intent: blocked("in-tree", "IATA Pay onboarding required: airline membership, signed IATA contract and settlement instructions. The sandbox config lists upi_collect only, while the runtime matrix also lists upi_intent — treat the narrower claim as true", { configured: false }),
    qr: blocked("none", "the runtime matrix does not list upi_qr, the sandbox config does not list it, and no connector declares it", { declared: false, configured: false }),
  },

  // Declared in both matrix and config, but the payment code is behind UCS.
  paytm: {
    collect: blocked("ucs", "UPI is served through the Unified Connector Service (UCS, gRPC), which is not deployed in this stack"),
    intent: blocked("ucs", "UPI intent is served through the Unified Connector Service (UCS), which is not deployed in this stack"),
    qr: blocked("none", "no upi_qr declaration in the matrix or configs", { declared: false, configured: false }),
  },
  phonepe: {
    collect: blocked("ucs", "UPI is served through UCS, which is not deployed in this stack"),
    intent: blocked("ucs", "UPI intent is served through the Unified Connector Service (UCS), which is not deployed in this stack"),
    qr: blocked("none", "no upi_qr declaration in the matrix or configs", { declared: false, configured: false }),
  },
};

export function factsFor(provider: string): ConnectorFacts {
  return CONNECTORS[provider] ?? {
    collect: blocked("none", "unknown connector — unverified, so not usable", { declared: false, configured: false }),
    intent: blocked("none", "unknown connector — unverified, so not usable", { declared: false, configured: false }),
    qr: blocked("none", "unknown connector — unverified, so not usable", { declared: false, configured: false }),
  };
}

export function isUsable(provider: string, flow: UpiFlow): boolean {
  return factsFor(provider)[flow].usable;
}

export function blockedReason(provider: string, flow: UpiFlow): string {
  return factsFor(provider)[flow].blockedBy;
}

/** Every (connector, flow) this deployment can actually serve today. */
export function usableFlows(): Array<{ provider: string; flow: UpiFlow }> {
  const out: Array<{ provider: string; flow: UpiFlow }> = [];
  for (const provider of Object.keys(CONNECTORS)) {
    for (const flow of ["collect", "intent", "qr"] as UpiFlow[]) {
      if (CONNECTORS[provider]![flow].usable) out.push({ provider, flow });
    }
  }
  return out;
}
