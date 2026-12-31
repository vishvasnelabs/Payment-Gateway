# 07 · RISK REGISTER

**Version 2.0 · 2026-12-03**
A risk without a signal is a worry. Each row names how we will know it is happening, and who owns the response.

| ID | Risk | L | I | Where it bites | Mitigation in the plan | Signal | Owner |
|---|---|---|---|---|---|---|---|
| R1 | No provider grants written permission | High | High | P3, P6 | Requests in W01; architecture survives single-provider; fallback priced | No written intent by W10 | Founder |
| R2 | Legal opinion classifies the model as PA activity | Medium | High | P3, P12 | Fund-neutral by construction; advisory fallback defined early | Opinion narrows the model | Compliance |
| R3 | Connector coverage for UPI thinner than assumed | Medium | Medium | P6, P7 | Per-provider matrix in P1 and P6; extend only with evidence | >3 unmapped statuses per provider | Lead |
| R4 | Settlement access limited by plan tier | Medium | Medium | P10 | File-first ingest; manual upload; API fallback | No report access by W14 | Founder |
| R5 | Fewer than three pilot merchants | Medium | High | P12 | Recruitment starts in P10; one reserve identified | <3 signed by W24 | Founder |
| R6 | Duplicate charge reaches production | Low | High | P6–P12 | Idempotency at the edge; unknown-state rule; 200-scenario drill | Any duplicate in staging | Lead |
| R7 | Upstream engine release breaks integration | Medium | Medium | Continuous | Pinned digest; contract tests in CI | Failing contract test | DevOps |
| R8 | Single-owner knowledge per module | Medium | Medium | Continuous | Pairing on the payment spine; module docs | One module with one author | Lead |
| R9 | Scope creep after freeze | Medium | Medium | P11 | Change control; Class 1 requires sponsor | Request after W28 | Lead |
| R10 | Sandbox diverges from production | Medium | Medium | P12 | Behaviour captured as fixtures; confirmed before launch | Production status unseen in sandbox | Lead |
| R11 | Infrastructure cost exceeds model | Medium | Low | P12 | Weekly spend review from W31; right-sizing before ramp | 20 % over forecast in a week | DevOps |
| R12 | Advisory-only outcome makes the pilot commercially pointless | Low | High | P12 | Pilot measures cost-intelligence value independently of routing | Merchants cannot name a saving | Founder |

## Review cadence
Monthly with the sponsor, weekly within the phase in flight. A risk moves to the issue log the moment its signal fires, with an owner and a date. Closed risks are retained with reason and date.
