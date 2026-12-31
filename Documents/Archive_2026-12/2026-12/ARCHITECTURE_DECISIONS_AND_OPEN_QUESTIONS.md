# Architecture Decision and Open Questions Register

**Document:** NLBS/PAY/ORCH-SAD-01 · **Version:** 1.0 · 2026-12-03
**Baseline:** PAYMENT_PLATFORM_IMPLEMENTATION_PLAN v2.2

This register separates what is decided from what is proposed, what is verified from what is assumed, and what is still unresolved. It is the document to read before arguing with the architecture.

---

## 1. Approved decisions — inherited from v2.2 (not reopened here)

| ID | Decision | Status | Where it is expressed in the architecture |
|---|---|---|---|
| D1 | Hyperswitch is the payment engine; the platform is the product layer | Approved | §6.1 ownership table, D02, D05 |
| D2 | UPI Gateway is not deployed; four behaviours re-implemented | Approved | §6.8, §19.2, D16, D23 |
| D3 | Pilot runs in our cloud with encrypted credentials | Approved | §12, §14, D19 |
| D4 | Provider permission enforced in code, fail-closed | Approved | §11, D11, D14 |
| D5 | Fund neutrality by absence plus a CI gate | Approved | §5, §13, D01 |
| D6 | Engine pinned, unmodified, contract-tested | Approved | §14.3, §17 (ADR-006) |
| D7 | mTLS plus short-lived service tokens | Approved | §10.2, §13.1 |
| D8 | Our payment id is authoritative | Approved | §9 identifiers, §10 |

## 2. Confirmed technical facts (verified in repositories)

| # | Fact | Evidence |
|---|---|---|
| F1 | 332 connector modules in the engine | `crates/hyperswitch_connectors/src/connectors` |
| F2 | 38 crates, Apache 2.0, tag `2026.11.11.1-hotfix12`, commit `6eaaaa2` | `Cargo.toml`, `LICENSE`, `git describe` |
| F3 | Connector credentials are field-encrypted: `Encryptable<Secret<Value>>` with `#[encrypt]` | `hyperswitch_domain_models/src/merchant_connector_account.rs` |
| F4 | Engine key material comes from `[key_manager] master_enc_key` and `[jwekey]` | `config/config.example.toml` |
| F5 | Connector account APIs exist at `/{merchant_id}/connectors`, `/{merchant_id}/connectors/{id}`, `/connectors/verify` | `routes/app.rs` ~2239–2254 |
| F6 | Provider webhook verification lives in the engine (mTLS, source IP, signature) | `core/webhooks/source_verification.rs` |
| F7 | UPI Gateway: commit `0983140`, tag `latest-main`, v1.1.0 RC, MIT, Laravel 12 | repository |
| F8 | UPI Gateway webhook signing is HMAC-SHA256 over `timestamp.body`, header `t=…,v1=…`, 300 s tolerance | `app/Support/WebhookSignature.php` |
| F9 | UPI Gateway stores `utr`, `customer_utr`, `utr_attempts`, MAX_UTR_ATTEMPTS | `app/Models/Order.php` |
| F10 | Our platform contains 0 source files | repository scan |

## 3. Proposed — require approval (this document)

| ID | Proposal | Rationale | Cost | Approver |
|---|---|---|---|---|
| P-01 | `payment_attempt` shadow table keyed by idempotency key | Support cannot answer "did we send this?" during an engine outage without it | 1 table, 1 writer, 1 test | Head of Engineering |
| P-02 | Per-tenant rate limits on create/verify/refund | One misbehaving merchant currently degrades everyone | Config + counters | Head of Engineering |
| P-03 | Separate read-only settlement credential per provider | Reduces blast radius of a leaked report credential | 1 extra secret per provider | Founder |
| P-04 | Event schema registry in CI | Prevents silent consumer breakage | 1 schema file + CI check | Head of Engineering |
| ADR-009 | Formalises P-01 | — | — | Head of Engineering |
| ADR-010 | Formalises P-04 | — | — | Head of Engineering |

## 4. Open questions

| ID | Question | Why it matters | Owner | Needed by | Blocks |
|---|---|---|---|---|---|
| Q1 | Does each chosen connector handle UPI intent, QR and status polling correctly? | Determines whether P6 needs a custom adapter | Lead | P6 | §6.11, D05 |
| Q2 | Does the engine expose a refund status read suitable for verification? | Otherwise refund ambiguity cannot be resolved without support | Lead | P7 | §8 refund rules |
| Q3 | Which settlement fields exist at each provider's plan tier? | Cost fidelity | Founder | P10 | §9 settlement entities |
| Q4 | Is our attestation route SAQ-A or SAQ-A-EP? | Compliance scope and evidence | Compliance | P12 | §13.5 |
| Q5 | Does an engine-held encrypted copy satisfy merchant security review? | Determines whether Mode B is needed for a merchant | Founder | P12 | §12 custody |
| Q6 | Does the payer or the merchant own a UTR claim? | UTR workflow wording and liability | Compliance | P7 | §12.3 |

## 5. Technical limitations, stated rather than hidden

| # | Limitation | Consequence | Workaround |
|---|---|---|---|
| L1 | No dynamic credential injection found in the engine | The engine must hold its own encrypted copy | Dual-copy design (ADR-004 in v2.2, §12) |
| L2 | Engine's key manager decrypt path was not traced end to end | We cannot assert what the engine can read | Documented as our limit; plaintext never leaves our process boundary |
| L3 | UPI Gateway's verifier scraping is unusable | Merchants on consumer Paytm Business accounts need documented APIs or manual UTR | Manual review path |
| L4 | Settlement formats known by sample, not specification | Parser may break on an unseen variant | Versioned parsers + mapping UI |
| L5 | No partial refunds in v1 | Some merchants will be told "not yet" | Deferred with a design note |

## 6. Risks and dependencies carried into delivery

| ID | Item | Type | Owner |
|---|---|---|---|
| RK-1 | No written provider permission | External gate | Founder |
| RK-2 | Legal opinion narrows the operating model | External gate | Compliance |
| RK-3 | Connector gaps for UPI | Technical | Lead |
| RK-4 | Settlement access at merchant's plan tier | Commercial | Founder |
| RK-5 | One frontend engineer for 35 days of P8 work | Capacity | Head of Engineering |

## 7. What would change this architecture

| Trigger | Change |
|---|---|
| Engine cannot express UPI adequately | Custom adapter behind `engine_client`; ADR-006 reopen |
| Merchant refuses cloud custody | Mode B agent; ADR-003 reopen |
| Volume exceeds one host | Split workers per queue family; introduce a queue service |
| Multi-region requirement appears | Active-passive region with replicated storage; new ADR |
| Partial refunds become mandatory | Refund state machine extension; new ADR |
