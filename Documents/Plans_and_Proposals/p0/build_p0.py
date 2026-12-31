import csv, os
from datetime import date, timedelta

OUT = os.path.dirname(os.path.abspath(__file__))
T0 = date(2026, 12, 7)

def wdate(w, offset=0):
    d = T0 + timedelta(weeks=w - 1, days=offset)
    return d.strftime("%d %b %Y")

# ---------------------------------------------------------------- capability inventory
# (area, capability, class, reason)
CAPS = [
 ("Payments", "One API to create a payment across providers", "v1", "The product's core promise; P5 builds it against a mock first"),
 ("Payments", "Idempotent create, replay of the original response", "v1", "Duplicate prevention is the reason a merchant switches to us"),
 ("Payments", "Read payment status and history", "v1", "Every screen and every integration needs it"),
 ("Payments", "Customer-initiated verification (rate-limited)", "v1", "The honest answer to an unclear payment"),
 ("Payments", "Cancel before authorisation", "v1", "Allowed transition; after authorisation it becomes a refund"),
 ("Payments", "Payment links and invoices", "post", "Needs pricing, tax and a document template decision"),
 ("Payments", "Partial capture", "post", "Provider-dependent and outside the v1 state machine"),
 ("Payments", "Subscriptions and e-mandates", "post", "A separate lifecycle (mandate registration, debit scheduling)"),
 ("Payments", "Split payments, marketplace settlement", "never", "Would make us a payment aggregator holding funds"),
 ("Payments", "Payouts to third parties", "never", "Fund custody; excluded in the charter and enforced by a CI gate"),
 ("Payments", "Wallet or stored balance", "never", "Custody by another name"),
 ("Payments", "IMPS / NEFT / RTGS initiated by us", "never", "Direct bank connectivity; outside the operating model"),
 ("Payments", "Direct NPCI or bank connectivity", "never", "We reach UPI only through an approved provider"),
 ("Payments", "Issue our own UPI QR", "never", "Only the payee PSP may issue a UPI QR"),
 ("Payments", "Account rotation or VPA pooling", "never", "Explicitly excluded; rejected in ADR-002"),

 ("Routing & permission", "Merchant routing rules: order, allow, deny", "v1", "Deterministic and explainable before intelligent routing"),
 ("Routing & permission", "Permission registry with evidence, scope and expiry", "v1", "Turns a policy into a control the code checks"),
 ("Routing & permission", "Fail-closed gating before capability checks", "v1", "A provider without written permission is not a candidate"),
 ("Routing & permission", "Decision ledger with replay from stored inputs", "v1", "Answers 'why this provider' without reconstruction"),
 ("Routing & permission", "Intelligent routing (success, latency, cost)", "pilot", "Needs real volume before it can beat a fixed order"),
 ("Routing & permission", "Per-method weighting UI", "post", "Only useful once intelligent routing has evidence"),
 ("Routing & permission", "Cost-optimised routing on verified fees", "post", "Blocked until cost is verified, not estimated"),
 ("Routing & permission", "Failover on provider-confirmed failure only", "v1", "Failover on an unknown outcome risks a second charge"),

 ("Providers & credentials", "Two providers at launch: Razorpay, Cashfree", "v1", "Named in the plan; a third is added by runbook"),
 ("Providers & credentials", "Connector capability matrix per provider", "v1", "A connector existing is not evidence a flow works"),
 ("Providers & credentials", "Credential vault with rotation and revocation", "v1", "Platform holds the version of record; engine holds a copy"),
 ("Providers & credentials", "Provider onboarding runbook", "v1", "Onboarding is commercial, permission is written, credentials are issued"),
 ("Providers & credentials", "Third provider integration", "pilot", "After the first two prove the abstraction"),
 ("Providers & credentials", "Merchant-custody credentials (Mode B)", "post", "Deferred by ADR-003; adds six weeks before the first payment"),

 ("UPI", "UPI intent handoff to the customer's app", "v1", "Primary conversion path in the target market"),
 ("UPI", "Provider-issued QR display", "v1", "Fallback where intent fails"),
 ("UPI", "Pending verification with scheduler and lease", "v1", "The one behaviour that decides whether the product is trusted"),
 ("UPI", "UTR as evidence with an attempt cap", "v1", "Evidence, never proof; enforced by an adversarial test"),
 ("UPI", "Manual review queue for unresolved cases", "v1", "Exhaustion must land somewhere with a name"),
 ("UPI", "Daily unresolved report", "v1", "A queue that is empty or explained every morning"),
 ("UPI", "UPI AutoPay / recurring mandates", "post", "Separate mandate lifecycle; not pilot scope"),
 ("UPI", "Status by scraping a consumer app", "never", "Unpermitted and breaks silently; rejected in ADR-002"),

 ("Refunds", "Full refund with idempotency and cap check", "v1", "Partial refunds are out of scope in v1"),
 ("Refunds", "Refund status and ambiguous-response handling", "v1", "Verify before retry; never a second refund"),
 ("Refunds", "Partial refunds", "post", "State machine and provider mapping do not support it yet"),
 ("Refunds", "Refund to an alternate instrument", "never", "The provider decides the instrument; we do not hold funds"),

 ("Reconciliation & cost", "Settlement file ingest (CSV, XLSX) with immutable originals", "v1", "Money truth starts with the provider's own file"),
 ("Reconciliation & cost", "Versioned parsers with an exception queue", "v1", "Unknown columns block the batch rather than being guessed"),
 ("Reconciliation & cost", "Tiered matching: reference, amount+date, operator", "v1", "Confidence, and a named reason for every unmatched line"),
 ("Reconciliation & cost", "Cost attribution: fee, tax, net as separate claims", "v1", "Three numbers a merchant can reconcile themselves"),
 ("Reconciliation & cost", "Variance report with tolerance", "v1", "₹1 per batch; anything outside is blocked for a human"),
 ("Reconciliation & cost", "Settlement ingestion by provider API", "post", "Provider-dependent; file-first is the honest v1"),
 ("Reconciliation & cost", "Historical backfill", "post", "Reconcile forward; earlier periods marked not reconcilable"),
 ("Reconciliation & cost", "GST invoicing / e-invoice", "post", "A compliance product of its own, not a payments feature"),
 ("Reconciliation & cost", "Revenue recognition and accounting export", "post", "Needs finance sign-off on the ledger model"),

 ("Merchant experience", "Dashboard: overview, payments, refunds, detail timeline", "v1", "Every metric drills to a filtered list"),
 ("Merchant experience", "Provider connection, credentials, rotation", "v1", "Self-service is the difference between a tool and a service"),
 ("Merchant experience", "API keys, team roles, key rotation", "v1", "Roles enforced server-side, keys shown once"),
 ("Merchant experience", "Webhook endpoints, delivery log, replay", "v1", "Replay is a first-class action, audited"),
 ("Merchant experience", "CSV export equal to the screen", "v1", "If export and screen disagree, the screen is lying"),
 ("Merchant experience", "Analytics beyond overview, list, detail", "post", "Scope creep flagged in P8; cost views belong to P10"),
 ("Merchant experience", "White-label and custom domain", "post", "Branding decisions and TLS automation"),
 ("Merchant experience", "Mobile SDK", "post", "No demand evidence yet"),

 ("Checkout", "Hosted checkout with seven states", "v1", "Success only after server confirmation"),
 ("Checkout", "Return guard: a forged URL cannot fake success", "v1", "Single-use session token; server state is truth"),
 ("Checkout", "Saved cards or instruments", "post", "Vault is out of scope in v1"),
 ("Checkout", "Multi-language copy (Gujarati, Hindi, English)", "pilot", "Copy reviewed by a non-technical reader before sign-off"),

 ("Admin & operations", "Permission grant, revoke and evidence console", "v1", "Compliance needs a dated record, not a document"),
 ("Admin & operations", "Decision replay and evidence-pack export", "v1", "Audit and dispute support"),
 ("Admin & operations", "Exception queue with assignment and ageing", "v1", "Unresolved money must have an owner"),
 ("Admin & operations", "Support actions: resend, re-verify, refresh", "v1", "Idempotent and audited; no SQL"),
 ("Admin & operations", "Audit search by actor, action, target, date", "v1", "Twenty-four month retention"),
 ("Admin & operations", "Impersonation of a merchant", "never", "No audit-safe version of this exists for us"),
 ("Admin & operations", "Direct database access for support", "never", "A fix that is not a service is a missing service"),

 ("Platform", "Merchant identity, tenancy, MFA, API keys", "v1", "Tenant from token; a query without context throws"),
 ("Platform", "Append-only audit", "v1", "Updates and deletes rejected at the database level"),
 ("Platform", "Merchant webhooks with retry, dead letter, replay", "v1", "At-least-once, stated plainly"),
 ("Platform", "Email notifications to merchants", "v1", "Never on the payment path"),
 ("Platform", "WhatsApp notifications", "post", "Template approval and 24-hour window add a second product"),
 ("Platform", "Status page and SLA reporting", "pilot", "Needed before asking a merchant to depend on us"),
 ("Platform", "Fraud scoring", "post", "Data-dependent; a provider feature before it is ours"),
 ("Platform", "Chargeback automation", "post", "Disputes arrive after volume; manual until then"),
]

