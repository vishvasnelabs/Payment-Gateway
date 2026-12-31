import os, json
from svgkit import (svg, box, zone, text, arrow, path, grid_rows, seq_diagram, legend,
                    W, H, NAVY, BLUE, PALE, LINE, GREY, INK, WARN, OK, RED)

OUT = "diagrams"
os.makedirs(OUT, exist_ok=True)
INDEX = {}

def save(did, title, body, h, w=W, section="", caption=""):
    s = svg(w, h, body, title)
    open(f"{OUT}/{did}.svg", "w").write(s)
    INDEX[did] = {"title": title, "section": section, "caption": caption, "height": h}

# ---------------------------------------------------------------- D01 context
b = []
b.append(zone(268, 62, 700, 430, "Nelabs trust boundary"))
# actors left
for i, (k, l) in enumerate([("Merchant admin","Merchant administrators"), ("Merchant dev","Merchant developers"), ("Payer","Paying customer")]):
    b.append(box(50, 100 + i*130, 160, 56, [k, l], fill="#FFFFFF"))
b.append(text(130, 84, "ACTORS (OUTSIDE THE BOUNDARY)", 10.5, "middle", "700", GREY))
# platform
b.append(box(300, 100, 210, 120, ["Nelabs Platform","identity · permission · routing","UPI ops · reconciliation · cost"], fill=PALE, stroke=BLUE))
b.append(box(300, 270, 210, 90, ["Payment API + Workers","/v1 · event bus · schedulers"], fill="#FFFFFF"))
b.append(box(300, 400, 210, 70, ["Platform Postgres","merchants · settlements · audit"], fill="#FFFFFF"))
# engine
b.append(box(600, 100, 190, 90, ["Hyperswitch","payment + refund lifecycle"], fill="#FFFFFF"))
b.append(box(600, 230, 190, 70, ["Engine Postgres","payment state, connectors"], fill="#FFFFFF"))
# providers
b.append(box(840, 90, 115, 60, ["Razorpay"], fill="#FFFFFF"))
b.append(box(840, 170, 115, 60, ["Cashfree"], fill="#FFFFFF"))
b.append(box(840, 250, 115, 60, ["Other providers"], fill="#FFFFFF", dash="4 3"))
b.append(text(897, 82, "UNTRUSTED EXTERNAL", 8.5, "middle", "700", GREY))

b.append(arrow(210, 128, 300, 140, "HTTPS · API key"))
b.append(arrow(210, 258, 300, 165, "HTTPS · session"))
b.append(arrow(210, 372, 300, 420, "hosted checkout · HTTPS"))
b.append(arrow(510, 160, 600, 145, "mTLS + token", dash="5 4"))
b.append(arrow(600, 265, 510, 300, "events", dash="5 4"))
b.append(arrow(790, 145, 840, 125, "connector call"))
b.append(arrow(840, 200, 790, 175, "provider webhook", dash="5 4"))
b.append(text(500, 505, "Merchant funds never pass through Nelabs: providers settle directly to merchant accounts.", 12, "middle", "700", NAVY))
save("D01", "D01 · System context", "\n".join(b), 520, section="4", caption="Every actor, what they touch, and where the Nelabs trust boundary sits.")

# ---------------------------------------------------------------- D02 end-to-end
b = []
b.append(box(20, 60, 150, 70, ["Clients","merchant API · console","hosted checkout"], fill="#FFFFFF"))
b.append(box(20, 170, 150, 60, ["Internal console","support · compliance"], fill="#FFFFFF"))
b.append(box(200, 60, 170, 70, ["Edge","TLS · rate limit","request auth"], fill=PALE, stroke=BLUE))
b.append(box(200, 170, 170, 60, ["Platform API","modules in §6"], fill=PALE, stroke=BLUE))
b.append(box(200, 280, 170, 60, ["Workers","upi_ops · settlement","cost · notify"], fill=PALE, stroke=BLUE))
b.append(box(400, 60, 160, 60, ["Permission","registry"], fill="#FFFFFF"))
b.append(box(400, 150, 160, 60, ["Routing","engine + ledger"], fill="#FFFFFF"))
b.append(box(400, 240, 160, 60, ["Payment API","idempotent"], fill="#FFFFFF"))
b.append(box(400, 330, 160, 60, ["Webhooks out","signed · retried"], fill="#FFFFFF"))
b.append(box(600, 60, 150, 90, ["Hyperswitch","connector execution","status authority"], fill="#FFFFFF"))
b.append(box(600, 200, 150, 60, ["Engine DB"], fill="#FFFFFF"))
b.append(box(790, 60, 170, 60, ["Provider A"], fill="#FFFFFF"))
b.append(box(790, 140, 170, 60, ["Provider B"], fill="#FFFFFF"))
b.append(box(790, 220, 170, 60, ["Provider reports"], fill="#FFFFFF"))
b.append(box(600, 330, 150, 60, ["Platform DB","+ object storage"], fill="#FFFFFF"))
b.append(box(20, 380, 150, 60, ["Merchant systems","webhook receivers"], fill="#FFFFFF"))
for (x1,y1,x2,y2,l) in [(170,95,200,95,""),(170,200,200,200,""),(370,95,400,95,""),(370,190,400,180,""),
                        (560,90,600,100,""),(560,270,600,230,""),(750,105,790,90,""),(750,105,790,170,""),
                        (750,250,790,250,""),(480,390,600,360,""),(370,360,170,400,"")]:
    b.append(arrow(x1,y1,x2,y2,l))
