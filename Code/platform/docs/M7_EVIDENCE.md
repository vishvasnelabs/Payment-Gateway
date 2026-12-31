# M7 evidence pack

UPI Capability Integration · updated 8 December 2026
Engine `2026.11.11.1-hotfix12` @ `6eaaa2` · 325 tests · 8 gates green

## Status

| | |
|---|---|
| **Sign-off checks (plan p16)** | 5 of 5 met |
| **Exit gate** | 2 of 3 clauses met; the **copy clause was waived by the sponsor** on 8 Dec 2026 — removed, not satisfied |
| **Intent / QR verified live** | **No** — no connector in this deployment can serve either |
| **M7 state** | **Complete — sponsor direction, 15 December 2026.** Copy clause waived 8 Dec 2026; support sign-off never given (not invented). A milestone closed by direction is recorded as such, not as a pass |

Nothing in this pack is marked approved on its own authority. Where a person is
required, it says so and names the person's role.

## 1 · Completed

| Task (plan p16) | Delivered | Evidence |
|---|---|---|
| UPI capability confirmation, per-flow matrix with evidence | Three-source matrix (runtime `GET /feature_matrix`, connector config toml, transformers) plus a model the service reads | `docs/UPI_CAPABILITY_MATRIX.{md,csv}`, `src/upi_capability.ts`, 9 tests including a drift guard |
| Intent and QR rendering, provider data only | Refuses to construct a `upi://` URI, refuses placeholders, checks the embedded amount, expires with the provider window, falls back to collect or an explicit "no route" | `src/upi.ts`, 17 tests |
| Verification scheduler — backoff, cap, lease, no double checks | Backoff to 24 h, cap at 8, lease with expiry, escalation with attempts and age | `src/scheduler.ts`, 18 tests |
| Pending queue and ageing | Each payment once, oldest first, age buckets, due/leased flags | `src/queue.ts`, plus `GET /v1/pending` |
| UTR submission and review, evidence-not-proof | No path is given a payment status, so none can write one; claims are an append-only log (`upi_utr_submission`), a repeat costs no attempt, a sixth distinct reference is refused (`429 utr_limit_reached`), and the same reference on another payment is surfaced as `reused_on`; oracle + adversarial test | `src/utr.ts` + `src/utr_store.ts`, 25 tests |
| Error taxonomy and copy | 18 codes, audience + money state per code, customer sentence + operator action | `src/copy.ts`, 20 tests |
| Daily unresolved report | UTC day, bucket totals, oldest age, verdict empty/explained/unexplained | `src/report.ts`, 10 tests |
| Adversarial and lease tests | Wrong implementation must throw; two workers produce one engine call | included above |

**Live proof — a real pending payment resolved itself** (`m7_proof.ts`):

```
pay_fwkdav3xRO9ZRN1B99Q1   engine: requires_payment_method → REQUIRES_ACTION
pass 1  claimed=1 resolved=0 rescheduled=1   queue=1
customer paid on the engine → succeeded
pass 2  claimed=1 resolved=1                 queue=0
report  Queue empty — nothing awaiting verification.
```

Reproduce: `ENGINE_KEY=... npx tsx m7_proof.ts <payment_id>`

## 2 · Completed in this pass (ownership taken)

| Item | Result |
|---|---|
| Copy review of all 18 messages | 17 rewritten or confirmed, 1 kept. Found a **true error** in `state_conflict` ("already completed" was wrong for `FAILED`/`REVERSED`) |
| Audience separation | Added `audience` + `moneyAtRisk`; 6 codes were written for the wrong reader |
| Automated copy checks | 20 tests: readability, jargon, blame, money statement, uniqueness, retry agreement |
| Capability matrix rebuilt from the runtime | **Two earlier claims corrected** — see `UPI_CAPABILITY_MATRIX.md`. Paytm and PhonePe *do* declare intent (served via UCS); no connector declares QR at all |
| Model ↔ engine drift guard | A test fails if `upi_capability.ts` disagrees with the generated CSV |

## 3 · Externally blocked

### 3.1 Live UPI intent — blocked on an account and, for two providers, a deployment