# ---------------------------------------------------------------- risks
RISKS = [
 ("R1", "No written provider permission", "No written intent from either provider by W10", "Sponsor",
  "Run as advisory and reconciliation on one provider; ~30 weeks to first revenue", "P3, M3"),
 ("R2", "Legal opinion treats us as a payment aggregator", "Opinion narrows the model", "Compliance",
  "Restrict to reconciliation and cost; defer merchant-facing launch", "P3, M3"),
 ("R3", "UPI connector gaps", "More than three statuses unmappable in P6", "Lead",
  "Custom adapter behind engine_client; +3–4 weeks", "P6, M6"),
 ("R4", "Settlement access limited by merchant plan tier", "No report sample by W14", "Founder",
  "File-first ingest with manual upload; cost marked derived until settled", "P10, M10"),
 ("R5", "Fewer than three pilot merchants", "Fewer than three signed by W24", "Sponsor",
  "Two-merchant pilot with wider intervals; activate the reserve", "P12, M12"),
 ("R6", "A duplicate charge in production", "Any duplicate observed in staging", "Head of Engineering",
  "Stop, fix, post-mortem; M11 reopens. No exception to this rule", "P11, M11"),
 ("R7", "Single frontend engineer on P8", "P8 slips past W22", "Head of Engineering",
  "Second engineer for two weeks, or extend P8 by one week — decided by M2", "P8, M8"),
 ("R8", "Engine bring-up is not reproducible on a clean machine", "Fresh checkout fails to reach a healthy engine", "DevOps",
  "P4 automation is the fix; until then a pinned seed and cache-reset script is carried as a prerequisite", "P1, P4"),
]

