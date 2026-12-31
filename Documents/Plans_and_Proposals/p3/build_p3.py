import os, csv
from datetime import date
OUT = os.path.dirname(os.path.abspath(__file__))
D = date(2026, 12, 8).strftime("%d %B %Y")

CSS = """
@page { size: A4; margin: 17mm 15mm 15mm 15mm;
  @bottom-left { content: "NELABS · P3 Compliance Pack · v1.0 · Confidential — privileged where marked"; font:7pt Helvetica,Arial; color:#6B7280; }
  @bottom-right { content: "page " counter(page) " of " counter(pages); font:7pt Helvetica,Arial; color:#6B7280; } }
body { font-family: Helvetica, Arial, sans-serif; font-size:9pt; line-height:1.43; color:#1F2937; margin:0; }
h1 { font-size:14.5pt; font-weight:800; color:#0B1F3A; margin:0 0 3pt; page-break-before:always; page-break-after:avoid; }
h1.first { page-break-before:avoid; }
h2 { font-size:10pt; font-weight:700; color:#1E3A5F; margin:9pt 0 3pt; page-break-after:avoid; }
p { margin:0 0 5pt; text-align:justify; }
ol,ul { margin:0 0 6pt 14pt; padding:0; }
li { margin-bottom:2.5pt; }
table { width:100%; border-collapse:collapse; margin:4pt 0 8pt; font-size:7.7pt; }
th { background:#0B1F3A; color:#fff; text-align:left; padding:3pt 4pt; font-size:7.1pt; }
td { border-bottom:0.4pt solid #E5E7EB; padding:2.6pt 4pt; vertical-align:top; }
tr { page-break-inside:avoid; }
.small { font-size:7.6pt; color:#6B7280; }
.eyebrow { font-size:7.4pt; letter-spacing:2pt; color:#3B6FB6; font-weight:700; }
.letter { border:0.5pt solid #D1D9E6; padding:8pt 10pt; margin:6pt 0 9pt; page-break-inside:avoid; }
.letter p { margin:0 0 4pt; }
.callout { border-left:3pt solid #B7791F; background:#FFFBF2; padding:5pt 8pt; margin:6pt 0; font-size:8.4pt; }
.addr { font-size:8.2pt; color:#374151; line-height:1.35; }
"""

def table(h, rows, widths=None):
    th = "".join('<th%s>%s</th>' % (' style="width:%s"' % widths[i] if widths else "", c) for i, c in enumerate(h))
    body = "".join("<tr>" + "".join("<td>%s</td>" % c for c in r) + "</tr>" for r in rows)
    return f"<table><thead><tr>{th}</tr></thead><tbody>{body}</tbody></table>"

p = []
p.append(f'''<div class="eyebrow">NELABS · PAYMENTS PLATFORM · PHASE 3 · M3</div>
<h1 class="first">Compliance pack v1.0</h1>
<p class="small">NLBS/PAY/ORCH-P3-01 · v1.0 · {D} · four of eight P3 tasks advanced, none closed · every open item names the party who must act</p>
<p>Phase 3 answers one question in writing: <b>may this model operate, and do the providers permit it?</b> It is the only phase that can change the product's shape, so the answer has to arrive before routing is built, not after.</p>
<p>This pack contains the four artefacts that can be produced without waiting on anyone: the legal brief, the two provider letters with a fund-flow annex, the permission scope model the code will enforce, and the fallback definitions. The four that cannot — counsel's opinion, two provider responses, and the registry's evidence export — are listed with the party who owes each one.</p>
<div class="callout"><b>Nothing here is a legal opinion.</b> Sections 1 and 2 are drafts to be sent. Until counsel signs and a provider answers in writing, the position is unknown, and "unknown" must not be read as "permitted".</div>''')

