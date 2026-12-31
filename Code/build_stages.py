import re, glob, html, json

BASE = "development-plan_v2.0_2026-12-03/06_PHASES"
SRC = "Documents/implementation_plan_v2_source.html"
OUT = "Documents/_v2_stages.html"

STAGES = {
"00": [("Agree the scope",["P0-T01","P0-T02","P0-T03"]),
       ("Fix success and decision rights",["P0-T04","P0-T05"]),
       ("Charter and sign-off",["P0-T06","P0-T07","P0-T08"])],
"01": [("Establish the facts",["P1-T01","P1-T02","P1-T03"]),
       ("Run both systems",["P1-T04","P1-T05"]),
       ("Tenancy and data",["P1-T06"]),
       ("Decide the architecture",["P1-T07","P1-T08","P1-T09"])],
"02": [("Requirements",["P2-T01","P2-T02"]),
       ("Lifecycle and contract",["P2-T03","P2-T04","P2-T05"]),
       ("Ownership, diagrams, security",["P2-T06","P2-T07","P2-T08"]),
       ("Freeze",["P2-T09"])],
"03": [("The legal position",["P3-T01","P3-T05"]),
       ("Provider permission",["P3-T02","P3-T03","P3-T04"]),
       ("Production path",["P3-T06"]),
       ("Fallback and evidence",["P3-T07","P3-T08"])],
"04": [("Repositories and topology",["P4-T01","P4-T02"]),
       ("Engine bring-up",["P4-T03"]),
       ("Pipeline and gates",["P4-T04","P4-T05"]),
       ("Secrets, observability, recovery",["P4-T06","P4-T07","P4-T08","P4-T09"])],
"05": [("Config and schema",["P5-T01","P5-T02"]),
       ("Identity and tenancy",["P5-T03"]),
       ("Payment core",["P5-T04","P5-T05"]),
       ("Webhooks, mock, drills",["P5-T06","P5-T07","P5-T08","P5-T09"])],
"06": [("Provision the engine",["P6-T01"]),
       ("Client and contracts",["P6-T02"]),
       ("Mapping and permission",["P6-T03","P6-T04"]),
       ("Routing, ledger, refunds, drills",["P6-T05","P6-T06","P6-T07","P6-T08","P6-T09"])],
"07": [("Capability and handoff",["P7-T01","P7-T02"]),
       ("Scheduler and queue",["P7-T03","P7-T04"]),
       ("UTR and errors",["P7-T05","P7-T06"]),
       ("Reporting and proofs",["P7-T07","P7-T08"])],
"08": [("Design system",["P8-T01"]),
       ("Merchant screens",["P8-T02","P8-T03","P8-T04"]),
       ("Checkout",["P8-T05","P8-T06"]),
       ("Roles, exports, quality",["P8-T07","P8-T08","P8-T09"])],
"09": [("Merchant administration",["P9-T01"]),
       ("Permissions and health",["P9-T02","P9-T03"]),
       ("Replay and exceptions",["P9-T04","P9-T05"]),
       ("Support, audit, access",["P9-T06","P9-T07","P9-T08"])],
"10": [("Collect and parse",["P10-T01","P10-T02","P10-T03"]),
       ("Match",["P10-T04","P10-T05"]),
       ("Cost",["P10-T06","P10-T07"]),
       ("Screens and measurement",["P10-T08","P10-T09"])],
"11": [("Freeze and journeys",["P11-T01","P11-T02"]),
       ("Fault injection and duplicates",["P11-T03","P11-T04"]),
       ("Webhook chaos",["P11-T05"]),
       ("Security, load, restore, sign-off",["P11-T06","P11-T07","P11-T08","P11-T09"])],
"12": [("Production readiness",["P12-T01","P12-T02","P12-T03"]),
       ("Onboarding and baseline",["P12-T04","P12-T05","P12-T06"]),
       ("Measurement",["P12-T07","P12-T08"]),
       ("Report, ramp, handover",["P12-T09","P12-T10"])],
}

