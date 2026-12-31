# 07 · RISK REGISTER

**Version 1.0 · 2026-12-03**
A risk without a signal is a worry. Each row names how we will know it is happening, and who owns the response.

| ID | Risk | Likelihood | Impact | Phase where it bites | Mitigation built into the plan | Signal | Owner |
|---|---|---|---|---|---|---|---|
| R1 | No provider grants written permission for third-party orchestration | High | High | P3, P6 | Requests issued in P3 week 1; architecture survives single-provider; fallback model priced | No written intent by W10 | Founder |
| R2 | Legal opinion classifies the operating model as PA activity | Medium | High | P3, P12 | Fund-neutral by construction; advisory fallback defined before it is needed | Opinion narrows the model to advisory-only | Compliance |
| R3 | Connector coverage for UPI intent/QR/pending is thinner than assumed | Medium | Medium | P6, P7 | Per-provider capability matrix in P1 and P6; extend only with evidence | More than three unmapped statuses per provider | Lead |
| R4 | Settlement reports unavailable at the merchant's plan tier | Medium | Medium | P9 | File-first ingestion; manual upload path; provider API fallback | No report access by W14 | Founder |
| R5 | Fewer than three pilot merchants | Medium | High | P12 | Recruitment starts in P10; one reserve identified | Fewer than three signed by W24 | Founder |
| R6 | A duplicate charge reaches production | Low | High | P6–P12 | Idempotency at the API edge, unknown-state rule, 200-scenario drill | Any duplicate in staging | Lead |
| R7 | Upstream engine release breaks our integration | Medium | Medium | Continuous | Pinned digest, contract tests in CI, deliberate upgrade path | A failing contract test | DevOps |
| R8 | The team becomes single-owner per module | Medium | Medium | Continuous | Pairing on the payment spine; documentation per module | One module with a single author | Lead |
| R9 | Scope creep after feature freeze | Medium | Medium | P11 | Change control; Class 1 requires sponsor signature | Any feature request after W29 | Lead |
| R10 | Provider sandbox behaviour diverges from production | Medium | Medium | P12 | Behaviour captured as fixtures; confirmed with provider before launch | A production status not seen in sandbox | Lead |
| R11 | Infrastructure cost exceeds the model | Medium | Low | P12 | Weekly spend review from W32; right-sizing before ramp | 20 % over forecast in a week | DevOps |
| R12 | Advisory-only outcome makes the pilot commercially pointless | Low | High | P12 | Pilot measures value of cost intelligence independently of routing | Merchants cannot name a saving | Founder |

## Risk review cadence

Monthly with the sponsor, weekly in the phase in flight. A risk moves to the issue log (with an owner and a date) the moment its signal fires. Closed risks are retained with the date and the reason, never deleted.
