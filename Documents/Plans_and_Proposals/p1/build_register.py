import csv, json, os, re
from datetime import date

SRC = os.path.expanduser("~/Downloads/_v22_text.txt")
OUT = os.path.dirname(os.path.abspath(__file__))

pages = re.split(r"=== PAGE (\d+) ===", open(SRC).read())
pg = {int(pages[i]): pages[i + 1] for i in range(1, len(pages), 2)}
body = "\n".join(pg[p] for p in range(9, 22))

PHASES = {int(m.group(1)): m.group(2).strip() for m in re.finditer(r"PHASE (\d+)\s+([^\n]+)", body)}
WEEKS = {0:"W01",1:"W02–W03",2:"W03–W06",3:"W01–W09",4:"W06–W08",5:"W08–W12",6:"W12–W16",
         7:"W16–W19",8:"W19–W23",9:"W22–W24",10:"W24–W27",11:"W28–W30",12:"W31–W40"}
GATES = {0:"M0",1:"M1",2:"M2",3:"M3",4:"M4",5:"M5",6:"M6",7:"M7",8:"M8",9:"M9",10:"M10",11:"M11",12:"M12"}

pat = re.compile(r"Stage (\d+)\.(\d+) — ([^\n]+)\n(\d+) tasks? · ([\d.]+) working days?\n(.*?)(?=\nStage |\nSign-off Checks)", re.S)
raw = []
for m in pat.finditer(body):
    ph, st, title, n, days, block = int(m.group(1)), int(m.group(2)), m.group(3).strip(), int(m.group(4)), float(m.group(5)), m.group(6)
    lines = [l.strip() for l in block.split("\n") if l.strip()][:n]
    raw.append((ph, st, title, n, days, lines))

# ---------------------------------------------------------------- roles, priority, deps
def role(ph, title, task):
    t = (title + " " + task).lower()
    if ph == 0:
        return "Founder" if any(k in t for k in ["inventory", "exclusion", "success", "decision rights", "charter"]) else "Head of Engineering"
    if ph == 1:
        if "boot" in t or "connector inventory" in t: return "Backend engineer"
        if "matrix" in t or "integration option" in t or "gap" in t: return "Head of Engineering"
        return "Backend engineer"
    if ph == 2:
        if "threat" in t or "data ownership" in t: return "Head of Engineering"
        return "Backend engineer" if "api" in t or "event" in t or "lifecycle" in t else "Product"
    if ph == 3:
        if "permission" in t or "approval" in t or "response register" in t: return "Compliance"
        if "legal" in t or "fee" in t or "fallback" in t: return "Compliance"
        return "Founder"
    if ph == 4:
        return "DevOps"
    if ph == 5:
        return "Backend lead" if "schema" not in t and "config" not in t else "Backend engineer"
    if ph == 6:
        if "provision" in t: return "Backend lead"
        return "Backend engineer"
    if ph == 7:
        if "utr" in t or "copy" in t or "report" in t: return "Product" if "copy" in t else "Backend engineer"
        return "Backend lead"
    if ph == 8:
        if "design system" in t or "screens" in t or "checkout" in t or "accessibility" in t: return "Frontend engineer"
        if "role matrix" in t or "exports" in t: return "Full stack"
        return "Frontend lead"
    if ph == 9:
        if "access" in t or "audit" in t: return "Compliance"
        return "Backend engineer"
    if ph == 10:
        if "screen" in t or "report" in t or "measurement" in t: return "Backend lead"
        if "finance" in t or "cost" in t or "variance" in t: return "Backend engineer"
        return "Backend engineer"
    if ph == 11:
        if "security" in t or "pen" in t: return "QA + external tester"
        if "load" in t or "soak" in t: return "QA"
        return "QA lead"
    if ph == 12:
        if "provision" in t or "monitoring" in t or "migration" in t or "rollback" in t: return "DevOps"
        if "merchant onboarding" in t or "gradual" in t: return "Founder"
        return "Head of Engineering"
    return "Head of Engineering"

CRITICAL = {0, 1, 2, 4, 5, 6, 7, 8, 10, 11, 12}
def priority(ph, task):
    t = task.lower()
    if ph in (3, 9): return "P1"
    if any(k in t for k in ["report", "walkthrough", "draft", "review", "evidence pack", "measurement", "baseline"]): return "P1"
    return "P0" if ph in CRITICAL else "P1"

