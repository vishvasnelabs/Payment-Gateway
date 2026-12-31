# Revision Report — Implementation Plan v2.2

**From:** v2.1 (32 pages) · **To:** v2.2 (29 pages) · **Date:** 2026-12-03
**Scope:** targeted revision. Structure, six parts, 13 phases, 51 stages, milestones M0–M12, decisions D1–D8 and the visual design are unchanged.

---

## 1. Changes made

| # | Change | Where |
|---|---|---|
| 1 | Credential architecture written down: where secrets live, why the engine holds a second ciphertext, rotation, revocation, failure paths and the limit of our guarantee | Part C, new page |
| 2 | Event ownership table (12 events) with authoritative system, platform action and duplicate handling | Part C |
| 3 | State transition rules: allowed, prohibited, who may initiate, late events, conflicts, unknown resolution, audit retention | Part C |
| 4 | Event contract envelope (11 fields) with delivery, retry and replay semantics | Part C |
| 5 | Six sequence walkthroughs: success, timeout, duplicate request, permission revoked, no return from the UPI app, ambiguous refund | Part C, new page |
| 6 | UPI Gateway four behaviours mapped to repository files, our implementation location and required tests | Part G.1 |
| 7 | Rejected UPI Gateway capabilities with what is lost by not deploying it | Part G.1.1 |
| 8 | Sandbox → production ladder and a seven-item production authorisation checklist | Part G.2 |
| 9 | Estimation reconciliation: person-days vs calendar vs people, per phase; flagged P8 frontend load | Part G.3 |
| 10 | Phase 12 nine-week fit, activity by activity | Part G.3.1 |
| 11 | Phase 1 evidence register: repository, file, observed behaviour, evidence class, implication | Part G.4 |
| 12 | Security and PCI DSS responsibility matrix across platform, engine and provider | Part G.5 |
| 13 | UPI status source-of-truth table; UTR explicitly non-authoritative | Part G.6 |
| 14 | Reconciliation edge cases and pilot entry/exit criteria | Part G.7 |
| 15 | Version corrected to v2.2 throughout; revision history added | Cover, headers, footers, G.8 |

## 2. Sections updated

- **Part A** — version line added under the cover subtitle; no content removed.
- **Part C** — extended with four new sections and one diagram page; the original architecture page is unchanged.
- **Part E / F** — untouched.
- **Phases 0–12** — untouched: same stages, same task bullets, same milestone boxes.
- **New Part G** — eight annexes, clearly labelled as additions.

## 3. New tables and diagrams

Seven tables in Part C (credentials, options, rotation, events, transitions, contract fields, plus the existing ownership table), and eight in Part G (UPI mapping, rejections, sandbox ladder, authorisation checklist, estimation, Phase 12 fit, evidence register, PCI matrix, UPI status, pilot criteria — thirteen in total).
Six ASCII sequence diagrams, one per scenario, each showing actors, persistence points, timeout behaviour and final status.

## 4. Decisions that remain open

| ID | Question | Owner | Needed by |
|---|---|---|---|
| O1 | P8 frontend capacity: add a second frontend engineer for two weeks, or extend P8 by one week | Head of Engineering | Before P8 starts |
| O2 | Whether Mode A credential custody (engine holds an encrypted copy) is acceptable to each pilot merchant | Founder | Before the pilot |
| O3 | PCI DSS attestation route (SAQ-A vs A-EP) for the hosted-checkout flow | Compliance + QSA | Before P12 |
| O4 | Breach-notification timeline under DPDP as it applies to us | Counsel | Before P12 |

## 5. Items requiring approval

1. **Credential model A** — platform vault authoritative, engine holds an encrypted copy. This resolves the v2.1 ambiguity; it does not change D1.
2. **The P8 capacity decision** (O1), because it affects the 40-week baseline by one week if the extension is chosen.
3. **Part G adoption** as the technical annex to the plan — no phase or milestone changes.

## 6. Claims that could not be verified

| Claim | Status | Note |
|---|---|---|
| Dynamic credential injection into the engine | **Not found** | No such mechanism located in the inspected build; documented as a limitation, not an assumption |
| Whether the engine can decrypt connector credentials without our key | **Unverified** | Its key manager is internal; we did not trace the full decrypt path |
| Exact production behaviour of provider sandbox vs live | **Unverified** | Cannot be established without live access; P6 fixtures and P12 checks cover it |
| Settlement file formats per provider | **Partially verified** | Formats known only by sample, not by specification |
| PCI scope conclusion | **Requires qualified review** | Written as a recommendation, explicitly not a compliance determination |

All repository facts carry a commit and file reference in G.4: Hyperswitch `6eaaaa2` / `2026.11.11.1-hotfix12`; UPI Gateway `0983140` / `latest-main`.

---

## Files

- `PAYMENT_PLATFORM_IMPLEMENTATION_PLAN_v2.2_2026-12-03.pdf` — 29 pages
- `implementation_plan_v2.2_source.html` — editable source
- `REVISION_REPORT_v2.2_2026-12-03.md` — this document

v2.1 remains unchanged at `Documents/PAYMENT_PLATFORM_IMPLEMENTATION_PLAN_v2.1_2026-12-03.pdf`.
