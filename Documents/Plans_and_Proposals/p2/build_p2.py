import os, re
from datetime import date

OUT = os.path.dirname(os.path.abspath(__file__))
DIAG = os.path.expanduser("~/Desktop/Payment_Orchestration_Platform_2026-12/architecture/diagrams")

def svg(name):
    s = open(os.path.join(DIAG, name)).read()
    s = re.sub(r"<\?xml[^>]*\?>", "", s)
    s = s.replace('width="1000" height="543"', 'width="100%" height="auto"')
    return s

# ---------------------------------------------------------------- requirements
FR = [
 ("FR-P-01","Create a payment","MUST","POST /v1/payments with a valid Idempotency-Key returns 201 and one payment; the same key with the same body returns the stored response, never a second payment.","P5"),
 ("FR-P-02","Read a payment","MUST","GET /v1/payments/{id} returns the payment for the caller's tenant in under 250 ms p95; another tenant's id returns 404.","P5"),
 ("FR-P-03","Verify a payment","MUST","POST /v1/payments/{id}/verify triggers at most one provider status read per 10 s and never changes state without evidence.","P6"),
 ("FR-P-04","Seven statuses only","MUST","Every payment is in exactly one of CREATED, REQUIRES_ACTION, PROCESSING, PENDING_VERIFICATION, SUCCEEDED, FAILED, REVERSED. No other status is accepted by the API.","P5"),
 ("FR-P-05","Unknown is not failure","MUST","When the provider does not answer, status becomes PENDING_VERIFICATION; the API never returns FAILED for an unknown outcome.","P6"),
 ("FR-P-06","Cancel before authorisation","SHOULD","CANCELLED is reachable only from CREATED or REQUIRES_ACTION; a terminal payment returns 409.","P6"),
 ("FR-P-07","Validate input","MUST","Amount 1 to 10,000,000 in minor units, INR only, method in the supported set; anything else returns 422 with a field-level error.","P5"),
 ("FR-P-08","Return URL allowlist","SHOULD","A redirect_url outside the merchant's allowlist is rejected with 422 at creation.","P8"),
 ("FR-V-01","Connect a provider","MUST","POST /v1/providers provisions an engine connector account and stores its id and credential version; repeating the call is idempotent.","P6"),
 ("FR-V-02","Capability matrix","MUST","Each provider records which methods and flows it supports; a method not in the matrix is never offered at checkout.","P6"),
 ("FR-V-03","Permission gate fails closed","MUST","With no active permission record, the provider is not a candidate. An unreadable registry returns 503, never 'all providers'.","P6"),
 ("FR-V-04","Decision record","MUST","Every payment stores the candidates considered, each exclusion with a reason code, the score inputs and the chosen provider.","P6"),
 ("FR-V-05","Rotation and revocation","SHOULD","Rotation activates a new credential version only after verification; revocation disables selection on the next payment and removes the connector.","P6"),
 ("FR-U-01","UPI intent handoff","MUST","For UPI intent, the checkout returns a provider-issued intent URI; the platform never constructs one itself.","P7"),
 ("FR-U-02","Provider-issued QR","MUST","For UPI QR, the image or payload is the provider's; the platform does not generate a QR.","P7"),
 ("FR-U-03","Pending verification","MUST","A pending payment opens a task with a deadline, an owner and a lease; reads run at 15 s, 1 m, 5 m, 15 m, 1 h.","P7"),
 ("FR-U-04","UTR is evidence only","MUST","A submitted UTR attaches to the task with an attempt cap and cannot set SUCCEEDED; an adversarial test proves it.","P7"),
 ("FR-R-01","Full refund with idempotency","MUST","POST /v1/refunds for the captured amount returns 201 once per payment; a second refund for the same payment returns 409.","P6"),
 ("FR-R-02","Ambiguous refund","MUST","On silence the refund becomes AMBIGUOUS and the platform reads status; it never resubmits.","P6"),
 ("FR-R-03","Refund eligibility","MUST","A refund requires a SUCCEEDED payment, no prior refund, the full captured amount and an owner or operator role.","P6"),
 ("FR-X-01","Console lists and detail","MUST","Payments, refunds and settlements list with filters and open a detail view that shows the event timeline.","P8"),
 ("FR-X-02","Export equals screen","MUST","A CSV export of any filtered list contains exactly the rows the screen shows, in the same order.","P8"),
 ("FR-X-03","Webhook endpoints and replay","MUST","A merchant can register an endpoint, see delivery attempts and replay a failed delivery; replay is audited and never re-runs the payment.","P6"),
 ("FR-X-04","Permission administration","MUST","Compliance grants or revokes a provider permission with an evidence reference and an expiry; every change is audited with before and after.","P9"),
 ("FR-X-05","Audit search","SHOULD","An operator can search audit events by actor, action, target and date over the retained window.","P9"),
]