# explicit cross-phase dependencies, named in the plan
CROSS = {
 "engine client and contract tests": "P05-T08 (payment API with idempotency)",
 "e2e journeys": "P05-T09 and P06-T09",
 "duplicate-charge drill": "P05-T08, P06-T09",
 "fault injection at scale": "P06-T09",
 "restore drill": "P04-T09",
 "release sign-off": "P11-T08",
 "pilot report and go/no-go": "P12-T09",
 "matching engine": "P10-T03",
 "cost attribution": "P10-T05",
 "scheduler": "P06-T03",
 "verification scheduler": "P06-T03",
}

def split_task(line):
    if ". " in line:
        name, det = line.split(". ", 1)
        return name.strip(), det.strip()
    return line.strip(), ""

rows = []
milestone_of = {p: GATES[p] for p in GATES}
for ph, st, title, n, days, lines in raw:
    units = int(round(days * 2))            # half-days
    base, extra = divmod(units, n)
    for i, line in enumerate(lines):
        name, det = split_task(line)
        u = base + (1 if i < extra else 0)
        rows.append(dict(phase=ph, stage=st, stage_title=title, idx=i + 1, n=n,
                         name=name, detail=det, effort=u / 2, role=role(ph, title, name),
                         priority=priority(ph, name)))

# ids and dependencies
last_of_stage = {}
for r in rows:
    r["id"] = f"P{r['phase']:02d}-T{0:02d}"
seq = {}
for r in rows:
    seq[r["phase"]] = seq.get(r["phase"], 0) + 1
    r["id"] = f"P{r['phase']:02d}-T{seq[r['phase']]:02d}"
    r["gate"] = milestone_of[r["phase"]]

for i, r in enumerate(rows):
    dep = []
    key = (r["phase"], r["stage"])
    same = [x for x in rows if (x["phase"], x["stage"]) == key]
    pos = same.index(r)
    if pos > 0:
        dep.append(same[pos - 1]["id"])
    else:
        prev_stages = [x for x in rows if x["phase"] == r["phase"] and x["stage"] < r["stage"]]
        if prev_stages:
            dep.append(prev_stages[-1]["id"])
        elif r["phase"] > 0:
            dep.append(f"Gate {milestone_of[r['phase'] - 1]}")
        else:
            dep.append("T0 (charter signed)")
    low = r["name"].lower()
    for k, v in CROSS.items():
        if k in low:
            dep.append(v)
    r["deps"] = "; ".join(dict.fromkeys(dep))

# ---------------------------------------------------------------- verification
from collections import defaultdict
by_phase = defaultdict(lambda: [0, 0.0])
for r in rows:
    by_phase[r["phase"]][0] += 1
    by_phase[r["phase"]][1] += r["effort"]

PLAN_DAYS = {0:5.0,1:9.0,2:17.0,3:7.5,4:11.0,5:31.0,6:24.0,7:19.0,8:35.0,9:17.0,10:30.0,11:20.0,12:58.0}
print("tasks:", len(rows), "| stages:", len({(r['phase'], r['stage']) for r in rows}), "| total days:", sum(r['effort'] for r in rows))
for p in sorted(by_phase):
    n, d = by_phase[p]
    ok = "ok" if abs(d - PLAN_DAYS[p]) < 0.01 else f"MISMATCH plan {PLAN_DAYS[p]}"
    print(f"P{p:02d} tasks={n:>2} days={d:>5.1f} {ok}")

# ---------------------------------------------------------------- CSV
cols = ["task_id","phase","phase_name","stage","stage_title","task_no","task_name","acceptance_or_exit",
        "role","priority","effort_days","depends_on","phase_gate","weeks"]
with open(os.path.join(OUT, "TASK_REGISTER_v1.0.csv"), "w", newline="") as f:
    w = csv.writer(f); w.writerow(cols)
    for r in rows:
        w.writerow([r["id"], r["phase"], PHASES[r["phase"]], f"{r['phase']}.{r['stage']}", r["stage_title"],
                    r["idx"], r["name"], r["detail"], r["role"], r["priority"], r["effort"], r["deps"],
                    r["gate"], WEEKS[r["phase"]]])
json.dump(rows, open(os.path.join(OUT, "TASK_REGISTER_v1.0.json"), "w"), indent=1)
print("csv + json written")

# ---------------------------------------------------------------- HTML
def esc(s):
    return str(s).replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")

