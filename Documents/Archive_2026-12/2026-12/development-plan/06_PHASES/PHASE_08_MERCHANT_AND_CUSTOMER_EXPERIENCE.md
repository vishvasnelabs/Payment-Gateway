# PHASE 08 · MERCHANT AND CUSTOMER EXPERIENCE

| | |
|---|---|
| **Duration** | 5 weeks · W18–W22 |
| **Owner** | Frontend lead |
| **Gate** | A merchant can operate the product and a customer can pay, both in staging |
| **Status** | Not started · Actual completion: pending |

## 1 · Phase objective
Build the two surfaces the product is judged by: the merchant's console and the customer's checkout. Separate applications, separate audiences, no shared admin surface.

## 2 · Business outcome
The product can be demonstrated to a merchant without an engineer narrating, and paid without a form.

## 3 · Technical outcome
Eleven merchant screens and a seven-state checkout, backed by real APIs, with role enforcement and export fidelity.

## 4 · Scope and exclusions
In scope: merchant dashboard (overview, payments, detail, refunds, providers, keys, webhooks, team, audit) and hosted checkout. Excluded: internal admin (P10), reconciliation views (P9), mobile app.

## 5 · Prerequisites
P5/P6/P7 APIs; design tokens; the P2 screen inventory.

## 6 · Dependencies on earlier phases
P5 for payments, P6 for providers, P7 for UPI states.

## 7 · Repositories and modules involved
`platform-web` (merchant app and checkout route); `reporting` read APIs.

## 8 · Frontend tasks
Design system, eleven screens, checkout with seven states, accessibility, bundle budget, empty/error states, exports.

## 9 · Backend tasks
Read APIs for lists, aggregates, detail; refund action; webhook endpoint management; export endpoints.

## 10 · Database tasks
Daily aggregate table for overview; indexes for filters; no new domains.

## 11 · Integration tasks
Checkout session issuance; return-URL confirmation; webhook delivery log surface.

## 12 · Security tasks
Server-side role checks, one-time key reveal, no secrets in the browser, no PAN fields.

## 13 · Testing and QA tasks
Role matrix per mutation; export reconciliation; checkout forged-return and timeout; 100k-row performance; accessibility audit.

## 14 · Tools and technologies
Next.js App Router, TypeScript, the shared component library, Playwright for journeys.

## 15 · Step-by-step implementation activities
1. Build the design system and fixtures (P8-T01).
2. Build overview, payments list and payment detail (P8-T02).
3. Build refunds and the verification action (P8-T03).
4. Build provider accounts, keys, webhooks and team (P8-T04).
5. Build the checkout states and UPI handoff (P8-T05).
6. Implement return-URL confirmation and unknown state (P8-T06).
7. Wire role matrix and exports (P8-T07).
8. Accessibility, bundle budget, device matrix (P8-T08).
9. Record a merchant walkthrough as the gate evidence (P8-T09).

## 16 · Expected deliverables
Merchant dashboard · hosted checkout · design system · exports · accessibility report.

## 17 · Acceptance criteria
Every screen has five states; totals drill to transactions; viewer cannot mutate; export equals the aggregate; checkout never shows success without server confirmation; JS budget met.

## 18 · Risks and mitigations
| Risk | Mitigation |
|---|---|
| Screens built against changing APIs | Fixtures from the frozen contract; contract tests |
| Analytics scope creeps in | M1–M3 only; cost views belong to P9 |
| Checkout copy misleads | Copy reviewed with a non-technical reader |

## 19 · Responsible roles
Frontend lead (accountable) · frontend engineer (responsible) · backend (read APIs) · product (copy).

## 20 · Estimated duration
25 working days, overlapping P7 by two weeks.

## 21 · Completion and approval gate
A merchant completes a real sandbox payment and reconciles it on their own dashboard, unaided.

## Task breakdown

| ID | Task | Priority | Deps | Role | Days | Output / acceptance |
|---|---|---|---|---|---|---|
| P8-T01 | Design system and fixtures | Critical | P2 | Frontend | 4 | Components documented; 100k-row fixture set |
| P8-T02 | Overview, list, detail | Critical | T01 | Frontend | 7 | Every metric drills to a filtered list |
| P8-T03 | Refunds and verify action | Critical | P6 | Frontend + BE | 3 | Refund succeeds; verify is rate-limited and audited |
| P8-T04 | Providers, keys, webhooks, team | Critical | P6 | Frontend | 6 | Rotation and replay possible without support |
| P8-T05 | Checkout states and UPI handoff | Critical | P7 | Frontend | 6 | Seven states implemented; QR and intent work |
| P8-T06 | Return guard and unknown state | Critical | T05 | Frontend + BE | 3 | Forged URL cannot fake success |
| P8-T07 | Role matrix and exports | Critical | T02 | Frontend + BE | 3 | Viewer blocked server-side; export equals screen |
| P8-T08 | Accessibility, budget, devices | High | T05 | Frontend | 2 | Audit clean; ≤200 KB; four devices pass |
| P8-T09 | Merchant walkthrough | High | T02–T08 | Product | 1 | Recorded session with no engineer present |