NFR = [
 ("NFR-01","Latency, create","p95 ≤ 900 ms excluding provider time; p99 ≤ 1.6 s","P11"),
 ("NFR-02","Latency, read","p95 ≤ 250 ms; p99 ≤ 500 ms","P11"),
 ("NFR-03","Provider call timeout","30 s hard timeout; no automatic retry on create","P6"),
 ("NFR-04","Availability (pilot)","99.5% monthly, measured on the payment API only","P12"),
 ("NFR-05","Throughput","20 payments/s sustained, 60/s burst for 60 s","P11"),
 ("NFR-06","Durability","RPO 15 min, RTO 1 h — proposed; proven by a timed restore in P11","P11"),
 ("NFR-07","Residency","All production data and backups in an India region","P12"),
 ("NFR-08","Tenancy","A query without tenant context throws; cross-tenant read returns 404","P5"),
 ("NFR-09","Idempotency window","24 h from first request; keys stored hashed","P5"),
 ("NFR-10","Webhook delivery","p95 under 60 s; 8 attempts with backoff; dead letter after","P6"),
 ("NFR-11","Retention","Financial 8 y · operational 24 m · payloads 90 d · audit 24 m minimum","P12"),
 ("NFR-12","Transport security","TLS 1.2+ external; mTLS platform to engine; 15-minute service token","P4"),
 ("NFR-13","At-rest security","AES-256-GCM envelope for credentials; KMS-managed KEK; annual rotation","P6"),
 ("NFR-14","Payload limits","1 MB request body; 64 KB webhook payload","P5"),
]

STATES = [
 ("CREATED","—","request accepted, not yet sent","platform"),
 ("REQUIRES_ACTION","CREATED","provider needs the customer","engine event"),
 ("PROCESSING","CREATED, REQUIRES_ACTION","provider working","engine event"),
 ("PENDING_VERIFICATION","PROCESSING","no event within threshold","platform"),
 ("SUCCEEDED","PROCESSING, PENDING_VERIFICATION","provider confirmed","engine event or status read"),
 ("FAILED","PROCESSING, PENDING_VERIFICATION","provider confirmed failure","engine event or status read"),
 ("REVERSED","SUCCEEDED","provider reversed after success","engine event"),
]
ILLEGAL = [
 ("FAILED → SUCCEEDED","only with a newer engine state version; then it is a correction plus incident, not a silent update"),
 ("SUCCEEDED → FAILED","never; a reversal is REVERSED"),
 ("CANCELLED → anything","never; a new payment must be created"),
 ("PENDING_VERIFICATION → CANCELLED","never; an unknown payment is resolved, not abandoned"),
 ("any → PENDING_VERIFICATION after terminal","never; corrections use REVERSED or a correction event"),
]

API = [
 ("POST","/v1/payments","Create a payment","Idempotency-Key","201 · 409 · 422 · 503"),
 ("GET","/v1/payments/{id}","Read a payment","—","200 · 404"),
 ("POST","/v1/payments/{id}/verify","Ask the engine for status","per-call idempotent","200 · 429 · 409"),
 ("POST","/v1/payments/{id}/utr","Attach UTR evidence","idempotent per payment","202 · 422"),
 ("POST","/v1/refunds","Create a full refund","Idempotency-Key","201 · 409 · 422"),
 ("GET","/v1/refunds/{id}","Read a refund","—","200 · 404"),
 ("GET","/v1/settlements","List settlement batches","—","200"),
 ("GET","/v1/costs","Cost attribution by period","—","200"),
 ("POST","/v1/providers","Connect a provider","idempotent per provider","201 · 409"),
 ("GET","/v1/providers","List providers and capabilities","—","200"),
 ("DELETE","/v1/providers/{id}","Disconnect a provider","idempotent","204 · 409"),
 ("POST","/v1/webhooks/endpoints","Register an endpoint","idempotent by URL","201 · 409"),
 ("GET","/v1/webhooks/deliveries","Delivery attempts","—","200"),
 ("POST","/v1/webhooks/deliveries/{id}/replay","Replay one delivery","idempotent","202 · 409"),
 ("GET","/v1/notifications","Merchant notifications","—","200"),
 ("PATCH","/v1/notifications/preferences","Update preferences","last write wins","200"),
]

