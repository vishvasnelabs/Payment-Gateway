# PHASE 03 · LEGAL, COMPLIANCE AND PROVIDER FEASIBILITY

| | |
|---|---|
| **Duration** | 8 weeks, parallel · W02–W09 |
| **Owner** | Founder (commercial), Head of Compliance (regulatory) |
| **Gate** | Written provider permission and written legal opinion, or a scoped fallback |
| **Status** | Not started · Actual completion: pending |

## 1 · Phase objective
Establish, in writing, whether the model may operate and whether providers permit it. Everything else in this plan is engineering; this phase is the one that can invalidate the product.

## 2 · Business outcome
Either a documented right to route, or an earlier, cheaper decision to sell reconciliation and cost intelligence instead.

## 3 · Technical outcome
A permission matrix that the code will enforce, and a list of constraints that shape the architecture (for example: no QR issuance, no partial refunds, no cross-provider failover for certain methods).

## 4 · Scope and exclusions
In scope: RBI and NPCI obligations as they apply, PG versus PA classification, provider agreements, written permissions, data protection, audits, sandbox-to-production path. Excluded: legal drafting (counsel), commercial negotiation tactics.

## 5 · Prerequisites
P0 charter; the fund-flow description; the deployment model from ADR-003.

## 6 · Dependencies on earlier phases
P0 only. Runs in parallel with P2, P4, P5 because approvals are calendar-bound.

## 7 · Repositories and modules involved
None. The output constrains `permission_registry` and `upi_ops`.

## 8 · Frontend tasks
None.

## 9 · Backend tasks
Translate each permission into a scope the gate can evaluate (per provider, per method, per flow).

## 10 · Database tasks
Define the evidence model for permission artefacts (reference, date, document hash, expiry).

## 11 · Integration tasks
Provider sandbox onboarding and the production-access application path for each provider.

## 12 · Security tasks
Data residency confirmation, DPDP obligations, retention, breach notification, sub-processor list.

## 13 · Testing and QA tasks
Define the evidence pack a compliance reviewer would accept at P12.

## 14 · Tools and technologies
Counsel engagement, provider account portals, a document register with hashes.

## 15 · Step-by-step implementation activities
1. Issue the legal brief with the fund-flow diagram (P3-T01).
2. Send the provider brief to two providers requesting written permission (P3-T02).
3. Record every response, including silence, with dates (P3-T03).
4. Map each provider's capability to a permission scope (P3-T04).
5. Confirm tax and fee treatment with counsel so cost claims are accurate (P3-T05).
6. Establish the production approval path per provider (P3-T06).
7. Define the fallback model if permission is refused (P3-T07).
8. Assemble the evidence pack template for P12 (P3-T08).

## 16 · Expected deliverables
Regulatory and compliance assessment · provider capability and permission matrix · legal review and open questions · compliance risk register · production approval gates.

## 17 · Acceptance criteria
Each provider has a written position or a recorded non-response with a date; each permission has a scope the code can check; the fallback model is documented and priced in weeks; no routing requirement depends on an assumption.

## 18 · Risks and mitigations
| Risk | Mitigation |
|---|---|
| Provider refuses orchestration entirely | Fallback to merchant-chosen provider; product remains viable |
| Legal opinion classifies us as a PA | Restrict to advisory/reconciliation; defer merchant-facing launch |
| Approvals arrive after engineering is ready | Engineering proceeds; P6 gate is not dependency-blocked, only launch-blocked |
| Informal "yes" on a call | Only written evidence is recorded; calls are summarised and sent back for confirmation |

## 19 · Responsible roles
Founder (accountable for provider relationships) · Head of Compliance (accountable for regulatory) · counsel (responsible for opinion) · Head of Engineering (consulted).

## 20 · Estimated duration
8 weeks elapsed, roughly 6 person-days of internal effort plus counsel time. Assumes responses inside three weeks per provider.

## 21 · Completion and approval gate
Compliance signs the matrix. **Production routing may not begin on any provider without an active permission record and an evidence reference.**

## Task breakdown

| ID | Task | Priority | Deps | Role | Days | Output / acceptance |
|---|---|---|---|---|---|---|
| P3-T01 | Legal brief issued | Critical | P0 | Founder + Compliance | 1 | Brief accepted by counsel with a delivery date |
| P3-T02 | Provider permission requests | Critical | P0 | Founder | 1 | Two written requests sent with the fund-flow annex |
| P3-T03 | Response register | Critical | T02 | Founder | 0.5 | Every response and non-response dated and stored |
| P3-T04 | Permission scope model | Critical | T02 | Lead + Compliance | 1.5 | Scope per provider and method the gate can evaluate |
| P3-T05 | Fee and tax treatment | High | T01 | Compliance | 1 | Written position on what may be called a fee |
| P3-T06 | Production approval path | High | T02 | Founder | 1 | Steps and owners per provider for live credentials |
| P3-T07 | Fallback model | Critical | T01–T04 | Founder + Lead | 1 | Single-provider and advisory variants with effort |
| P3-T08 | Evidence pack template | High | T03 | Compliance | 0.5 | Template a reviewer accepts at P12 |
