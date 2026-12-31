# PHASE 00 · PROJECT INITIATION AND PRODUCT DEFINITION

| | |
|---|---|
| **Duration** | 1 week · W01 |
| **Owner** | Founder (sponsor), Head of Engineering |
| **Gate** | Charter and exclusions signed; no technical work starts before this |
| **Status** | Not started · Actual completion: pending |

## 1 · Phase objective
Agree what the product is, who it is for, what it will never do, who decides, and how changes are approved — before anyone opens an editor. This phase exists because the two most expensive mistakes in a payments project are a scope nobody wrote down and a decision nobody owned.

## 2 · Business outcome
A signed charter the company can be held to, and a sponsor who can say no to a feature without a meeting.

## 3 · Technical outcome
None by design. The only technical artefact is the initial risk register and the constraint list that later phases enforce.

## 4 · Scope and exclusions
In scope: vision, business requirements, target segments, boundaries, assumptions, governance, high-level roadmap, risk register. Excluded: architecture, technology selection, estimates, any repository work.

## 5 · Prerequisites
Founder availability for two half-day sessions; access to the approved proposal; the development-plan set reviewed once.

## 6 · Dependencies on earlier phases
None. This is the first phase and cannot be skipped or merged with Phase 1.

## 7 · Repositories and modules involved
None. Reading the proposal and the two source repositories is allowed; modifying anything is not.

## 8 · Frontend tasks
None.

## 9 · Backend tasks
None.

## 10 · Database tasks
None.

## 11 · Integration tasks
None.

## 12 · Security tasks
Agree the security constraints that every later phase inherits: no fund custody, no PAN or CVV, credentials encrypted, India data residency, audit of sensitive actions.

## 13 · Testing and QA tasks
Define what "done" means for a phase, so later phases have a shared standard rather than an argument.

## 14 · Tools and technologies
Document store only (this directory), a signature workflow, and a decision log.

## 15 · Step-by-step implementation activities
1. Run a two-hour scope session; list every capability someone wants, without filtering (P0-T01).
2. Classify each into: v1, pilot-only, post-launch, never (P0-T02).
3. Write the exclusions list explicitly, including payouts, IMPS/NEFT, card vault, partial refunds (P0-T03).
4. Define the three success measures that decide whether the pilot worked (P0-T04).
5. Agree decision rights: who can approve scope, schedule, and go-live (P0-T05).
6. Draft the charter; circulate for 48 hours; resolve comments in writing (P0-T06).
7. Register the first eight risks with owners and signals (P0-T07).
8. Sign the charter; record the approval date as T0 anchor (P0-T08).

## 16 · Expected deliverables
Project charter · product vision and scope · initial business requirements · stakeholder and responsibility matrix · initial risk register · governance and approval process · high-level roadmap.

## 17 · Acceptance criteria
Every capability discussed is classified; the exclusions list is signed; each success measure has a number and a date; every risk has an owner and a signal; the charter is signed by sponsor and technical authority.

## 18 · Risks and mitigations
| Risk | Mitigation |
|---|---|
| Scope debate reopens in week 10 | Exclusions are signed, and changing them is a Class 1 change |
| Sponsor unavailable, phase stalls | Two sessions booked in advance with a named deputy |

## 19 · Responsible roles
Founder (accountable) · Head of Engineering (responsible) · Compliance (consulted).

## 20 · Estimated duration
5 working days. Assumes two half-day workshops and a 48-hour review.

## 21 · Completion and approval gate
Charter signed by sponsor, technical authority and compliance. **No engineering work may begin until this gate passes**, including environment setup.

## Task breakdown

| ID | Task | Priority | Deps | Role | Days | Output / acceptance |
|---|---|---|---|---|---|---|
| P0-T01 | Capability inventory workshop | Critical | — | Founder + Lead | 1 | Unfiltered list of every requested capability, recorded verbatim |
| P0-T02 | Classify capability into v1 / pilot / post / never | Critical | T01 | Founder + Lead | 0.5 | Every item has a class and a reason; no unclassified rows |
| P0-T03 | Write the exclusions list | Critical | T02 | Lead | 0.5 | Payouts, IMPS/NEFT, custody, vault, partial refunds named as never/deferred |
| P0-T04 | Define success measures | Critical | T02 | Founder | 0.5 | Three measures with thresholds and dates |
| P0-T05 | Decision rights and escalation | High | — | Founder | 0.5 | Matrix naming who decides scope, schedule, go-live |
| P0-T06 | Draft and circulate charter | Critical | T01–T05 | Lead | 1 | Charter reviewed by all three approvers, comments closed |
| P0-T07 | Initial risk register | High | T02 | Lead | 0.5 | Eight risks with owner, signal, mitigation |
| P0-T08 | Sign-off and T0 anchor | Critical | T06, T07 | Founder | 0.5 | Signed charter with date; T0 fixed |