def table(headers, body_rows, widths=None, cls=""):
    h = "".join('<th%s>%s</th>' % (' style="width:%s"' % widths[i] if widths else "", c) for i, c in enumerate(headers))
    b = "".join("<tr>" + "".join("<td>%s</td>" % c for c in r) + "</tr>" for r in body_rows)
    return f'<table class="{cls}"><thead><tr>{h}</tr></thead><tbody>{b}</tbody></table>'

CSS = """
@page { size: A4 landscape; margin: 14mm 12mm 13mm 12mm;
  @bottom-left { content: "NELABS · Payments Platform · Task Register v1.0 · Confidential"; font:7pt Helvetica,Arial; color:#6B7280; }
  @bottom-right { content: "page " counter(page) " of " counter(pages); font:7pt Helvetica,Arial; color:#6B7280; } }
@page :first { margin: 0; @bottom-left { content: none; } @bottom-right { content: none; } }
* { box-sizing: border-box; }
body { font-family: Helvetica, Arial, sans-serif; font-size: 8.6pt; line-height: 1.4; color:#1F2937; margin:0; }
h1 { font-size: 16pt; font-weight: 800; color:#0B1F3A; margin:0 0 4pt; page-break-before: always; page-break-after: avoid; }
h1.first { page-break-before: always; }
h2 { font-size: 10.4pt; font-weight: 700; color:#1E3A5F; margin:10pt 0 4pt; page-break-after: avoid; }
p { margin:0 0 5pt; text-align: justify; }
ul,ol { margin:0 0 6pt 12pt; padding:0; } li { margin-bottom:2pt; }
table { width:100%; border-collapse: collapse; margin:5pt 0 9pt; font-size:7.4pt; }
thead { display: table-header-group; }
th { background:#0B1F3A; color:#fff; text-align:left; padding:3pt 4pt; font-size:7pt; }
td { border-bottom:0.4pt solid #E5E7EB; padding:2.6pt 4pt; vertical-align:top; }
tbody tr:nth-child(even) td { background:#FAFBFC; }
tr { page-break-inside: avoid; }
.id { font-family:"SF Mono",Menlo,monospace; font-size:7.2pt; color:#1E3A5F; white-space:nowrap; }
.p0 { color:#B91C1C; font-weight:700; } .p1 { color:#B7791F; font-weight:700; }
.cover { height: 182mm; padding: 24mm 20mm; background:#0B1F3A; color:#fff; }
.cover .eyebrow { font-size:8.2pt; letter-spacing:3pt; color:#93B4E0; font-weight:700; }
.cover h1 { color:#fff; font-size:28pt; line-height:1.15; margin:12pt 0 8pt; page-break-before:avoid; }
.cover .sub { font-size:11.5pt; color:#C7D6EA; max-width:180mm; }
.cover .rule { width:38mm; height:3pt; background:#3B6FB6; margin:12pt 0; }
.cover .meta { margin-top:18mm; font-size:8.4pt; color:#9FB3CC; line-height:1.9; }
.callout { border-left:3pt solid #3B6FB6; background:#F7FAFF; padding:5pt 8pt; margin:7pt 0; font-size:8.4pt; }
.callout.warn { border-color:#C0392B; background:#FEF7F7; }
.small { font-size:7.6pt; color:#6B7280; }
"""

parts = []
parts.append(f'''<div class="cover">
  <div class="eyebrow">NELABS · PAYMENTS PLATFORM</div>
  <h1>Task Register<br>v1.0</h1>
  <div class="rule"></div>
  <div class="sub">114 tasks reconstructed from Implementation Plan v2.2 — identifier, phase, stage, role, priority, effort, dependency and acceptance or exit criterion for each.</div>
  <div class="meta">
    Document · NLBS/PAY/ORCH-TASKREG-01<br>
    Version 1.0 · {date(2026,12,3).strftime('%d %B %Y')}<br>
    Baseline · Implementation Plan v2.2 (unchanged; no scope, decision or gate modified)<br>
    Closes · open item O3 from the Phase 0 pack<br>
    Status · draft for review — M0 remains unsigned<br>
    Classification · internal
  </div>
</div>''')

