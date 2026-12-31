import os
W, H = 1680, 940
C = {"core":("#F0F0FA","#8A8ACD"),"api":("#E8F0FA","#5B8BC6"),"data":("#FDF2E8","#C57A40"),
     "hyp":("#EEF4FA","#2F5597"),"ext":("#FDF1E7","#C77E47"),"sec":("#FDECEC","#C0504D"),
     "ev":("#E4F5EC","#5E9C76"),"upi":("#F2EAFB","#9A6ED0"),"gate":("#FFF4E5","#B45309")}
INK="#0B1F3A"; SUB="#5B6573"; GREY="#9AA7BA"

def head(title, sub):
    return (f'<rect width="{W}" height="{H}" fill="#FFFFFF"/>'
            f'<text x="40" y="46" font-family="Helvetica,Arial" font-size="13" font-weight="700" fill="{SUB}" letter-spacing="2.4">NELABS · MASTER ARCHITECTURE v1.1 · SUPPORTING DIAGRAM</text>'
            f'<text x="40" y="86" font-family="Helvetica,Arial" font-size="27" font-weight="800" fill="#111827">{title}</text>'
            f'<text x="40" y="112" font-family="Helvetica,Arial" font-size="14" fill="{SUB}">{sub}</text>'
            f'<line x1="40" y1="128" x2="{W-40}" y2="128" stroke="#0066FF" stroke-width="2.5"/>')

def box(x,y,w,h,name,sub="",key="core",fs=14,fill=None):
    f,s=C[key]
    o=f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="6" fill="{fill or "#FFFFFF"}" stroke="{s}" stroke-width="1.6"/>'
    if sub:
        o+=f'<text x="{x+w/2}" y="{y+h/2-2}" text-anchor="middle" font-family="Helvetica,Arial" font-size="{fs}" font-weight="700" fill="{INK}">{name}</text>'
        o+=f'<text x="{x+w/2}" y="{y+h/2+16}" text-anchor="middle" font-family="Helvetica,Arial" font-size="{fs-3}" fill="{SUB}">{sub}</text>'
    else:
        o+=f'<text x="{x+w/2}" y="{y+h/2+5}" text-anchor="middle" font-family="Helvetica,Arial" font-size="{fs}" font-weight="700" fill="{INK}">{name}</text>'
    return o

def zone(x,y,w,h,label,key,dash=None):
    f,s=C[key]
    d=f' stroke-dasharray="{dash}"' if dash else ""
    return (f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="10" fill="{f}" stroke="{s}" stroke-width="1.8"{d}/>'
            f'<text x="{x+14}" y="{y+24}" font-family="Helvetica,Arial" font-size="12.5" font-weight="700" fill="{s}" letter-spacing="1.4">{label}</text>')

def arr(x1,y1,x2,y2,label="",dash=False,color="#44546A",w=1.9,lx=None,ly=None):
    d=' stroke-dasharray="7 5"' if dash else ""
    o=f'<line x1="{x1}" y1="{y1}" x2="{x2}" y2="{y2}" stroke="{color}" stroke-width="{w}" marker-end="url(#a)"{d}/>'
    if label:
        mx = lx if lx is not None else (x1+x2)/2
        my = ly if ly is not None else (y1+y2)/2
        tw=len(label)*6.6+12
        o+=f'<rect x="{mx-tw/2}" y="{my-11}" width="{tw}" height="19" rx="3" fill="#FFFFFF" opacity="0.95"/>'
        o+=f'<text x="{mx}" y="{my+3}" text-anchor="middle" font-family="Helvetica,Arial" font-size="11.5" fill="{SUB}">{label}</text>'
    return o

def frame(body):
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" width="{W}" height="{H}">'
            f'<defs><marker id="a" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse">'
            f'<path d="M0 0 L10 5 L0 10 z" fill="#44546A"/></marker></defs>{body}</svg>')

# ---------------------------------------------------------------- S2 core communication
b = head("S2 · Core platform service communication",
         "Which module calls which, and which relationships are synchronous (solid) or event-driven (dashed). Authority marked per module.")
