# 08 · DEPENDENCY AND MILESTONE PLAN

**Version 1.0 · 2026-12-03**

## 1. Durations and gates

| Phase | Title | Weeks | Duration | Depends on | Milestone |
|---|---|---|---|---|---|
| P0 | Initiation and product definition | W01 | 1 w | — | M0 Charter signed |
| P1 | Repository assessment | W02–W03 | 1.5 w | P0 | M1 Reuse/adapt/build/reject decided |
| P2 | Requirements and architecture | W03–W06 | 3 w | P1 | M2 Contracts frozen |
| P3 | Compliance and provider feasibility | W02–W09 | 8 w (parallel) | P0 | M3 Written position or fallback |
| P4 | Infrastructure foundation | W06–W07 | 2 w | P2 (partial) | M4 Clean machine to running stack |
| P5 | Core platform foundation | W08–W11 | 4 w | P4, P2 | M5 Mock lifecycle proven |
| P6 | Hyperswitch integration | W12–W15 | 4 w | P5, P3 | M6 First real payment |
| P7 | UPI capabilities | W16–W18 | 3 w | P6 | M7 Pending states resolved |
| P8 | Merchant and customer experience | W18–W22 | 5 w | P6, P7 | M8 Merchant self-service |
| P9 | Reconciliation and intelligence | W23–W26 | 4 w | P6, P7, P8 | M9 Money truth |
| P10 | Internal admin | W26–W28 | 3 w | P6–P8 | M10 Operations without SQL |
| P11 | Testing and security | W29–W31 | 3 w | P0–P10 | M11 Release to pilot |
| P12 | Pilot and launch | W32–W39 | 8 w | P11, P3 | M12 Three merchants live |

**Sequential total:** 41.5 weeks of work. **Elapsed with the parallel work shown:** 39 weeks.

## 2. Critical path

```
P0 → P1 → P2 → P4 → P5 → P6 → P7 → P8 → P9 → P11 → P12
                          ↑                  ↑
                     P3 (approval)      P10 (with P9)
```

Slack exists only on P3 (8 weeks of calendar time in a 26-week window before it hard-blocks P12) and on P10 (parallel with P9). Every other phase ends the day the next begins.

## 3. What can run in parallel, and what cannot

| Parallel | Why safe | Guard |
|---|---|---|
| P3 with P2, P4, P5 | Approval is calendar-bound, not effort-bound | P6 and P12 gates consume the output |
| P8 with P7 (2 weeks) | Different surfaces, same APIs | Fixtures frozen before overlap |
| P10 with P9 | Different routes and roles | Shared component library agreed first |
| Security test authoring with P9–P10 | Tests written before the final code | Execution waits for freeze |

| Must not parallelise | Reason |
|---|---|
| P6 before P5 | The mock proves our bugs before a provider hides them |
| P9 before P6/P7 | No settlement without stable payment identity |
| P11 before P10 | The surface must be complete to be tested |
| P12 before P11 | Piloting an untested system burns merchant trust |

## 4. Milestones

| ID | Milestone | Week | Evidence |
|---|---|---|---|
| M0 | Charter signed, T0 fixed | W01 | Signed charter |
| M1 | Capability verdicts complete | W03 | Reusability matrix |
| M2 | Contracts frozen | W06 | OpenAPI v1.0, lifecycle spec |
| M3 | Permission and legal position | W09 | Written responses or fallback decision |
| M4 | Reproducible environment | W07 | Runbook walkthrough |
| M5 | Mock lifecycle proven | W11 | Four hostile suites green |
| M6 | First real payment | W15 | Sandbox payment and refund |
| M7 | UPI pending resolved | W18 | Scheduler evidence |
| M8 | Merchant self-service | W22 | Recorded merchant walkthrough |
| M9 | Money truth | W26 | Reconciliation report |
| M10 | Operations without SQL | W28 | Support scenario walkthrough |
| M11 | Release to pilot | W31 | Test report, pen test, restore |
| M12 | Three merchants live | W39 | Pilot report, go/no-go |

## 5. Risk-adjusted timeline

| Scenario | Elapsed | Trigger |
|---|---|---|
| Base | 39 weeks | As planned |
| Provider connector gap (one provider needs a custom adapter) | 42–43 weeks | More than three unmapped statuses |
| Permission refused, advisory-only | 30 weeks to revenue, routing removed | No written permission by W10 |
| Legal restricts merchant-facing launch | 39 weeks to build, launch blocked | Adverse opinion |
| One engineer unavailable for a month | 43 weeks | Staffing loss |

Estimates are not commitments. Each assumes the team in §6 and sandbox access inside two weeks of asking.

## 6. Team

| Role | FTE | Peak phases |
|---|---|---|
| Head of Engineering | 1.0 | P2–P7, P11–P12 |
| Backend engineers | 2.0 | P4–P10 |
| Frontend engineer | 1.0 | P8–P10 |
| DevOps | 0.5 | P4, P11–P12 |
| Founder | 0.5 | P0, P3, P12 |
| Compliance counsel | external | P3, P11–P12 |
| QA / release | shared | P11–P12 |

**Total:** 5.0 FTE at peak, 4.2 average.