# ---------------------------------------------------------------- decision rights
RIGHTS = [
 ("Scope: what is in or out of v1", "Sponsor decides; HoE and Compliance consulted", "Class 1 change, charter amendment"),
 ("Architecture and contracts after M2", "Head of Engineering decides; ADR required", "Class 1 change, ADR + sponsor note"),
 ("Schedule and phase sequencing", "Head of Engineering decides; Sponsor informed", "Class 2 change, plan revision"),
 ("Enabling a provider for production routing", "Compliance decides on evidence; HoE cannot override", "Permission record with evidence reference"),
 ("Production access and deployment", "Head of Engineering; second-person rule", "Audited; no shared credentials"),
 ("Pilot merchant selection", "Sponsor decides; Product consulted", "Signed merchant agreement"),
 ("Launch authorisation", "Sponsor and Compliance jointly; HoE presents evidence", "Signed go-live memo"),
 ("Budget and staffing", "Sponsor", "Change note against the plan"),
]

# ---------------------------------------------------------------- P0 tasks
TASKS = [
 ("0.1", "Capability inventory workshop; every candidate capability listed verbatim", "Founder + HoE", f"§4 inventory, {len(CAPS)} rows", "Complete"),
 ("0.1", "Classify each row v1 / pilot / post / never, with a reason", "Founder + HoE", "§4 class column", "Complete"),
 ("0.1", "Write the exclusions list (payouts, IMPS/NEFT, custody, vault, partial refunds)", "Compliance + Founder", "§3 exclusions register", "Complete"),
 ("0.2", "Define three success measures with thresholds and dates", "Sponsor + HoE", "§5", "Complete"),
 ("0.2", "Decision-rights and escalation matrix", "Sponsor", "§6", "Complete"),
 ("0.3", "Charter draft and review; comments closed", "HoE", "§2", "Complete — for signature"),
 ("0.3", "Initial risk register: eight risks with owner, signal and mitigation", "HoE", "§7", "Complete"),
 ("0.3", "Sign-off and fix T0", "Sponsor, HoE, Compliance", "§10", "Awaiting signatures"),
]