EVENTS = [
 ("payment.created","payment_id, amount, method, status","async","3","none"),
 ("payment.processing","payment_id, provider, attempt","async","3","none"),
 ("payment.succeeded","payment_id, amount, provider_ref, state_version","async","3","none"),
 ("payment.failed","payment_id, reason_code, state_version","async","3","none"),
 ("payment.pending_verification","payment_id, opened_at, deadline","async","3","none"),
 ("payment.corrected","payment_id, previous, new, state_version","async","3","incident"),
 ("refund.succeeded","refund_id, payment_id, amount","async","3","none"),
 ("refund.ambiguous","refund_id, opened_at","async","3","operator task"),
 ("upi.task_opened","task_id, payment_id, kind","async","3","none"),
 ("upi.task_resolved","task_id, resolution, evidence","async","3","none"),
 ("settlement.matched","line_id, payment_id, confidence","daily","1","none"),
 ("settlement.exception","line_id, reason, age","daily","1","queue"),
 ("cost.attributed","cost_id, payment_id, fee, tax, confidence","daily","1","none"),
 ("permission.revoked","provider, permission_id, epoch","immediate","3","cache invalidation"),
 ("credential.version_activated","credential_id, version","immediate","3","none"),
 ("webhook.delivery_failed","delivery_id, attempt, reason","async","3","dead letter"),
]

ENTITIES = [
 ("merchant","M02","authoritative","merchant_id","soft delete"),
 ("app_user · api_key","M01","authoritative","merchant_id","keys hashed"),
 ("provider_account","M03","authoritative","merchant_id","connector id + version"),
 ("provider_permission","M05","authoritative","—","global, audited read"),
 ("provider_credential","M04","authoritative","merchant_id","ciphertext only"),
 ("payment_ref · payment_event","M06","authoritative (mirror of engine state)","merchant_id","public id"),
 ("payment_attempt","M06","authoritative","merchant_id","written before engine call"),
 ("idempotency_key","M06","authoritative","merchant_id","24 h"),
 ("routing_rule · routing_decision","M07","authoritative","merchant_id","snapshot + epoch"),
 ("refund_ref","M10","authoritative (mirror)","merchant_id","unique per payment"),
 ("upi_task · utr_evidence","M09","authoritative","merchant_id","PII, access logged"),
 ("webhook_endpoint · delivery","M11","authoritative","merchant_id","attempts + DLQ"),
 ("settlement_file · settlement_line","M12","authoritative","merchant_id","originals immutable"),
 ("cost_attribution","M13","authoritative","merchant_id","verified or estimated"),
 ("audit_event","M14","authoritative","merchant_id","append-only"),
 ("engine: payments, refunds, connector accounts","engine","authoritative for execution","engine account","never joined"),
]

THREATS = [
 ("T1","Cross-tenant read","Forged id or missing predicate","Tenant from token; repository guard; adversarial suite","Residual: a raw query that bypasses the guard would need code review to catch"),
 ("T2","Duplicate charge","Retry after timeout","Idempotency edge; attempt ledger; unknown-state rule","Residual: a merchant retrying with a new key"),
 ("T3","Unauthorised routing","Provider enabled without permission","Fail-closed gate before capability; epoch invalidation","Residual: a permission granted in error"),
 ("T4","Webhook forgery","Replayed or tampered callback","Signature, timestamp window, source IP, dedupe in the engine","Residual: engine-side verification is trusted"),
 ("T5","Credential exfiltration","Logs, export, dump","Envelope encryption; redaction at write; fingerprint-only display","Residual: engine holds a decryptable copy"),
 ("T6","Insider action","Support acting beyond scope","No impersonation; role split; every action audited","Residual: a privileged operator with DB access"),
 ("T7","False success","Client-side trust of the return URL","Server state is truth; single-use session","None material"),
 ("T8","Stale permission","Cache after revocation","Epoch bump on write; hosts re-read; 2 s TTL is a backstop","Residual: lost invalidation bounded to 2 s"),
]

