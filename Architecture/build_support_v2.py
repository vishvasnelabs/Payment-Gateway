W, H = 1680, 1000
C = {"core":("#F0F0FA","#8A8ACD"),"api":("#E8F0FA","#5B8BC6"),"data":("#FDF2E8","#C57A40"),
     "hyp":("#EEF4FA","#2F5597"),"ext":("#FDF1E7","#C77E47"),"sec":("#FDECEC","#C0504D"),
     "ev":("#E4F5EC","#5E9C76"),"upi":("#F2EAFB","#9A6ED0"),"gate":("#FFF4E5","#B45309")}
INK="#0B1F3A"; SUB="#5B6573"; BLUE="#0066FF"

def head(title, sub, tag="SUPPORTING DIAGRAM"):
    return (f'<rect width="{W}" height="{H}" fill="#FFFFFF"/>'
            f'<text x="40" y="44" font-family="Helvetica,Arial" font-size="12.5" font-weight="700" fill="{SUB}" letter-spacing="2.4">NELABS · MASTER SYSTEM ARCHITECTURE v1.1 · {tag}</text>'
            f'<text x="40" y="84" font-family="Helvetica,Arial" font-size="26" font-weight="800" fill="#111827">{title}</text>'
            f'<text x="40" y="110" font-family="Helvetica,Arial" font-size="13.5" fill="{SUB}">{sub}</text>'
            f'<line x1="40" y1="126" x2="{W-40}" y2="126" stroke="{BLUE}" stroke-width="2.5"/>')

BOXES={}
def box(bid,x,y,w,h,name,sub="",key="core",fs=14):
    f,s=C[key]; BOXES[bid]=(x,y,w,h)
    o=f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="6" fill="#FFFFFF" stroke="{s}" stroke-width="1.6"/>'
    if sub:
        o+=f'<text x="{x+w/2}" y="{y+h/2-2}" text-anchor="middle" font-family="Helvetica,Arial" font-size="{fs}" font-weight="700" fill="{INK}">{name}</text>'
        o+=f'<text x="{x+w/2}" y="{y+h/2+17}" text-anchor="middle" font-family="Helvetica,Arial" font-size="{fs-3}" fill="{SUB}">{sub}</text>'
    else:
        o+=f'<text x="{x+w/2}" y="{y+h/2+5}" text-anchor="middle" font-family="Helvetica,Arial" font-size="{fs}" font-weight="700" fill="{INK}">{name}</text>'
    return o

def zone(x,y,w,h,label,key,dash=None):
    f,s=C[key]; d=f' stroke-dasharray="{dash}"' if dash else ""
    return (f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="10" fill="{f}" stroke="{s}" stroke-width="1.8"{d}/>'
            f'<text x="{x+14}" y="{y+24}" font-family="Helvetica,Arial" font-size="12.5" font-weight="700" fill="{s}" letter-spacing="1.4">{label}</text>')

def lab(x,y,text,color=SUB,size=11.5,weight="400"):
    tw=len(text)*size*0.55+12
    return (f'<rect x="{x-tw/2}" y="{y-11}" width="{tw}" height="18" rx="3" fill="#FFFFFF" opacity="0.95"/>'
            f'<text x="{x}" y="{y+3}" text-anchor="middle" font-family="Helvetica,Arial" font-size="{size}" font-weight="{weight}" fill="{color}">{text}</text>')

def route(src,dst,text="",dash=False,color="#44546A"):
    sx,sy,sw,sh=BOXES[src]; dx,dy,dw,dh=BOXES[dst]
    scx,scy=sx+sw/2, sy+sh/2; dcx,dcy=dx+dw/2, dy+dh/2
    if abs(dcy-scy) < 12:
        p=f'M {sx+sw} {scy} L {dx-6} {dcy}' if dcx>scx else f'M {sx} {scy} L {dx+dw+6} {dcy}'
        mx,my=(sx+sw+dx)/2, scy
    elif abs(dcx-scx) < 12:
        p=f'M {scx} {sy+sh} L {dcx} {dy-6}' if dcy>scy else f'M {scx} {sy} L {dcx} {dy+dh+6}'
        mx,my=scx,(sy+sh+dy)/2
    else:
        gy=(sy+sh+dy)/2 if dcy>scy else (dy+dh+sy)/2
        p=(f'M {scx} {sy+sh if dcy>scy else sy} L {scx} {gy} L {dcx} {gy} '
           f'L {dcx} {dy-6 if dcy>scy else dy+dh+6}')
        mx,my=(scx+dcx)/2, gy
    d=' stroke-dasharray="7 5"' if dash else ""
    o=f'<path d="{p}" fill="none" stroke="{color}" stroke-width="1.9"{d} marker-end="url(#a)"/>'
    if text: o+=lab(mx,my,text)
    return o

