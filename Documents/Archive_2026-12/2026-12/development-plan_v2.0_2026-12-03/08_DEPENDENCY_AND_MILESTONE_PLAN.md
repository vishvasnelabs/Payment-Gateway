# 08 · DEPENDENCY AND MILESTONE PLAN

**Version 2.0 · 2026-12-03**

## 1. Phases, durations and gates

| Phase | Weeks | Duration | Depends on | Gate |
|---|---|---|---|---|
| P0 | W01 | 1 | — | M0 Charter signed |
| P1 | W02–W03 | 2 | P0 | M1 Verdicts and architecture |
| P2 | W03–W06 | 3 | P1 | M2 Contracts frozen |
| P3 | W01–W09 | 8 (parallel) | P0 | M3 Written position or fallback |
| P4 | W06–W08 | 2 | P2 | M4 Environment reproducible |
| P5 | W08–W12 | 4 | P4, P2 | M5 Mock lifecycle proven |
| P6 | W12–W16 | 4 | P5, P3 | M6 First real payment |
| P7 | W16–W19 | 3 | P6 | M7 UPI behaviour proven |
| P8 | W19–W23 | 5 | P6, P7 | M8 Merchant self-service |
| P9 | W22–W24 | 3 (overlap) | P6, P7, P8 | M9 Operations without SQL |
| P10 | W24–W27 | 4 | P6, P7, P8 | M10 Money truth |
| P11 | W28–W30 | 3 | P0–P10 | M11 Release to pilot |
| P12 | W31–W40 | 9 | P11, P3 | M12 Three merchants live |

**Sequenced engineering:** 43 person-weeks. **Elapsed, expected:** 40 weeks.

## 2. Critical path

```
P0 → P1 → P2 → P4 → P5 → P6 → P7 → P8 → P10 → P11 → P12
                                    (P9 overlaps P8/P10)
                       P3 in parallel from W01
```

Slack exists only on P3 (8 weeks of calendar time inside a 26-week window before it hard-blocks P12) and on P9 (parallel). Every other phase ends the day the next begins.

## 3. Three scenarios

| Scenario | Elapsed | What changes |
|---|---|---|
| **Optimistic** | 34 weeks | Connectors behave; permission written by W8; no staffing change; merchants signed by W22 |
| **Expected** | 40 weeks | One connector needs light extension; permission by W12; merchants by W26 |
| **Conservative** | 50 weeks | Custom UPI adapter (+4 w), one engineer unavailable one month (+4 w), pilot extended (+4 w), admin re-sequenced (+2 w) |

These are estimates, not commitments. They assume 5.5 FTE at peak and sandbox access within two weeks of asking.

## 4. Engineering effort versus external waiting

| Item | Owner | Lead time | Starts | Effect if late |
|---|---|---|---|---|
| Provider written permission | Founder | 4–8 weeks | W01 | Routing not demonstrated; fallback applies |
| Legal opinion | Compliance + counsel | 6–10 weeks | W01 | Merchant-facing launch blocked |
| Production credentials | Founder | 2–4 weeks | W24 | Launch slips week for week |
| Settlement report access | Founder | 2–6 weeks | W14 | Cost intelligence partial |
| Pilot merchant signatures | Founder | 4–10 weeks | W18 | Pilot shrinks or slips |

External waiting does not extend the plan unless it fails — it runs alongside the build, and every item has a fallback rather than a hope.

## 5. Parallel workstreams

| Stream | Runs with | Guard |
|---|---|---|
| P3 compliance | P2, P4, P5 | Consumed by P6 and P12 gates |
| P8 dashboard | P7 (2 weeks) | Fixtures frozen before overlap |
| P9 admin | P8 close, P10 | Shared component library agreed first |
| P11 test authoring | P9, P10 | Execution waits for freeze |

**Never parallelised:** P6 before P5 (the mock finds our bugs first), P10 before P6/P7 (no settlement without stable ids), P11 before P10, P12 before P11.

## 6. Milestones

| ID | Milestone | Week | Evidence |
|---|---|---|---|
| M0 | Charter signed, T0 fixed | W01 | Signed charter |
| M1 | Verdicts and architecture | W03 | Six-verdict matrix, feasibility report |
| M2 | Contracts frozen | W06 | OpenAPI v1.0, lifecycle spec |
| M3 | Permission and legal settled | W09 | Written responses, fallback decision |
| M4 | Environment reproducible | W08 | Runbook walkthrough |
| M5 | Mock lifecycle proven | W12 | Four hostile suites |
| M6 | First real payment | W16 | Sandbox payment, refund, revocation drill |
| M7 | UPI behaviour proven | W19 | Scheduler evidence, adversarial tests |
| M8 | Merchant self-service | W23 | Recorded merchant walkthrough |
| M9 | Operations without SQL | W24 | Support scenario walkthrough |
| M10 | Money truth | W27 | Reconciliation report, tolerance |
| M11 | Release to pilot | W30 | Test report, pen test, restore |
| M12 | Three merchants live | W40 | Pilot report, go/no-go |

## 7. Team

| Role | FTE | Peak phases |
|---|---|---|
| Head of Engineering | 1.0 | P2–P6, P11–P12 |
| Backend engineers | 2.0 | P4–P10 |
| Frontend engineer | 1.0 | P8–P10 |
| DevOps | 0.5 | P4, P11–P12 |
| Founder | 0.5 | P0, P3, P12 |
| Compliance counsel | external | P3, P11–P12 |
| QA / release | shared | P11–P12 |

**Peak 5.5 FTE · average 4.6.**