CSS = """
@page { size: A4; margin: 16mm 14mm 15mm 14mm;
  @bottom-left { content: "NELABS · Phase 0 Initiation Pack · v1.0 · Confidential"; font: 7pt Helvetica,Arial; color:#6B7280; }
  @bottom-right { content: "page " counter(page) " of " counter(pages); font: 7pt Helvetica,Arial; color:#6B7280; } }
@page :first { margin: 0; @bottom-left { content: none; } @bottom-right { content: none; } }
* { box-sizing: border-box; }
body { font-family: Helvetica, Arial, sans-serif; font-size: 9.2pt; line-height: 1.42; color:#1F2937; margin:0; }
h1 { font-size: 17pt; font-weight: 800; color:#0B1F3A; margin:0 0 4pt; page-break-before: always; page-break-after: avoid; }
h1.first { page-break-before: avoid; }
h2 { font-size: 10.6pt; font-weight: 700; color:#1E3A5F; margin:11pt 0 4pt; page-break-after: avoid; }
p { margin: 0 0 5pt; text-align: justify; }
ul, ol { margin: 0 0 6pt 13pt; padding:0; } li { margin-bottom: 2pt; }
table { width:100%; border-collapse: collapse; margin: 5pt 0 9pt; font-size: 8pt; }
thead { display: table-header-group; }
th { background:#0B1F3A; color:#fff; text-align:left; padding:3.4pt 4pt; font-size:7.6pt; }
td { border-bottom:0.5pt solid #E5E7EB; padding:3pt 4pt; vertical-align: top; }
tbody tr:nth-child(even) td { background:#FAFBFC; }
tr { page-break-inside: avoid; }
.tag { display:inline-block; font-size:6.8pt; font-weight:700; padding:1pt 5pt; border-radius:7px; }
.v1 { background:#E8F5EE; color:#2F855A; } .pilot { background:#EAF1FB; color:#3B6FB6; }
.post { background:#FDF3E4; color:#B7791F; } .never { background:#FDECEC; color:#C0392B; }
.cover { height: 297mm; padding: 40mm 22mm 20mm; background:#0B1F3A; color:#fff; }
.cover .eyebrow { font-size:8.4pt; letter-spacing:3pt; color:#93B4E0; font-weight:700; }
.cover h1 { color:#fff; font-size:30pt; line-height:1.15; margin:14pt 0 8pt; page-break-before: avoid; }
.cover .sub { font-size:12pt; color:#C7D6EA; max-width:135mm; }
.cover .rule { width:38mm; height:3pt; background:#3B6FB6; margin:12pt 0; }
.cover .meta { margin-top:22mm; font-size:8.4pt; color:#9FB3CC; line-height:1.9; }
.callout { border-left:3pt solid #3B6FB6; background:#F7FAFF; padding:5pt 8pt; margin:7pt 0; font-size:8.8pt; }
.callout.warn { border-color:#C0392B; background:#FEF7F7; }
.grid2 { display:flex; gap:10pt; } .grid2 > div { flex:1; }
.sig { border-bottom:0.7pt solid #374151; height:26pt; }
.small { font-size:7.8pt; color:#6B7280; }
"""

def tag(c):
    return f'<span class="tag {c}">{c}</span>'

def table(headers, rows, widths=None):
    h = "".join('<th%s>%s</th>' % (' style="width:%s"' % widths[i] if widths else "", c) for i, c in enumerate(headers))
    b = "".join("<tr>" + "".join("<td>%s</td>" % c for c in r) + "</tr>" for r in rows)
    return f'<table><thead><tr>{h}</tr></thead><tbody>{b}</tbody></table>'

# ---------------------------------------------------------------- build
parts = []
parts.append(f'''<div class="cover">
  <div class="eyebrow">NELABS · PAYMENTS PLATFORM</div>
  <h1>Phase 0<br>Initiation Pack</h1>
  <div class="rule"></div>
  <div class="sub">Charter, scope and exclusions, capability inventory, success measures, decision rights and the initial risk register — the eight tasks that must close before any engineering work begins.</div>
  <div class="meta">
    Document · NLBS/PAY/ORCH-P0-01<br>
    Version 1.0 · {date(2026,12,3).strftime('%d %B %Y')}<br>
    Baseline · Implementation Plan v2.2<br>
    Gate · M0 — charter signed by sponsor, engineering and compliance<br>
    Status · complete and awaiting signature<br>
    Classification · internal
  </div>
</div>''')

parts.append(f'''<h1 class="first">1 · How to read this pack</h1>
<p>This is the deliverable of Phase 0, not a summary of it. Eight tasks in three stages produced the six artefacts between these covers; the task log in §9 records what was produced against each one, and §10 is the signature page that closes M0.</p>
{table(["Section","Artefact","Closes","Owner"], [
 ("§2","Charter — objective, scope, exclusions, governance","Stage 0.3","Head of Engineering"),
 ("§3","Exclusions register","Stage 0.1","Compliance"),
 ("§4",f"Capability inventory, {len(CAPS)} capabilities classified","Stage 0.1","Founder + HoE"),
 ("§5","Three success measures with thresholds and dates","Stage 0.2","Sponsor"),
 ("§6","Decision rights, change classes and escalation","Stage 0.2","Sponsor"),
 ("§7","Initial risk register — eight risks","Stage 0.3","Head of Engineering"),
 ("§8","T0 calendar and week map","Stage 0.3","Head of Engineering"),
 ("§10","M0 sign-off","M0","Sponsor, HoE, Compliance"),
], widths=["8%","44%","16%","32%"])}
<div class="callout warn"><b>What has and has not happened.</b> No repository, configuration, database, container or credential has been created or modified. Everything in this pack is a decision recorded on paper. The plan forbids engineering work — including environment setup — until M0 is signed.</div>
<h2>1.1 Open items that need a decision at signature</h2>
<p>Four items were found while preparing this pack. They are listed in §9 with a recommendation each; two affect the calendar, one affects task-level execution, one affects the first week of P1. None of them blocks M0 if decided here.</p>''')

