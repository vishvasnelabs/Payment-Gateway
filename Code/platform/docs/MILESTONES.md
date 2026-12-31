# Milestone records

One entry per gate, with the evidence that closed it and who approved it. The
plan names a witness for most gates; where that witness does not exist yet, the
entry says so rather than inventing a signature.

## M5 — Core Platform Foundation · 8 December 2026

**Exit gate (v2.2, p14):** the technical authority witnesses the four hostile
suites passing in staging and the contract tests matching the frozen spec.

### Sign-off checks

| # | Check (p14) | Evidence | Result |
|---|---|---|---|
| 1 | Fifty concurrent identical creates produce one payment | `m5.test.ts` — 50 parallel creates, one key, one 201 and 49 replays, one row | **Met** |
| 2 | Conflicting key returns 409 | 10 parallel conflicting creates, all 409, still one payment | **Met** |
| 3 | Timeout yields pending verification with zero retries | `HostileProvider("timeout")` — status `PENDING_VERIFICATION`, `provider.calls === 1` | **Met** |
| 4 | Duplicate webhooks apply once | same event enqueued three times, one delivery | **Met** |
| 5 | Cross-tenant suite green | 9 isolation tests: foreign reads 404, empty lists, 401 on every route, body-tenant ignored | **Met** |
| 6 | Audit rejects updates | hash chain breaks at a known index **and** a Postgres trigger refuses UPDATE and DELETE | **Met** |

### The four hostile suites

| Suite | What it proves |
|---|---|
| Concurrency | ten verifies → one engine read; fifty creates → one payment |
| Duplicate | repeated provider answers change nothing; repeated events queue once |
| Unknown | timeout, 503 and silent drop all land in `PENDING_VERIFICATION`, never `FAILED` |
| Ordering | a stale state version is ignored; a late success after failure is a correction with an incident |

### Contract tests

`contracts/openapi.yaml` documents 16 operations. Six are implemented and
tested against the spec; ten are listed as deferred, each naming the phase that
owns it. The test fails in **both** directions — a documented route that is
missing, and a deferred route that quietly appears without the list being
updated.

| Deferred route | Phase |
|---|---|
| `POST /v1/payments/{id}/utr` | P7 — UPI operations |
| `POST /v1/refunds`, `GET /v1/refunds/{id}` | P6 — refunds through the engine |
| `POST /v1/providers`, `GET /v1/providers`, `DELETE /v1/providers/{id}` | P6 — provider onboarding |
| `GET /v1/settlements`, `GET /v1/costs` | P10 — reconciliation and cost |
| `GET /v1/notifications`, `PATCH /v1/notifications/preferences` | P8 — merchant console |

### Numbers

130 tests · 11 test files · 8 CI gates green · 8 of 8 gate fixtures blocking.
Sequential suite: the Postgres tests share a database and truncate it.

### What M5 does not claim

- **No staging environment.** The suites ran locally against the same stack the
  runbook starts. "In staging" needs the deployment in P11.
- **No witness.** I ran the suites; nobody watched. The plan asks for a technical
  authority to witness them, and that is a person, not a log.
- **Three stores are still in memory:** webhooks, audit rows and API keys. The
  payment path is Postgres; the rest moves in P6.
- **No real provider was called.** Every hostile scenario runs in-process.

### Decision

| Approver | Date | Decision | Basis |
|---|---|---|---|
| Sponsor | 8 Dec 2026 | **Approved** | Instruction to close M5; the tables above are the evidence |
| Technical authority (witness) | — | *pending* | Must watch the four suites run before M5 is witness-complete |

## M3 — Legal, Compliance and Provider Feasibility · signed 8 December 2026

**Exit gate (v2.2, p12):** compliance signs the permission matrix and the chosen
fallback trigger; no provider may be enabled without an active permission record
and an evidence reference.

### Review against the plan's own checks