def frame(body):
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" width="{W}" height="{H}">'
            f'<defs><marker id="a" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse">'
            f'<path d="M0 0 L10 5 L0 10 z" fill="#44546A"/></marker></defs>{body}</svg>')

# ================================================================ S2
BOXES.clear()
b = head("S2 · Core platform service communication",
         "Which module calls which, and whether the relationship is synchronous (solid) or event-driven (dashed). Authority marked per module.",
         "SUPPORTING DIAGRAM · CORE COMMUNICATION")
b += zone(40,146,1600,790,"CORE PLATFORM — ONE OWNER PER FACT","core")
for i,(bid,n,s,k) in enumerate([
    ("pay","payments_api","public contract · payment id","api"),
    ("perm","permission_registry","scope · evidence · expiry","core"),
    ("dec","decisions","candidates · reasons","core"),
    ("eng","engine_client","typed boundary · mTLS","api")]):
    b += box(bid, 78+i*392, 196, 350, 86, n, s, k)
for i,(bid,n,s,k) in enumerate([
    ("vault","vault","AES-256-GCM · KMS","sec"),
    ("pacct","provider_accounts","connector id · version","core"),
    ("upi","upi_ops","pending · UTR · lease","upi"),
    ("wh","webhooks_out","sign · retry · replay","core")]):
    b += box(bid, 78+i*392, 386, 350, 86, n, s, k)
for i,(bid,n,s,k) in enumerate([
    ("set","settlement_ingest","files · match · exceptions","data"),
    ("cost","cost_engine","fee · tax · attribution","data"),
    ("rep","reporting","aggregates · exports","core"),
    ("aud","audit","append-only trail","sec")]):
    b += box(bid, 78+i*392, 576, 350, 86, n, s, k)
b += zone(1178,690,462,230,"EXECUTION AND COUNTERPARTIES","hyp","6 4")
b += box("hyp",1200,736,418,72,"Hyperswitch","authoritative lifecycle","hyp",15)
b += box("ext",1200,822,418,72,"Provider · merchant","external systems","ext",15)

b += route("pay","perm","eligible query")
b += route("perm","dec","permitted set")
b += route("dec","eng","execute · chosen")
b += route("eng","hyp","6 · mTLS")
b += route("vault","pacct","secret ref")
b += route("pacct","eng","connector id")
b += route("upi","eng","verify · read-only",dash=True)
b += route("set","pay","match result",dash=True)
b += route("cost","set","settled lines",dash=True)
b += route("wh","rep","delivery stats",dash=True)
b += route("hyp","pay","11 · state event",dash=True,color="#7B8794")
b += route("ext","wh","12 · merchant webhook",dash=True,color="#B45309")

b += (f'<text x="78" y="900" font-family="Helvetica,Arial" font-size="12.5" fill="{SUB}">Solid = synchronous call · dashed = event or asynchronous job. Only Hyperswitch writes payment state; the platform mirrors, corrects and announces it.</text>')
b += (f'<text x="78" y="920" font-family="Helvetica,Arial" font-size="12.5" fill="{SUB}">Provider webhooks are verified inside the engine, never by the platform. A UTR changes a task, never a payment status.</text>')
open("S2_core_communication.svg","w").write(frame(b))

# ================================================================ S3
BOXES.clear()
b = head("S3 · Payment lifecycle and exception handling",
         "Fourteen normal steps, then nine exception paths each with a defined safe outcome. Unknown never becomes failure.",
         "SUPPORTING DIAGRAM · PAYMENT AND EXCEPTIONS")