parts.append(f'''<h1>2 · Charter</h1>
<p><b>Product.</b> A merchant-side payment platform for Indian businesses: one API, one dashboard and one reconciliation view across providers. It routes only to providers that have given written permission, it shows an unclear payment as unclear rather than as failed, and it never holds, pools or settles merchant funds.</p>
<h2>2.1 Objective</h2>
<p>Give an Indian e-commerce or SMB merchant a defensible answer to three questions it cannot answer today: which provider actually costs less for this transaction, what settled and what did not, and what is still unresolved and who owns it. The platform is judged on money truth and on not creating duplicate charges — not on feature count.</p>
<h2>2.2 In scope for v1</h2>
<ul>
<li>One payment API with idempotency, seven statuses, and payment read/verify.</li>
<li>Routing across two providers, gated by written permission and recorded decisions.</li>
<li>UPI through an approved provider: intent, provider-issued QR, pending verification, UTR as evidence.</li>
<li>Full refunds with ambiguity handling.</li>
<li>Merchant console, hosted checkout, internal admin.</li>
<li>Settlement ingestion, tiered matching, cost attribution, exports.</li>
<li>Audit, tenancy, webhooks out with retry and replay.</li>
</ul>
<h2>2.3 Out of scope — v1</h2>
<p>Payouts to third parties, IMPS/NEFT/RTGS, wallet or stored balance, split payments, marketplace settlement, partial refunds, saved cards, subscriptions and mandates, direct NPCI or bank connectivity, independent QR issuance, account rotation, impersonation, and any form of fund custody. The full register with reasons is §3 and §4.</p>
<h2>2.4 Constraints that are not negotiable</h2>
<ol>
<li>No merchant funds enter the platform. Settlement flows provider → merchant.</li>
<li>No provider is enabled without an active permission record carrying written evidence and an expiry.</li>
<li>An unknown payment outcome is never converted into a failure and never triggers a retry or failover.</li>
<li>Hyperswitch runs unmodified at a pinned version; the platform owns identity, permission, decisions, money truth and every screen.</li>
<li>No engineering work before M0; no provider enabled before M3 and its evidence.</li>
</ol>
<h2>2.5 What success looks like at M12</h2>
<p>Three merchants transacting for thirty consecutive days, zero duplicate charges, zero unknown outcomes reported as failures, written permission on file for every live provider, a legal opinion matching the live model, reconciliation at threshold, cost within tolerance, and runbooks that someone other than their author has used.</p>''')

parts.append(f'''<h1>3 · Exclusions register</h1>
<p>Each exclusion is a decision with a reason and an owner, not a gap. Anything a merchant asks for that appears here is refused by design, and the refusal is quotable.</p>
{table(["Excluded","Why","Enforced by","Reopens if"], [
 ("Payouts and third-party settlement","Fund custody would make us an aggregator under RBI rules","No code path; CI grep fails the build","Never in this operating model"),
 ("IMPS / NEFT / RTGS initiated by us","Direct bank connectivity is outside the model","Absent by construction","Never"),
 ("Wallet, stored balance, ledger of funds","Custody by another name","Absent by construction","Never"),
 ("Split payments and marketplace settlement","Requires holding and apportioning funds","Absent by construction","Never"),
 ("Direct UPI to NPCI or a bank","We reach UPI only through an approved provider","ADR-002; provider-only design","Never"),
 ("Issuing our own UPI QR","Only the payee PSP may issue a UPI QR","Provider-issued QR only","Never"),
 ("Account or VPA rotation and pooling","Explicitly excluded in the plan and ADR-002","Absent by construction","Never"),
 ("Consumer-app status scraping","Unpermitted and breaks silently","Rejected in ADR-002; adversarial test","Never"),
 ("Partial refunds in v1","State machine and provider mapping do not support it yet","Refund cap = captured amount","Post-pilot, with a design note"),
 ("Saved cards and instrument vault","Vault is out of scope in v1","Provider-hosted pages only","Post-pilot, after PCI assessment"),
 ("Subscriptions and e-mandates","A separate mandate lifecycle","Absent by construction","Post-pilot"),
 ("Impersonation of a merchant","No audit-safe version exists for us","No route; access review checks","Never"),
 ("Direct database access for support","A fix that is not a service is a missing service","No production DB credentials issued","Never"),
], widths=["26%","30%","26%","18%"])}
<div class="callout"><b>How a new request is handled.</b> If a merchant asks for something excluded, the answer is the row above, quoted. If the company wants to change an exclusion, it is a Class 1 change: charter amendment, sponsor signature, and an ADR if it touches architecture.</div>''')