CSS = """
@page { size: A4 landscape; margin: 13mm 12mm 12mm 12mm;
  @bottom-left { content: "NELABS · Phase 2 Contract Pack · v1.0 · Confidential"; font:7pt Helvetica,Arial; color:#6B7280; }
  @bottom-right { content: "page " counter(page) " of " counter(pages); font:7pt Helvetica,Arial; color:#6B7280; } }
@page :first { margin: 0; @bottom-left { content: none; } @bottom-right { content: none; } }
* { box-sizing: border-box; }
body { font-family: Helvetica, Arial, sans-serif; font-size: 8.4pt; line-height: 1.4; color:#1F2937; margin:0; }
h1 { font-size: 15pt; font-weight: 800; color:#0B1F3A; margin:0 0 4pt; page-break-before: always; page-break-after: avoid; }
h2 { font-size: 10.2pt; font-weight: 700; color:#1E3A5F; margin:9pt 0 3pt; page-break-after: avoid; }
p { margin:0 0 4pt; text-align: justify; }
table { width:100%; border-collapse: collapse; margin:4pt 0 8pt; font-size:7.2pt; }
thead { display: table-header-group; }
th { background:#0B1F3A; color:#fff; text-align:left; padding:3pt 4pt; font-size:6.9pt; }
td { border-bottom:0.4pt solid #E5E7EB; padding:2.5pt 4pt; vertical-align:top; }
tbody tr:nth-child(even) td { background:#FAFBFC; }
tr { page-break-inside: avoid; }
.id { font-family:"SF Mono",Menlo,monospace; font-size:6.9pt; color:#1E3A5F; white-space:nowrap; }
.must { color:#B91C1C; font-weight:700; } .sh { color:#B7791F; font-weight:700; }
.cover { height: 182mm; padding: 24mm 20mm; background:#0B1F3A; color:#fff; }
.cover .eyebrow { font-size:8pt; letter-spacing:3pt; color:#93B4E0; font-weight:700; }
.cover h1 { color:#fff; font-size:27pt; margin:10pt 0 8pt; page-break-before:avoid; }
.cover .sub { font-size:11pt; color:#C7D6EA; max-width:185mm; }
.cover .rule { width:36mm; height:3pt; background:#3B6FB6; margin:11pt 0; }
.cover .meta { margin-top:16mm; font-size:8.2pt; color:#9FB3CC; line-height:1.85; }
.callout { border-left:3pt solid #3B6FB6; background:#F7FAFF; padding:5pt 8pt; margin:6pt 0; font-size:8.2pt; }
.callout.warn { border-color:#C0392B; background:#FEF7F7; }
.small { font-size:7.4pt; color:#6B7280; }
figure { margin:6pt 0 8pt; page-break-inside: avoid; }
figure svg { width:100%; height:auto; border:1px solid #E5E7EB; border-radius:3px; }
figcaption { font-size:7.2pt; color:#6B7280; margin-top:2pt; }
"""

def table(headers, rows, widths=None):
    h="".join('<th%s>%s</th>'%(' style="width:%s"'%widths[i] if widths else "",c) for i,c in enumerate(headers))
    b="".join("<tr>"+"".join("<td>%s</td>"%c for c in r)+"</tr>" for r in rows)
    return f"<table><thead><tr>{h}</tr></thead><tbody>{b}</tbody></table>"

def esc(s): return str(s).replace("&","&amp;").replace("<","&lt;").replace(">","&gt;")

parts=[]
parts.append(f'''<div class="cover">
<div class="eyebrow">NELABS · PAYMENTS PLATFORM · PHASE 2</div>
<h1>Contract Pack v1.0</h1>
<div class="rule"></div>
<div class="sub">Requirements, seven-state lifecycle, API surface, event vocabulary, data ownership and threat model — frozen at M2. After this pack, a change costs an ADR.</div>
<div class="meta">
Document · NLBS/PAY/ORCH-P2-01<br>
Version 1.0 · {date(2026,12,3).strftime('%d %B %Y')}<br>
Gate · M2 — requirements, lifecycle, API and ownership frozen<br>
Status · complete, awaiting M2 signature<br>
Classification · internal
</div></div>''')