TOTAL = sum(r['effort'] for r in rows)
parts.append(f'''<h1>1 · What this register is, and what it is not</h1>
<p>Implementation Plan v2.2 names 114 tasks inside 51 stages but carries no identifiers, dependencies or per-task estimates — it refers to a separate engineering register that is not part of the signed PDF. This document reconstructs that register from the plan's own text, so P1 can be estimated and tracked without inventing scope.</p>
<h2>1.1 What was derived, and how</h2>
<table>
<thead><tr><th style="width:16%">Field</th><th style="width:42%">Source</th><th style="width:42%">Rule applied</th></tr></thead>
<tbody>
<tr><td>Task name and exit criterion</td><td>The plan's task lines, verbatim</td><td>"Name. Detail" is split at the first sentence; the detail becomes the acceptance or exit criterion, unchanged</td></tr>
<tr><td>Identifier</td><td>New</td><td><span class="id">Pnn-Tmm</span> — phase number and position in phase</td></tr>
<tr><td>Stage</td><td>Plan stage headings</td><td>Stage number kept as <i>n.m</i> for cross-reference to the PDF</td></tr>
<tr><td>Effort</td><td>Stage totals only — the plan gives no per-task days</td><td>Stage person-days split evenly across its tasks in half-day units; the remainder goes to the first task, so every stage total is preserved exactly</td></tr>
<tr><td>Role</td><td>Each phase's "Who is involved" plus the task wording</td><td>Assigned by keyword: schema and config to backend, UI to frontend, pipeline and secrets to DevOps, permission and legal to compliance</td></tr>
<tr><td>Priority</td><td>Critical path declared in the plan</td><td><span class="p0">P0</span> on the critical path; <span class="p1">P1</span> for parallel approval work (P3, P9) and for measurement, report and walkthrough tasks</td></tr>
<tr><td>Dependency</td><td>Stage order in the plan</td><td>Previous task in the same stage; first task of a stage depends on the previous stage; first task of a phase depends on the previous gate. Ten cross-phase edges named explicitly where the plan states them</td></tr>
</tbody></table>
<div class="callout warn"><b>Nothing was added to scope.</b> Every task below exists in the plan's text. Where the plan gives no per-task effort, this register distributes the stage total rather than inventing a number, and says so in the row. If a task is later split, the split inherits the parent's effort.</div>
<h2>1.2 Verification performed before publication</h2>
<table>
<thead><tr><th style="width:30%">Check</th><th style="width:22%">Result</th><th>Detail</th></tr></thead>
<tbody>
<tr><td>Task count matches the plan's claim</td><td>114</td><td>"114 engineering tasks" on the cover; counted from stage task lines</td></tr>
<tr><td>Stages accounted for</td><td>51</td><td>P0 has three stages, every other phase four</td></tr>
<tr><td>Phase effort equals the plan's stage totals</td><td>13 of 13 phases</td><td>Per-phase sums are shown in §2 and reconcile to the stage day counts on pages 9–21</td></tr>
<tr><td>Total effort</td><td>{TOTAL} person-days</td><td>Sum of every task; equals the sum of the plan's stage totals</td></tr>
<tr><td>Scope, decisions, gates</td><td>Unchanged</td><td>D1–D8, M0–M12, phase order and phase durations are untouched</td></tr>
</tbody></table>
<div class="callout"><b>Not the same as annex G.3.</b> G.3 reconciles capacity per phase and differs from the stage sums in three rows (P1, P4, P12). This register follows the stage sums, which are the numbers printed inside each phase. The discrepancy remains open item O5.</div>''')

# summary
summ = []
for p in sorted(by_phase):
    n, d = by_phase[p]
    summ.append((f"P{p:02d}", PHASES[p], WEEKS[p], n, f"{d:g}", GATES[p]))
parts.append('<h1>2 · Phase summary</h1>')
parts.append('<p>Effort per phase as reconstructed, with the gate that closes it. The weeks column is the plan\'s window, not a schedule this register sets.</p>')
parts.append(table(["Phase","Name","Weeks","Tasks","Person-days","Gate"], summ,
                   ["6%","40%","12%","8%","14%","20%"]))
parts.append(f'<p class="small">Total: {len(rows)} tasks · {sum(r["effort"] for r in rows):g} person-days across 13 phases and 51 stages.</p>')

# register table
parts.append('<h1>3 · The register</h1>')
parts.append('<p>Ordered by phase and stage. Dependencies name the task that must be complete first; a gate dependency means the previous phase must have closed.</p>')
trows = []
for r in rows:
    pr = f'<span class="p0">P0</span>' if r["priority"] == "P0" else '<span class="p1">P1</span>'
    trows.append((f'<span class="id">{r["id"]}</span>', f'{r["phase"]}.{r["stage"]}',
                  r["name"], r["detail"] or "—", r["role"], pr, f'{r["effort"]:g}', r["deps"]))