p.append('''<h1>1 · Legal brief to counsel</h1>
<p class="small">Stage 3.1 · task 1 · owner: counsel · the brief is issued now; the opinion is theirs</p>
<p>Nelabs operates a payment orchestration platform for Indian merchants. The merchant holds its own account with a payment provider; the customer pays the provider; the provider settles to the merchant's bank account. Nelabs never receives, holds, pools, splits or settles merchant funds, holds no nodal or escrow account, and has no direct connection to UPI or NPCI. Nelabs stores provider credentials in an encrypted vault, provisions an encrypted copy into the execution engine, decides which approved provider receives a payment, and represents status to the merchant.</p>
<p>We need a written position on eight questions. Where the answer is "it depends", we need the fact it depends on.</p>
''')
p.append(table(["#", "Question", "Why it changes what we build"], [
 ("Q1", "Does this model fall inside the RBI definition of a Payment Aggregator under the PSS Act and the 2020 PA/PG directions, given that no funds pass through us at any point?",
  "If yes, the product cannot launch as designed; licensing and a nodal structure would be required."),
 ("Q2", "If we are not a PA, which single activity would make us one — holding credentials, instructing the provider, or setting the routing decision?",
  "It sets the boundary the architecture must not cross, and the CI gate that enforces it."),
 ("Q3", "May we charge a per-transaction technology fee without being treated as a payment intermediary, and what is the GST character — SaaS service or financial service?",
  "It determines invoicing, the pricing page, and the revenue line in the model."),
 ("Q4", "Under the DPDP Act 2023, are we a data fiduciary or a processor for merchant data, and does storing UPI VPAs and transaction history change that?",
  "It sets consent, retention and breach obligations, and the 8-year financial retention we assumed."),
 ("Q5", "May support, log processing or analytics sit outside India, or does payment-data localisation require all of it onshore?",
  "It decides the deployment topology and whether an offshore team can touch production."),
 ("Q6", "Is a merchant's written authorisation enough for us to act as its technology provider, or does each provider also have to consent in writing?",
  "It decides whether one contract or three govern the integration."),
 ("Q7", "If our retry logic causes a duplicate charge, who bears liability — us, the provider, or the merchant?",
  "It sizes the indemnity in the merchant contract and the insurance line."),
 ("Q8", "Confirm that the prohibitions we have written into the product — no settlement, pooling, split, wallet, payout or direct UPI connectivity — are sufficient to stay outside the PA regime, or whether routing decisions alone attract it.",
  "It is the exact list the fund-neutrality CI gate enforces; if it is insufficient, the gate is protecting the wrong line."),
], ["4%", "56%", "40%"]))
p.append('''<p class="small"><b>Asked of counsel:</b> a written opinion, fifteen pages maximum, with a one-page answer to Q1 and Q2, and a clear "may operate" / "may operate with conditions" / "may not" at the front. Delivery date to be agreed on acceptance; we have assumed four weeks from instruction.</p>''')

p.append('''<h1>2 · Provider permission requests</h1>
<p class="small">Stage 3.2 · task 1 · owner: founder · two letters, sent the same day, with the annex below attached</p>
<p>Both letters ask the same five questions in the same order, so the answers can be compared. A verbal answer is not an answer: every call is summarised and sent back for written confirmation, and silence is recorded with its date.</p>''')

letter_common = '''<p>Nelabs Technologies proposes to operate a payment orchestration platform for Indian merchants. A merchant using our platform holds its own account with you. Our platform decides which of the merchant's approved providers should receive a given payment, creates the payment through your API on the merchant's instruction, reads its status, and initiates refunds when the merchant asks.</p>
<p><b>We do not receive, hold, pool, split or settle merchant funds.</b> No money passes through Nelabs at any point. The customer pays you; you settle to the merchant's own bank account. We hold no nodal or escrow account, and we have no direct connection to UPI, NPCI or any bank rail. Your settlement relationship is with the merchant, unchanged.</p>
<p><b>We ask for written confirmation of five things:</b></p>
<ol>
<li>That multi-provider orchestration is permitted under your merchant terms — that a merchant may route some payments to you and others to a different provider, chosen by software acting on the merchant's instruction.</li>
<li>That a merchant may authorise a technology provider to create, read and verify payments through your API on its behalf, and what form that authorisation must take.</li>
<li>That payment and refund webhooks may be delivered to a Nelabs endpoint, and whether they may also be delivered to the merchant directly.</li>
<li>That refunds may be initiated through your API by a technology provider acting on the merchant's written instruction.</li>
<li>Whether you operate a partner or platform programme under which we would be registered, and what it requires of us — certification, security review, audited financials, or a deposit.</li>
</ol>
<p>We would be glad to complete any security questionnaire. Please reply in writing; if the answer to any question is no, we would rather know now than after integration.</p>'''

p.append(f'''<div class="letter"><div class="addr"><b>To:</b> Razorpay Software Private Limited — Partnerships &amp; Platform Team<br><b>From:</b> Nelabs Technologies · <b>Date:</b> {D}<br><b>Subject:</b> Written confirmation requested — orchestration, delegated API access and webhooks</div>
<hr style="border:0;border-top:0.4pt solid #E5E7EB;margin:6pt 0">{letter_common}
<p class="small">Requested by: 15 January 2027 · reference: NELABS-PERM-RZP-01</p></div>''')