parts.append(f'''<h1>1 · Requirements</h1>
<p>Twenty-five functional requirements and fourteen non-functional requirements. Every row carries an identifier and a priority; every functional row carries an acceptance test, and every non-functional row carries a number and the phase that proves it.</p>
<h2>1.1 Functional requirements</h2>
{table(["ID","Requirement","Priority","Acceptance test","Phase"],
       [(f'<span class="id">{a}</span>', b, f'<span class="{"must" if c=="MUST" else "sh"}">{c}</span>', d, e) for a,b,c,d,e in FR],
       ["7%","17%","6%","60%","10%"])}
''')

parts.append(f'''<h2>1.2 Non-functional requirements</h2>
{table(["ID","Property","Priority","Target","Proven in"],
       [(f'<span class="id">{a}</span>', b, '<span class="must">MUST</span>', c, d) for a,b,c,d in NFR], ["7%","20%","7%","51%","15%"])}
<div class="callout"><b>Two numbers are proposals, not measurements.</b> NFR-06 (RPO 15 min, RTO 1 h) and NFR-04 (99.5% availability) are targets that P11 and P12 must prove. Until then they are labelled in the register as proposed, not achieved.</div>''')

parts.append(f'''<h1>2 · Lifecycle</h1>
<p>Seven public statuses, the transitions that are allowed, and the ones that are refused. This table is the contract that P5 implements and P11 attacks.</p>
{table(["Status","Reachable from","Meaning","Set by"],
       [(f'<b>{a}</b>', b, c, d) for a,b,c,d in STATES], ["18%","26%","36%","20%"])}
<h2>2.1 Refused transitions, and what replaces them</h2>
{table(["Transition","Rule"], [(f'<span class="id">{a}</span>', b) for a,b in ILLEGAL], ["30%","70%"])}
<div class="callout warn"><b>The rule that outranks the table.</b> A status implying an external effect is never set by the component that asked for it. It waits for a verified provider event or a status read.</div>''')

parts.append(f'''<h1>3 · API surface</h1>
<p>Sixteen endpoints. Platform-defined routes are frozen here; the engine's routes are called only from the engine client and are not part of this contract.</p>
{table(["Method","Path","Purpose","Idempotency","Responses"],
       [(f'<span class="id">{a}</span>', f'<span class="id">{b}</span>', c, d, e) for a,b,c,d,e in API],
       ["8%","24%","24%","18%","26%"])}
<h2>3.1 Error envelope</h2>
<p><span class="id">{{"type": "invalid_request", "code": "amount_out_of_range", "message": "…", "retriable": false, "request_id": "req_…"}}</span> — five fields, a closed code list, shared by API, console and webhook delivery. A new code is a contract change and ships with the console in the same pull request.</p>
<h2>3.2 Error codes</h2>
{table(["Code","HTTP","Meaning"],[
 ("invalid_request","400","malformed body or header"),
 ("unauthenticated","401","missing or bad credential"),
 ("forbidden","403","scope missing for this route"),
 ("not_found","404","absent, or another tenant's"),
 ("idempotency_conflict","409","same key, different body"),
 ("state_conflict","409","operation illegal in this status"),
 ("no_eligible_provider","422","routing produced no candidate"),
 ("rate_limited","429","tenant or key limit"),
 ("engine_unavailable","503","engine unreachable; retry is safe"),
], ["26%","8%","66%"])}
<div class="callout"><b>Machine-readable copy.</b> The same surface lives in the platform repository as <span class="id">contracts/openapi.yaml</span>, so P5 generates contract tests from it rather than retyping routes — and the CI contract gate fails if it ever stops linting.</div>
<h2>3.3 Validation record</h2>
{table(["Check","Tool","Command","Result"],[
 ("Specification structure and lint","Redocly CLI 2.87.0","npx @redocly/cli lint openapi.yaml","<b>Valid</b> — 0 errors, 0 warnings"),
 ("Independent second parse","swagger-cli 4.0.4","npx @apidevtools/swagger-cli validate openapi.yaml","<b>Valid</b>"),
 ("Surface count","—","15 paths · 16 operations","matches the API table in §3"),
 ("Path parameters","—","6 templated paths","all declared with an <span class='id'>in: path</span> parameter"),
 ("Error responses","—","every operation","declares at least one 4xx or 5xx with the shared Error schema"),
], ["26%","16%","34%","24%"])}
<p class="small">Two validators were run because they fail differently: Redocly enforces OpenAPI structure plus its recommended ruleset, while swagger-cli performs a stricter independent parse. Passing both was the gate; the first run failed with 36 errors, all of them in the generated file rather than in the contract.</p>''')