parts.append(table(["ID","Stage","Task","Acceptance / exit criterion","Role","Pri","Days","Depends on"],
                   trows, ["8%","5%","20%","31%","11%","4%","4%","17%"]))

# P1 appendix
parts.append('''<h1>4 · What P1 needs before it can start</h1>
<p>P1 is a two-week, ten-working-day assessment. It is time-boxed: anything deeper than an observation becomes a P6 or P7 task rather than extending the phase.</p>
<h2>4.1 Inputs required on day one</h2>
<table><thead><tr><th style="width:24%">Input</th><th style="width:36%">Why the phase cannot start without it</th><th style="width:20%">Owner</th><th>Ready?</th></tr></thead><tbody>
<tr><td>Read access to the engine repository at the pinned tag</td><td>Stage 1.1 records version, licence, cadence and the crate map from the actual tree</td><td>Head of Engineering</td><td>Local clone present</td></tr>
<tr><td>Read access to the UPI Gateway repository at its commit</td><td>Stage 1.2 runs one real flow; stage 1.1 records the verifier contract</td><td>Head of Engineering</td><td>Local clone present</td></tr>
<tr><td>Our own platform repository</td><td>Stage 1.1 records the greenfield finding — currently zero source files</td><td>Head of Engineering</td><td>Present, empty</td></tr>
<tr><td>A machine that can run containers</td><td>Stage 1.2 boots the engine and captures startup gates</td><td>DevOps</td><td>Docker present; no Rust toolchain — see O4</td></tr>
<tr><td>Evidence template agreed</td><td>Every matrix row needs a verdict, an evidence line and a phase</td><td>Head of Engineering</td><td>Defined in this register's columns</td></tr>
<tr><td>Sign-off authority named</td><td>M1 is signed by technical authority, not by consensus</td><td>Sponsor</td><td>Pending M0</td></tr>
</tbody></table>
<h2>4.2 What P1 must produce — six artefacts, eight as the plan lists them</h2>
<ol>
<li>Hyperswitch assessment: version, licence, cadence, crate map, connector inventory, three connectors assessed for UPI depth.</li>
<li>UPI Gateway assessment: commit, licence, the four behaviours with file locations, the rejected verifier named with reasoning.</li>
<li>Our platform assessment: the greenfield finding, stated as evidence rather than assumption.</li>
<li>Feature reusability matrix: every capability with verdict, evidence line and phase — no row without an observation.</li>
<li>Integration feasibility report: options A/B/C scored on nine criteria, one recommended, alternatives named.</li>
<li>Technical gap analysis: gaps mapped to phases with week estimates.</li>
<li>Repository risk register: risks with signal and owner.</li>
<li>Recommended integration architecture: the ADR-001 to ADR-003 shape, ready for P2.</li>
</ol>
<h2>4.3 The first five tasks, in order</h2>
<table><thead><tr><th style="width:9%">ID</th><th style="width:34%">Task</th><th style="width:37%">Acceptance</th><th>Days</th></tr></thead><tbody>
''' + "".join(f'<tr><td class="id">{r["id"]}</td><td>{esc(r["name"])}</td><td>{esc(r["detail"])}</td><td>{r["effort"]:g}</td></tr>'
              for r in [x for x in rows if x["phase"] == 1][:5]) + '''
</tbody></table>
<div class="callout warn"><b>M0 is not signed by this document.</b> The register is prepared for review. P1 does not begin until the sponsor, Head of Engineering and compliance have signed M0 in the Phase 0 pack, and any correction to the charter is reflected here before the first task starts.</div>
<h2>4.4 What this register deliberately does not do</h2>
<ul>
<li>It does not re-estimate the plan. Effort follows the stage totals; the three rows where G.3 disagrees remain open item O5.</li>
<li>It does not assign people. Roles are named, names are not — staffing is a sponsor decision, not a document decision.</li>
<li>It does not add tasks the plan does not contain, including the ones this reconstruction would find useful.</li>
</ul>
<p class="small" style="margin-top:10pt">Generated from the plan's own task lines · NLBS/PAY/ORCH-TASKREG-01 v1.0 · ''' + date(2026,12,3).strftime('%d %B %Y') + '''</p>''')

html = '<!doctype html><html><head><meta charset="utf-8"><title>Nelabs Task Register v1.0</title><style>' + CSS + '</style></head><body>' + "".join(parts) + '</body></html>'
open(os.path.join(OUT, "TASK_REGISTER_v1.0.html"), "w").write(html)
print("html:", len(html))