b += zone(40,146,1600,392,"NORMAL PATH · 1 → 14","api")
steps=["POST /v1/payments","Authenticate","Idempotency","Eligibility","Permission gate","Decision","Execute",
       "Provider call","Customer pays","Webhook","Dedupe + apply","State sync","Merchant webhook","Reconcile + cost"]
for i,s in enumerate(steps):
    col=i%7; row=i//7
    b += box(f"s{i}",78+col*222,190+row*118,204,74,f"{i+1} · {s}","","api",12)
for i in range(len(steps)-1):
    if i%7 < 6: b += route(f"s{i}",f"s{i+1}")
b += lab(1490,372,"continues below",BLUE,12,"700")
b += zone(40,556,1600,320,"EXCEPTION PATHS · EACH WITH A DEFINED SAFE OUTCOME","sec")
ex=[("1 Duplicate request","return original · never re-execute"),
    ("2 Permission missing / revoked","fail-closed · provider excluded · alert"),
    ("3 Timeout · outcome unknown","PENDING_VERIFICATION · no retry · no failover"),
    ("4 PENDING_VERIFICATION","scheduled reads under a lease"),
    ("5 Status verification","read-only · never authorises"),
    ("6 Late success","newer engine version → correction + incident"),
    ("7 Failed attempt","failover only on confirmed failure"),
    ("8 Customer does not return","server state is truth · page catches up"),
    ("9 Ambiguous refund","verify first · never a second refund")]
for i,(n,s_) in enumerate(ex):
    col=i%3; row=i//3
    b += box(f"e{i}",78+col*520,600+row*88,500,72,n,s_,"sec",13)
b += (f'<text x="78" y="908" font-family="Helvetica,Arial" font-size="12.5" fill="{SUB}">No retry and no failover while the outcome is unknown. A genuine later success carrying a newer engine state version is a correction event plus an incident — never silently discarded.</text>')
open("S3_payment_and_exceptions.svg","w").write(frame(b))

# ================================================================ S4
BOXES.clear()
b = head("S4 · Refund lifecycle",
         "Full refunds only in v1. Hyperswitch owns refund execution; the platform validates, records, synchronises and announces.",
         "SUPPORTING DIAGRAM · REFUNDS")
b += zone(40,146,1600,250,"NORMAL REFUND PATH","data")
rf=[("Merchant request","POST /v1/refunds"),("Validate","authn + scope"),("Eligibility","captured · full only"),
    ("Idempotency","key + payment"),("Execute","engine_client"),("Provider","refund requested"),
    ("Result read","never assumed"),("Synchronise","state + audit"),("Notify","merchant webhook")]
for i,(n,s_) in enumerate(rf):
    b += box(f"r{i}",70+i*176,200,162,80,n,s_,"data",12)
for i in range(len(rf)-1):
    b += route(f"r{i}",f"r{i+1}")
b += zone(40,430,1600,360,"AMBIGUOUS RESPONSE PATH","sec")
b += box("a1",90,500,300,86,"Timeout on refund","no response within SLA","sec")
b += box("a2",470,500,300,86,"Verify before retry","read refund status","sec")
b += box("a3",850,500,300,86,"Provider confirms","refund id returned","core")
b += box("a4",1230,500,330,86,"Unresolved · operator","no second refund attempted","gate")
b += route("a1","a2"); b += route("a2","a3"); b += route("a3","a4")
b += (f'<text x="90" y="690" font-family="Helvetica,Arial" font-size="13" fill="{SUB}">A refund is never retried on ambiguity — two refunds against one capture is the failure this path exists to prevent.</text>')
b += (f'<text x="90" y="716" font-family="Helvetica,Arial" font-size="13" fill="{SUB}">Partial refunds deferred: the state machine and provider mapping are not designed for them in v1.</text>')
b += (f'<text x="90" y="742" font-family="Helvetica,Arial" font-size="13" fill="{SUB}">Refund authority sits with Hyperswitch; the platform stores refund_ref, mirrors the result and emits refund.* events.</text>')
open("S4_refund_lifecycle.svg","w").write(frame(b))
print("S2, S3, S4 written")