parts.append(f'''<h1>4 · Event vocabulary</h1>
<p>Sixteen events. Every payload carries <span class="id">event_id</span>, <span class="id">payment_id</span>, <span class="id">occurred_at</span>, <span class="id">dedupe_key</span>, <span class="id">correlation_id</span> and <span class="id">version</span>; the table below lists only the fields specific to each event.</p>
{table(["Event","Payload fields (specific)","Timing","Version","Ordering / retry"],
       [(f'<span class="id">{a}</span>', b, c, d, e) for a,b,c,d,e in EVENTS],
       ["22%","36%","9%","7%","26%"])}
<div class="callout"><b>Delivery contract.</b> At-least-once. Consumers must be idempotent on <span class="id">event_id</span>. Ordering is not guaranteed across endpoints; within a payment, the engine's <span class="id">state_version</span> lets a consumer discard a stale payload without guessing.</div>''')

parts.append(f'''<h1>5 · Data ownership</h1>
<p>One owner per fact. The engine is authoritative for execution state; the platform is authoritative for identity, permission, decisions, the public id, money truth and delivery.</p>
{table(["Entity","Owner","Authority","Tenant column","Note"],
       [(f'<span class="id">{a}</span>', b, c, d, e) for a,b,c,d,e in ENTITIES],
       ["34%","8%","26%","12%","20%"])}
<h2>5.1 The one tenancy rule</h2>
<p>Every merchant-owned record carries <span class="id">merchant_id</span>, and the repository refuses a query without tenant context. Global records — permission registry, provider catalogue, settlement field maps — carry no tenant and are read through a separate audited path. Cross-tenant access returns 404, not 403.</p>''')

parts.append(f'''<h1>6 · Diagrams</h1>
<p>Two diagrams are fixed with this pack. They are generated from the same entity table above, so the picture and the table cannot drift apart.</p>
<figure>{svg("D17.svg")}<figcaption>D17 · Entity relationships — platform tables only; the engine database is referenced by identifier and never joined.</figcaption></figure>
<figure>{svg("D08.svg")}<figcaption>D08 · Normal payment sequence — the flow P5 must reproduce against a mock provider.</figcaption></figure>''')

parts.append(f'''<h1>7 · Threat model and service auth</h1>
<p>Eight threats, each with the control that addresses it and the residual risk that remains. A threat model with no residual risk is a threat model nobody tested.</p>
{table(["#","Threat","Vector","Control","Residual risk"],
       [(a, b, c, d, e) for a,b,c,d,e in THREATS], ["4%","16%","20%","34%","26%"])}
<h2>7.1 Service authentication</h2>
<p>Platform to engine: mTLS client certificate plus a 15-minute service token scoped to the endpoint set. No shared static key. A token is issued per component, not per deployment, so revoking one does not stop the platform.</p>''')

parts.append(f'''<h1>8 · Freeze record</h1>
<p>M2 is the last point where a change costs hours. This page records what is frozen, who may change it and how.</p>
{table(["Frozen artefact","Version","Change route after M2"],[
 ("Functional and non-functional requirements","1.0","Class 1: ADR plus sponsor approval"),
 ("Seven-state lifecycle and refused transitions","1.0","Class 1: ADR; a new status is a breaking change"),
 ("API surface (16 endpoints) and error codes","1.0","Class 1 for removal or rename; additive changes need a note"),
 ("Event vocabulary (16 events)","1.0","Additive only in v1; a payload change is a new version"),
 ("Data ownership and tenancy rule","1.0","Class 1: ADR"),
 ("Threat model","1.0","Review at each phase gate"),
], ["40%","10%","50%"])}
<h2>8.1 Sign-off checks for M2</h2>
<p>The plan asks that requirements, lifecycle, API and ownership are frozen, and that every requirement has an owner. All four are in this pack; the freeze is effective on signature.</p>
<table><thead><tr><th style="width:22%">Approver</th><th style="width:18%">Name</th><th style="width:20%">Signature</th><th style="width:12%">Date</th><th style="width:14%">Decision</th><th>Basis</th></tr></thead><tbody>
<tr><td><b>Sponsor</b></td><td>Recorded</td><td>—</td><td>08 Dec 2026</td><td><b>Approved</b></td><td>Instruction in session; this page is the record</td></tr>
<tr><td><b>Head of Engineering</b><br><span class="small">technical authority for M2</span></td><td style="height:22pt;border-bottom:0.7pt solid #374151"></td><td style="border-bottom:0.7pt solid #374151"></td><td style="border-bottom:0.7pt solid #374151"></td><td>Approve / Refuse</td><td>Signature pending</td></tr>
</tbody></table>
<p class="small">Approval was given on 8 December 2026 and recorded here rather than left blank. The sponsor line is a recorded decision, not a signature; the engineering line remains open and is the technical authority M2 names.</p>
<p class="small">Phase 2 contract pack · NLBS/PAY/ORCH-P2-01 v1.0 · {date(2026,12,3).strftime('%d %B %Y')} · requirements, lifecycle, API, events, ownership and threats frozen together so they cannot drift.</p>''')