b.append(text(500, 440, "Solid arrows carry requests. Dashed paths in §7 carry events and settle-backs.", 9.5, "middle"))
save("D02", "D02 · End-to-end system architecture", "\n".join(b), 460, section="5", caption="The one page an engineer keeps open: who calls whom, and where state lands.")

# ---------------------------------------------------------------- D03 layers
layers = [("Experience","Merchant console · hosted checkout · internal admin"),
          ("Edge and API","TLS · auth · rate limiting · /v1 contracts"),
          ("Domain services","tenancy · permission · routing · payments · upi_ops · settlement · cost"),
          ("Execution","Hyperswitch (pinned) · connector calls · provider webhooks"),
          ("Data","Platform Postgres · engine Postgres · object storage · Redis"),
          ("Async","Outbox · queues · schedulers · webhook delivery"),
          ("Trust","KMS vault · audit log · permission evidence")]
b = []
y = 50
for i,(n,d) in enumerate(layers):
    fill = PALE if i in (2,) else "#FFFFFF"
    stroke = BLUE if i in (2,) else LINE
    b.append(box(60, y, 880, 48, [f"{n} — {d}"], fill=fill, stroke=stroke, size=11))
    if i < len(layers)-1: b.append(arrow(500, y+48, 500, y+64))
    y += 64
save("D03", "D03 · Layered architecture", "\n".join(b), 520, section="5.1", caption="Seven layers; only the domain layer holds business rules.")

# ---------------------------------------------------------------- D04 components
b = []
b.append(box(40, 60, 200, 56, ["config + observability","cross-cutting"], fill="#FFFFFF", dash="4 3"))
svcs = [("tenancy","merchants · users · keys"),("permission_registry","evidence · expiry"),("decisions","eligibility · choice"),
        ("payments_api","idempotency · state"),("engine_client","typed engine calls"),("upi_ops","verify · UTR queue"),
        ("settlement_ingest","parsers · matching"),("cost_engine","fee · tax attribution"),("webhooks_out","sign · retry · replay"),
        ("reporting","aggregates · exports"),("admin","operate · investigate"),("vault","KMS-backed secrets")]
