# Master System Architecture v1.1 — change log, validation and open items

**Document:** NLBS/PAY/ORCH-MAD-01 · **Version:** 1.1 · 2026-12-03
**Supersedes:** Master System Architecture v1.0 (same date)
**Baseline:** Payment Platform Implementation Plan v2.2 · System Architecture v1.0 (NLBS/PAY/ORCH-SAD-01)

Visual identity, zone grouping, palette and layout are preserved from v1.0. This revision adds connections, exceptions, refunds, credentials, enforcement points and claim classification. It does not redesign the poster.

---

## 1. What changed, correction by correction

| # | Correction requested | What v1.1 does | Where |
|---|---|---|---|
| 1 | Component communication | Six labelled zone-level connectors added: experience→gateway→core (sync), core→UPI (sync), UPI→events (async), core↔data (write async / read sync), engine→core state event (dashed spine alongside the solid execute spine), merchants webhook return through the left margin, provider settlement files through the right margin. The sixteen-model service graph itself was moved to **S2** — squeezing fifteen labelled edges into the 20-unit grid gutters produced crossings, which the brief explicitly allows to be handled by a supporting diagram. | Poster gutters · **S2** |
| 2 | Payment exceptions | Lifecycle band kept at fourteen steps and made fully legible (the v1.0 second row was crossed by a stray rule, now removed). A new **nine-path exception band** carries duplicate, permission revoked, unknown, pending verification, status verification, late success, confirmed failure with safe failover, no-return, ambiguous refund. Late success is stated as *newer engine state version → correction event + incident*. | Poster band 2 · **S3** |
| 3 | UPI boundary | NPCI appears only inside the provider zone. The UPI band states the four-stage distinction and the prohibitions: no independent QR issuance, no account rotation, no direct bank connectivity, no scraping. UPI Gateway is named as a reference for four re-implemented behaviours, never as a deployed service. | Poster zone G |
| 4 | Tenant isolation | Replaced "every row carries merchant_id" with: *all merchant-owned records are tenant-scoped; platform-global records follow explicitly defined access policies; cross-tenant access is denied (404)*. | Poster zone H |
| 5 | Approval gates | Eight numbered gates **G1–G8**, each with a pass criterion in the chip: onboarding, written permission, legal opinion, production credentials, security approval, PCI assessment, operational readiness, launch authorisation. | Poster zone M |
| 6 | Credential lifecycle | New **nine-step credential band**: submit → vault encrypt → provision encrypted copy → record connector id + version → rotate to pending → provision and verify → activate → revoke old → revoke now. Failure handling stated: provisioning fails → current version stays active; verification fails → roll back; revocation disables routing and removes the connector account. Credentials never reach browser, customer app, logs or exports. | Poster band 4 · **D19/D20** |
| 7 | Permission revocation | The permission gate is drawn as an enforced dependency inside zone D; the exception band states *fail-closed · provider excluded · alert*. Cache staleness is bounded and revocation takes effect on the next payment. | Poster zones D, band 2 |
| 8 | Technical claims | New **verification register band**: ten values, each tagged verified / approved / proposed / provider-dependent / pending. Nothing in the poster is presented as measured fact unless it was read from the repository. | Poster band 5 |
| 9 | Consistency | Ownership block, data band, spine labels and legends re-checked against v2.2: platform owns product logic, permissions, decisions, public payment id, money truth; engine owns payment and refund execution. | Throughout |

## 2. Claim register — every technical value used

| Claim | Value shown | Class | Basis |
|---|---|---|---|
| Pinned engine version | `2026.11.11.1-hotfix12`, commit `6eaaaa2` | **Verified** | `git describe`, repository HEAD |
| Connector count | 332 modules | **Verified** | `crates/hyperswitch_connectors/src/connectors` |
| Connector credential storage | field-encrypted `Encryptable<Secret<Value>>` | **Verified** | `merchant_connector_account.rs` |
| Connector provisioning APIs | `/{merchant_id}/connectors`, `/{id}`, `/connectors/verify` | **Verified** | `routes/app.rs` ~2239–2254 |
| Provider webhook verification | inside the engine | **Verified** | `core/webhooks/source_verification.rs` |
| Payment status vocabulary | seven states | **Approved** | v2.2 §payment contract |
| Retry limit | 8 attempts, exponential backoff | **Approved** | v2.2 retry table |
| Service token lifetime | 15 minutes, mTLS | **Approved** | ADR-007 (P-04 proposal) |
| Transport / at-rest crypto | TLS 1.2+, AES-256-GCM, KMS KEK | **Approved** | Architecture §13.2 |
| RPO / RTO | 15 minutes / 1 hour | **Proposed** | Architecture §13.7 — rehearsed only in P11 |
| Refund scope | full refunds only in v1 | **Approved** | v2.2 scope |
| Settlement file fields | provider-specific | **Provider-dependent** | Known by sample, not specification |
| UPI connector depth | intent / QR / status per provider | **Pending validation** | Q1 — closed in P6 |
| Approval gates | eight | **Approved for diagram; reconciles to seven in v2.2 §16.2** | see §4 note |

