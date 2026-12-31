# PHASE 09 · RECONCILIATION, ANALYTICS AND PAYMENT INTELLIGENCE

| | |
|---|---|
| **Duration** | 4 weeks · W23–W26 |
| **Owner** | Backend lead |
| **Gate** | A real month reconciled at threshold, with cost attributed within tolerance |
| **Status** | Not started · Actual completion: pending |

## 1 · Phase objective
Turn payment records into money truth: what settled, what it cost, what does not match — and never present an estimate as a fact.

## 2 · Business outcome
The chargeable value of the product becomes visible, and the merchant can act on a number they trust.

## 3 · Technical outcome
Settlement ingestion, matching with a confidence rule, a cost engine with fee and tax decomposition, exception queues, and a three-part value statement.

## 4 · Scope and exclusions
In scope: file and API ingestion, normalisation, matching, exceptions, cost attribution, merchant reports, exports. Excluded: automatic recovery actions, provider negotiation, forecasting.

## 5 · Prerequisites
Live or sandbox settlement reports for at least one provider; P8 report surfaces.

## 6 · Dependencies on earlier phases
P6/P7 payment identities; P8 screens.

## 7 · Repositories and modules involved
`settlement_ingest`, `cost_engine`, `reporting`, `platform-web` (M5, M6).

## 8 · Frontend tasks
Settlements view, cost explorer, exception detail, value statement, exports.

## 9 · Backend tasks
Versioned parsers per provider, normaliser, matching engine with tiers, exception taxonomy, attribution job, variance report.

## 10 · Database tasks
`settlement_file`, `settlement_line`, `cost_attribution`, `exception`; parser version per file; immutability of originals.

## 11 · Integration tasks
Provider report APIs where available; secure upload where not; scheduled fetch.

## 12 · Security tasks
Settlement files contain merchant and customer identifiers — scoped access, retention, no export leakage.

## 13 · Testing and QA tasks
Three real months parsed; tolerance check; corrupt file rejection; idempotent re-upload; match-rate measurement on a real month.

## 14 · Tools and technologies
Streaming CSV parsing, checksum storage, scheduled jobs, SQL window functions for matching.

## 15 · Step-by-step implementation activities
1. Collect three months of reports per provider (P9-T01).
2. Write versioned parsers with golden files (P9-T02).
3. Normalise lines and store originals immutably (P9-T03).
4. Implement matching tiers and the 0.95 rule (P9-T04).
5. Build the exception taxonomy and queue (P9-T05).
6. Build fee and tax attribution with rounding rules (P9-T06).
7. Build the variance report and tolerance alert (P9-T07).
8. Build M5, M6 and the three-part value statement (P9-T08).
9. Measure and publish the first-pass match rate (P9-T09).

## 16 · Expected deliverables
Settlement ingest · matching engine · exception queue · cost engine · settlement and cost screens · value statement · exports.

## 17 · Acceptance criteria
≥ 90 % of value matched on first pass for a real month; recomputed cost within ₹1 per batch; no rate-derived figure where settlement data exists; three sections never summed.

## 18 · Risks and mitigations
| Risk | Mitigation |
|---|---|
| Report format changes silently | Versioned parsers; mapping UI; alert on parse failure |
| Fees missing from reports | Fallback to provider API; mark as derived |
| Match threshold missed | Publish shortfall causes; human review path |

## 19 · Responsible roles
Backend lead (accountable) · backend engineer (responsible) · frontend (views) · finance (acceptance).

## 20 · Estimated duration
20 working days.

## 21 · Completion and approval gate
Finance accepts one month of attribution as accurate; technical authority accepts the match rate or its documented cause.

## Task breakdown

| ID | Task | Priority | Deps | Role | Days | Output / acceptance |
|---|---|---|---|---|---|---|
| P9-T01 | Report collection | Critical | P6 | Backend A | 2 | Three months per provider stored immutably |
| P9-T02 | Versioned parsers | Critical | T01 | Backend A | 5 | Golden-file tests; unknown columns flagged |
| P9-T03 | Normalisation and storage | Critical | T02 | Backend A | 3 | Canonical line model; originals hashed |
| P9-T04 | Matching engine | Critical | T03 | Backend B | 6 | Tiers in order; confidence rule enforced |
| P9-T05 | Exception taxonomy | High | T04 | Backend B | 3 | Every exception has a reason and an action |
| P9-T06 | Cost attribution | Critical | T03 | Backend A | 4 | Fee, tax, net; rounding documented |
| P9-T07 | Variance and tolerance | Critical | T06 | Backend B | 2 | Variance report; alert outside tolerance |
| P9-T08 | Settlement and cost screens | High | T04, T06 | Frontend | 4 | Drill-down to line; three-part statement |
| P9-T09 | Match-rate measurement | Critical | T04 | Lead | 1 | Published rate with causes for the shortfall |