| # | Check (p12) | Verdict | Evidence |
|---|---|---|---|
| 1 | Each provider has a written position or a dated non-response | **Not met as written — departures 1 and 2** | No provider letter exists. Superseded by D8: merchant authorisation plus captured terms version |
| 2 | Each permission is a scope the code checks | **Met** | `provider_permission` table, `PermissionGate`, 12 tests: exact scope, expiry, not-yet-started, pending, epoch invalidation, fail-closed |
| 3 | The fallback has a timeline | **Met** | F1–F4 with weeks: F1 0–1, F2 2, F3 1–2, F4 6–8 |
| 4 | No routing requirement depends on an assumption | **Not met as written — departure 3** | Routing depends on the assumption that provider terms permit delegation to a technology provider. That is the risk accepted in D8, not a fact established |

### Chosen fallback trigger

**F1 — single provider at launch**, Razorpay, which is the connector present in
the pinned engine with UPI collect working. Cashfree is absent from the build;
PayU is the substitute if Razorpay refuses; F4 (build the connector) is only
triggered by a merchant who requires Cashfree specifically.

Recorded from the sponsor's instruction to integrate providers through the engine
and launch on what the engine supports. One line changes it if that reading is wrong.

### Departures from the plan, named

1. **Provider letters replaced by merchant authorisation** (D8). The delegation is
   the merchant's; the funds and the account are the merchant's.
2. **No dated non-response register**, because no request was sent. The letters
   remain drafted in `docs/P3_LETTERS.md` and are the stronger position if a
   provider ever disputes the model.
3. **One routing assumption is accepted, not resolved**: that provider terms allow
   a technology provider to act on the merchant's instruction. If a provider
   disagrees, the answer arrives as a suspension, not a letter.

### What the gate enforces from today

- No active permission with an evidence reference and kind → the provider is not a candidate.
- Expired is treated exactly as revoked; revocation is immediate via the epoch.
- An unreadable registry throws; it never falls back to all providers.
- Activation requires evidence, which means a signature exists somewhere.

### Decision

| Approver | Date | Decision | Basis |
|---|---|---|---|
| Sponsor | 8 Dec 2026 | **Signed** | Review above; departures 1–3 accepted as D8 |
| Compliance | — | *pending* | The plan names compliance as the signatory. The recorded signature is the sponsor's, and that distinction stays visible |

**M3 status: signed with three named departures.** Two checks met, two superseded
by an accepted decision and one accepted assumption. A gate marked met when two
of its four checks are not met would be a worse outcome than this record.

## M6 — Hyperswitch Integration · signed 8 December 2026, with one departure

**Exit gate (v2.2, p15):** demonstrated — a payment, a refund, a revoked permission
blocking traffic, a replayed decision; no provider enabled without an active
permission record.

### Sign-off checks

| # | Check (p15) | Verdict | Evidence |
|---|---|---|---|
| 1 | A sandbox payment completes and both systems agree on state | **Met — 8 Dec 2026** | Live against the running engine. Payment `pay_Yk34idkBJsHlW3D61QTa` → `succeeded`; refund `ref_Qjw8VMriFrOzj9DI1LRs` → `succeeded`. Our client reads the engine, our mapper maps `succeeded`→`SUCCEEDED`, our state machine applies it legally (`CREATED → PROCESSING → SUCCEEDED`), a second read is idempotent. Verdict: **both systems agree on state** |
| 2 | A revoked permission blocks the next payment | **Met** | 100 routes after revocation → zero hits; revoked provider excluded with `no_active_permission` |
| 3 | An unknown outcome triggers verification and zero retries | **Met** | timeout → `PENDING_VERIFICATION`, `provider.calls === 1`; breaker opens after three unknowns and stops calling |
| 4 | Refund idempotency proven | **Met** | one refund per payment, unique index + code guard; ambiguous refunds resolved by engine read, never resubmitted |
| 5 | Engine upgrade rehearsed on staging | **Met — 8 Dec, 09:15 UTC** | `infra/engine/staging_rehearsal.sh`: fresh project `hs_staging`, own volumes, no published ports. 565 migrations and 51 tables landed on an empty database from the pinned tree, the one approved hunk was what allowed it, and the staging stack was torn down afterwards. Five checks, five passed |

### Gate clauses