p.append(f'''<div class="letter"><div class="addr"><b>To:</b> Cashfree Payments India Private Limited — Partnerships<br><b>From:</b> Nelabs Technologies · <b>Date:</b> {D}<br><b>Subject:</b> Written confirmation requested — orchestration, delegated API access and webhooks</div>
<hr style="border:0;border-top:0.4pt solid #E5E7EB;margin:6pt 0">{letter_common}
<p class="small">Requested by: 15 January 2027 · reference: NELABS-PERM-CF-01 · <b>note:</b> Cashfree is not currently in the execution engine; this letter establishes permission before any connector work is commissioned.</p></div>''')

p.append('''<h2>2.1 Fund-flow annex (attached to both letters)</h2>
<p>Five movements. Nelabs appears in none of the ones that carry money.</p>
''')
p.append(table(["#", "Movement", "Who moves the money", "Nelabs's role"], [
 ("M1", "Customer pays at checkout", "Customer → provider", "None; the checkout is the provider's page or a provider-issued intent"),
 ("M2", "Provider authorises and captures", "Provider", "Reads status, never asserts it"),
 ("M3", "Provider settles to merchant", "Provider → merchant bank account", "None; we may read a settlement report"),
 ("M4", "Merchant pays Nelabs its technology fee", "Merchant → Nelabs, monthly invoice", "Billing only, never a deduction from a payment"),
 ("M5", "Refund returns money to the customer", "Provider → customer, on the merchant's instruction", "Initiates the instruction; moves nothing"),
], ["5%", "27%", "33%", "35%"]))
p.append('''<p class="small">If any reviewer believes M4 could be read as a deduction from M3, that is the misunderstanding this annex exists to remove: the fee is invoiced separately and never netted off a settlement.</p>''')

p.append('''<h1>3 · Permission scope model</h1>
<p class="small">Stage 3.2 · task 3 · owner: Head of Engineering · the shape the code checks, not a policy document</p>
<p>A permission is not a boolean on a provider. It is a record with a scope, and the routing gate tests the scope against the specific request. A provider with a permission that does not cover UPI intent is excluded from a UPI intent payment, not merely flagged.</p>
''')
p.append(table(["Field", "Meaning", "Checked when"], [
 ("provider", "Which provider the permission covers", "Candidate selection"),
 ("method", "card · upi_collect · upi_intent · upi_qr · netbanking", "Per payment, before the provider is a candidate"),
 ("flow", "one_time · mandate · refund", "Per request"),
 ("action", "create · read · verify · refund · webhook_delivery", "Per call, not per session"),
 ("status", "active · suspended · revoked · expired", "Every request; revoked is immediate"),
 ("effective_from / expires_on", "Validity window, with an expiry date not more than 12 months out", "Every request; an expired permission is not a permission"),
 ("evidence_ref", "The written provider confirmation, stored and referencable", "Audit; required before status can be active"),
 ("epoch", "Monotonic counter bumped on every write", "Cache invalidation; a stale read must not route"),
], ["20%", "48%", "32%"]))
p.append('''<h2>3.1 How the gate behaves</h2>
<ul>
<li>No active permission covering (provider, method, flow, action) → the provider is <b>not a candidate</b>; the exclusion is recorded with a reason code.</li>
<li>Registry unreadable or cache stale beyond 2 s → the request fails with 503. It never falls back to "all providers".</li>
<li>Revocation takes effect on the next payment, not the next deployment: the epoch bump invalidates every host's cache.</li>
<li>An expired permission is treated exactly as a revoked one. Expiry is not a grace period.</li>
</ul>''')

p.append('''<h1>4 · Production approval path</h1>
<p class="small">Stage 3.3 · task 1 · owner: founder + Head of Compliance · seven steps per provider; no step may be skipped by a verbal assurance</p>
''')
p.append(table(["#", "Step", "Owner", "Evidence produced"], [
 ("1", "Merchant authorisation signed and provider terms version captured (D8)", "Founder", "Signed authorisation + terms version, recorded on the permission row"),
 ("2", "Technical review or partner programme application", "Founder", "Application acknowledged; security questionnaire completed"),
 ("3", "Sandbox credentials issued", "Provider", "Test keys, stored in the vault, never in a repository"),
 ("4", "Certification in sandbox — create, read, verify, refund, webhook", "Engineering", "Test run log with payment ids from the provider's sandbox"),
 ("5", "Production credentials issued and activated", "Provider", "Live keys, versioned, with a rotation date"),
 ("6", "Live test — one real payment, minimum value, then one full refund", "Founder", "Both ids, both statuses, settlement line matched"),
 ("7", "Permission record activated with expiry, evidence kind and reference", "Compliance", "Registry row that the routing gate now reads"),
], ["4%", "44%", "14%", "38%"]))
p.append('''<p class="small">Steps 1, 5 and 7 are the only ones that can stop a launch. A provider enabled without step 7 is a provider the gate cannot see, which is the one failure mode M3 exists to prevent.</p>''')

