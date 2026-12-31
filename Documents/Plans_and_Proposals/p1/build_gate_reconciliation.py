import csv, os
from datetime import date

OUT = os.path.dirname(os.path.abspath(__file__))

# criterion, plan source, evidence produced, status, what closes it
M0 = [
 ("Every capability classified",
  "P0 sign-off checks · p9",
  "77 capabilities, four classes, a reason on every row — Phase 0 pack §4",
  "Met", "—"),
 ("Exclusions written",
  "Stage 0.1 · p9",
  "13 exclusions with reason, enforcement and reopening condition — §3",
  "Met (unsigned)", "Signature on the charter adopts §3"),
 ("Each success measure has a number and a date",
  "Stage 0.2 · p9",
  "S1, S2, S3 with thresholds, dates, evidence source and owner — §5",
  "Met", "—"),
 ("Every risk has an owner and a signal",
  "Stage 0.3 · p9",
  "8 risks, each with an observable signal, owner, priced response — §7",
  "Met", "—"),
 ("T0 fixed",
  "Part E · p22",
  "T0 proposed at Monday 7 December 2026, W40 ends 10 September 2027 — §8",
  "Proposed, not ratified", "Signature ratifies the date"),
 ("Charter signed by sponsor, engineering and compliance",
  "M0 exit gate · p9",
  "Charter complete and issued; three signature lines blank — §10",
  "Not met", "Three dated signatures"),
]

M1 = [
 ("Every matrix row has a verdict, an evidence line and a phase",
  "P1 sign-off checks · p10",
  "24 rows, each with verdict, observation and phase — P1 pack §3",
  "Met", "—"),
 ("No capability marked reusable without an observation",
  "P1 sign-off checks · p10",
  "Every reuse verdict cites a route, a file, a column or a count from the tree",
  "Met", "—"),
 ("The unofficial verifier is explicitly rejected with reasoning",
  "P1 sign-off checks · p10",
  "Paytm consumer-app scraper rejected: unofficial, unpermitted, breaks silently — §3",
  "Met", "—"),
 ("The chosen option names its rejected alternatives",
  "P1 sign-off checks · p10",
  "Option B recommended; A and C scored on nine criteria with reasons — §4",
  "Met", "—"),
 ("Gap list with weeks",
  "Stage 1.4 · p10",
  "5 gaps, 11–15 weeks, one requiring a sponsor decision — §5",
  "Met (unsigned)", "Signature adopts the list"),
 ("Six-verdict matrix and integration option signed",
  "M1 exit gate · p10",
  "Both complete; no signature",
  "Not met", "Head of Engineering signature"),
]

DEVIATION = [
 ("What happened", "Phase 1 ran while M0 was unsigned."),
 ("Authorised by", "The sponsor's explicit instruction to proceed with P1 on 3 December 2026 — a direct instruction, not an inference."),
 ("What the plan requires", "M0: 'No engineering work, including environment setup, begins before it.' Part D opens P1 at W02, after M0 at W01."),
 ("What was actually done", "Read-only inspection of two repositories, local container bring-up, one sandbox order on the UPI Gateway. No repository, database schema or configuration was changed."),
 ("Consequence", "The M0 gate is passed in substance and not in signature. The register and plan are unmodified. Nothing was built."),
 ("Remedy", "Sign M0 with the actual date and a one-line note that P1 assessment preceded it by instruction. Do not backdate. The deviation is recorded here so the audit trail stays true."),
]

CSS = """
@page { size: A4; margin: 15mm 14mm 14mm 14mm;
  @bottom-left { content: "NELABS · Gate Reconciliation M0 / M1 · v1.0 · Confidential"; font:7pt Helvetica,Arial; color:#6B7280; }
  @bottom-right { content: "page " counter(page) " of " counter(pages); font:7pt Helvetica,Arial; color:#6B7280; } }
* { box-sizing: border-box; }
body { font-family: Helvetica, Arial, sans-serif; font-size: 9pt; line-height: 1.42; color:#1F2937; margin:0; }
h1 { font-size: 16pt; font-weight: 800; color:#0B1F3A; margin:0 0 4pt; }
h2 { font-size: 10.4pt; font-weight: 700; color:#1E3A5F; margin:11pt 0 4pt; page-break-after: avoid; }
p { margin:0 0 5pt; text-align: justify; }
table { width:100%; border-collapse: collapse; margin:5pt 0 9pt; font-size:7.8pt; }
thead { display: table-header-group; }
th { background:#0B1F3A; color:#fff; text-align:left; padding:3.4pt 4pt; font-size:7.2pt; }
td { border-bottom:0.5pt solid #E5E7EB; padding:3pt 4pt; vertical-align:top; }
tbody tr:nth-child(even) td { background:#FAFBFC; }
tr { page-break-inside: avoid; }
.met { color:#2F855A; font-weight:700; } .part { color:#B7791F; font-weight:700; } .no { color:#C0392B; font-weight:700; }
.callout { border-left:3pt solid #3B6FB6; background:#F7FAFF; padding:6pt 9pt; margin:8pt 0; font-size:8.6pt; }
.callout.warn { border-color:#C0392B; background:#FEF7F7; }
.sig { border-bottom:0.7pt solid #374151; height:24pt; }
.small { font-size:7.6pt; color:#6B7280; }
"""

def esc(s): return str(s).replace("&","&amp;").replace("<","&lt;").replace(">","&gt;")
def table(headers, rows, widths=None):
    h="".join('<th%s>%s</th>'%(' style="width:%s"'%widths[i] if widths else "",c) for i,c in enumerate(headers))
    b="".join("<tr>"+"".join("<td>%s</td>"%c for c in r)+"</tr>" for r in rows)
    return f"<table><thead><tr>{h}</tr></thead><tbody>{b}</tbody></table>"