## 3. Validation checklist against the acceptance conditions

| # | Condition | Result | Evidence |
|---|---|---|---|
| 1 | Every major component has a clear responsibility | Pass | Zone D 16 modules; S2 states authority per module |
| 2 | Important components have meaningful connections | Pass | Six zone connectors + 13 edges in S2 |
| 3 | Payment path traceable request → notification | Pass | Lifecycle band steps 1–14 |
| 4 | Normal and exceptional flows distinguishable | Pass | Separate bands, different colour and numbering |
| 5 | Unknown outcome cannot trigger duplicate charge | Pass | Exception paths 3–5; no retry edge from PENDING_VERIFICATION |
| 6 | Hyperswitch remains authoritative for execution | Pass | Solid `execute` / dashed `state event`; ownership block |
| 7 | Ownership boundaries clear | Pass | Zone D decision block, zone H authority note |
| 8 | Permission enforced before routing | Pass | Gate drawn inside routing; fail-closed stated |
| 9 | UPI only through approved providers | Pass | NPCI confined to provider zone; prohibitions listed |
| 10 | Credential lifecycle and security boundaries clear | Pass | Nine-step band + engine copy note |
| 11 | Data ownership unambiguous | Pass | Zone H authority tags; engine store "not joined" |
| 12 | All labels readable | Pass at 100% zoom; 7,600 px wide export supports print | Rendered at 4× during build |
| 13 | Lifecycle rendering defect fixed | Pass | Stray rule removed; both rows verified clean |
| 14 | Diagram editable, not only an image | Pass | `master_architecture_v1.1.drawio` — 227 cells, valid XML |

## 4. Deliberate departures and reconciliations

**Eight gates versus seven.** v2.2 §16.2 lists seven production gates; the brief requires eight shown separately. v1.1 keeps eight by splitting *provider onboarding and sandbox access* (G1) out of *written permission* (G2) — they are different evidence and different owners — and folding *rollback readiness* into G7 operational readiness, where the rehearsal is recorded. If the company prefers the v2.2 seven exactly, merge G1 into G2 and the count returns to seven. This is a presentation reconciliation, not an architecture change.

**Service graph in a supporting diagram.** Fifteen labelled service-to-service edges cannot be drawn legibly in the 20-unit gutters of a 16-box grid without crossings. The poster keeps zone-level connections; S2 carries the service graph at full size. Both are generated from the same model, so they cannot drift.

## 5. Unresolved questions carried forward

| ID | Question | Owner | Needed by |
|---|---|---|---|
| Q1 | Does each chosen connector handle UPI intent, QR and status polling correctly? | Lead | P6 |
| Q2 | Does the engine expose a refund status read suitable for verification? | Lead | P7 |
| Q3 | Which settlement fields exist at each provider's plan tier? | Founder | P10 |
| Q4 | Is our attestation route SAQ-A or SAQ-A-EP? | Compliance | P12 |
| Q5 | Does an engine-held encrypted copy satisfy merchant security review? | Founder | P12 |
| Q6 | Does the payer or the merchant own a UTR claim? | Compliance | P7 |

**Assumptions made in this diagram**

1. The pinned engine build is the one inspected at `6eaaaa2`; no capability is shown that was not found in that tree.
2. Cache invalidation for permissions is bounded to 30 seconds and revocation is checked on every selection — an approved design, not a measured value.
3. "Provider confirms" in the UPI and refund paths always means a provider response surfaced through the engine, never a manual claim.

## 6. Deliverables and where they live

| Deliverable | File |
|---|---|
| Master architecture v1.1 (PDF, print) | `NELABS_MASTER_ARCHITECTURE_v1.1_2026-12-03.pdf` |
| High-resolution PNG | `master_architecture_v1.1@2x.png` (7,600 × 7,520) |
| Screen PNG | `master_architecture_v1.1.png` |
| Editable draw.io source | `master_architecture_v1.1.drawio` (227 cells) |
| SVG source (generated) | `master_architecture.svg` via `build_master_v11.py` |
| S2 core communication | `S2_core_communication.svg` / `.png` |
| S3 payment + exceptions | `S3_payment_and_exceptions.svg` / `.png` |
| S4 refund lifecycle | `S4_refund_lifecycle.svg` / `.png` |
| Context, UPI, credentials, events, data, security, deployment | `diagrams/D01…D32` from the system architecture document |
| This document | `CHANGE_LOG_v1.1.md` |