# capability inventory
rows = [(a, c, tag(k), r) for a, c, k, r in CAPS]
parts.append(f'''<h1>4 · Capability inventory</h1>
<p>Every capability proposed for the product, classified once. The class decides whether it can appear in a phase at all: <b>v1</b> is built before launch, <b>pilot</b> is built if evidence supports it during the pilot, <b>post</b> is recognised and deferred, <b>never</b> is refused by design and appears in §3.</p>
{table(["Area","Capability","Class","Reason"], rows, widths=["15%","38%","8%","39%"])}''')

parts.append(f'''<h1>5 · Success measures</h1>
<p>Three measures, each with a threshold, a date and a source of evidence. These are the numbers the project is judged by; everything else is a milestone.</p>
{table(["ID","Measure","Threshold","By","Evidence","Owner"], [
 ("S1","Pilot merchants transacting for thirty consecutive days with no duplicate charge",
  "3 merchants · 30 days · 0 duplicates","W40 · 10 Sep 2027","Pilot report plus audit query","Sponsor"),
 ("S2","Settlement value matched on first pass, and recomputed cost within tolerance",
  "≥90% of value · within ₹1 per batch","W27 · 11 Jun 2027","Reconciliation run and cost report","Finance + HoE"),
 ("S3","Merchants run themselves: support resolved without engineering, and fast time-to-first-payment",
  "≥80% resolved without engineering · median ≤1 day to first payment","W40 · 10 Sep 2027","Support log and onboarding timestamps","Product"),
], widths=["5%","32%","24%","14%","17%","8%"])}
<h2>5.1 Why these three, and no others</h2>
<p>S1 is the only measure that proves the product works commercially. S2 is the only measure that proves the intelligence is real rather than a restatement of the provider's own report. S3 is the only measure that proves the product does not need us in the loop to be useful — which is what makes it a product rather than a service.</p>
<div class="callout warn"><b>What is deliberately not a success measure.</b> Routing uplift is not measured to launch, because the pilot's baseline runs with routing disabled and thirty days is too short to attribute a gain honestly. It is reported as an observation in the pilot report, not as a target.</div>''')

parts.append(f'''<h1>6 · Governance and decision rights</h1>
<p>One name per decision. Where two names appear, the first decides and the second must be consulted before the decision is recorded.</p>
{table(["Decision","Who decides","How it is recorded"], [ (a, b, c) for a, b, c in RIGHTS ], widths=["34%","38%","28%"])}
<h2>6.1 Change classes</h2>
{table(["Class","What it covers","Approver","Record"], [
 ("1","Scope, frozen contract, architecture, launch date, anything that changes a gate","Sponsor + Head of Engineering","ADR plus charter amendment"),
 ("2","Sequencing or effort inside the current plan","Head of Engineering","Plan revision note, sponsor informed"),
 ("3","Task detail inside a stage","Phase lead","Task log entry"),
], widths=["8%","50%","20%","22%"])}
<h2>6.2 Cadence</h2>
<ul>
<li><b>Weekly</b> — plan status against the current phase, risks with a signal, decisions needed. Thirty minutes, standing.</li>
<li><b>At every gate</b> — evidence review against the sign-off checks in the plan, then the approver signs or refuses. A gate is not a status meeting.</li>
<li><b>Monthly</b> — spend and schedule against the plan, plus a re-read of R1–R8. The sponsor owns this one.</li>
<li><b>Ad hoc, within a day</b> — S1-class defect (duplicate charge, cross-tenant exposure, false success). War room, rollback if needed, post-mortem within five working days.</li>
</ul>
<h2>6.3 Escalation</h2>
<p>A blocked task escalates to its phase lead the same day, to the Head of Engineering within one working day, and to the sponsor within two. Items that cannot be resolved by the named owner are Class 1 by definition — they change scope or date, and the charter says who signs that.</p>''')

parts.append(f'''<h1>7 · Initial risk register</h1>
<p>Eight risks, each with a signal that is observable rather than felt, and a response that is priced. This register is reviewed monthly and at every gate.</p>
{table(["#","Risk","Signal","Owner","Response","Phase"], [(a,b,c,d,e,f) for a,b,c,d,e,f in RISKS], widths=["5%","24%","20%","13%","30%","8%"])}
<h2>7.1 The two that can end the project</h2>
<p><b>R1</b> — without written permission the product cannot route, and the fallback is a reconciliation product on a single provider. The signal is dateable: no written intent from either provider by week 10. <b>R2</b> — if counsel classifies us as an aggregator, the merchant-facing launch stops. Both are tracked from week one precisely because they are outside engineering's control and inside the sponsor's.</p>
<div class="callout warn"><b>R6 is different.</b> A duplicate charge in production is not a risk to manage; it is a stop condition. The response is not mitigation but a halt, a fix and a post-mortem, and M11 reopens.</div>''')