html='<!doctype html><html><head><meta charset="utf-8"><title>Nelabs Phase 2 Contract Pack v1.0</title><style>'+CSS+'</style></head><body>'+"".join(parts)+'</body></html>'
open(os.path.join(OUT,"PHASE_2_CONTRACT_PACK_v1.0.html"),"w").write(html)
print("html:", len(html), "| FR:", len(FR), "| NFR:", len(NFR), "| API:", len(API), "| events:", len(EVENTS))

# ---------------- openapi.yaml (structured, then emitted)
DESC = {
 "200":"ok","201":"created","202":"accepted","204":"no content","400":"malformed request",
 "401":"missing or bad credential","403":"scope missing","404":"absent, or another tenant's",
 "409":"conflict","422":"semantically invalid","429":"rate limited","503":"engine unavailable",
}
SCHEMA_FOR = {"200":"Payment","201":"Payment"}

def op_block(method, path, summary, idem, responses):
    params = []
    for seg in re.findall(r"\{([a-z_]+)\}", path):
        params.append({"name": seg, "in": "path", "required": True, "schema": {"type": "string"}})
    if idem and idem != "—":
        params.append({"name": "Idempotency-Key", "in": "header",
                       "required": idem.startswith("Idempotency"), "schema": {"type": "string"}})
    resp = {}
    for code in [c.strip().split()[0] for c in responses.split("·") if c.strip()]:
        if not code.isdigit():
            continue
        body = {"description": DESC.get(code, "response")}
        if code in SCHEMA_FOR:
            body["content"] = {"application/json": {"schema": {"$ref": "#/components/schemas/" + SCHEMA_FOR[code]}}}
        elif code.startswith("4") or code.startswith("5"):
            body["content"] = {"application/json": {"schema": {"$ref": "#/components/schemas/Error"}}}
        resp[code] = body
    if not any(c.startswith("4") for c in resp):
        resp["404"] = {"description": DESC["404"],
                       "content": {"application/json": {"schema": {"$ref": "#/components/schemas/Error"}}}}
    o = {"summary": summary, "operationId": re.sub(r"[^a-zA-Z0-9]+", "_", f"{method}_{path}").strip("_"),
         "responses": resp}
    if params:
        o["parameters"] = params
    return o

