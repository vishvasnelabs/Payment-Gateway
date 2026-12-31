# UPI capability — three sources, one row per connector

Stage 7.1 · engine `2026.11.11.1-hotfix12` · generated, not asserted.

```bash
ENGINE_KEY=snd_... python3 scripts/upi_capability.py
# reads GET /feature_matrix, crates/connector_configs/toml/*.toml, and the transformers
```

Three sources disagree, and the disagreement is the finding. A capability claim
built on any one of them alone is wrong:

| Source | What it tells you |
|---|---|
| `GET /feature_matrix` (runtime) | what the engine advertises |
| `crates/connector_configs/toml/*.toml` | what an operator is allowed to configure |
| `connectors/<name>/transformers.rs` | whether request code exists at all |

## The matrix

`collect` / `intent` / `qr`, each shown as **matrix / config / implementation**:

| Connector | Collect | Intent | QR |
|---|---|---|---|
| iatapay | yes / yes / handled | **yes / no / handled** | no / no / handled-unexposed |
| paytm | yes / yes / ucs | yes / yes / ucs | no / no / ucs-unexposed |
| phonepe | yes / yes / ucs | yes / yes / ucs | no / no / ucs-unexposed |
| razorpay | yes / yes / handled | no / no / **refused** | no / no / refused |

`ucs` = the payment is served by the Unified Connector Service, a separate gRPC
deployment. `-unexposed` = code exists for a flow the engine will not accept.
`refused` = the connector returns `ConnectorError::NotImplemented`.

Full data: `docs/UPI_CAPABILITY_MATRIX.csv`.

## What this deployment can serve today

| Flow | Usable now | Why nothing else is |
|---|---|---|
| **Collect** | `razorpay`, `iatapay` | — |
| **Intent** | **nothing** | paytm/phonepe need UCS deployed; iatapay needs IATA Pay onboarding |
| **QR** | **nothing** | `upi_qr` is declared nowhere — not in the matrix, not in any config, in any connector |

Verified by the model, not just the scan: `usableFlows()` returns exactly
`razorpay.collect` and `iatapay.collect`, and a test fails if the model drifts
from the CSV.

## Corrections to earlier claims in this project

Two earlier statements about UPI were wrong. Both are withdrawn, with reasons,
because a capability map that quietly changes its mind is worse than one that
admits it:

1. **"UPI Intent in 5 connectors (adyen, iatapay, klarna, paytm, phonepe); QR in 2
   (adyen, klarna)"** — counted string mentions in shared serializers. `adyen`
   matches `PaymentMethodData::Upi(_)` inside a `NotImplemented` arm; `klarna`
   has no UPI code at all.
2. **"Only iatapay can serve intent or QR"** — a source-only scan. It missed
   Paytm and PhonePe, whose UPI goes through UCS and so leaves no UPI code in
   their connector modules, and it claimed QR for iatapay when no connector
   declares `upi_qr` at all.

Both were caught by asking the running engine rather than grepping a checkout.
The lesson is recorded because it will happen again: **capability is a runtime
fact, and source is a proxy for it.**

## Consequences

- **Razorpay merchants get collect only.** That is the connector's own decision,
  not ours, and no configuration changes it.
- **UPI QR cannot ship on this engine build.** Not a credentials problem. The
  options are an engine version that ships `upi_qr` or a connector contribution —
  both need a decision, not a task.
- **Intent is reachable**, via UCS (paytm/phonepe) or IATA Pay (iatapay). Neither
  is a same-day step; `docs/M7_EVIDENCE.md` lists exactly what each requires.