for i,(n,d) in enumerate(svcs):
    x = 40 + (i%4)*235; y = 140 + (i//4)*105
    b.append(box(x, y, 215, 62, [n, d], fill="#FFFFFF"))
b.append(box(40, 455, 200, 40, ["Platform Postgres"], fill=PALE, stroke=BLUE, size=12.5))
b.append(box(260, 455, 200, 40, ["Redis · queues"], fill=PALE, stroke=BLUE, size=12.5))
b.append(box(480, 455, 200, 40, ["Object storage"], fill=PALE, stroke=BLUE, size=12.5))
b.append(box(700, 455, 240, 40, ["Hyperswitch API (mTLS)"], fill=PALE, stroke=BLUE, size=12.5))
save("D04", "D04 · Platform component architecture", "\n".join(b), 520, section="6", caption="Twelve modules, four stores. Names are the code module names used in the plan.")

# ---------------------------------------------------------------- D05 hyperswitch integration
b = []
b.append(zone(30, 60, 470, 400, "Nelabs platform"))
b.append(zone(540, 60, 430, 400, "Hyperswitch (pinned, unmodified)"))
b.append(box(60, 110, 180, 60, ["payments_api"], fill="#FFFFFF"))
b.append(box(60, 200, 180, 60, ["engine_client"], fill=PALE, stroke=BLUE))

b.append(box(60, 300, 180, 60, ["vault"], fill="#FFFFFF"))
b.append(box(280, 200, 190, 60, ["provider_accounts","credential version"], fill="#FFFFFF"))
b.append(box(580, 100, 170, 60, ["Router API"], fill="#FFFFFF"))
b.append(box(580, 190, 170, 60, ["Connector accounts","encrypted copy"], fill="#FFFFFF"))
b.append(box(580, 280, 170, 60, ["Webhook ingest","signature verify"], fill="#FFFFFF"))
b.append(box(790, 100, 160, 60, ["Provider"], fill="#FFFFFF"))
b.append(box(790, 280, 160, 60, ["Provider"], fill="#FFFFFF"))
b.append(arrow(150, 170, 150, 200))
b.append(arrow(240, 230, 280, 230, "provision"))
b.append(arrow(280, 215, 580, 130, "POST /{merchant_id}/connectors", dash="5 4"))
b.append(arrow(470, 230, 580, 210, "connector ref"))
b.append(arrow(160, 260, 160, 300, "decrypt in-call"))
b.append(arrow(750, 130, 790, 130, "payment"))
b.append(arrow(790, 300, 750, 300, "webhook", marker="arw", dash="5 4"))
b.append(arrow(580, 310, 240, 330, "normalised event", marker="arg", dash="5 4"))
save("D05", "D05 · Hyperswitch integration", "\n".join(b), 480, section="20", caption="Two systems, one credential copy each, one authoritative lifecycle.")

# ---------------------------------------------------------------- D06 provider integration
b = []
b.append(box(40, 90, 180, 70, ["Engine router","connector dispatch"], fill=PALE, stroke=BLUE))
for i,(n,m) in enumerate([("Razorpay connector","orders · refunds · UPI"),("Cashfree connector","orders · refunds · UPI"),("Future connector","added by runbook")]):
    b.append(box(300, 60 + i*110, 230, 64, [n, m], fill="#FFFFFF"))
    b.append(arrow(220, 125, 300, 92 + i*110))
b.append(box(620, 60, 200, 64, ["Razorpay API"], fill="#FFFFFF"))
b.append(box(620, 170, 200, 64, ["Cashfree API"], fill="#FFFFFF"))
b.append(box(620, 280, 200, 64, ["Provider settlement","reports"], fill="#FFFFFF"))
b.append(arrow(530, 92, 620, 92)); b.append(arrow(530, 202, 620, 202))
b.append(arrow(530, 312, 620, 312, "file / API", dash="5 4"))
b.append(box(860, 170, 110, 64, ["Merchant","account"], fill="#FFFFFF"))
b.append(arrow(820, 202, 860, 202, "settles to"), )
save("D06", "D06 · Provider integration", "\n".join(b), 400, section="21", caption="Connectors are configuration plus validation, not custom code.")

# ---------------------------------------------------------------- D07 lifecycle
b = []
states = {"CREATED":(60,80),"REQUIRES_ACTION":(300,80),"PROCESSING":(540,80),"SUCCEEDED":(800,80),
          "PENDING_VERIFICATION":(540,250),"FAILED":(800,250),"CANCELLED":(300,250),"REVERSED":(800,380)}
for k,(x,y) in states.items():
    fill = PALE if k in ("PENDING_VERIFICATION",) else "#FFFFFF"
    b.append(box(x, y, 160, 50, [k], fill=fill, stroke=BLUE if k=="PENDING_VERIFICATION" else LINE, size=12.5))
b.append(arrow(220,105,300,105)); b.append(arrow(460,105,540,105)); b.append(arrow(700,105,800,105))
b.append(arrow(620,130,620,250,"no event in 15 s",marker="arw",dash="5 4"))
b.append(arrow(700,270,800,270,"provider confirms","ar"))
b.append(arrow(700,120,800,240,"confirmed fail",marker="ar",dash="5 4"))
b.append(arrow(380,130,380,250,"customer abandons",marker="ar",dash="5 4"))
b.append(arrow(880,130,880,380,"reversal","ar"))
b.append(text(500,150,"no retry while unknown",9.5,"start","700",WARN))
save("D07", "D07 · Payment lifecycle", "\n".join(b), 450, section="22", caption="Unknown is a state, not an error path. Nothing leaves it without provider evidence.")

# ---------------------------------------------------------------- D08 normal sequence
body, h = seq_diagram(["Merchant","Platform","Engine","Provider","Customer"],
 [ (0,1,"POST /v1/payments (Idempotency-Key)",False),
   (1,1,"write pay_…, hash, CREATED",False),
   (1,2,"permission → eligibility → decision → create",False),
   (2,3,"create order / intent",False),
   (3,4,"UPI app handoff or QR",False),
   (4,3,"customer approves",False),
   (3,2,"signed webhook: paid",True),
   (2,2,"state SUCCEEDED (authoritative)",False),
   (2,1,"payment.succeeded event",True),
   (1,0,"payment.succeeded webhook",True),
   (1,1,"audit + merchant notification",False)])
save("D08", "D08 · Normal UPI payment", body, h+20, section="7.1", caption="The happy path, including the two persistence points and the two webhook hops.")

# ---------------------------------------------------------------- D09 timeout
body, h = seq_diagram(["Merchant","Platform","Scheduler","Engine","Provider"],
 [ (0,1,"POST /v1/payments",False),
   (1,3,"create payment",False),
   (3,4,"authorise",False),
   (1,1,"no event — set PENDING_VERIFICATION",True),
   (1,2,"open verification task",False),
   (2,3,"read status at 15 s / 1 m / 5 m …",False),
   (3,4,"status read — no new authorisation",False),
   (4,3,"paid / failed / silent",False),
   (3,1,"resolved state",True),
   (1,0,"succeeded / failed / still pending",True)])
save("D09", "D09 · Timeout and unknown outcome", body, h+20, section="7.2", caption="Six scheduled reads; zero new authorisations; the customer is told the truth at every step.")

# ---------------------------------------------------------------- D10 duplicate
body, h = seq_diagram(["Merchant","Platform","Idempotency store","Engine"],
 [ (0,1,"POST /v1/payments (key K, body B)",False),
   (1,2,"lookup K",False),
   (2,1,"not found → proceed",False),
   (1,3,"create payment pay_1",False),
   (1,2,"store K + hash(B) → pay_1",False),
   (0,1,"retry: key K, body B",False),
   (1,2,"lookup K",False),
   (2,1,"hash matches → pay_1",False),
   (1,0,"200 with pay_1 (engine never called)",False),
   (0,1,"key K, different body",False),
   (1,2,"hash mismatch",False),
   (1,0,"409 conflict, nothing created",False)])
save("D10", "D10 · Duplicate payment request", body, h+20, section="7.3", caption="The second request never reaches the engine. The third is refused outright.")

# ---------------------------------------------------------------- D11 permission revoked
body, h = seq_diagram(["Compliance","Platform","Permission registry","Routing","Provider"],
 [ (0,2,"revoke (evidence retained)",False),
   (2,2,"revoked_at set, audit row",False),
   (1,3,"next payment: select provider",False),
   (3,2,"active permission?",False),
   (2,3,"none → excluded",False),
   (3,1,"no eligible provider → 422",True),
   (1,4,"not contacted",True)])
save("D11", "D11 · Provider permission revoked", body, h+20, section="7.4", caption="Revocation is effective on the next payment, not the next deployment.")

# ---------------------------------------------------------------- D12 no return
body, h = seq_diagram(["Customer","Checkout page","Provider","Engine","Platform"],
 [ (0,2,"approve in UPI app, close it",False),
   (1,0,"never receives return URL",True),
   (2,3,"webhook: paid",False),
   (3,4,"event",False),
   (4,1,"resolved state on reopen",False),
   (1,1,"single-use session → no second payment",False),
   (0,1,"reopens page → sees outcome",False)])
save("D12", "D12 · Customer does not return", body, h+20, section="7.5", caption="The payment completes without the browser; the page catches up from server state.")

# ---------------------------------------------------------------- D13 refund ambiguous
body, h = seq_diagram(["Merchant","Platform","Engine","Provider"],
 [ (0,1,"POST /v1/refunds (key R)",False),
   (1,1,"refund REQUESTED, cap check",False),
   (1,2,"create refund",False),
   (2,3,"refund request",False),
   (3,2,"timeout / 5xx (ambiguous)",True),
   (2,1,"no definitive state",True),
   (1,1,"refund PENDING_VERIFICATION",False),
   (1,0,"refund pending — not failed",True),
   (1,2,"verification reads",False),
   (2,1,"succeeded / failed",True)])
save("D13", "D13 · Ambiguous refund", body, h+20, section="7.6", caption="Same rule as payments: verify before retry, and never report an unknown as failed.")

# ---------------------------------------------------------------- D14 routing
b = []
steps = [("Request","method · amount · merchant"),("Permission","active, in scope, unexpired"),("Capability","provider supports method"),
         ("Limits","amount and merchant config"),("Health","rolling success rate"),("Preference","merchant order + tie-break"),("Decision","record + call engine")]
for i,(n,d) in enumerate(steps):
    x = 40 + (i%4)*240; y = 60 + (i//4)*120
    fill = PALE if n in ("Permission","Decision") else "#FFFFFF"
    b.append(box(x, y, 210, 66, [n, d], fill=fill))
for i in range(3): b.append(arrow(250+i*240, 93, 280+i*240, 93))
b.append(arrow(890, 126, 890, 180)); b.append(arrow(890, 213, 250+0*240+210, 213))
b.append(arrow(460, 213, 490, 213)); b.append(arrow(700, 213, 730, 213))
b.append(box(40, 300, 900, 70, ["Exclusions are recorded, not discarded","each filtered provider is written to the decision ledger with a reason code"], fill="#FFFFFF", dash="4 3"))
save("D14", "D14 · Routing decision", "\n".join(b), 400, section="18", caption="Permission is the first gate and cannot be overridden by preference or health.")

# ---------------------------------------------------------------- D15 UPI intent / QR
b = []
b.append(box(40, 70, 200, 70, ["Checkout","session token, single use"], fill=PALE, stroke=BLUE))
b.append(box(280, 40, 200, 60, ["Mobile path","UPI intent link"], fill="#FFFFFF"))
b.append(box(280, 130, 200, 60, ["Desktop path","provider QR render"], fill="#FFFFFF"))
b.append(box(520, 40, 200, 60, ["UPI app","customer approves"], fill="#FFFFFF"))
b.append(box(520, 130, 200, 60, ["Customer phone","scans QR"], fill="#FFFFFF"))
b.append(box(760, 85, 200, 70, ["Provider","authorises, then settles"], fill="#FFFFFF"))
b.append(arrow(240, 100, 280, 70, "device detect"))
b.append(arrow(240, 110, 280, 150, ""))
b.append(arrow(480, 70, 520, 70)); b.append(arrow(480, 160, 520, 160))
b.append(arrow(620, 70, 760, 100, "payment")); b.append(arrow(620, 160, 760, 140, "payment"))
b.append(text(500, 240, "QR data is provider-issued. Nelabs never generates or issues a UPI QR code.", 10, "middle", "700", NAVY))
b.append(text(500, 262, "No UPI credentials, PSP keys or VPA secrets are used by the platform.", 9.5, "middle"))
save("D15", "D15 · UPI intent and QR", "\n".join(b), 300, section="19", caption="Two customer paths, one rule: the payee PSP issues the QR.")

# ---------------------------------------------------------------- D16 UTR workflow
b = []
b.append(box(40, 70, 180, 60, ["Pending payment","unknown outcome"], fill=PALE, stroke=BLUE))
b.append(box(260, 40, 180, 56, ["Customer submits UTR"], fill="#FFFFFF"))
b.append(box(260, 120, 180, 56, ["Merchant submits UTR"], fill="#FFFFFF"))
b.append(box(480, 80, 180, 60, ["Review queue","evidence attached"], fill="#FFFFFF"))
b.append(box(700, 40, 200, 60, ["Accepted as evidence"], fill="#FFFFFF"))
b.append(box(700, 130, 200, 60, ["Provider confirms?","webhook or status read"], fill=PALE, stroke=BLUE))
b.append(box(700, 250, 200, 50, ["Status changes"], fill="#FFFFFF"))
b.append(box(940-20, 130, 40, 60, [""], fill="#FFFFFF"))
b.append(arrow(220, 95, 260, 68)); b.append(arrow(220, 100, 260, 148))
b.append(arrow(440, 70, 480, 100)); b.append(arrow(440, 148, 480, 120))
b.append(arrow(660, 100, 700, 75, "reviewer decision"))
b.append(arrow(800, 100, 800, 130, "still evidence"))
b.append(arrow(800, 190, 800, 250, "yes only"))
b.append(text(500, 330, "A UTR never moves a payment to succeeded. Only a provider confirmation can.", 10, "middle", "700", WARN))
save("D16", "D16 · UTR verification and escalation", "\n".join(b), 360, section="19.3", caption="Evidence is not proof, and the diagram says so in the only place it matters.")

# ---------------------------------------------------------------- D17 ERD
b = []
ents = [("merchant",60,60),("app_user",60,150),("api_key",60,240),("provider_account",280,60),
        ("provider_permission",280,150),("credential_version",280,240),("payment_ref",500,60),
        ("payment_event",500,150),("routing_decision",500,240),("refund_ref",500,330),
        ("settlement_file",720,60),("settlement_line",720,150),("cost_attribution",720,240),
        ("audit_event",720,330),("upi_task",280,330),("webhook_delivery",500,420)]
for n,x,y in ents:
    width = 170 if x < 700 else 190
    b.append(box(x, y, width, 44, [n], fill="#FFFFFF", size=12))
rels = [((145,104),(280,82)),((145,194),(280,104)),((145,284),(280,262)),((365,82),(500,82)),
        ((365,172),(500,172)),((365,262),(500,262)),((365,172),(365,150)),((500,104),(500,150)),
        ((500,194),(500,240)),((585,282),(720,260)),((585,372),(720,352)),((625,262),(625,330)),
        ((585,172),(625,150)),((670,194),(720,172)),((670,262),(720,240)),((365,352),(500,442))]
for (a,bb) in rels: b.append(f'<line x1="{a[0]}" y1="{a[1]}" x2="{bb[0]}" y2="{bb[1]}" stroke="{LINE}" stroke-width="1"/>')
b.append(text(500, 490, "Owned by Nelabs: all entities shown. Owned by Hyperswitch: payments, attempts, refunds, connector accounts (referenced, never joined).", 9.5, "middle"))
save("D17", "D17 · Data model (Nelabs-owned entities)", "\n".join(b), 510, section="25", caption="Sixteen platform tables; payment state lives in the engine and is referenced, not duplicated.")

# ---------------------------------------------------------------- D18 tenancy
b = []
b.append(box(40, 60, 260, 300, ["Tenant A","merchant_id = m_a"], fill="#F7FAFF", stroke=BLUE))
b.append(box(340, 60, 260, 300, ["Tenant B","merchant_id = m_b"], fill="#F7FAFF", stroke=BLUE))
b.append(box(660, 60, 300, 130, ["Token","merchant_id + role + scopes"], fill=PALE, stroke=BLUE))
b.append(box(660, 210, 300, 60, ["Repository helper","refuses a query without context"], fill="#FFFFFF"))
b.append(box(660, 290, 300, 70, ["Row-level predicate","every query filtered by merchant_id"], fill="#FFFFFF"))
b.append(text(170, 130, "payments, providers, settlements, audit", 9.5, "middle"))
b.append(text(470, 130, "payments, providers, settlements, audit", 9.5, "middle"))
b.append(arrow(660, 125, 600, 125, "resolves to one tenant"))
b.append(arrow(810, 190, 810, 210))
b.append(arrow(810, 270, 810, 290))
b.append(arrow(740, 325, 600, 325, "A only", marker="arg", dash="4 3"))
b.append(arrow(740, 350, 340, 350, "B only", marker="arg", dash="4 3"))
b.append(text(500, 400, "A cross-tenant read returns 404, not 403: existence is not confirmed to an unauthorised caller.", 9.5, "middle"))
save("D18", "D18 · Tenant isolation", "\n".join(b), 430, section="27", caption="Tenant comes from the token, is required by the repository, and is proven by an adversarial suite.")

# ---------------------------------------------------------------- D19 credential vault
b = []
b.append(zone(30, 55, 470, 330, "Nelabs"))
b.append(zone(540, 55, 430, 330, "Hyperswitch"))
b.append(box(60, 100, 180, 70, ["KMS","KEK, rotation policy"], fill="#FFFFFF"))
b.append(box(60, 200, 180, 70, ["Vault","AES-256-GCM per record","data key per merchant"], fill=PALE, stroke=BLUE))
b.append(box(280, 200, 190, 70, ["Provisioning service","mTLS + scoped token"], fill="#FFFFFF"))
b.append(box(280, 100, 190, 70, ["provider_account","credential_version"], fill="#FFFFFF"))
b.append(box(580, 100, 180, 70, ["Connector API","POST /{merchant}/connectors"], fill="#FFFFFF"))
b.append(box(580, 200, 180, 70, ["connector_account","Encryptable<Secret>"], fill=PALE, stroke=BLUE))
b.append(box(790, 150, 160, 70, ["Engine key manager","master_enc_key"], fill="#FFFFFF"))
b.append(arrow(240, 235, 280, 235, "wrap"))
b.append(arrow(150, 170, 150, 200, "unseal"))
b.append(arrow(470, 220, 580, 130, "provision"))
b.append(arrow(670, 170, 670, 200, "encrypt + store"))
b.append(arrow(760, 235, 790, 200, "key"))
b.append(arrow(375, 170, 580, 110, "version recorded", marker="arg", dash="4 3"))
b.append(text(500, 400, "Two ciphertexts, one logical secret. Hyperswitch never reads our vault; we never read its copy.", 10, "middle", "700", NAVY))
save("D19", "D19 · Credential vault and provisioning", "\n".join(b), 420, section="37", caption="The dual-copy design, drawn once and referenced everywhere else.")

# ---------------------------------------------------------------- D20 rotation
b = []
steps = [("New secret","generated at provider"),("Store v(n+1)","marked pending"),("Push to engine","PUT connector"),
         ("Verify","zero-value auth or /connectors/verify"),("Activate","v(n+1) active"),("Retire v(n)","after one settlement cycle")]
for i,(n,d) in enumerate(steps):
    b.append(box(40 + i*158, 80, 145, 66, [n, d], fill="#FFFFFF", size=11.5))
    if i: b.append(arrow(40 + (i-1)*158 + 145, 113, 40 + i*158, 113))
b.append(box(40, 200, 920, 50, ["Failure at any step: previous version stays active, engine copy untouched, attempt recorded with an error class"], fill="#FFF7ED", stroke=WARN, size=11.5))
b.append(box(40, 270, 440, 60, ["Revocation","disable in platform → delete engine account → audit"], fill="#FFFFFF", size=11.5))
b.append(box(500, 270, 460, 60, ["Drift detection","nightly version-hash compare; mismatch blocks payments"], fill="#FFFFFF", size=11.5))
save("D20", "D20 · Rotation and revocation", "\n".join(b), 360, section="37.4", caption="Dual-key rotation with a defined failure path at every step.")

# ---------------------------------------------------------------- D21 events
b = []
b.append(box(40, 60, 170, 60, ["Platform API"], fill=PALE, stroke=BLUE))
b.append(box(280, 60, 170, 60, ["Outbox table","transactional"], fill="#FFFFFF"))
b.append(box(520, 60, 170, 60, ["Dispatcher","at-least-once"], fill="#FFFFFF"))
b.append(box(760, 40, 200, 50, ["Merchant endpoints"], fill="#FFFFFF"))
b.append(box(760, 110, 200, 50, ["Retry + DLQ"], fill="#FFFFFF"))
b.append(box(280, 180, 170, 60, ["Engine events","inbound"], fill="#FFFFFF"))
b.append(box(520, 180, 170, 60, ["Normaliser","dedupe + map"], fill="#FFFFFF"))
b.append(box(760, 180, 200, 50, ["Payment state"], fill="#FFFFFF"))
b.append(arrow(210, 90, 280, 90)); b.append(arrow(450, 90, 520, 90))
b.append(arrow(690, 80, 760, 65)); b.append(arrow(690, 100, 760, 130, "on failure"))
b.append(arrow(365, 240, 520, 210, "verify + apply once"))
b.append(arrow(690, 210, 760, 205))
b.append(text(500, 300, "One outbox per destination, one dedupe key per event, one retry policy. No publisher writes to a consumer's table.", 9.5, "middle"))
save("D21", "D21 · Event-driven architecture", "\n".join(b), 340, section="29", caption="Transactional outbox in, at-least-once out, idempotent consumers everywhere.")

# ---------------------------------------------------------------- D22 provider webhook
body, h = seq_diagram(["Provider","Engine ingress","Engine core","Platform","DB"],
 [ (0,1,"POST webhook (provider signature)",False),
   (1,1,"verify mTLS / source IP / signature",False),
   (1,2,"apply event to payment",False),
   (2,4,"state + attempt written",False),
   (2,3,"payment.updated event",True),
   (3,3,"dedupe by event id",False),
   (3,4,"payment_event + audit",False),
   (3,0,"merchant webhook (queued)",True)])
save("D22", "D22 · Provider webhook processing", body, h+20, section="30", caption="Verification stays in the engine; normalisation and audit stay with us.")

# ---------------------------------------------------------------- D23 merchant webhook
body, h = seq_diagram(["Platform","Outbox","Dispatcher","Merchant endpoint","Ops console"],
 [ (0,1,"emit event (same transaction)",False),
   (1,2,"claim due deliveries",False),
   (2,3,"POST signed payload",False),
   (3,2,"2xx / 4xx / timeout",False),
   (2,2,"retry with backoff (8)",False),
   (2,4,"after cap: dead-letter",True),
   (4,2,"manual replay (idempotent)",True)])
save("D23", "D23 · Merchant webhook delivery", body, h+20, section="31", caption="Signed, retried, replayable — and visible to the merchant in their own delivery log.")

# ---------------------------------------------------------------- D24 reconciliation
b = []
b.append(box(40, 60, 180, 60, ["Settlement file","CSV / XLSX / API"], fill="#FFFFFF"))
b.append(box(260, 60, 170, 60, ["Parser v(n)","hash + schema"], fill="#FFFFFF"))
b.append(box(470, 60, 170, 60, ["Normaliser","canonical line"], fill="#FFFFFF"))
b.append(box(680, 60, 180, 60, ["Matcher","tiers T1–T4"], fill=PALE, stroke=BLUE))
b.append(box(680, 170, 180, 56, [">= 0.95","auto-match"], fill="#FFFFFF"))
b.append(box(680, 250, 180, 56, ["< 0.95","exception queue"], fill="#FFF7ED", stroke=WARN))
b.append(box(430, 170, 200, 56, ["Cost engine","fee · tax · net"], fill="#FFFFFF"))
b.append(box(430, 260, 200, 56, ["Reporting","merchant views, exports"], fill="#FFFFFF"))
b.append(arrow(220, 90, 260, 90)); b.append(arrow(430, 90, 470, 90)); b.append(arrow(640, 90, 680, 90))
b.append(arrow(770, 120, 770, 170)); b.append(arrow(770, 120, 770, 250, "unmatched"))
b.append(arrow(680, 198, 630, 198)); b.append(arrow(530, 226, 530, 260))
save("D24", "D24 · Settlement matching", "\n".join(b), 360, section="33", caption="Match first, cost second. An unmatched line never becomes a cost figure.")

# ---------------------------------------------------------------- D25 cost flow
b = []
b.append(box(40, 70, 190, 60, ["Settlement line","fee, tax, net"], fill="#FFFFFF"))
b.append(box(270, 70, 190, 60, ["Attribution","per payment, per method"], fill="#FFFFFF"))
b.append(box(500, 70, 190, 60, ["Aggregates","provider · method · band"], fill="#FFFFFF"))
b.append(box(730, 70, 230, 60, ["Merchant views","cost, baseline, variance"], fill=PALE, stroke=BLUE))
b.append(box(270, 180, 190, 60, ["Payment facts","amount, method, MDR band"], fill="#FFFFFF"))
b.append(box(500, 180, 190, 60, ["Benchmark","merchant's own history"], fill="#FFFFFF"))
b.append(box(730, 180, 230, 60, ["Value statement","verified · measured · identified"], fill="#FFFFFF"))
b.append(arrow(230, 100, 270, 100)); b.append(arrow(460, 100, 500, 100)); b.append(arrow(690, 100, 730, 100))
b.append(arrow(365, 130, 365, 180)); b.append(arrow(460, 210, 500, 210)); b.append(arrow(690, 210, 730, 210))
b.append(text(500, 280, "Three separate claims, never summed. Any figure that is not traceable to a settlement line is labelled derived.", 9.5, "middle"))
save("D25", "D25 · Cost intelligence", "\n".join(b), 320, section="34", caption="Cost comes from settlement data, never from published rate cards.")

# ---------------------------------------------------------------- D26 frontend
b = []
b.append(box(40, 60, 200, 60, ["Merchant console","Next.js"], fill=PALE, stroke=BLUE))
b.append(box(40, 150, 200, 60, ["Hosted checkout","7 states, ≤200 KB"], fill=PALE, stroke=BLUE))
b.append(box(40, 240, 200, 60, ["Internal admin","MFA, short session"], fill=PALE, stroke=BLUE))
b.append(box(300, 150, 180, 60, ["Design system","tokens, components"], fill="#FFFFFF"))
b.append(box(300, 240, 180, 60, ["API client","generated from OpenAPI"], fill="#FFFFFF"))
b.append(box(540, 150, 180, 60, ["Public API /v1"], fill="#FFFFFF"))
b.append(box(540, 240, 180, 60, ["Session + CSRF","no secrets in browser"], fill="#FFFFFF"))
b.append(arrow(240, 90, 300, 170)); b.append(arrow(240, 180, 300, 180)); b.append(arrow(240, 270, 300, 250))
b.append(arrow(480, 180, 540, 180)); b.append(arrow(480, 270, 540, 270))
b.append(text(500, 340, "No provider or engine credential ever reaches a browser. Checkout talks only to our API.", 9.5, "middle"))
save("D26", "D26 · Frontend architecture", "\n".join(b), 380, section="23", caption="Three surfaces, one contract, zero secrets client-side.")

# ---------------------------------------------------------------- D27 API comms
b = []
b.append(box(40, 60, 200, 60, ["Merchant client"], fill="#FFFFFF"))
b.append(box(40, 150, 200, 60, ["Checkout"], fill="#FFFFFF"))
b.append(box(300, 100, 200, 70, ["Edge","TLS 1.2+, rate limit","API key or session"], fill=PALE, stroke=BLUE))
b.append(box(560, 60, 200, 60, ["Platform API /v1"], fill="#FFFFFF"))
b.append(box(560, 150, 200, 60, ["engine_client"], fill="#FFFFFF"))
b.append(box(820, 105, 150, 60, ["Hyperswitch"], fill="#FFFFFF"))
b.append(arrow(240, 90, 300, 125)); b.append(arrow(240, 180, 300, 145))
b.append(arrow(500, 120, 560, 90)); b.append(arrow(500, 150, 560, 180))
b.append(arrow(760, 180, 820, 135, "mTLS + token"))
save("D27", "D27 · API communication", "\n".join(b), 260, section="28", caption="One edge, one contract, one authenticated hop into the engine.")

# ---------------------------------------------------------------- D28 trust boundaries
b = []
b.append(zone(20, 50, 300, 330, "Untrusted", color=RED, dash="4 3"))
b.append(zone(340, 50, 380, 330, "Application zone", color=BLUE))
b.append(zone(740, 50, 240, 330, "Data zone", color=OK, dash="6 4"))
b.append(box(50, 100, 240, 60, ["Browser","checkout, console"], fill="#FFFFFF", stroke=RED))
b.append(box(50, 210, 240, 60, ["Provider","external systems"], fill="#FFFFFF", stroke=RED))
b.append(box(370, 100, 320, 60, ["Platform API","auth, validation, audit"], fill="#FFFFFF"))
b.append(box(370, 210, 320, 60, ["Engine","connector execution"], fill="#FFFFFF"))
b.append(box(770, 100, 180, 60, ["Postgres","encrypted at rest"], fill="#FFFFFF", stroke=OK))
b.append(box(770, 210, 180, 60, ["Vault + KMS"], fill="#FFFFFF", stroke=OK))
b.append(arrow(290, 130, 370, 130, "TLS"))
b.append(arrow(290, 240, 370, 240, "webhook + mTLS"))
b.append(arrow(690, 130, 770, 130, "private network"))
b.append(arrow(690, 240, 770, 240, "decrypt in-call"))
save("D28", "D28 · Trust boundaries", "\n".join(b), 400, section="40", caption="Three zones; every crossing is authenticated and logged.")

# ---------------------------------------------------------------- D29 deployment
b = []
b.append(box(30, 60, 300, 260, ["Production — India region",""], fill="#F7FAFF", stroke=BLUE))
b.append(box(50, 110, 260, 50, ["Load balancer / edge"], fill="#FFFFFF", size=11.5))
b.append(box(50, 170, 125, 50, ["api ×2"], fill="#FFFFFF", size=11.5))
b.append(box(185, 170, 125, 50, ["worker ×2"], fill="#FFFFFF", size=11.5))
b.append(box(50, 230, 260, 50, ["Scheduler (single lease)"], fill="#FFFFFF", size=11.5))
b.append(box(360, 60, 280, 150, ["Engine stack","router · postgres · redis"], fill="#FFFFFF"))
b.append(box(360, 230, 280, 90, ["Managed services","object storage · KMS · monitoring"], fill="#FFFFFF"))
b.append(box(670, 90, 200, 120, ["Staging","same images, sandbox"], fill="#FFFFFF", dash="4 3"))
b.append(box(670, 240, 200, 80, ["Local","compose, fixtures"], fill="#FFFFFF", dash="4 3"))
b.append(arrow(330, 190, 360, 130, "private network"))
b.append(arrow(640, 190, 670, 150, "promote"))
save("D29", "D29 · Deployment", "\n".join(b), 360, section="48", caption="Two hosts, one image per role, no orchestration framework at this size.")

# ---------------------------------------------------------------- D30 observability
b = []
b.append(box(40, 60, 200, 70, ["Payment API","trace id per request"], fill=PALE, stroke=BLUE))
b.append(box(40, 170, 200, 70, ["Workers","job spans"], fill="#FFFFFF"))
b.append(box(280, 115, 170, 70, ["Collector"], fill="#FFFFFF"))
b.append(box(490, 60, 180, 60, ["Metrics","success, pending age"], fill="#FFFFFF"))
b.append(box(490, 150, 180, 60, ["Logs","redacted, structured"], fill="#FFFFFF"))
b.append(box(490, 240, 180, 60, ["Traces","end-to-end"], fill="#FFFFFF"))
b.append(box(720, 150, 240, 60, ["Alerts → on-call","7 signals in §42"], fill="#FFF7ED", stroke=WARN))
b.append(arrow(240, 95, 280, 130)); b.append(arrow(240, 205, 280, 170))
b.append(arrow(450, 130, 490, 90)); b.append(arrow(450, 140, 490, 180)); b.append(arrow(450, 160, 490, 270))
b.append(arrow(670, 180, 720, 180))
save("D30", "D30 · Observability", "\n".join(b), 330, section="41", caption="One trace id from merchant request to settlement match.")

# ---------------------------------------------------------------- D31 BCDR
b = []
b.append(box(40, 60, 220, 60, ["Primary (Mumbai)"], fill=PALE, stroke=BLUE))
b.append(box(40, 160, 220, 60, ["WAL + nightly base backup"], fill="#FFFFFF"))
b.append(box(40, 260, 220, 60, ["Object storage versioning"], fill="#FFFFFF"))
b.append(box(340, 60, 220, 60, ["Restore target","clean environment"], fill="#FFFFFF"))
b.append(box(340, 160, 220, 60, ["Verify","row counts, checksums"], fill="#FFFFFF"))
b.append(box(340, 260, 220, 60, ["Rehearsal","quarterly, timed"], fill="#FFFFFF"))
b.append(box(620, 160, 320, 80, ["RPO 15 min · RTO 1 hour","rehearsed in P11 and P12"], fill="#FFFFFF"))
b.append(arrow(260, 90, 340, 90)); b.append(arrow(260, 190, 340, 190)); b.append(arrow(260, 290, 340, 290))
b.append(arrow(560, 190, 620, 195))
save("D31", "D31 · Backup and recovery", "\n".join(b), 350, section="44", caption="A restore nobody has run is a hope, not a control.")

# ---------------------------------------------------------------- D32 production overview
b = []
b.append(box(20, 60, 140, 60, ["Merchant"], fill="#FFFFFF"))
b.append(box(20, 150, 140, 60, ["Customer"], fill="#FFFFFF"))
b.append(box(190, 100, 150, 80, ["Edge","TLS · WAF","rate limit"], fill=PALE, stroke=BLUE))
b.append(box(370, 60, 160, 60, ["Platform API"], fill="#FFFFFF"))
b.append(box(370, 150, 160, 60, ["Workers"], fill="#FFFFFF"))
b.append(box(370, 240, 160, 60, ["Admin"], fill="#FFFFFF"))
b.append(box(570, 60, 150, 70, ["Hyperswitch"], fill="#FFFFFF"))
b.append(box(570, 160, 150, 60, ["Engine DB"], fill="#FFFFFF"))
b.append(box(570, 250, 150, 60, ["Platform DB"], fill="#FFFFFF"))
b.append(box(760, 60, 200, 50, ["Providers"], fill="#FFFFFF"))
b.append(box(760, 130, 200, 50, ["Merchant webhooks"], fill="#FFFFFF"))
b.append(box(760, 200, 200, 50, ["Monitoring / logs"], fill="#FFFFFF"))
b.append(box(760, 270, 200, 50, ["KMS / vault"], fill="#FFFFFF"))
for (x1,y1,x2,y2) in [(160,90,190,120),(160,180,190,150),(340,130,370,90),(340,150,370,180),(340,175,370,265),
                      (530,90,570,95),(530,180,570,190),(530,280,570,280),(720,95,760,85),(720,190,760,155),(720,280,760,290)]:
    b.append(arrow(x1,y1,x2,y2))
save("D32", "D32 · Production architecture", "\n".join(b), 350, section="52", caption="Everything in one frame: request path, data, external systems and the secrets boundary.")

json.dump(INDEX, open(f"{OUT}/index.json","w"), indent=1)
print("diagrams:", len(INDEX))
for k,v in INDEX.items(): print(" ", k, v["title"])
