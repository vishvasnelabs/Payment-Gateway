# PHASE 08 · MERCHANT AND CUSTOMER EXPERIENCE

| | |
|---|---|
| **Duration** | 5 weeks · W19–W23 |
| **Owner** | Frontend lead |
| **Gate** | M8 — merchant self-service and checkout live in staging |
| **Status** | Not started · Actual completion: pending |

## 1 · Objective
Build the two surfaces the product is judged by — the merchant's console and the customer's checkout — as separate applications with separate audiences.

## 2 · Business outcome
The platform can be demonstrated without an engineer narrating, and paid without a form.

## 3 · Technical outcome
Eleven merchant screens and a seven-state checkout backed by real APIs, with role enforcement, export fidelity and a hard performance budget.

## 4 · Scope
Merchant dashboard (overview, payments, detail, refunds, providers, keys, webhooks, team, audit) and hosted checkout.

## 5 · Exclusions
Internal console (P9), reconciliation and cost views (P10), mobile app, white-label theming beyond fixed slots.

## 6 · Prerequisites
P5/P6/P7 APIs; design tokens; the P2 screen inventory.

## 7 · Dependencies
P5 (payments), P6 (providers), P7 (UPI states).

## 8 · Repositories and modules
`platform-web` (merchant app and checkout route); `reporting` read APIs.

## 9 · Frontend tasks
Design system; eleven screens; checkout with seven states; five states per screen; accessibility; bundle budget; exports.

## 10 · Backend tasks
Read APIs for lists, aggregates and detail; refund action; webhook endpoint management; export endpoints; checkout session issuance.

## 11 · Database tasks
Daily aggregate table for the overview; indexes for filters; no new domains.

## 12 · Integration tasks
Checkout session binding and expiry; return-URL server confirmation; webhook delivery log surface.

## 13 · Security tasks
Server-side role checks on every mutation; one-time key reveal; no secrets in the browser; no card fields; single-use session tokens.

## 14 · Testing and QA
Role matrix per mutation; export reconciliation; forged return URL; timeout and unknown state; 100k-row performance; accessibility audit; four devices.

## 15 · Tools and technologies
Next.js App Router, TypeScript, shared component library, Playwright.

## 16 · Step-by-step activities
1. Design system and fixtures (P8-T01).
2. Overview, payments list, payment detail (P8-T02).
3. Refunds and the verification action (P8-T03).
4. Providers, keys, webhooks, team (P8-T04).
5. Checkout states and UPI handoff (P8-T05).
6. Return guard and unknown state (P8-T06).
7. Role matrix and exports (P8-T07).
8. Accessibility, budget, device matrix (P8-T08).
9. Record a merchant walkthrough as gate evidence (P8-T09).

## 17 · Deliverables
Merchant dashboard · hosted checkout · design system · exports · accessibility and performance reports.

## 18 · Acceptance criteria
Every screen has five states; numbers drill to transactions; viewer cannot mutate anything, enforced server-side; export equals the aggregate; checkout never shows success without server confirmation; JS budget met.

## 19 · Risks and mitigations
| Risk | Mitigation |
|---|---|
| Screens built against moving APIs | Fixtures from the frozen contract; contract tests |
| Analytics scope creeps in | M1–M3 only; cost views belong to P10 |
| Checkout copy misleads | Reviewed by a non-technical reader before sign-off |

## 20 · Responsible roles
Frontend lead (accountable) · frontend engineer (responsible) · backend (read APIs) · product (copy).

## 21 · Estimated duration
25 working days, overlapping P7 by two weeks.

## 22 · Completion and approval gate
**M8** — a merchant completes a sandbox payment and reconciles it on their own dashboard, unaided, in a recorded session.

## Task breakdown

| ID | Task | Module / repo | Pri | Deps | Role | Days | Output / acceptance |
|---|---|---|---|---|---|---|---|
| P8-T01 | Design system and fixtures | platform-web | Critical | P2 | Frontend | 4 | Components documented; 100k-row fixture set |
| P8-T02 | Overview, list, detail | platform-web | Critical | T01 | Frontend | 7 | Every metric drills to a filtered list |
| P8-T03 | Refunds and verify action | platform-web + API | Critical | P6 | Frontend + BE | 3 | Refund succeeds; verify rate-limited and audited |
| P8-T04 | Providers, keys, webhooks, team | platform-web | Critical | P6 | Frontend | 6 | Rotation and replay possible without support |
| P8-T05 | Checkout states and UPI handoff | platform-web/checkout | Critical | P7 | Frontend | 6 | Seven states implemented; QR and intent work |
| P8-T06 | Return guard and unknown state | checkout + API | Critical | T05 | Frontend + BE | 3 | Forged URL cannot fake success |
| P8-T07 | Role matrix and exports | platform-web + API | Critical | T02 | Frontend + BE | 3 | Viewer blocked server-side; export equals screen |
| P8-T08 | Accessibility, budget, devices | platform-web | High | T05 | Frontend | 2 | Audit clean; ≤200 KB; four devices pass |
| P8-T09 | Merchant walkthrough | docs | High | T02–T08 | Product | 1 | Recorded session with no engineer present |