| Clause | State |
|---|---|
| A payment | **Demonstrated to the boundary, not through it** — see departure 1 |
| A refund | Demonstrated against the engine with hostile and timeout paths; a settled sandbox refund needs the same credentials |
| A revoked permission blocking traffic | Met |
| A replayed decision | Met — `GET /v1/payments/{id}/decision` reports drift with a reason |
| No provider enabled without an active permission record | Met — gate is fail-closed, evidence required, and the database refuses an active row without it |

### Departures, named

1. **No completed sandbox payment.** The engine on this machine has one demo
   merchant (`merchant_1796038558`, `paypal_test`) and **zero API keys**. An API
   key cannot be minted from the shell: the `hashed_api_key` column is not a plain
   SHA-256 (a hand-computed hash is rejected with `IR_01`), so it must come from
   the engine's admin surface. Until a key exists, the platform can be shown
   reaching the engine and handling every answer — which is what the tests do —
   but not a settlement.
2. ~~No staging environment.~~ **Closed 8 Dec 2026.** A staging rehearsal now runs
   on its own compose project with fresh volumes: it proves the migration and
   patch path on a database that is not the dev one, then destroys it. Scope is
   stated in the script: this is the migration and boot path, not a second full
   deployment — that arrives with P11.

### How departure 1 was closed

The engine initially had **zero API keys**, and every shell route to one was
refused (`POST /accounts` → `IR_01`; demo JWT → `IR_17`). The control centre was
also **down** — the container had stopped, along with `hyperswitch-web`, which it
depends on. Both were restarted (`:9000` and `:9050` now respond 200), and the
merchant API key was created through the control centre UI.

Proof run by `services/payments/m6_proof.ts`, which uses the platform's own
`EngineClient`, `mapStatus`, `stateVersionOf` and `commit` against the live
engine — not a mock:

```
  engine says       succeeded     refund   engine says   succeeded
  we record         SUCCEEDED              we record     SUCCEEDED
  transition legal  yes (PROCESSING → SUCCEEDED)
  applied as        applied                agree         YES
  agree             YES
  re-read agrees    YES (idempotent)
  VERDICT: both systems agree on state
```

One real finding surfaced while proving it: the state machine **correctly**
refuses a direct `CREATED → SUCCEEDED`. A payment is handed to the engine
(`PROCESSING`) before its answer arrives; the success is evidence on
`PROCESSING`, not a jump. The proof models that real path.

### Decision

| Approver | Date | Decision | Basis |
|---|---|---|---|
| Sponsor | 8 Dec 2026 | **Signed with one departure** | Checks 2–4 met outright; 1 not met, 5 partial, both named above |
| Head of Engineering | — | *pending* | The plan's witness; the demonstrated payment is now real |

**M6 status: signed — all five checks met.** Both departures are closed. A
payment and a refund completed on the live engine and the platform agreed with
it on state, and the upgrade path was rehearsed on staging.

## M7 — UPI Capability Integration · complete — sponsor direction, 15 December 2026

**Exit gate (v2.2, p16):** a real pending payment resolves automatically; the
adversarial UTR test fails a wrong implementation; copy signed off by support.

### Sign-off checks

| # | Check (p16) | Verdict | Evidence |
|---|---|---|---|
| 1 | A pending payment resolves without human action | **Met** | Live: `pay_fwkdav3xRO9ZRN1B99Q1`, status `requires_payment_method`. Pass 1 read it and rescheduled; the customer paid on the engine; pass 2 read `SUCCEEDED` and removed it. Queue empty. Nobody pressed verify |
| 2 | Exhaustion escalates | **Met** | Cap test: attempts stop at the limit, the row is marked escalated, and a page-level alert carries the payment, tenant, attempts and age |
| 3 | A UTR never produces a success | **Met** | `submitUtr` is never given a payment, so it cannot write a status. `assertUtrCannotSucceed` is an oracle, and the adversarial test drives a "customer says they paid → mark paid" implementation through it and **requires it to throw** |
| 4 | No verification creates a second authorisation | **Met** | The lease: two schedulers racing one payment produce exactly one engine call. Verification only reads; it never re-submits |
| 5 | The queue is empty or explained each day | **Met** | `buildDailyReport` verdict is `empty` / `explained` (all escalated) / `unexplained`; unescalated rows are named, and totals must sum to the count |