b += zone(40,150,1600,760,"CORE PLATFORM · ONE OWNER PER FACT","core")
b += box(90,200,300,80,"payments_api","public contract · payment id","api")
b += box(90,330,300,80,"permission_registry","scope · evidence · expiry","core")
b += box(90,460,300,80,"decisions","candidates · reasons","core")
b += box(90,590,300,80,"webhooks_out","sign · retry · replay","core")
b += box(90,720,300,80,"audit","append-only","sec")
b += box(470,200,300,80,"engine_client","typed boundary, mTLS","api")
b += box(470,330,300,80,"provider_accounts","connector id · version","core")
b += box(470,460,300,80,"vault","AES-256-GCM · KMS","sec")
b += box(470,590,300,80,"upi_ops","pending · UTR · lease","upi")
b += box(850,200,300,80,"Hyperswitch","execution authority","hyp")
b += box(850,330,300,80,"settlement_ingest","files · match","data")
b += box(850,460,300,80,"cost_engine","fee · tax · net","data")
b += box(850,590,300,80,"reporting","aggregates · exports","core")
b += box(1230,200,330,80,"Provider (PSP)","external system","ext")
b += box(1230,330,330,80,"Merchant endpoint","customer of webhooks","ext")
b += box(1230,460,330,140,"Authoritative stores","payments · refunds · credentials copy — engine\nsettlement · cost · decisions — platform","data",13)
b += arr(390,240,470,240,"create")
b += arr(390,290,390,330,"check")
b += arr(390,410,390,460,"record")
b += arr(470,370,390,370,"?",dash=True)
b += arr(390,700,470,660,"task",dash=True)
b += arr(620,590,620,540,"verify",dash=True)
b += arr(770,240,850,240,"execute",color="#000000")
b += arr(850,280,770,280,"event",dash=True)
b += arr(770,370,850,370,"provision",color="#000000")
b += arr(1150,240,1230,240,"7 call",color="#000000")
b += arr(770,290,470,290,"",dash=True)
b += arr(390,760,390,800,"",dash=True)
b += arr(770,760,470,760,"",dash=True)
b += arr(1150,370,1150,330,"files",dash=True)
b += arr(1000,460,1000,410,"cost",dash=True)
b += arr(770,470,850,470,"read",dash=True)
b += arr(390,630,470,630,"",dash=True)
b += arr(1150,370,1230,370,"12 webhook",dash=True)
b += (f'<text x="90" y="870" font-family="Helvetica,Arial" font-size="12.5" fill="{SUB}">Solid = synchronous call · dashed = event or async job. Nothing in this graph writes payment state except Hyperswitch; '
      f'the platform mirrors, corrects and announces. UTR changes a task, never a status.</text>')
open("S2_core_communication.svg","w").write(frame(b))

# ---------------------------------------------------------------- S3 payment + exceptions
b = head("S3 · Payment lifecycle and exception handling",
         "The fourteen normal steps, and the nine exception paths with their defined safe outcomes. Unknown never becomes failure.")
b += zone(40,150,1600,380,"NORMAL PATH · 1 → 14","api")
steps=["POST /v1/payments","Auth + tenancy","Idempotency","Eligibility","Permission gate","Decision","Execute","Provider call",
       "Customer pays","Webhook","Dedupe + apply","State sync","Merchant webhook","Reconcile + cost"]
for i,s in enumerate(steps):
    col=i%7; row=i//7
    x=78+col*222; y=196+row*74
    b += box(x,y,206,58,f"{i+1} · {s}","","api",12)
    if col<6: b += arr(x+206,y+29,x+222,y+29,"")
b += arr(206+6*222+0,254+58,120,254+80,"",dash=False)
b += zone(40,545,1600,365,"EXCEPTION PATHS · EACH WITH A DEFINED SAFE OUTCOME","sec")
ex=[("D1 duplicate","return original"),("D2 permission revoked","fail-closed"),("D3 unknown","pending, no retry"),
    ("D4 pending verify","lease + schedule"),("D5 status read","read only"),("D6 late success","correction + incident"),
    ("D7 failed attempt","failover only if confirmed"),("D8 no return","server state truth"),("D9 refund ambiguous","verify first")]
for i,(n,s_) in enumerate(ex):
    col=i%3; row=i//3
    b += box(78+col*520,593+row*96,500,76,n,s_,"sec",13)
b += (f'<text x="78" y="898" font-family="Helvetica,Arial" font-size="12.5" fill="{SUB}">Rule: no retry and no failover while the outcome is unknown. A genuine later success with a newer engine state version is a correction event plus an incident, never a silent overwrite.</text>')
open("S3_payment_and_exceptions.svg","w").write(frame(b))

# ---------------------------------------------------------------- S4 refund
b = head("S4 · Refund lifecycle",
         "Full refunds only in v1. Hyperswitch owns refund execution; the platform validates, records, synchronises and announces.")
b += zone(40,150,1600,300,"NORMAL REFUND PATH","data")
rf=[("Merchant request","POST /v1/refunds"),("Validate","authn + scope"),("Eligibility","captured · full only"),
    ("Idempotency","key + payment"),("Execute","engine_client"),("Provider","refund requested"),
    ("Result read","never assumed"),("Sync","state + audit"),("Notify","merchant webhook")]
for i,(n,s_) in enumerate(rf):
    x=70+i*172; y=206
    b += box(x,y,158,86,n,s_,"data",12)
    if i<8: b += arr(x+158,y+43,x+172,y+43,"")
b += zone(40,470,1600,300,"AMBIGUOUS RESPONSE PATH","sec")
b += box(80,530,300,90,"Timeout on refund","no response within SLA","sec")
b += box(440,530,300,90,"Verify before retry","read refund status","sec")
b += box(800,530,300,90,"Provider confirms","refund id returned","core")
b += box(1160,530,300,90,"If unresolved","operator task, no second refund","gate")
b += arr(380,575,440,575,"")
b += arr(740,575,800,575,"")
b += arr(1100,575,1160,575,"")
b += (f'<text x="80" y="700" font-family="Helvetica,Arial" font-size="13" fill="{SUB}">A refund is never retried on ambiguity. Two refunds against one capture is the failure this path exists to prevent. '
      f'Partial refunds are deferred: the state machine and provider mapping are not designed for them in v1.</text>')
b += (f'<text x="80" y="726" font-family="Helvetica,Arial" font-size="13" fill="{SUB}">Refund authority sits with Hyperswitch; the platform stores refund_ref, mirrors the result and emits refund.* events.</text>')
open("S4_refund_lifecycle.svg","w").write(frame(b))
print("3 supporting diagrams written")
