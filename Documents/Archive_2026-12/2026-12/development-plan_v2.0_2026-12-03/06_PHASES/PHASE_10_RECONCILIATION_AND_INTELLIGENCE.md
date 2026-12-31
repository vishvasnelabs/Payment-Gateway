# PHASE 10 · RECONCILIATION, ANALYTICS AND PAYMENT INTELLIGENCE

| | |
|---|---|
| **Duration** | 4 weeks · W24–W27 |
| **Owner** | Backend lead |
| **Gate** | M10 — money truth within tolerance |
| **Status** | Not started · Actual completion: pending |

## 1 · Objective
Turn payment records into money truth: what settled, what it cost, and what does not match — without ever presenting an estimate as a fact.

## 2 · Business outcome
The chargeable value of the product becomes visible, and a merchant can act on a number they trust.

## 3 · Technical outcome
Settlement ingestion, matching with a confidence rule, a cost engine with fee and tax decomposition, an exception taxonomy, cost and settlement views, and a three-part value statement.

## 4 · Scope
File and API ingestion, normalisation, matching, exceptions, cost attribution, merchant reporting, exports, variance reporting.

## 5 · Exclusions
Automatic recovery actions, provider negotiation, forecasting, partial-refund accounting.

## 6 · Prerequisites
Settlement reports for at least one provider; P8 report surfaces; P9 exception queue.

## 7 · Dependencies
P6/P7 payment identities; P8 screens; P9 queue.

## 8 · Repositories and modules
`settlement_ingest`, `cost_engine`, `reporting`, `platform-web` (M5, M6).

## 9 · Frontend tasks
Settlements view, cost explorer, exception detail, value statement, exports.

## 10 · Backend tasks
Versioned parsers, normaliser, matching engine with tiers, exception classification, attribution job, variance report, nightly materialisation.

## 11 · Database tasks
`settlement_file`, `settlement_line`, `cost_attribution`, `exception`; parser version per file; immutable originals; indexes for match lookup.

## 12 · Integration tasks
Provider report APIs where available; secure upload where not; scheduled fetch; format-change detection.

## 13 · Security tasks
Settlement files contain merchant and customer identifiers: scoped access, retention rules, no export leakage, access logged.

## 14 · Testing and QA
Three real months parsed; tolerance check; corrupt file rejection; idempotent re-upload; match-rate measurement on a real month; export reconciliation.

## 15 · Tools and technologies
Streaming CSV parsing, checksum storage, scheduled jobs, SQL window functions.

## 16 · Step-by-step activities
1. Collect three months of reports per provider (P10-T01).
2. Write versioned parsers with golden files (P10-T02).
3. Normalise lines; store originals immutably (P10-T03).
4. Implement matching tiers and the 0.95 rule (P10-T04).
5. Build the exception taxonomy and queue feed (P10-T05).
6. Build fee and tax attribution with rounding rules (P10-T06).
7. Build the variance report and tolerance alert (P10-T07).
8. Build M5, M6 and the three-part value statement (P10-T08).
9. Measure and publish the first-pass match rate (P10-T09).

## 17 · Deliverables
Settlement ingest · matching engine · exception taxonomy · cost engine · settlement and cost screens · value statement · exports.

## 18 · Acceptance criteria
≥ 90 % of value matched on first pass for a real month; recomputed cost within ₹1 per batch; no rate-derived figure where settlement data exists; three sections never summed.

## 19 · Risks and mitigations
| Risk | Mitigation |
|---|---|
| Report format changes silently | Versioned parsers; mapping UI; alert on parse failure |
| Fees missing from reports | Fallback to provider API; mark lines as derived |
| Match threshold missed | Publish shortfall causes; human review path from day one |

## 20 · Responsible roles
Backend lead (accountable) · backend engineer (responsible) · frontend (views) · finance (acceptance).

## 21 · Estimated duration
20 working days.

## 22 · Completion and approval gate
**M10** — finance accepts one month of attribution; technical authority accepts the match rate or its documented cause.

## Task breakdown

| ID | Task | Module / repo | Pri | Deps | Role | Days | Output / acceptance |
|---|---|---|---|---|---|---|---|
| P10-T01 | Report collection | settlement_ingest | Critical | P6 | Backend A | 2 | Three months per provider, stored immutably |
| P10-T02 | Versioned parsers | settlement_ingest | Critical | T01 | Backend A | 5 | Golden-file tests; unknown columns flagged |
| P10-T03 | Normalisation and storage | settlement_ingest | Critical | T02 | Backend A | 3 | Canonical line model; originals hashed |
| P10-T04 | Matching engine | settlement_ingest | Critical | T03 | Backend B | 6 | Tiers in order; confidence rule enforced |
| P10-T05 | Exception taxonomy | settlement_ingest | High | T04 | Backend B | 3 | Every exception has a reason and an action |
| P10-T06 | Cost attribution | cost_engine | Critical | T03 | Backend A | 4 | Fee, tax, net; rounding documented |
| P10-T07 | Variance and tolerance | cost_engine | Critical | T06 | Backend B | 2 | Variance report; alert outside tolerance |
| P10-T08 | Settlement and cost screens | platform-web | High | T04, T06 | Frontend | 4 | Drill-down to line; three-part statement |
| P10-T09 | Match-rate measurement | reporting | Critical | T04 | Lead | 1 | Published rate with causes for shortfall |
