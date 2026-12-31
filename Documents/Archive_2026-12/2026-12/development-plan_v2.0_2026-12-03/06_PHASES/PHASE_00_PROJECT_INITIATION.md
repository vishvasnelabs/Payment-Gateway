# PHASE 00 · PROJECT INITIATION AND PRODUCT DEFINITION

| | |
|---|---|
| **Duration** | 1 week · W01 |
| **Owner** | Founder (sponsor), Head of Engineering |
| **Gate** | M0 — charter and exclusions signed |
| **Status** | Not started · Actual completion: pending |

## 1 · Objective
Agree what the product is, who it serves, what it will never do and who decides — before any technical work. Two expensive mistakes are affordable only here: an unwritten scope and an unowned decision.

## 2 · Business outcome
A signed charter the company can be held to, and a sponsor able to decline a feature without a meeting.

## 3 · Technical outcome
None by design. The only artefacts are the constraint list and the initial risk register that later phases enforce.

## 4 · Scope
Vision, business requirements, target segment, boundaries, assumptions, governance, success measures, initial registry of risks and access needs.

## 5 · Exclusions
No architecture, no technology selection, no estimates, no repository activity, no provider contact beyond a written request queued for P3.

## 6 · Prerequisites
Sponsor availability for two half-day sessions; the proposal and this plan read once; authority to engage counsel.

## 7 · Dependencies
None. This phase cannot be merged with P1 — the repository audit must judge a scope that has already been agreed, or it will judge nothing.

## 8 · Repositories and modules
None. Reading the proposal and this document set is permitted; touching either repository is not.

## 9 · Frontend tasks
None.

## 10 · Backend tasks
None.

## 11 · Database tasks
None.

## 12 · Integration tasks
None.

## 13 · Security tasks
Ratify the constraints every later phase inherits: no fund custody, no PAN/CVV, encrypted credentials, India residency, audit of sensitive actions.

## 14 · Testing and QA
Define the definition of done for a phase, so later phases share a standard instead of arguing one.

## 15 · Tools and technologies
This document set, a signature workflow, a decision log.

## 16 · Step-by-step activities
1. Run a two-hour scope session; list every wanted capability unfiltered (P0-T01).
2. Classify each into v1, pilot, post-launch or never, with a reason (P0-T02).
3. Write the exclusions explicitly, including payouts, IMPS/NEFT, vault and partial refunds (P0-T03).
4. Fix three success measures with numbers and a measurement window (P0-T04).
5. Agree decision rights and escalation (P0-T05).
6. Draft the charter, circulate 48 hours, close comments in writing (P0-T06).
7. Register eight risks with owners and signals (P0-T07).
8. Sign; record T0 as the following Monday (P0-T08).

## 17 · Deliverables
Charter · scope and exclusions · business requirements · stakeholder matrix · initial risk register · governance · high-level roadmap.

## 18 · Acceptance criteria
Every capability classified; exclusions signed; each measure has a number and a date; every risk has an owner and a signal; charter signed by sponsor, engineering and compliance.

## 19 · Risks and mitigations
| Risk | Mitigation |
|---|---|
| Scope reopens at week 10 | Exclusions signed; a change is Class 1 with an approver |
| Sponsor unavailable, phase stalls | Two sessions booked in advance with a named deputy |

## 20 · Responsible roles
Founder (accountable) · Head of Engineering (responsible) · Compliance (consulted).

## 21 · Estimated duration
5 working days (two workshops, a 48-hour review, one signature round).

## 22 · Completion and approval gate
**M0** — charter signed by all three approvers. No engineering work, including environment setup, begins before it.

## Task breakdown

| ID | Task | Module / repo | Pri | Deps | Role | Days | Output / acceptance |
|---|---|---|---|---|---|---|---|
| P0-T01 | Capability inventory workshop | — | Critical | — | Founder + Lead | 1 | Unfiltered list, recorded verbatim |
| P0-T02 | Classify v1 / pilot / post / never | — | Critical | T01 | Founder + Lead | 0.5 | Every row has a class and a reason |
| P0-T03 | Write exclusions | — | Critical | T02 | Lead | 0.5 | Payouts, IMPS/NEFT, custody, vault, partial refunds named |
| P0-T04 | Define success measures | — | Critical | T02 | Founder | 0.5 | Three measures with thresholds and dates |
| P0-T05 | Decision rights and escalation | — | High | — | Founder | 0.5 | Matrix naming who decides scope, schedule, launch |
| P0-T06 | Charter draft and review | — | Critical | T01–T05 | Lead | 1 | Comments closed; three approvers signed |
| P0-T07 | Initial risk register | — | High | T02 | Lead | 0.5 | Eight risks with owner, signal, mitigation |
| P0-T08 | Sign-off, fix T0 | — | Critical | T06, T07 | Founder | 0.5 | Signed charter with date |
