import os
W, H = 3800, 3760
C = {
 "ui":   ("#FDF0E6", "#C27A45"),
 "api":  ("#E8F0FA", "#5B8BC6"),
 "core": ("#F0F0FA", "#8A8ACD"),
 "upi":  ("#F2EAFB", "#9A6ED0"),
 "ev":   ("#E4F5EC", "#5E9C76"),
 "data": ("#FDF2E8", "#C57A40"),
 "sec":  ("#FDECEC", "#C0504D"),
 "inf":  ("#F5F5F5", "#888888"),
 "hyp":  ("#EEF4FA", "#2F5597"),
 "ext":  ("#FDF1E7", "#C77E47"),
 "gate": ("#FFF4E5", "#B45309"),
}
INK="#0B1F3A"; SUB="#5B6573"; LINE="#9AA7BA"; BLUE="#0066FF"
out=[]
MODEL=[]
def add(s): out.append(s)
def esc(s): return s.replace("&","&amp;").replace("<","&lt;").replace(">","&gt;")

def zone(x,y,w,h,title,key,dash=None):
    f,s=C[key]
    MODEL.append({"t":"zone","x":x,"y":y,"w":w,"h":h,"label":title,"key":key}); d=f' stroke-dasharray="{dash}"' if dash else ""
    add(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="10" fill="{f}" stroke="{s}" stroke-width="2"{d}/>')
    add(f'<line x1="{x}" y1="{y+38}" x2="{x+w}" y2="{y+38}" stroke="{s}" stroke-width="1.2" opacity="0.55"/>')
    add(f'<text x="{x+16}" y="{y+26}" font-family="Helvetica,Arial" font-size="19" font-weight="700" fill="{s}" letter-spacing="1.6">{esc(title.upper())}</text>')

def comp(x,y,w,h,name,sub="",key="core",size=15,sub2=""):
    f,s=C[key]
    MODEL.append({"t":"comp","x":x,"y":y,"w":w,"h":h,"label":name,"sub":(sub or sub2),"key":key})
    add(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="5" fill="#FFFFFF" stroke="{s}" stroke-width="1.4"/>')
    if sub2:
        add(f'<text x="{x+w/2}" y="{y+h/2-4}" text-anchor="middle" font-family="Helvetica,Arial" font-size="{size}" font-weight="700" fill="{INK}">{esc(name)}</text>')
        add(f'<text x="{x+w/2}" y="{y+h/2+13}" text-anchor="middle" font-family="Helvetica,Arial" font-size="{size-3}" fill="{SUB}">{esc(sub)}</text>')
        add(f'<text x="{x+w/2}" y="{y+h/2+27}" text-anchor="middle" font-family="Helvetica,Arial" font-size="{size-4}" fill="{SUB}">{esc(sub2)}</text>')
    elif sub:
        add(f'<text x="{x+w/2}" y="{y+h/2-2}" text-anchor="middle" font-family="Helvetica,Arial" font-size="{size}" font-weight="700" fill="{INK}">{esc(name)}</text>')
        add(f'<text x="{x+w/2}" y="{y+h/2+14}" text-anchor="middle" font-family="Helvetica,Arial" font-size="{size-3}" fill="{SUB}">{esc(sub)}</text>')
    else:
        add(f'<text x="{x+w/2}" y="{y+h/2+5}" text-anchor="middle" font-family="Helvetica,Arial" font-size="{size}" font-weight="700" fill="{INK}">{esc(name)}</text>')

def arrow(x1,y1,x2,y2,label="",dash=False,num=None,color="#44546A",w=2.0):
    MODEL.append({"t":"edge","x1":x1,"y1":y1,"x2":x2,"y2":y2,"label":label,"dash":dash})
    d=' stroke-dasharray="9 6"' if dash else ""
    add(f'<line x1="{x1}" y1="{y1}" x2="{x2}" y2="{y2}" stroke="{color}" stroke-width="{w}" marker-end="url(#ar)"{d}/>')
    if label:
        mx,my=(x1+x2)/2,(y1+y2)/2
        tw=len(label)*7.2+14
        add(f'<rect x="{mx-tw/2}" y="{my-13}" width="{tw}" height="22" rx="4" fill="#FFFFFF" opacity="0.93"/>')
        add(f'<text x="{mx}" y="{my+3}" text-anchor="middle" font-family="Helvetica,Arial" font-size="14.5" fill="{SUB}">{esc(label)}</text>')
    if num is not None:
        badge(x1+18 if x2>x1 else x1-18, y1+14, num)

def badge(x,y,n):
    add(f'<circle cx="{x}" cy="{y}" r="13" fill="{BLUE}"/>')
    add(f'<text x="{x}" y="{y+5}" text-anchor="middle" font-family="Helvetica,Arial" font-size="14" font-weight="700" fill="#FFFFFF">{n}</text>')

# ---------------------------------------------------------------- HEADER
add(f'<rect width="{W}" height="{H}" fill="#FFFFFF"/>')
add(f'<text x="70" y="56" font-family="Helvetica,Arial" font-size="17" font-weight="700" fill="{SUB}" letter-spacing="3">NELABS · PAYMENTS PLATFORM · SYSTEM ARCHITECTURE v1.1</text>')
add(f'<text x="70" y="106" font-family="Helvetica,Arial" font-size="40" font-weight="800" fill="#111827">Master System Architecture v1.1 — India-First Payment Orchestration Platform</text>')
add(f'<text x="70" y="140" font-family="Helvetica,Arial" font-size="18" fill="{SUB}">Merchant experience → API → orchestration → execution → providers · connections · exceptions · refund · UPI boundary · credentials · security enforcement points · baseline: implementation plan v2.2 · supersedes v1.0</text>')
add(f'<line x1="70" y1="160" x2="{W-70}" y2="160" stroke="{BLUE}" stroke-width="3"/>')

# technical legend (top right)
lx, ly = 2560, 26
add(f'<rect x="{lx}" y="{ly}" width="1170" height="120" rx="8" fill="#FBFCFE" stroke="{LINE}" stroke-width="1"/>')
add(f'<text x="{lx+16}" y="{ly+24}" font-family="Helvetica,Arial" font-size="14.5" font-weight="700" fill="{SUB}" letter-spacing="1.4">LEGEND</text>')
items=[("solid","synchronous call",0),("dashed","async event / webhook",1),("num","payment lifecycle step",0),("gate","approval gate (non-software)",1)]
for i,(k,lab,col) in enumerate(items):
    yy=ly+50+ (i//2)*34; xx=lx+16+col*380
    if k=="solid": add(f'<line x1="{xx}" y1="{yy}" x2="{xx+44}" y2="{yy}" stroke="#44546A" stroke-width="2" marker-end="url(#ar)"/>')
    elif k=="dashed": add(f'<line x1="{xx}" y1="{yy}" x2="{xx+44}" y2="{yy}" stroke="#44546A" stroke-width="2" stroke-dasharray="9 6" marker-end="url(#ar)"/>')
    elif k=="num": badge(xx+14,yy,1)
    else:
        add(f'<rect x="{xx}" y="{yy-11}" width="30" height="22" rx="3" fill="{C["gate"][0]}" stroke="{C["gate"][1]}" stroke-width="1.6" stroke-dasharray="5 3"/>')
    add(f'<text x="{xx+56 if k not in ("num","gate") else xx+36}" y="{yy+4}" font-family="Helvetica,Arial" font-size="15" fill="{SUB}">{lab}</text>')
add(f'<text x="{lx+16}" y="{ly+112}" font-family="Helvetica,Arial" font-size="14" fill="{SUB}">Authority: platform owns product logic, permissions, decisions, money truth · Hyperswitch owns payment &amp; refund execution</text>')

# ---------------------------------------------------------------- ZONE A
zone(50,180,1180,290,"A · Actors, entry points and interfaces","ui")
acts=[("Merchant owner / admin","manages account, keys, providers"),("Merchant staff","operations, refunds, review"),("Customer / payer","pays on hosted checkout"),("Internal operations","support, exceptions, replay"),("Platform administrator","lifecycle, access review")]
ix=76; iy=232
for i,(n,s) in enumerate(acts[:3]):
    comp(ix, iy+i*74, 350, 60, n, s, "ui", 15)
for i,(n,s) in enumerate(acts[3:]):
    comp(ix+366, iy+i*74, 350, 60, n, s, "ui", 15)
interfaces=[("Merchant dashboard","web console"),("Hosted checkout","customer surface"),("Public API /v1","server-to-server"),("Internal admin console","staff-only"),("Webhooks (out)","merchant endpoints")]
for i,(n,s) in enumerate(interfaces):
    comp(760, iy+i*42, 440, 34, n+"  —  "+s, "", "ui", 13)

# ---------------------------------------------------------------- ZONE B
zone(50,490,1180,330,"B · Merchant and customer experience","ui")
exp=[("Onboarding & registration","KYC handled by provider"),("Payments & status","list, detail, timeline"),("Providers & credentials","connect, rotate, revoke"),("Routing preferences","order and rules"),("Refunds","full refunds in v1"),("Settlements & reconciliation","batches, exceptions"),("Cost & fee visibility","actual, attributed"),("Webhook configuration","endpoint, secret, log"),("UPI intent & QR experience","provider-issued QR"),("Admin console","permission, replay, audit")]
for i,(n,s) in enumerate(exp):
    x=76+(i%5)*232; y=540+(i//5)*128
    comp(x,y,214,104,n,s,"ui",14)

# ---------------------------------------------------------------- ZONE C
zone(50,840,1180,300,"C · API gateway and platform entry","api")
gw=[("API gateway","TLS · routing · limits"),("Authentication","API key · session · MFA"),("Authorisation","role + scope per route"),("Tenant resolution","merchant from token only"),("Idempotency","key + request hash"),("Request validation","schema, size, method"),("Rate limiting","per tenant, per endpoint"),("Correlation & tracing","trace id propagated"),("API versioning","/v1, additive only")]
for i,(n,s) in enumerate(gw):
    x=76+(i%5)*232; y=892+(i//5)*112
    comp(x,y,214,92,n,s,"api",14)
add(f'<rect x="76" y="1090" width="1128" height="34" rx="4" fill="#FFFFFF" stroke="{C["api"][1]}" stroke-width="1.4" stroke-dasharray="6 4"/>')
add(f'<text x="640" y="1113" text-anchor="middle" font-family="Helvetica,Arial" font-size="15" fill="{SUB}">Trust boundary 1 — nothing enters the platform without authenticated tenant context; browser never holds a provider credential</text>')

# ---------------------------------------------------------------- ZONE D
zone(50,1160,1840,760,"D · Core payment orchestration platform — decision ownership","core")
core=[("Merchant management","identity, config, status"),("Provider accounts","connector ref, version"),("Credential vault","KMS, envelope, rotation"),
      ("Payment orchestration","create, coordinate, persist"),("Routing decision engine","eligibility → choice → record"),("Permission registry","scope, evidence, expiry"),
      ("Provider health","rolling success, latency"),("Refund orchestration","full refunds, verify"),
      ("UPI operations","pending, UTR, escalation"),("Webhook management","sign, retry, replay"),
      ("Reconciliation service","ingest, match, exceptions"),("Cost intelligence","fee, tax, attribution"),
      ("Analytics & reporting","aggregates, exports"),("Audit & compliance","append-only trail"),
      ("Notification service","merchant events"),("Scheduled jobs","verification, sweeps")]
for i,(n,s) in enumerate(core):
    x=76+(i%4)*452; y=1216+(i//4)*146
    comp(x,y,432,120,n,s,"core",15)
add(f'<rect x="76" y="1812" width="1790" height="88" rx="6" fill="#FFFFFF" stroke="{C["core"][1]}" stroke-width="1.4" stroke-dasharray="6 4"/>')
add(f'<text x="96" y="1840" font-family="Helvetica,Arial" font-size="14" font-weight="700" fill="{C["core"][1]}">DECISION OWNERSHIP</text>')
add(f'<text x="96" y="1864" font-family="Helvetica,Arial" font-size="15" fill="{SUB}">Platform owns: merchant identity · permission to route · routing decision · public payment id · settlement &amp; cost · audit · merchant webhooks.</text>')
add(f'<text x="96" y="1886" font-family="Helvetica,Arial" font-size="15" fill="{SUB}">Platform mirrors, never authors: payment state · refund result · provider references. UTR is evidence attached to a task — never a status change.</text>')

# ---------------------------------------------------------------- ZONE G
zone(50,1940,1840,270,"G · UPI capabilities — initiation, evidence, confirmation, status","upi")
upi=[("1 · Initiation","intent / QR via provider"),("2 · Customer evidence","approval in UPI app"),("3 · UTR submission","evidence attached"),("4 · Provider confirmation","webhook or status read")]
for i,(n,s) in enumerate(upi):
    comp(76+i*232, 1996, 214, 74, n, s, "upi", 15)
comp(1000,1996,300,74,"Provider-issued QR only","Nelabs never issues QR","upi",14)
comp(1330,1996,270,74,"Pending verification","PENDING_VERIFICATION","upi",14)
comp(1626,1996,220,74,"Escalation","ageing → operator","upi",14)
add(f'<rect x="76" y="2086" width="1770" height="104" rx="6" fill="#FFFFFF" stroke="{C["upi"][1]}" stroke-width="1.4"/>')
add(f'<text x="96" y="2114" font-family="Helvetica,Arial" font-size="14" font-weight="700" fill="{C["upi"][1]}">RULES</text>')
add(f'<text x="96" y="2138" font-family="Helvetica,Arial" font-size="15" fill="{SUB}">A UTR changes a task state, never a payment state · verification reads provider status and never creates an authorisation · no scraping, no independent QR issuance, no account rotation, no direct bank connectivity.</text>')
add(f'<text x="96" y="2162" font-family="Helvetica,Arial" font-size="15" fill="{SUB}">Source of truth: initiation = platform session · processing = Hyperswitch · succeeded / failed = provider evidence via Hyperswitch · pending = platform (derived).</text>')
add(f'<text x="96" y="2184" font-family="Helvetica,Arial" font-size="15" fill="{SUB}">Selected behaviours re-implemented from UPI Gateway (not deployed): verifier state contract · UTR evidence with attempt cap · timestamped HMAC · verification lease.</text>')

# ---------------------------------------------------------------- ZONE I
zone(50,2230,1840,300,"I · Event-driven architecture and background processing","ev")
ev=[("Engine event ingest","signed, verified upstream"),("Normalisation","map to 7 statuses"),("Deduplication","event id + payload hash"),("State application","idempotent transitions"),
    ("Outbox","transactional write"),("Dispatcher","at-least-once"),("Retry workers","backoff, 8 attempts"),("Dead-letter + replay","manual, audited")]
for i,(n,s) in enumerate(ev):
    comp(76+i*222, 2286, 206, 80, n, s, "ev", 15)
comp(76,2382,700,74,"Event contract envelope","event_id · payment_id · engine id · type · occurred_at · source · dedupe_key · correlation · version · verification","ev",13.5)
comp(796,2382,500,74,"At-least-once delivery","consumers must be idempotent","ev",13.5)
comp(1316,2382,530,74,"Reconciliation sweeps","stuck payments, missing events","ev",13.5)

# ---------------------------------------------------------------- ZONE E
zone(1930,180,1820,470,"E · Hyperswitch — payment execution engine (pinned, unmodified)","hyp")
add(f'<rect x="1956" y="230" width="1768" height="396" rx="8" fill="none" stroke="{C["hyp"][1]}" stroke-width="1.6" stroke-dasharray="10 6"/>')
hyp=[("Router API","/payments · /refunds"),("Connector execution","332 connectors"),("Payment lifecycle","authoritative state"),("Refund lifecycle","authoritative result"),
     ("Connector accounts","encrypted credential copy"),("Provider webhooks","signature verification"),("Retries & idempotency","engine-internal"),("Engine database","payments · attempts")]
for i,(n,s) in enumerate(hyp):
    comp(1980+(i%4)*440, 268+(i//4)*150, 420, 118, n, s, "hyp", 15)
add(f'<text x="1956" y="612" font-family="Helvetica,Arial" font-size="15" fill="{SUB}">Bounded system · version 2026.11.11.1-hotfix12 pinned by digest · no local patches · contract-tested on every upgrade · holds its own encrypted credential copy (never reads the Nelabs vault)</text>')

# ---------------------------------------------------------------- ZONE F
zone(1930,670,1820,270,"F · External payment providers and banking ecosystem","ext")
prov=[("Razorpay","PSP · UPI · cards"),("Cashfree","PSP · UPI · payouts-off"),("Other providers","connector by runbook"),("UPI network","NPCI rails"),("Provider APIs","order, refund, status"),("Settlement reports","file / API")]
for i,(n,s) in enumerate(prov):
    comp(1980+(i%3)*580, 726+(i//3)*98, 540, 84, n, s, "ext", 16)
add(f'<text x="1956" y="926" font-family="Helvetica,Arial" font-size="15" fill="{SUB}">Settlement flows provider → merchant directly. Nelabs never receives, holds, pools or forwards funds. Providers settle on their own schedule.</text>')

# ---------------------------------------------------------------- ZONE M
zone(1930,960,1820,190,"M · External dependencies and approval gates (non-software)","gate","8 5")
gates=[("G1 · Provider onboarding","account + sandbox access"),("G2 · Written permission","routing model approved in writing"),("G3 · Legal opinion","PG/PA classification signed"),("G4 · Production credentials","issued by provider, verified"),
       ("G5 · Security approval","pen-test closed, no criticals"),("G6 · PCI assessment","attestation route confirmed"),("G7 · Operational readiness","runbooks, on-call, rollback rehearsed"),("G8 · Launch authorisation","signed go-live memo")]
for i,(n,s_) in enumerate(gates):
    comp(1980+(i%4)*440, 1012, 420, 58, n, s_, "gate", 13.5)
add(f'<text x="1980" y="1108" font-family="Helvetica,Arial" font-size="15" fill="{SUB}">Eight gates, all mandatory before live customer payments. G1 and G2 are distinct: sandbox access never implies routing permission. G6 applies where card data touches our systems. Phase M6 proves integration, not authorisation.</text>')

# ---------------------------------------------------------------- ZONE H
zone(1930,1170,1820,520,"H · Data, persistence and tenant isolation","data")
data=[("Merchant & tenancy","merchant, users, keys"),("Provider config","accounts, versions"),("Vault (KMS)","encrypted secrets"),("Payments","payment_ref, events"),
      ("Routing decisions","candidates, reasons"),("Idempotency","key + hash"),("Refunds","refund_ref"),("Webhooks","endpoints, deliveries"),
      ("UPI tasks & UTR","verification, evidence"),("Settlement","files, lines, matches"),("Cost attribution","fee, tax, net"),("Audit log","append-only")]
for i,(n,s) in enumerate(data):
    comp(1980+(i%4)*440, 1226+(i//4)*128, 420, 104, n, s, "data", 14)
add(f'<text x="1980" y="1652" font-family="Helvetica,Arial" font-size="15" fill="{SUB}">Platform writes and reads this store synchronously (solid arrows from D). PostgreSQL (platform) · PostgreSQL (engine, separate, not joined) · Redis · object storage. All merchant-owned records are tenant-scoped; platform-global records follow explicitly defined access policies; cross-tenant access is denied (404).</text>')

# ---------------------------------------------------------------- ZONE J
zone(1930,1710,1820,380,"J · Security, compliance and governance","sec")
sec=[("Identity & access","MFA, SSO, roles"),("Tenant isolation","repository guard + suite"),("Encryption","TLS 1.2+, AES-256-GCM"),("Key management","KMS, KEK rotation"),
     ("Service auth","mTLS + 15-min token"),("Webhook security","HMAC + timestamp"),("Audit trail","actor, before/after"),("Access logging","admin actions"),
     ("Credential lifecycle","rotate, revoke, drift"),("PCI boundary","no PAN, no SAD"),("Permission controls","evidence-backed"),("Incident response","sev-1..4, post-mortem")]
for i,(n,s) in enumerate(sec):
    comp(1980+(i%4)*440, 1766+(i//4)*112, 420, 92, n, s, "sec", 13.5)
add(f'<text x="1980" y="2062" font-family="Helvetica,Arial" font-size="15" fill="{SUB}">Controls apply across every layer, not as one service. PCI DSS position and breach-notification timeline require qualified review (Q4).</text>')

# ---------------------------------------------------------------- ZONE K
zone(1930,2110,1820,220,"K · Infrastructure and deployment","inf")
inf=[("Edge / load balancer","TLS termination"),("Platform API ×2","stateless"),("Worker pool ×2","queues"),("Scheduler","single lease"),
     ("Hyperswitch stack","pinned image"),("PostgreSQL","managed"),("Redis","cache + queues"),("Object storage + KMS","SSE, versioned")]
for i,(n,s) in enumerate(inf):
    comp(1980+(i%4)*440, 2162, 420, 62, n, s, "inf", 13.5)
for i,(n,s) in enumerate([("CI/CD pipeline","lint, tests, gates, promote"),("Environments","local · staging · production"),("Backup & recovery","RPO 15 m · RTO 1 h"),("Image scanning","Trivy, Renovate")]):
    comp(1980+i*440, 2242, 420, 62, n, s, "inf", 13.5)

# ---------------------------------------------------------------- ZONE L
zone(50,3570,3700,110,"L · Monitoring, reliability and operations","inf")
mon=[("Logs","structured, redacted"),("Metrics","7 signals"),("Traces","one id per payment"),("Dashboards","merchant + ops"),
     ("Alerting","on-call routes"),("Provider health","success, latency"),("Queue depth","pending age"),("Webhook delivery","failure rate"),
     ("Reconciliation","match %, exceptions"),("DR drills","quarterly, timed")]
for i,(n,s) in enumerate(mon):
    comp(76+i*366, 3600, 344, 54, n, s, "inf", 13.5)

# ---------------------------------------------------------------- FLOWS: three labelled cross-zone calls
arrow(330,1140,330,1216,"",False,None,color="#44546A",w=2.4)
add(f'<path d="M 1890 1330 L 1908 1330 L 1908 330 L 1928 330" fill="none" stroke="{BLUE}" stroke-width="3.4" marker-end="url(#ar)"/>')
add(f'<text x="1900" y="800" font-family="Helvetica,Arial" font-size="14" font-weight="700" fill="{BLUE}" transform="rotate(-90 1900 800)" text-anchor="middle">6 · execute · mTLS</text>')
badge(1908, 1030, 6)
arrow(2510,650,2510,726,"",False,7,color=BLUE,w=3.4)
arrow(3060,726,3060,650,"",False,9)

# ---------------------------------------------------------------- LIFECYCLE BAND 1-14
zone(50,2550,3700,200,"Payment lifecycle — fourteen numbered steps, end to end","api")
steps=[("1 POST /v1/payments","merchant → API"),("2 Authenticate","tenant + scope"),("3 Idempotency","key + hash"),
       ("4 Routing evaluation","permission → eligible"),("5 Decision recorded","candidates + reason"),("6 Execute","→ Hyperswitch"),
       ("7 Provider authorises","connector call"),("8 Customer pays","UPI app or QR"),("9 Provider webhook","signed, verified"),
       ("10 Process event","dedupe + apply"),("11 State sync","seven statuses"),("12 Merchant webhook","signed delivery"),
       ("13 Reconcile","settlement match"),("14 Cost","fee + attribution")]
for i,(n,sub) in enumerate(steps):
    col=i%7; row=i//7
    x=76+col*452; y=2600+row*72
    comp(x,y,424,58,n,sub,"api",14.5)
    badge(x+16,y+12,i+1)
    if col<6:
        arrow(x+424,y+29,x+452,y+29,"",False,None,color=BLUE,w=2)
for i in range(7):
    pass


# ---------------------------------------------------------------- CROSS-ZONE CONNECTIONS
arrow(330,820,330,840,"sync",False,None,color="#44546A",w=2.2)
arrow(330,1920,330,1940,"sync",False,None,color="#44546A",w=2.2)
arrow(330,2210,330,2230,"event",True,None,color="#44546A",w=2.2)
arrow(1890,1500,1928,1500,"",True,None,color="#44546A",w=2.2)
arrow(1928,1560,1890,1560,"",False,None,color="#44546A",w=2.2)
# E -> D state sync (dashed return, offset from the outbound spine)
add(f'<path d="M 1928 330 L 1898 330 L 1898 1330 L 1890 1330" fill="none" stroke="#7B8794" stroke-width="2.2" stroke-dasharray="9 6" marker-end="url(#ar)"/>')
add(f'<text x="1888" y="700" font-family="Helvetica,Arial" font-size="13.5" font-weight="700" fill="#5B6573" transform="rotate(-90 1888 700)" text-anchor="middle">11 · state sync · async</text>')
# merchant webhook back to experience (left margin)
add(f'<path d="M 50 1860 L 28 1860 L 28 700 L 50 700" fill="none" stroke="#44546A" stroke-width="2.2" stroke-dasharray="9 6" marker-end="url(#ar)"/>')
add(f'<text x="20" y="1270" font-family="Helvetica,Arial" font-size="13.5" font-weight="700" fill="#5B6573" transform="rotate(-90 20 1270)" text-anchor="middle">12 · signed merchant webhook</text>')
# provider settlement -> data (right margin, outside zones)
add(f'<path d="M 3750 940 L 3776 940 L 3776 1600 L 3750 1600" fill="none" stroke="#B45309" stroke-width="2.2" stroke-dasharray="9 6" marker-end="url(#ar)"/>')
add(f'<text x="3788" y="1280" font-family="Helvetica,Arial" font-size="13.5" font-weight="700" fill="#B45309" transform="rotate(-90 3788 1280)" text-anchor="middle">13 · settlement files</text>')

# ---------------------------------------------------------------- EXCEPTION PATHS
zone(50,2770,3700,250,"Payment exception paths — nine cases, each with a defined safe outcome","sec")
ex=[("1 · Duplicate request","idempotency hit → return original, never re-execute"),
    ("2 · Permission missing / revoked","fail-closed · provider excluded · alert raised"),
    ("3 · Timeout, outcome unknown","PENDING_VERIFICATION · no retry · no failover"),
    ("4 · PENDING_VERIFICATION","scheduled reads under lease · ageing visible"),
    ("5 · Provider status verification","read-only call · never creates an authorisation"),
    ("6 · Late success","newer engine state version → correction + incident"),
    ("7 · Failed attempt, safe failover","failover only on provider-confirmed failure"),
    ("8 · Customer does not return","server state is truth · page catches up"),
    ("9 · Ambiguous refund response","verify before retry · never a second refund")]
for i,(n,sub) in enumerate(ex):
    col=i%3; row=i//3
    comp(76+col*1206, 2822+row*62, 1174, 54, n, sub, "sec", 14)

# ---------------------------------------------------------------- REFUND LIFECYCLE
zone(50,3040,3700,160,"Refund lifecycle — full refunds only in v1","data")
ref=[("1 Request","merchant → API"),("2 Validate","authorised + scoped"),("3 Eligibility","captured · full only"),
     ("4 Idempotency","key + payment ref"),("5 Execute","→ Hyperswitch"),("6 Provider","refund requested"),
     ("7 Result verified","read, never assumed"),("8 Sync + notify","merchant webhook")]
for i,(n,sub) in enumerate(ref):
    comp(70+i*460, 3096, 440, 54, n, sub, "data", 14)
    arrow(510+i*460, 3123, 528+i*460, 3123, "", False, None, color="#C57A40", w=1.8)
add(f'<text x="70" y="3186" font-family="Helvetica,Arial" font-size="13.5" fill="{SUB}">Partial refunds deferred (v1 scope). Ambiguous response follows path 9 in the exception band: verify, then resolve — never retry blindly. Refund authority stays with Hyperswitch; the platform synchronises and represents.</text>')

# ---------------------------------------------------------------- CREDENTIAL LIFECYCLE
zone(50,3220,3700,200,"Credential lifecycle — platform vault is authoritative, engine holds an encrypted copy","gate","8 5")
cred=[("1 Merchant submits","secure channel, never emailed"),("2 Vault encrypts","AES-256-GCM · per-merchant DEK"),("3 Provision to engine","encrypted connector copy"),
      ("4 Record","connector id + version"),("5 Rotate → pending","old stays active"),("6 Provision + verify","engine verifies credentials"),
      ("7 Activate","only after verification"),("8 Revoke old","after safe overlap period"),("9 Revoke now","selection disabled · connector removed")]
for i,(n,sub) in enumerate(cred):
    col=i%5; row=i//5
    comp(70+col*740, 3276+row*62, 700, 54, n, sub, "gate", 13.5)
add(f'<text x="790" y="3402" font-family="Helvetica,Arial" font-size="13.5" fill="{SUB}">Failure handling: provisioning fails → current version stays active · verification fails → roll back to active version · revocation is immediate and also disables routing.</text>')
add(f'<text x="70" y="3402" font-family="Helvetica,Arial" font-size="13.5" font-weight="700" fill="{C["gate"][1]}">NEVER</text>')
add(f'<text x="130" y="3402" font-family="Helvetica,Arial" font-size="13.5" fill="{SUB}">credentials to browser, customer app, logs, exports, or the engine database in plaintext.</text>')

# ---------------------------------------------------------------- VERIFICATION REGISTER
zone(50,3440,3700,110,"Technical claims — classification of every value used in this diagram","inf")
claims=[("Pinned engine version","verified · repo"),("Connector count 332","verified · repo"),("Seven payment statuses","approved · v2.2"),
        ("Retry limit 8","approved · v2.2"),("Service token 15 min","approved · P-04"),("TLS 1.2+ / AES-256-GCM","approved · design"),
        ("RPO 15 m / RTO 1 h","proposed"),("Full refunds only","approved · v2.2"),("Settlement fields","provider-dependent"),
        ("UPI connector depth","pending validation")]
for i,(n,cls) in enumerate(claims):
    comp(70+i*374, 3494, 358, 44, n, cls, "inf", 12.5)

# ---------------------------------------------------------------- FOOTER legend
items=[("Experience","#FDF0E6","#C27A45"),("API layer","#E8F0FA","#5B8BC6"),("Core platform","#F0F0FA","#8A8ACD"),("UPI","#F2EAFB","#9A6ED0"),
       ("Events","#E4F5EC","#5E9C76"),("Data","#FDF2E8","#C57A40"),("Security","#FDECEC","#C0504D"),("Infrastructure","#F5F5F5","#888888"),
       ("Hyperswitch","#EEF4FA","#2F5597"),("Providers","#FDF1E7","#C77E47"),("Approval gates","#FFF4E5","#B45309")]
x=70
for name,f,s in items:
    add(f'<rect x="{x}" y="17" width="18" height="18" rx="3" fill="{f}" stroke="{s}" stroke-width="1.6"/>')
    add(f'<text x="{x+26}" y="32" font-family="Helvetica,Arial" font-size="15" fill="{SUB}">{name}</text>')
    x+=26+len(name)*7.6+26
# move footer legend to bottom above the dark bar
add(f'<rect x="0" y="{H-46}" width="{W}" height="46" fill="#FBFCFE"/>')
x=70
for name,f,s in items:
    add(f'<rect x="{x}" y="{H-34}" width="16" height="16" rx="3" fill="{f}" stroke="{s}" stroke-width="1.6"/>')
    add(f'<text x="{x+24}" y="{H-21}" font-family="Helvetica,Arial" font-size="14.5" fill="{SUB}">{name}</text>')
    x+=24+len(name)*7.0+22

svg=f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" width="{W}" height="{H}">
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="9" markerHeight="9" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="#44546A"/></marker></defs>
{chr(10).join(out)}
</svg>'''
open("master_architecture.svg","w").write(svg)
import json; json.dump(MODEL, open("model_v11.json","w"))
print("svg written", len(svg))