parts.append(f'''<h1>8 · T0 and the week map</h1>
<p>T0 is fixed at <b>Monday 7 December 2026</b>. Every date in the plan is derived from it; W40 begins 6 September 2027 and the expected elapsed duration is forty weeks. Dates below are the starts of the weeks that matter for planning conversations, not a task schedule.</p>
{table(["Week","Starts","Phase","Gate"], [
 ("W01", wdate(1), "P0 Initiation; P3 legal and provider tracks open", "M0"),
 ("W02", wdate(2), "P1 Repository assessment", ""),
 ("W03", wdate(3), "P1 closes; P2 begins", "M1"),
 ("W06", wdate(6), "P2 closes; P4 environment begins", "M2"),
 ("W08", wdate(8), "P4 closes; P5 core platform begins", "M4"),
 ("W09", wdate(9), "P3 legal and permission closes", "M3"),
 ("W12", wdate(12), "P5 closes; P6 engine integration begins", "M5"),
 ("W16", wdate(16), "P6 closes; P7 UPI begins", "M6"),
 ("W19", wdate(19), "P7 closes; P8 experience begins", "M7"),
 ("W22", wdate(22), "P9 admin opens alongside P8", ""),
 ("W23", wdate(23), "P8 closes in staging", "M8"),
 ("W24", wdate(24), "P9 closes; P10 reconciliation begins", "M9"),
 ("W27", wdate(27), "P10 closes", "M10"),
 ("W30", wdate(30), "P11 testing and security closes", "M11"),
 ("W31", wdate(31), "P12 production readiness and baseline begins", ""),
 ("W35", wdate(35), "28-day baseline closes; routing enabled", ""),
 ("W40", wdate(40), "30-day measurement closes; pilot report and launch", "M12"),
], widths=["8%","16%","52%","24%"])}
<h2>8.1 The one calendar question in this pack</h2>
<p>The plan labels P12 as <b>9 weeks · W31–W40</b>. Inclusive, W31 to W40 is ten weeks. The forty-week total is consistent with ten, so the label is the error. <b>Recommendation:</b> adopt W31–W40 as ten weeks, keep the forty-week total, and correct the phase label at M2 when the plan is next revised. The alternative — a nine-week P12 — moves launch to 3 September 2027 and requires cutting three days from the baseline work, which is the wrong end of the plan to compress.</p>''')

parts.append(f'''<h1>9 · Execution log and open items</h1>
<h2>9.1 The eight tasks</h2>
{table(["Task","What was done","Owner","Output","Status"], [(a,b,c,d,e) for a,b,c,d,e in TASKS], widths=["6%","44%","16%","24%","10%"])}
<h2>9.2 Open items requiring a decision</h2>
{table(["#","Item","Recommendation","Decide by"], [
 ("O1","P12 is labelled 9 weeks but spans W31–W40, which is ten","Adopt ten weeks; keep the 40-week total; correct the label at M2","M0 signature"),
 ("O2","P8 carries 35 person-days with one frontend engineer","Add a second frontend engineer for two weeks, or extend P8 by one week. Deciding now protects M8","M2"),
 ("O3","The 114-task engineering register (37 documents) is referenced but not in the plan PDF","Reconstruct task IDs, dependencies and acceptance criteria from the stage text before P1 closes","W02"),
 ("O4","The build machine has no Rust toolchain, and P1 stage 1.2 assumes a bootable engine","Treat engine bring-up as P1 day 1 with a written seed-and-cache-reset procedure; it is not environment work that M0 forbids, it is assessment evidence","W02"),
 ("O5","Three rows of the G.3 estimation table disagree with the stage sums: P1 9 vs 10, P4 11 vs 10, P12 58 vs 55 person-days","Correct G.3 before it is used for capacity planning; none changes a calendar conclusion","M2"),
], widths=["5%","42%","40%","13%"])}
<div class="callout"><b>None of O1–O5 changes the architecture or the scope.</b> They are bookkeeping and capacity questions, and they are recorded here rather than carried in someone's head.</div>''')