NAMES = {"00":"Project Initiation and Product Definition","01":"Repository Assessment and Technical Discovery",
"02":"Product Requirements and System Architecture","03":"Legal, Compliance and Provider Feasibility",
"04":"Development Environment and Infrastructure","05":"Core Platform Foundation",
"06":"Hyperswitch Integration","07":"UPI Capability Integration",
"08":"Merchant and Customer Experience","09":"Internal Admin and Operations",
"10":"Reconciliation, Analytics and Intelligence","11":"End-to-End Testing, Security and Performance",
"12":"Pilot, Production Readiness and Launch"}

def sec(t, n):
    m = re.search(rf'^## {n} · .*?$(.*?)(?=^## |\Z)', t, re.M | re.S)
    return m.group(1).strip() if m else ""

def bullets(md):
    out=[]
    for line in md.split("\n"):
        line=line.strip()
        if line.startswith("- "):
            s=line[2:]
            s=re.sub(r'\*\*(.+?)\*\*', r'<strong>\1</strong>', s)
            s=re.sub(r'`(.+?)`', r'<code>\1</code>', s)
            out.append(f"<li>{s}</li>")
    return "<ul>"+"".join(out)+"</ul>" if out else ""

def table_bullets(md):
    out=[]
    for line in md.split("\n"):
        line=line.strip()
        if line.startswith("|") and not set(line)<=set("|-: "):
            c=[x.strip() for x in line.strip("|").split("|")]
            if len(c)==2 and c[0].lower() not in ("risk","what we do about it"):
                out.append(f"<li><strong>{c[0]}.</strong> {c[1]}</li>")
    return "<ul>"+"".join(out)+"</ul>" if out else ""

def para(md):
    lines=[l.strip() for l in md.split("\n") if l.strip() and not l.strip().startswith(("|","-"))]
    s=" ".join(lines)
    s=re.sub(r'\*\*(.+?)\*\*', r'<strong>\1</strong>', s)
    s=re.sub(r'`(.+?)`', r'<code>\1</code>', s)
    return f"<p>{s}</p>" if s else ""

pages=[]
for f in sorted(glob.glob(f"{BASE}/*.md")):
    t=open(f).read()
    pid=re.search(r'PHASE (\d+) ·', t).group(1)
    dur=re.search(r'\| \*\*Duration\*\* \| (.+?) \|', t).group(1)
    gate=re.search(r'\| \*\*Gate\*\* \| (.+?) \|', t).group(1)
    gate_txt=re.sub(r"\|.*\|","",sec(t,22)).replace("**","").strip()
    obj=para(sec(t,1))
    produces=bullets(sec(t,17)) or para(sec(t,17))
    accept=bullets(sec(t,18)) or para(sec(t,18))
    roles=para(sec(t,20))
    risks=bullets(sec(t,19)) or table_bullets(sec(t,19))
    # tasks
    tasks={}
    for line in t.split("\n"):
        if re.match(r'^\| P\d+-T\d+', line):
            c=[x.strip() for x in line.strip().strip("|").split("|")]
            tasks[c[0]]={"name":c[1],"days":c[6],"acc":c[7]}
    st_html=[]
    for i,(title,ids) in enumerate(STAGES[pid], start=1):
        days=sum(float(tasks[x]["days"]) for x in ids if x in tasks)
        items="".join(f"<li><strong>{tasks[x]['name']}.</strong> {html.escape(tasks[x]['acc'])}</li>" for x in ids if x in tasks)
        st_html.append(f"""<h3 class="stage">Stage {int(pid)}.{i} — {title}</h3>
<p class="stage-intro">{len(ids)} task{'s' if len(ids)>1 else ''} · {days:g} working day{'s' if days!=1 else ''}</p>
<ul>{items}</ul>""")
    pages.append(f"""<section class="page">
<h3 class="phase"><span class="num">PHASE {int(pid)}</span> &nbsp;{NAMES[pid]}</h3>
<div class="rule"></div>
<p class="phase-kicker">{html.escape(dur)} · {html.escape(gate)}</p>
<h2 class="sec">Objective</h2>
{obj}
<h2 class="sec">Team, Timing &amp; What to Watch</h2>
<table><tr><th style="width:50%">Who is involved</th><th>When it happens</th></tr>
<tr><td>{roles.split('</p>')[0].replace('<p>','') if roles else ''}</td><td>{html.escape(dur)}</td></tr></table>
<p>Watch out for these in this phase:</p>
{risks}
<h2 class="sec">What This Phase Produces</h2>
{produces}
{''.join(st_html)}
<h2 class="sec">Sign-off Checks for This Phase</h2>
{accept}
<div class="milestone"><span class="label">Milestone | Exit Gate</span>
{html.escape(gate_txt)}</div>
</section>""")