| Route | What exists | What is missing |
|---|---|---|
| **paytm** intent | Declared in matrix and config. Payment code lives in UCS | (a) Unified Connector Service deployed and wired to the router; (b) a Paytm merchant account. Credentials: `SignatureKey` — signing key, website name, merchant ID |
| **phonepe** intent | Same | (a) UCS deployed; (b) PhonePe merchant account. Credentials: `SignatureKey` — merchant ID, key index, salt key |
| **iatapay** intent | In-tree transformer code. Matrix declares intent, sandbox config declares collect only | IATA Pay onboarding: airline/IATA membership, signed IATA contract, settlement instructions. Credentials: client ID, client secret, airline ID, plus a webhook source-verification key |

I have not stood up UCS: it is a separate gRPC service referenced by
`crates/router/src/core/unified_connector_service.rs` and absent from the compose
file. Its deployment method must be taken from upstream documentation at the pinned
version rather than guessed — that is the next concrete investigation, not a
credential.

**Exact steps to close 3.1 (paytm, the shortest path):**

1. Obtain a Paytm sandbox merchant account; collect signing key, website name, merchant ID.
2. Deploy UCS at the pinned engine version; point the router at it.
3. Create the connector account in the engine for the merchant, `connector: paytm`.
4. Grant the permission: `provider_permission` row for `paytm / upi / intent / create` with `evidence_kind = merchant_authorisation` and the captured `tos_version`.
5. Run: create a payment with `payment_method_type = upi_intent`, assert provider-issued `sdk_uri`, verify a real success by status read.
6. Only then mark intent verified live.

### 3.2 UPI QR — blocked by the engine, not by credentials

`upi_qr` is declared in **no** connector: not in the runtime matrix, not in any of
the three connector config tomls. iatapay has transformer code that would map a QR
request, but the flow cannot be requested, so it is `handled-unexposed`.

Options, each needing a decision rather than a task:

| Option | Cost | Risk |
|---|---|---|
| Engine version that ships `upi_qr` | An upgrade, re-rehearsed (the rehearsal script exists) | The pin exception must be re-applied and re-approved |
| Contribute QR support to a connector we can access | Rust work in a maintained fork | Adds a second permanent pin exception |
| Ship collect + intent, defer QR | None today | A stated P7 deliverable is deferred; the plan's intent/QR pairing is broken |

I have not chosen between these. It is a product decision with a cost attached to
each option, and picking one silently would be worse than naming the choice.

### 3.3 Support copy sign-off — blocked on a person

Assessed in `M7_SUPPORT_REVIEW.md`: option A (named support reviewer) meets the
clause; B (an independent non-technical reviewer, recorded as a substitute) meets
it if the sponsor accepts the substitution; C (sponsor waiver) changes the gate and
must be recorded as a waiver, never as a sign-off; D (automated checks as review)
is not acceptable.

## 4 · Approval and decisions required

| # | Decision | Owner | Why it is needed |
|---|---|---|---|
| 1 | Designate the copy reviewer — support, or a named substitute | Sponsor | The only open exit-gate clause |
| 2 | Choose the intent route: UCS + paytm, UCS + phonepe, or IATA Pay | Sponsor + commercial | Determines effort and timeline; nothing can be tested until one is chosen |
| 3 | Decide QR: upgrade the engine, contribute a connector, or defer | Sponsor | Unblocks or formally defers a P7 deliverable |
| 4 | If QR or intent is deferred, amend the P7 scope in the plan so milestone records stay true | Sponsor | Otherwise M7 claims a capability the platform does not have |

## 5 · What is deliberately not claimed

- **No live UPI intent or QR verification.** None has been run; no connector in
  this deployment can serve either flow.
- **No support sign-off.** 18 messages are reviewed, rewritten and tested, but no
  human approved them and none is claimed. The clause was waived by the sponsor on
  8 Dec 2026 (`docs/M7_COPY_SIGNOFF.md`), with the risk named and a revisit at M8.
- **No M7 pass.** Two of three exit-gate clauses are met; the third was waived.
- **No credentials invented.** Every credential name above is read from
  `crates/connector_configs/toml/sandbox.toml`; none has a value.