parts.append(f'''<h1>10 · M0 sign-off</h1>
<p>M0 passes when the charter is signed by the sponsor, the Head of Engineering and compliance. No engineering work — including environment setup, repository creation or container bring-up — begins before the signatures below carry dates.</p>
<table style="margin-top:10pt"><thead><tr><th style="width:22%">Approver</th><th style="width:26%">Name</th><th style="width:26%">Signature</th><th style="width:13%">Date</th><th>Decision</th></tr></thead><tbody>
<tr><td><b>Sponsor</b><br><span class="small">Accountable for scope and commercial outcome</span></td><td class="sig"></td><td class="sig"></td><td class="sig"></td><td>Approve / Refuse</td></tr>
<tr><td><b>Head of Engineering</b><br><span class="small">Accountable for architecture and delivery</span></td><td class="sig"></td><td class="sig"></td><td class="sig"></td><td>Approve / Refuse</td></tr>
<tr><td><b>Compliance</b><br><span class="small">Accountable for regulatory position and permission evidence</span></td><td class="sig"></td><td class="sig"></td><td class="sig"></td><td>Approve / Refuse</td></tr>
</tbody></table>
<h2>10.1 What signature asserts</h2>
<ol>
<li>The scope in §2.2 is what will be built, and everything in §2.3 and §3 is refused.</li>
<li>The three success measures in §5 are the definition of having succeeded.</li>
<li>The decision rights in §6 are accepted, including that compliance alone can refuse to enable a provider.</li>
<li>The eight risks in §7 are owned by the names beside them.</li>
<li>T0 is <b>7 December 2026</b>, and the forty-week expected elapsed duration runs to <b>10 September 2027</b>.</li>
<li>O1–O5 are accepted as open, with the decisions due at the points named.</li>
</ol>
<h2>10.2 On signature, M0 closes and W01 opens</h2>
<p>P1 begins on the next working day with repository assessment, and the legal brief and the two provider requests are lodged in the same week — because those two clocks run for six to ten weeks regardless of how fast we build.</p>
<p style="margin-top:14pt" class="small">Phase 0 pack · NLBS/PAY/ORCH-P0-01 v1.0 · generated from a single capability model, so the inventory, exclusions and risk register cannot drift apart. Prepared {date(2026,12,3).strftime('%d %B %Y')}.</p>''')

html = f'<!doctype html><html><head><meta charset="utf-8"><title>Nelabs Phase 0 Initiation Pack v1.0</title><style>{CSS}</style></head><body>' + "".join(parts) + "</body></html>"
open(os.path.join(OUT, "PHASE_0_INITIATION_PACK_v1.0.html"), "w").write(html)
print("html:", len(html), "| capabilities:", len(CAPS), "| risks:", len(RISKS))

# CSVs
def w(name, header, rows):
    with open(os.path.join(OUT, name), "w", newline="") as f:
        c = csv.writer(f); c.writerow(header); c.writerows(rows)
    print(name, len(rows), "rows")
w("CAPABILITY_INVENTORY.csv", ["area","capability","class","reason"], CAPS)
w("RISK_REGISTER.csv", ["id","risk","signal","owner","response","phase"], RISKS)
w("DECISION_RIGHTS.csv", ["decision","who_decides","how_recorded"], RIGHTS)
w("EXCLUSIONS.csv", ["excluded","why","enforced_by","reopens_if"], [
 ("Payouts and third-party settlement","Fund custody makes us an aggregator","No code path; CI grep","Never"),
 ("IMPS / NEFT / RTGS initiated by us","Direct bank connectivity outside the model","Absent by construction","Never"),
 ("Wallet, stored balance","Custody by another name","Absent by construction","Never"),
 ("Split payments, marketplace","Requires holding and apportioning funds","Absent by construction","Never"),
 ("Direct UPI to NPCI or a bank","Reach UPI only through an approved provider","ADR-002","Never"),
 ("Issuing our own UPI QR","Only payee PSP may issue","Provider-issued QR only","Never"),
 ("Account or VPA rotation","Excluded in plan and ADR-002","Absent by construction","Never"),
 ("Consumer-app status scraping","Unpermitted, breaks silently","Adversarial test","Never"),
 ("Partial refunds in v1","State machine not designed for it","Refund cap = captured","Post-pilot"),
 ("Saved cards and vault","Out of scope in v1","Provider-hosted pages","Post-pilot"),
 ("Subscriptions and mandates","Separate mandate lifecycle","Absent","Post-pilot"),
 ("Impersonation","No audit-safe version","No route","Never"),
 ("Direct DB access for support","A missing service, not a shortcut","No prod credentials","Never"),
])
w("SUCCESS_MEASURES.csv", ["id","measure","threshold","by","evidence","owner"], [
 ("S1","Pilot merchants transacting 30 consecutive days, no duplicate charge","3 merchants, 30 days, 0 duplicates","W40 10 Sep 2027","Pilot report + audit query","Sponsor"),
 ("S2","Settlement value matched first pass; recomputed cost within tolerance","≥90% value; ₹1 per batch","W27 11 Jun 2027","Reconciliation run + cost report","Finance + HoE"),
 ("S3","Merchants self-serve; fast time to first payment","≥80% resolved without engineering; median ≤1 day","W40 10 Sep 2027","Support log + onboarding timestamps","Product"),
])