p.append('''<h1>5 · Fallback models</h1>
<p class="small">Stage 3.4 · task 1 · owner: founder · whichever trigger fires, the shape of the product is already decided</p>
''')
p.append(table(["Fallback", "Trigger", "What changes", "Weeks", "Product survives?"], [
 ("F1 · Single provider", "A provider refuses orchestration or delegates API access that spans providers", "One provider at launch; routing becomes a roadmap item; the engine is still separate", "0–1", "Yes — smaller differentiator"),
 ("F2 · Advisory only", "Counsel classifies us as a Payment Aggregator", "No routing decision; we show the merchant which provider would be cheapest and let them choose; reconciliation and cost only", "2", "Yes — as analytics, not orchestration"),
 ("F3 · Substitute connector", "Cashfree permission arrives but the connector is not built", "Launch on PayU or PhonePe, which are in the engine today; Cashfree follows", "1–2", "Yes — approved list changes, with sponsor approval"),
 ("F4 · Build the connector", "Both named providers must be live at launch", "Write and certify a Cashfree connector, with permanent maintenance", "6–8", "Yes — slower, and the schedule moves"),
], ["19%", "29%", "35%", "7%", "10%"]))
p.append('''<div class="callout"><b>The chosen trigger is the sponsor's decision, not engineering's.</b> M3 asks compliance to sign the matrix and the chosen fallback trigger. Until that is signed, the plan assumes F3 is available and F2 is survivable — both are written down so the decision is a choice rather than a discovery.</div>''')

p.append('''<h1>6 · Status and what closes each task</h1>
<p>Eight tasks in P3. Four are advanced by this pack. None is closed, because closure requires a signature or a reply that is not mine to produce.</p>
''')
p.append(table(["Task", "Stage", "State", "Closed by"], [
 ("3.1.1 Issue legal brief", "3.1", "Drafted — §1", "Counsel accepts scope, with a delivery date"),
 ("3.1.2 Fee and tax treatment", "3.1", "Open", "Counsel's written position on Q3"),
 ("3.2.1 Provider permission requests", "3.2", "Drafted — §2", "Letters sent; send date recorded"),
 ("3.2.2 Response register", "3.2", "Open — template ready", "Every response and every silence dated"),
 ("3.2.3 Permission scope model", "3.2", "Defined — §3", "Head of Engineering acceptance; enforced in P6"),
 ("3.3.1 Production approval path", "3.3", "Defined — §4", "Compliance acceptance per provider"),
 ("3.4.1 Fallback models", "3.4", "Defined — §5", "Sponsor selects the trigger; compliance signs it"),
 ("3.4.2 Evidence pack template", "3.4", "Not started", "Registry export exists — product code in P9"),
], ["30%", "7%", "24%", "39%"]))
p.append(f'''<h2>6.1 M3 exit condition</h2>
<p>Compliance signs the permission matrix and the chosen fallback trigger. From that moment no provider may be enabled without an active permission record carrying an evidence reference. Our own gate already refuses to route without one; what P3 adds is the proof that someone with authority decided it should.</p>
<p class="small">Prepared {D} · NLBS/PAY/ORCH-P3-01 v1.0 · sections 1 and 2 marked privileged where sent under legal instruction.</p>''')

html = '<!doctype html><html><head><meta charset="utf-8"><title>Nelabs P3 Compliance Pack v1.0</title><style>' + CSS + '</style></head><body>' + "".join(p) + '</body></html>'
open(os.path.join(OUT, "P3_COMPLIANCE_PACK_v1.0.html"), "w").write(html)
print("html", len(html))

rows = [
 ("NELABS-PERM-RZP-01", "Razorpay", "2026-12-08", "", "", "", "", "", "sent-pending"),
 ("NELABS-PERM-CF-01", "Cashfree", "2026-12-08", "", "", "", "", "", "sent-pending"),
]
with open(os.path.join(OUT, "P3_RESPONSE_REGISTER.csv"), "w", newline="") as f:
    w = csv.writer(f)
    w.writerow(["reference", "provider", "request_sent", "response_received", "response_type", "permission_scope", "evidence_ref", "expiry", "state"])
    w.writerows(rows)
print("register rows", len(rows))