def cls(s):
    if s.startswith("Not met"): return "no"
    if s.startswith("Met"): return "met"
    return "part"

parts=[]
parts.append(f'''<h1>Gate reconciliation — M0 and M1</h1>
<p class="small">NLBS/PAY/ORCH-GATE-01 · v1.0 · {date(2026,12,3).strftime('%d %B %Y')} · compared against Implementation Plan v2.2, pages 9, 10 and 22</p>
<p>Phase 1 is complete as work. This document tests that work against the two gates it sits between, using the plan's own pass conditions rather than a summary of them. Each criterion is quoted from the plan, set against what actually exists, and given one of three verdicts: <span class="met">met</span>, <span class="part">partly met</span>, <span class="no">not met</span>.</p>
<div class="callout"><b>The short answer.</b> Both gates have their deliverables complete and neither has passed, because neither carries a signature. M0 has four of six criteria evidenced and its approval missing; M1 has all four content checks met and its approval missing. A gate that is satisfied on paper and unsigned is a gate that has not been crossed.</div>''')

parts.append('<h2>1 · M0 — charter, scope and exclusions</h2>')
parts.append('<p class="small">Plan: "M0 — charter signed by all three approvers. No engineering work, including environment setup, begins before it." (p9) · "Charter, scope and exclusions signed; T0 fixed. Approved by: Sponsor." (p22)</p>')
parts.append(table(["Criterion","Plan source","Evidence produced","Verdict","What closes it"],
                   [(a,b,c,f'<span class="{cls(d)}">{d}</span>',e) for a,b,c,d,e in M0],
                   ["26%","13%","34%","13%","14%"]))
parts.append('<h2>2 · M1 — matrix and integration option</h2>')
parts.append('<p class="small">Plan: "M1 — technical authority signs the matrix, the gap list and the chosen architecture. P2 may start only afterwards." (p10) · "Six-verdict capability matrix and integration option signed. Approved by: Head of Engineering." (p22)</p>')
parts.append(table(["Criterion","Plan source","Evidence produced","Verdict","What closes it"],
                   [(a,b,c,f'<span class="{cls(d)}">{d}</span>',e) for a,b,c,d,e in M1],
                   ["26%","13%","34%","13%","14%"]))

parts.append('<h2>3 · Verdict on each gate</h2>')
parts.append(table(["Gate","Deliverables","Approval","Gate state","Next action"], [
 ("M0", '<span class="met">Complete</span> — 4 of 6 criteria evidenced; exclusions and T0 await ratification',
  '<span class="no">Missing</span> — three lines blank', '<span class="no">Not passed</span>',
  "Sign with the actual date plus the deviation note in §4"),
 ("M1", '<span class="met">Complete</span> — all four content checks met, 24 rows evidenced',
  '<span class="no">Missing</span> — Head of Engineering', '<span class="no">Not passed</span>',
  "Sign the matrix, gap list and option B on page 4"),
], ["8%","36%","22%","12%","22%"]))

parts.append('<h2>4 · Deviation record — P1 ran before M0</h2>')
parts.append('<p>This is recorded rather than tidied, because a gate that is quietly bypassed teaches the team that gates are advisory.</p>')
parts.append(table(["",""], [(f"<b>{esc(a)}</b>", esc(b)) for a,b in DEVIATION], ["18%","82%"]))

parts.append('<h2>5 · One inconsistency in the plan itself</h2>')
parts.append('<p>Page 9 requires the charter to be signed by <b>sponsor, engineering and compliance</b>. Page 22 names <b>Sponsor</b> alone as the approver for M0. The stricter reading is adopted here, for one reason: compliance is the only party that can refuse to enable a provider, so its signature on the scope is the thing that stops a routing promise being made before permission exists. The recommendation is that M2 corrects p22 to "Sponsor + Compliance".</p>')

parts.append('<h2>6 · M1 signature</h2>')
parts.append('<p>Signing below asserts that the capability matrix, the gap list and option B are the assessment of record, and that P2 may start.</p>')
parts.append('''<table style="margin-top:8pt"><thead><tr><th style="width:26%">Approver</th><th style="width:24%">Name</th><th style="width:26%">Signature</th><th style="width:12%">Date</th><th>Decision</th></tr></thead><tbody>
<tr><td><b>Head of Engineering</b><br><span class="small">technical authority for M1</span></td><td class="sig"></td><td class="sig"></td><td class="sig"></td><td>Approve / Refuse</td></tr>
</tbody></table>''')
parts.append('<div class="callout warn"><b>M0 is not signed by this document.</b> Its signature page remains in the Phase 0 Initiation Pack, unsigned. Nothing here should be read as an approval.</div>')
parts.append(f'<p class="small">Gate reconciliation · NLBS/PAY/ORCH-GATE-01 v1.0 · {date(2026,12,3).strftime("%d %B %Y")} · criteria quoted from Implementation Plan v2.2 pp. 9, 10, 22.</p>')

html = '<!doctype html><html><head><meta charset="utf-8"><title>Gate Reconciliation M0 M1</title><style>'+CSS+'</style></head><body>'+"".join(parts)+'</body></html>'
open(os.path.join(OUT,"GATE_RECONCILIATION_M0_M1_v1.0.html"),"w").write(html)
print("html:", len(html))

with open(os.path.join(OUT,"GATE_CHECKLIST_M0_M1.csv"),"w",newline="") as f:
    w=csv.writer(f); w.writerow(["gate","criterion","plan_source","evidence","verdict","what_closes_it"])
    for a,b,c,d,e in M0: w.writerow(["M0",a,b,c,d,e])
    for a,b,c,d,e in M1: w.writerow(["M1",a,b,c,d,e])
print("csv written")