frag="\n".join(pages)

# milestones at a glance page
ms_rows=[
("M0","Charter, scope and exclusions signed; T0 fixed","Sponsor"),
("M1","Six-verdict capability matrix and integration option signed","Head of Engineering"),
("M2","Requirements, lifecycle, API and ownership frozen","Head of Engineering"),
("M3","Written provider position and legal opinion, or selected fallback","Compliance"),
("M4","Clean machine to running stack; pipeline gates proven","Head of Engineering"),
("M5","Mock-provider lifecycle proven, duplicates and unknown states included","Head of Engineering"),
("M6","Real payment and refund; unpermitted provider blocked","Head of Engineering"),
("M7","UPI pending resolves or escalates; UTR cannot fake success","Product"),
("M8","Merchant self-service; export equals screen","Product"),
("M9","Operations without database access; no impersonation","Compliance"),
("M10","Reconciliation at threshold; cost within tolerance","Sponsor + Finance"),
("M11","Zero duplicates; no open criticals; restore proven","Sponsor + Compliance"),
("M12","Three merchants live for thirty days; handover complete","Sponsor"),
]
ms_page = """<section class="page">
<div class="part-label">Part D</div>
<h1 class="part">Milestones at a Glance</h1>
<div class="rule"></div>
<p class="part-sub">Thirteen gates, one per phase. Each must be met and approved before the next phase starts.</p>
<table><tr><th style="width:8%">Gate</th><th>Passes when</th><th style="width:24%">Approved by</th></tr>
""" + "".join(f"<tr><td><strong>{g}</strong></td><td>{w}</td><td>{a}</td></tr>" for g,w,a in ms_rows) + """
</table>
<h2 class="sec">What crossing each gate buys</h2>
<p>A gate is not an internal formality. Each one converts effort into something the business can use.</p>
<table><tr><th style="width:8%">Gate</th><th>What it unlocks</th></tr>
<tr><td>M0</td><td>You know what is being built and what is refused, before more is spent.</td></tr>
<tr><td>M1</td><td>You know what we are building on, with the evidence, and the gap costed in weeks.</td></tr>
<tr><td>M2</td><td>The design is fixed, so the build is predictable and later changes are priced.</td></tr>
<tr><td>M3</td><td>You know whether routing is permitted, in writing — or which fallback applies.</td></tr>
<tr><td>M4</td><td>Any engineer can stand the system up, and the pipeline refuses unsafe code.</td></tr>
<tr><td>M5</td><td>The core works and cannot double-charge under stress.</td></tr>
<tr><td>M6</td><td>Real money moves through a real provider, with compliance enforced in code.</td></tr>
<tr><td>M7</td><td>Customers in the target market can pay, and uncertainty is handled honestly.</td></tr>
<tr><td>M8</td><td>Merchants can run themselves without calling support.</td></tr>
<tr><td>M9</td><td>The team can operate the product without touching a database.</td></tr>
<tr><td>M10</td><td>The company can prove what a payment costs and what settled.</td></tr>
<tr><td>M11</td><td>The system is proven under deliberate failure — the evidence a pilot needs.</td></tr>
<tr><td>M12</td><td>A live business with paying merchants and a team that can run it.</td></tr>
</table>
</section>"""

src=open(SRC).read()
start=src.index('<section class="page">\n<h3 class="sub" style="margin-top:0">')
end=src.index('<section class="page">\n  <div class="part-label">Part E</div>')
new=src[:start] + frag + "\n" + ms_page + "\n" + src[end:]
open(OUT,"w").write(new)
print("phase pages:", len(pages), "| size:", len(new))
