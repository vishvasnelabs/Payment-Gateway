# PHASE 03 · LEGAL, COMPLIANCE AND PROVIDER FEASIBILITY

| | |
|---|---|
| **Duration** | 8 weeks, parallel · W01–W09 |
| **Owner** | Founder (commercial), Head of Compliance (regulatory) |
| **Gate** | M3 — written position or scoped fallback |
| **Status** | Not started · Actual completion: pending |

## 1 · Objective
Establish in writing whether the model may operate and whether providers permit it. This is the one phase that can change the product's shape, and the only honest way to learn that is early.

## 2 · Business outcome
Either a documented right to route, or an earlier, cheaper decision to sell reconciliation and cost intelligence instead.

## 3 · Technical outcome
A permission matrix the code will enforce, and constraints that shape architecture — for example no QR issuance, no cross-provider failover for certain methods.

## 4 · Scope
RBI and NPCI obligations as they apply, PG versus PA classification, provider agreements and written permissions, data protection, audits, sandbox-to-production path, evidence pack.

## 5 · Exclusions
Drafting legal documents (counsel), commercial negotiation tactics, product redesign.

## 6 · Prerequisites
P0 charter; the fund-flow diagram; the deployment model from ADR-003.

## 7 · Dependencies
P0 only. Runs parallel with P2, P4 and P5 because approvals are calendar-bound, not effort-bound.

## 8 · Repositories and modules
None modified. Output constrains `permission_registry`, `decisions` and `upi_ops`.

## 9 · Frontend tasks
None.

## 10 · Backend tasks
Translate each permission into a scope the gate can evaluate: provider, method, flow, expiry.

## 11 · Database tasks
Evidence model for permission artefacts: reference, document hash, granted and expiry dates, revoking actor.

## 12 · Integration tasks
Provider sandbox onboarding; production-access application path per provider; merchant agreements required.

## 13 · Security tasks
Data residency confirmation, DPDP obligations, retention, breach notification, sub-processor list.

## 14 · Testing and QA
Define the evidence pack a reviewer will accept at P12 — and test that the registry can produce it.

## 15 · Tools and technologies
Counsel engagement, provider portals, a document register with hashes.

## 16 · Step-by-step activities
1. Issue the legal brief with the fund-flow diagram (P3-T01).
2. Send the provider brief requesting written permission for orchestration (P3-T02).
3. Record every response and non-response with dates (P3-T03).
4. Convert each response into enforceable scope (P3-T04).
5. Confirm fee and tax treatment with counsel (P3-T05).
6. Map the production approval path per provider (P3-T06).
7. Write the fallback: single-provider and advisory variants (P3-T07).
8. Build the evidence pack template and prove the registry can emit it (P3-T08).

## 17 · Deliverables
Regulatory assessment · provider capability and permission matrix · legal review and open questions · compliance risk register · production approval gates · fallback definition.

## 18 · Acceptance criteria
Each provider has a written position or a dated non-response; each permission is a scope the code checks; the fallback has a timeline; no routing requirement depends on an assumption.

## 19 · Risks and mitigations
| Risk | Mitigation |
|---|---|
| Provider refuses orchestration entirely | Fallback to merchant-chosen provider; product remains viable |
| Legal opinion classifies us as a PA | Restrict to advisory and reconciliation; defer merchant-facing launch |
| Approvals arrive after engineering is ready | Build proceeds; only routing and launch are blocked |
| Verbal "yes" on a call | Only written evidence recorded; calls are summarised and sent back for confirmation |

## 20 · Responsible roles
Founder (accountable, providers) · Head of Compliance (accountable, regulatory) · counsel (responsible, opinion) · Head of Engineering (consulted).

## 21 · Estimated duration
8 weeks elapsed, roughly 6 person-days internal plus counsel time. Assumes responses within three weeks per provider.

## 22 · Completion and approval gate
**M3** — compliance signs the matrix and the chosen fallback trigger. No provider may be enabled without an active permission record and an evidence reference.

## Task breakdown

| ID | Task | Module / repo | Pri | Deps | Role | Days | Output / acceptance |
|---|---|---|---|---|---|---|---|
| P3-T01 | Issue legal brief | docs | Critical | P0 | Founder + Compliance | 1 | Counsel accepts scope with a delivery date |
| P3-T02 | Provider permission requests | docs | Critical | P0 | Founder | 1 | Two written requests with fund-flow annex |
| P3-T03 | Response register | docs | Critical | T02 | Founder | 0.5 | Every response and silence dated |
| P3-T04 | Permission scope model | permission_registry | Critical | T02 | Lead + Compliance | 1.5 | Scope per provider and method the gate can check |
| P3-T05 | Fee and tax treatment | docs | High | T01 | Compliance | 1 | Written position on what may be called a fee |
| P3-T06 | Production approval path | docs | High | T02 | Founder | 1 | Steps, owners and documents per provider |
| P3-T07 | Fallback models | docs | Critical | T01–T04 | Founder + Lead | 1 | Single-provider and advisory variants with weeks |
| P3-T08 | Evidence pack template | permission_registry | High | T03 | Compliance | 0.5 | Registry can emit a reviewer-acceptable pack |