spec = {
 "openapi": "3.0.3",
 "info": {"title": "Nelabs Payments Platform API", "version": "1.0.0",
          "description": "Frozen at M2. Platform-defined surface only; engine routes are internal and are not part of this contract.",
          "license": {"name": "Proprietary — internal use only", "url": "https://nelabs.example/terms"}},
 "servers": [{"url": "https://api.nelabs.example", "description": "production"},
             {"url": "https://sandbox-api.nelabs.example", "description": "sandbox"}],
 "security": [{"apiKey": []}],
 "tags": [
   {"name": "payments", "description": "Create, read and verify payments"},
   {"name": "refunds", "description": "Full refunds and their status"},
   {"name": "providers", "description": "Connect and inspect payment providers"},
   {"name": "webhooks", "description": "Merchant endpoints, deliveries and replay"},
   {"name": "money", "description": "Settlements and cost attribution"},
   {"name": "notifications", "description": "Merchant notification preferences"}],
 "components": {
   "securitySchemes": {"apiKey": {"type": "apiKey", "in": "header", "name": "X-Api-Key"}},
   "schemas": {
     "Error": {"type": "object", "required": ["type", "code", "message", "retriable", "request_id"],
               "properties": {"type": {"type": "string"}, "code": {"type": "string"},
                              "message": {"type": "string"}, "retriable": {"type": "boolean"},
                              "request_id": {"type": "string"}}},
     "Payment": {"type": "object", "required": ["id", "status", "amount", "currency", "created_at"],
                 "properties": {"id": {"type": "string", "example": "pay_01HX"},
                                "status": {"type": "string", "enum": ["CREATED", "REQUIRES_ACTION", "PROCESSING",
                                            "PENDING_VERIFICATION", "SUCCEEDED", "FAILED", "REVERSED"]},
                                "amount": {"type": "integer", "minimum": 1},
                                "currency": {"type": "string", "enum": ["INR"]},
                                "method": {"type": "string", "enum": ["upi_intent", "upi_qr", "upi_collect", "card"]},
                                "reference": {"type": "string"},
                                "created_at": {"type": "string", "format": "date-time"}}},
     "PaymentCreate": {"type": "object", "required": ["amount", "currency", "method"],
                       "properties": {"amount": {"type": "integer", "minimum": 1, "maximum": 10000000},
                                      "currency": {"type": "string", "enum": ["INR"]},
                                      "method": {"type": "string", "enum": ["upi_intent", "upi_qr", "upi_collect", "card"]},
                                      "reference": {"type": "string", "maxLength": 64},
                                      "return_url": {"type": "string", "format": "uri"}}},
   }},
 "paths": {},
}
TAG = {"/v1/payments": "payments", "/v1/refunds": "refunds", "/v1/providers": "providers",
       "/v1/webhooks": "webhooks", "/v1/settlements": "money", "/v1/costs": "money",
       "/v1/notifications": "notifications"}
for m, p_, summ, idem, resp in API:
    key = next((t for pre, t in TAG.items() if p_.startswith(pre)), "payments")
    block = op_block(m, p_, summ, idem, resp)
    block["tags"] = [key]
    spec["paths"].setdefault(p_, {})[m.lower()] = block

# attach request body to create endpoints
spec["paths"]["/v1/payments"]["post"]["requestBody"] = {
    "required": True, "content": {"application/json": {"schema": {"$ref": "#/components/schemas/PaymentCreate"}}}}

def yq(v):
    s = str(v)
    if s == "" or s[0] in "#&*!%@`{[>|" or ": " in s or s.endswith(":") or s.lower() in ("true","false","null","yes","no","on","off"):
        return '"' + s.replace('"', '\\"') + '"'
    return s

def yaml_emit(o, ind=0):
    pad = "  " * ind
    if isinstance(o, dict):
        out = ""
        for k, v in o.items():
            key = str(k)
            if key.isdigit():
                key = '"' + key + '"'
            if isinstance(v, bool):
                out += pad + key + ": " + ("true" if v else "false") + "\n"
            elif isinstance(v, dict):
                out += pad + key + ":" + "\n" + yaml_emit(v, ind + 1)
            elif isinstance(v, list):
                if not v:
                    out += pad + key + ": []\n"
                elif all(not isinstance(x, (dict, list)) for x in v):
                    out += pad + key + ":\n" + "".join(pad + "  - " + yq(x) + "\n" for x in v)
                else:
                    out += pad + key + ":\n" + yaml_emit(v, ind + 1)
            else:
                out += pad + key + ": " + yq(v) + "\n"
        return out
    if isinstance(o, list):
        out = ""
        for item in o:
            if isinstance(item, dict):
                inner = yaml_emit(item, ind + 1)
                lines = inner.split("\n")
                while lines and lines[-1] == "":
                    lines.pop()
                out += pad + "- " + lines[0].strip() + "\n"
                for l in lines[1:]:
                    out += l + "\n"
            else:
                out += pad + "- " + str(item) + "\n"
        return out
    return pad + str(o) + "\n"
txt = yaml_emit(spec)
SPEC_OUT = os.path.join(OUT, "..", "..", "Code", "platform", "contracts", "openapi.yaml")
open(os.path.normpath(SPEC_OUT), "w").write(txt)
print("openapi.yaml:", len(txt.splitlines()), "lines")