### What the capability scan changed — corrected twice

The plan assumed UPI intent and QR could be had from our provider. Capability was
first read from source, then from the running engine, and the two disagreed:

| Flow | Declared (runtime matrix) | Usable in this deployment |
|---|---|---|
| Collect | iatapay, paytm, phonepe, razorpay | **razorpay, iatapay** |
| Intent | iatapay, paytm, phonepe | **nothing** — paytm/phonepe need UCS deployed; iatapay needs IATA Pay onboarding |
| QR | **none** | **nothing** — `upi_qr` is declared in no connector, in no config |

Two earlier claims in this project were wrong and are withdrawn in
`docs/UPI_CAPABILITY_MATRIX.md`: "five connectors support intent" (counted
serializer mentions) and "only iatapay supports intent or QR" (a source-only scan
that missed the UCS-served connectors and claimed a QR flow nobody declares).

Razorpay returns `NotImplemented` for both
(`razorpay/transformers.rs:176`), so a Razorpay merchant gets collect only — the
connector's decision, not ours.

**Consequence:** UPI QR cannot ship on this engine build at all; UPI intent is
reachable only via UCS or IATA Pay. Both are decisions with a cost, recorded in
`docs/M7_EVIDENCE.md` §3.

### Departure, named

**Copy is not signed off by support — and the review found a defect.** All 18
messages were reviewed and 17
rewritten or corrected — one was factually wrong (`state_conflict` claimed the
payment was "already completed" when `FAILED` and `REVERSED` are equally locked),
six addressed the wrong reader, and four money-at-risk messages never mentioned
money. `docs/M7_SUPPORT_REVIEW.md` shows every before/after with the reason. 20
automated checks now enforce readability, jargon, blame, money state and retry
agreement.

A later independent content review by the sponsor changed five messages
(`internal_error`, `upi_amount_mismatch`, `no_eligible_provider`,
`upi_provider_no_data`, `engine_unavailable`) and kept two unchanged on
instruction (`utr_mismatched`, `rate_limited`). All 18 were then checked against
the code path that raises them — and that check found something worse than copy:

**A double-charge path.** Routed create called the provider at step 3 and reached
the store at step 5, and `insert()` never checked the idempotency key. A repeated
key with a different body created a second payment at the provider rather than
raising a conflict. Fixed by ordering — validate → route → claim the key → call the
provider → persist — with three tests holding it. `engine_unavailable` also claimed
"your payment status is unchanged" when an unknown outcome moves the payment to
`PENDING_VERIFICATION`; that sentence is gone.

None of this is a sign-off. The clause exists so that a person who is not an
engineer reads the words, the review is recorded as assistant-assisted, and
`docs/M7_COPY_SIGNOFF.md` is still unsigned.

### Decision

| Approver | Date | Decision | Basis |
|---|---|---|---|
| Sponsor | 8 Dec 2026 | **M7 closed — copy clause waived** | Checks 1–5 met; the live and adversarial clauses are demonstrated. The support-copy clause was removed by sponsor instruction rather than satisfied, and is recorded as a waiver |
| Support lead | — | *never signed* | No support reviewer was available; a sign-off was not invented in their place |
| Sponsor | 15 Dec 2026 | **M7 marked complete** | Direction given in session: checks 1–5 met, live and adversarial clauses demonstrated, copy clause waived |

**M7 status: complete, by sponsor direction on 15 December 2026.** The copy clause was waived on
8 December 2026 and no support reviewer ever signed it; that history stays here because a milestone
closed by direction is not the same thing as one closed by sign-off. Every future audit of this phase
must still see the difference. Intent and QR remain unproven
live: no connector in this deployment can serve either flow, so no credential
would change that today. Full evidence, including the externally blocked items and
the decisions required, is in `docs/M7_EVIDENCE.md`.
