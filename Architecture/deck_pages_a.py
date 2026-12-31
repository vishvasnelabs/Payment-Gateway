from deck_lib import *

# ---------------------------------------------------------------- 01 CONTEXT
def p01(p):
    p.zone(48, 170, 300, 330, "Actors", GREY)
    for i, (n, s) in enumerate([("Merchant owner", "account · keys · providers"),
                                ("Merchant staff", "refunds · review"),
                                ("Customer / payer", "pays on checkout"),
                                ("Internal operations", "exceptions · replay"),
                                ("Platform administrator", "access · lifecycle")]):
        p.box(66, 196 + i*58, 264, 48, n, s, GREY, size=11.5)

    p.zone(48, 520, 300, 300, "Client surfaces", BLUE, "browser · server")
    for i, (n, s) in enumerate([("Merchant console", "Next.js · session"),
                                ("Hosted checkout", "single-use session"),
                                ("Merchant server", "API key · /v1"),
                                ("Admin console", "SSO + MFA")]):
        p.box(66, 548 + i*64, 264, 54, n, s, BLUE, size=11.5, bid=f"c{i}")

    p.zone(400, 170, 620, 470, "Nelabs platform boundary", BLUE, "owns product logic")
    mods = [("API gateway", "auth · tenant · limits"), ("payments_api", "contract · id"),
            ("permission registry", "scope · evidence"), ("routing + decisions", "fail-closed"),
            ("refund orchestration", "full only"), ("upi_ops", "pending · UTR"),
            ("settlement · cost", "match · attribute"), ("vault", "encrypted secrets"),
            ("webhooks out", "sign · retry"), ("admin", "repair · audit")]
    for i, (n, s) in enumerate(mods):
        col, row = i % 2, i // 2
        p.box(418 + col*298, 200 + row*86, 282, 72, n, s, BLUE, size=11.5)
    p.note(418, 640, "All state and all decisions stay inside. No module receives an unscoped call, and no merchant money is ever held here.", MUTE, 9.5, 580)

    p.zone(1054, 170, 498, 300, "Hyperswitch · execution", PURPLE, "pinned, unmodified", dash=True)
    for i, (n, s) in enumerate([("Router API", "payments · refunds"), ("Connector execution", "332 connectors"),
                                ("Lifecycle authority", "payment + refund state"), ("Provider webhooks", "signature verified")]):
        p.box(1072 + (i % 2)*240, 200 + (i // 2)*96, 224, 78, n, s, PURPLE, size=11)

    p.zone(1054, 496, 498, 186, "Providers · untrusted", AMBER, "settle direct")
    for i, (n, s) in enumerate([("Razorpay", "PSP · UPI · cards"), ("Cashfree", "PSP · UPI"),
                                ("UPI network", "NPCI rails"), ("Settlement files", "file · API")]):
        p.box(1072 + (i % 2)*240, 522 + (i // 2)*72, 224, 58, n, s, AMBER, size=11)

    p.zone(1054, 700, 498, 232, "Non-software gates", RED, "before any live rupee", dash=True)
    gs = [("G1", "onboarding"), ("G2", "written permission"), ("G3", "legal opinion"), ("G4", "prod credentials"),
          ("G5", "security approval"), ("G6", "PCI assessment"), ("G7", "operational readiness"), ("G8", "launch sign-off")]
    for i, (g, n) in enumerate(gs):
        p.box(1072 + (i % 2)*240, 728 + (i // 2)*44, 224, 34, f"{g} · {n}", "", RED, size=10)
    p.note(1072, 916, "Eight gates, all mandatory. Sandbox access is not permission.", RED[1], 10, 460, italic=False)

    p.note(400, 686, "Funds settle provider → merchant directly. The platform reads a copy and never holds a balance.", RED[1], 10, 620)
    p.note(400, 716, "Clients hold no provider credential. Every outbound provider call originates in the engine, after a permission record exists.", MUTE, 9.5, 640)

# ---------------------------------------------------------------- 02 SURFACES
def p02(p):
    p.zone(48, 170, 480, 560, "Merchant console", BLUE, "Next.js · session + MFA")
    items = [("Onboarding", "provider-side KYC"), ("Providers & credentials", "connect · rotate · revoke"),
             ("Routing preferences", "order · rules"), ("Payments & status", "list · timeline"),
             ("Refunds", "full only"), ("Settlements", "batches · exceptions"),
             ("Cost & fees", "actual · attributed"), ("Webhooks", "endpoint · secret · log"),
             ("Team & keys", "roles · API keys")]
    for i, (n, s) in enumerate(items):
        p.box(66, 196 + i*58, 444, 48, n, s, BLUE, size=11.5)

    p.zone(552, 170, 400, 320, "Hosted checkout", GREEN, "server rendered")
    for i, (n, s) in enumerate([("Payment session", "single use · 15 min"),
                                ("Method + intent", "UPI app handoff"),
                                ("Provider QR", "issued by the PSP"),
                                ("Live status", "seven states"),
                                ("Receipt / retry", "no second charge")]):
        p.box(570, 196 + i*56, 364, 46, n, s, GREEN, size=11)

    p.zone(552, 510, 400, 220, "Internal admin", AMBER, "staff · MFA")
    for i, (n, s) in enumerate([("Permission registry", "grant · revoke · evidence"),
                                ("Exception queue", "pending · unmatched"),
                                ("Replay + audit", "read-only repair")]):
        p.box(570, 536 + i*62, 364, 52, n, s, AMBER, size=11)

    p.zone(976, 170, 576, 300, "What each surface may do", GREY)
    rows = [("Configure", "merchant", "providers, routing, endpoints"),
            ("Pay", "customer", "one payment, one session"),
            ("Repair", "internal", "replay, resolve, rotate"),
            ("Approve", "named person", "permission, launch")]
    for i, (a, b, c) in enumerate(rows):
        y = 200 + i*62
        p.box(996, y, 160, 48, a, "", GREY, size=11.5)
        p.box(1168, y, 150, 48, b, "", GREY, size=11.5)
        p.box(1330, y, 204, 48, c, "", GREY, size=10.5)

    p.zone(976, 490, 576, 240, "What a browser never sees", RED, "no exceptions", dash=True)
    p.note(996, 522, "Provider secret or key version\nEngine service token or mTLS material\nRaw provider webhook body before verification\nAnother tenant's identifier: cross-tenant reads return 404, not 403", RED[1], 11, 540, italic=False)
    p.note(996, 628, "The console configures. The checkout pays. The admin repairs. None of the three executes a payment.", MUTE, 10, 540)

    p.note(48, 760, "Every mutation is checked server-side against the role on the tenant — a hidden button is not a control.", MUTE, 10, 700)
    p.note(48, 786, "Checkout succeeds only on a verified engine event; the page never marks a payment paid because the customer returned.", MUTE, 10, 700)
    p.arrow(528, 300, 552, 300, "")
    p.arrow(952, 620, 976, 620, "")

# ---------------------------------------------------------------- 03 ENTRY
def p03(p):
    p.zone(48, 170, 1504, 92, "Edge", GREY, "TLS terminated here")
    for i, (n, s) in enumerate([("TLS 1.2+", "termination · HSTS"), ("Rate limit", "per tenant, per route"),
                                ("Correlation id", "one per request, propagated"), ("Body limits", "size · content type")]):
        p.box(150 + i*360, 196, 336, 50, n, s, GREY, size=11, bid=f"e{i}")

    stages = [("1 · Authenticate", "API key hash, or session + MFA", BLUE),
              ("2 · Authorise", "role + scope for this route", BLUE),
              ("3 · Resolve tenant", "token claim → merchant; never the body", PURPLE),
              ("4 · Idempotency", "key + request hash, replayed as stored", PURPLE),
              ("5 · Validate", "schema, method, size, version", BLUE)]
    for i, (n, s, c) in enumerate(stages):
        p.box(48 + i*304, 300, 288, 86, n, s, c, size=12, bid=f"st{i}")

    p.zone(48, 440, 760, 250, "Enforcement points", GREEN)
    p.box(70, 468, 340, 92, "Tenant from token only", "a body parameter is never trusted", GREEN, size=11.5)
    p.box(430, 468, 356, 92, "Repository guard", "every query requires tenant context", GREEN, size=11.5)
    p.box(70, 574, 340, 92, "Row predicate", "applied by the helper, not the caller", GREEN, size=11.5)
    p.box(430, 574, 356, 92, "404 not 403", "existence is not disclosed", GREEN, size=11.5)

    p.zone(828, 440, 724, 250, "What stops here", RED, "and what the caller sees", dash=True)
    codes = [("401", "no or bad credential"), ("403", "role lacks the scope"), ("409", "idempotency conflict"),
             ("422", "no eligible provider"), ("429", "tenant rate limit"), ("503", "engine unavailable")]
    for i, (c, d) in enumerate(codes):
        x = 848 + (i % 2)*344; y = 466 + (i // 2)*66
        p.box(x, y, 324, 54, c, d, RED, size=12)

    for i in range(3): p.route(f"e{i}", f"e{i+1}", "", True, "#6B7280", 1.3)
    for i in range(len(stages)-1): p.route(f"st{i}", f"st{i+1}", "", False, "#3B6FB6", 1.6)
    p.arrow(96, 262, 96, 300, "")
    p.arrow(700, 386, 700, 440, "")
    p.note(48, 716, "A request that cannot resolve a tenant never reaches a domain module. The check is structural, not a convention: the repository refuses an unscoped query.", MUTE, 10, 720)
    p.note(48, 742, "Idempotency is enforced at the edge of the platform, not inside the engine — the engine is asked once, and only once, per key.", MUTE, 10, 720)

# ---------------------------------------------------------------- 04 CONTRACT
def p04(p):
    p.zone(48, 170, 620, 210, "Create", BLUE, "POST /v1/payments")
    p.box(70, 198, 280, 74, "Required fields", "amount · currency · method · reference", BLUE, size=11.5)
    p.box(366, 198, 280, 74, "Idempotency-Key", "required · 24 h replay window", AMBER, size=11.5)
    p.box(70, 286, 576, 68, "Response: payment resource", "public id, status, next action, engine reference (internal)", GREEN, size=11.5)

    p.zone(688, 170, 864, 210, "Read and verify", BLUE, "GET · POST verify")
    p.box(710, 198, 400, 74, "GET /v1/payments/{id}", "safe · cacheable for 5 s", BLUE, size=11.5)
    p.box(1128, 198, 402, 74, "POST /{id}/verify", "triggers a status read, rate limited", BLUE, size=11.5)
    p.note(70, 368, "Before the engine is called, the platform writes a payment_attempt row with the request hash. An intent we never recorded is worse than a call we never made.", RED[1], 9.5, 590)
    p.note(710, 300, "Verify never changes state on its own. It asks the engine; the engine asks the provider; a verified event or a status read is what moves the payment.", MUTE, 9.5, 800)

    p.zone(48, 400, 1504, 176, "Seven statuses — and nothing else", PURPLE, "the vocabulary is the contract")
    sts = [("CREATED", "request accepted"), ("REQUIRES_ACTION", "customer must act"), ("PROCESSING", "provider working"),
           ("PENDING_VERIFICATION", "outcome unknown"), ("SUCCEEDED", "provider confirmed"), ("FAILED", "provider confirmed"),
           ("REVERSED", "later reversal")]
    for i, (n, s) in enumerate(sts):
        p.box(64 + i*212, 432, 196, 66, n, s, PURPLE, size=10.5, bid=f"s{i}")
    for i in range(6):
        p.route(f"s{i}", f"s{i+1}", "", i >= 2, "#6D5BD0", 1.4)
    p.note(64, 522, "CANCELLED exists only before authorisation. There is no REFUNDED status on a payment: a refund is its own object with its own lifecycle.", MUTE, 9.5, 1400)

    p.zone(48, 596, 744, 300, "Error envelope", AMBER, "one shape, closed code list")
    p.box(70, 624, 700, 96, "type · code · message · retriable · request_id", "shared by API, console and webhook delivery", AMBER, size=12)
    p.note(70, 742, "Codes are a closed list. A new code is a contract change, reviewed with the console in the same pull request, so a merchant never receives a string their integration cannot classify.", MUTE, 9.5, 690)

    p.zone(812, 596, 740, 300, "The rule that outranks the rest", RED, "unknown ≠ failure")
    p.note(834, 628, "PENDING_VERIFICATION is a status, not an error. No retry and no failover may be initiated from it; only verification, escalation, or a later provider event may resolve it.", RED[1], 11, 690, italic=False)
    p.note(834, 706, "A late success carrying a newer engine state version is applied as a correction event and raises an incident. It is never silently discarded, and it never becomes a second charge.", MUTE, 10, 690)

# ---------------------------------------------------------------- 05 ROUTING
def p05(p):
    p.zone(48, 170, 330, 250, "Inputs", BLUE, "three, and only three")
    p.box(66, 198, 294, 62, "Merchant rules", "order, allow, deny", BLUE, size=11.5)
    p.box(66, 268, 294, 62, "Intelligent routing", "success, latency, cost", BLUE, size=11.5)
    p.box(66, 338, 294, 62, "Provider health", "rolling window", BLUE, size=11.5)

    p.zone(402, 170, 330, 250, "Gate", RED, "fail-closed")
    p.box(420, 198, 294, 84, "Permission registry", "scope · evidence · expiry", RED, size=12)
    p.box(420, 292, 294, 108, "Revocation", "epoch bump on write; hosts re-read on the next request; a 2 s TTL is only a backstop", RED, size=10.5)

    p.zone(756, 170, 330, 250, "Eligibility", PURPLE, "capability after permission")
    p.box(774, 198, 294, 62, "Method supported", "UPI intent, QR, cards", PURPLE, size=11.5)
    p.box(774, 268, 294, 62, "Limits and currency", "min, max, flow", PURPLE, size=11.5)
    p.box(774, 338, 294, 62, "Flow permitted", "collect, intent, redirect", PURPLE, size=11.5)

    p.zone(1110, 170, 442, 250, "Decision", GREEN, "recorded, replayable")
    p.box(1128, 198, 406, 96, "Candidate set + exclusions", "every rejection carries a reason code", GREEN, size=11.5)
    p.box(1128, 304, 406, 96, "Chosen provider + inputs", "scoring snapshot, not a reconstruction", GREEN, size=11.5)

    p.zone(48, 452, 1000, 250, "Order of evaluation — fixed in code, covered by a test", GREY)
    order = ["Permission", "Capability", "Limits", "Merchant rule", "Health", "Cost"]
    for i, o in enumerate(order):
        p.box(70 + i*160, 486, 144, 56, f"{i+1} · {o}", "", GREY, size=10.5)
        if i < 5: p.arrow(214 + i*160, 514, 230 + i*160, 514, "")
    p.note(70, 570, "A provider that fails step 1 is never scored at step 6. This order is the difference between a routing preference and a compliance control.", MUTE, 10, 950)
    p.note(70, 596, "Preference can reorder eligible providers. It cannot create eligibility.", MUTE, 10, 950)

    p.zone(1072, 452, 480, 250, "Why a decision is stored", AMBER)
    p.note(1092, 484, "Merchant asks: why did this payment go to B?\n\nAnswer from the ledger: these candidates existed, these were excluded and why, this score won.\n\nWithout it, the answer is a reconstruction after the fact — and a support agent guessing at a merchant's money.", MUTE, 10, 440)

    p.note(48, 736, "Permission is a property of the software, not a policy document. If the registry cannot be read, the eligible set is empty — never 'all providers'.", MUTE, 10, 900)
    p.note(48, 762, "Sandbox access, an available connector and a signed contract are three different things. Only the registry decides whether production routing is permitted.", MUTE, 10, 900)
    p.note(48, 792, "Concurrency: a payment that passed the gate before a revocation completes and records the epoch it used. A payment that starts after the bump cannot select the provider. A revocation after submission does not recall the in-flight call — it stops the next one and opens an incident if the payment completes.", MUTE, 9.6, 1440)
    p.arrow(378, 300, 402, 300, "")
    p.arrow(732, 300, 756, 300, "")
    p.arrow(1086, 300, 1110, 300, "")

# ---------------------------------------------------------------- 06 ENGINE
def p06(p):
    p.zone(48, 170, 560, 420, "Our side — one client, one contract", BLUE)
    p.box(70, 200, 516, 86, "engine_client", "typed calls · timeouts · circuit breaker", BLUE, size=12)
    p.box(70, 300, 250, 78, "mTLS + 15-min token", "service identity", GREEN, size=11)
    p.box(336, 300, 250, 78, "Contract tests", "pinned version only", GREEN, size=11)
    p.box(70, 392, 516, 74, "Error mapping", "retriable · terminal · unknown", AMBER, size=11.5)
    p.note(70, 486, "No connector code, no provider SDK, no credentials. If the engine is replaced, this client is the only thing that changes.", MUTE, 9.5, 510)
    p.note(70, 536, "On timeout the answer is 'unknown' — not 'failed'. Unknown is the majority case, and it is mapped deliberately rather than defaulted.", MUTE, 9.5, 510)

    p.zone(636, 170, 916, 420, "Hyperswitch — authoritative execution", PURPLE, "2026.11.11.1-hotfix12", dash=True)
    cells = [("Router API", "/payments · /refunds"), ("332 connectors", "one module per provider"),
             ("Payment lifecycle", "authoritative state"), ("Refund lifecycle", "authoritative result"),
             ("Connector accounts", "encrypted credential copy"), ("Provider webhooks", "signature · IP · mTLS"),
             ("Retries + idempotency", "engine-internal"), ("Engine database", "payments · attempts")]
    for i, (n, s) in enumerate(cells):
        p.box(660 + (i % 4)*222, 202 + (i // 4)*120, 206, 100, n, s, PURPLE, size=11)
    p.note(660, 470, "We do not fork it, patch it, or read its tables. Upgrades are a digest bump, then contract tests, then the payment suites, then staging.", MUTE, 9.5, 860)
    p.note(660, 500, "Its internal ids are recorded as references and never exposed to a merchant.", MUTE, 9.5, 860)

    p.zone(48, 616, 734, 280, "What the engine owns", GREEN)
    p.note(70, 648, "· the authoritative payment and refund state\n· connector execution and provider communication\n· provider webhook verification and deduplication\n· retry and failover inside a single payment\n· its own encrypted copy of connector credentials", GREEN[1], 10.5, 690, italic=False)

    p.zone(806, 616, 746, 280, "What it does not own", RED, "and must never be asked to")
    p.note(828, 648, "· merchant identity, tenancy, or entitlements\n· permission to route, or the routing decision\n· the public payment id a merchant stores\n· settlement matching or cost attribution\n· merchant webhook delivery and its retries\n· any business rule a merchant configured", RED[1], 10.5, 700, italic=False)

    p.arrow(608, 300, 636, 300, "mTLS")
    p.arrow(636, 380, 608, 380, "event", True)

# ---------------------------------------------------------------- 07 PROVIDERS
def p07(p):
    p.zone(48, 170, 420, 250, "Provider accounts", AMBER, "one per merchant")
    for i, (n, s) in enumerate([("Razorpay", "UPI · cards · netbanking"), ("Cashfree", "UPI · cards"),
                                ("Others", "by connector runbook")]):
        p.box(66, 198 + i*72, 384, 60, n, s, AMBER, size=11.5)
    p.note(66, 402, "Each account maps to exactly one engine connector account and one credential version.", MUTE, 9.5, 380)

    p.zone(492, 170, 520, 250, "Capability is verified, not assumed", PURPLE, "per provider, in P6")
    caps = [("UPI intent", "app handoff"), ("QR", "provider-issued"), ("Cards", "redirect / 3DS"),
            ("Status read", "by id"), ("Refunds", "full only"), ("Settlement", "file or API")]
    for i, (n, s) in enumerate(caps):
        p.box(510 + (i % 3)*168, 198 + (i // 3)*72, 156, 60, n, s, PURPLE, size=10.5)
    p.note(510, 350, "A connector existing in the engine is not evidence that a flow works for a merchant. Each row is a test in P6.", MUTE, 9.5, 480)

    p.zone(1036, 170, 516, 250, "Money does not stop here", RED, "by design")
    p.note(1056, 202, "The provider settles to the merchant's own account, on the provider's schedule, under the merchant's agreement.\n\nThe platform reads a copy of the settlement to reconcile. It never receives, holds, pools or forwards funds — and there is no code path to add one.", RED[1], 10.5, 480, italic=False)

    p.zone(48, 452, 730, 250, "What we configure per provider", BLUE)
    for i, (n, s) in enumerate([("Connector account", "created by the engine, id recorded"), ("Credential version", "active · pending · revoked"),
                                ("Capability flags", "method, flow, currency"), ("Settlement source", "file drop or API"),
                                ("Permission record", "scope + evidence + expiry")]):
        p.box(66 + (i % 2)*356, 480 + (i // 2)*72, 340, 58, n, s, BLUE, size=11)

    p.zone(802, 452, 750, 250, "What a provider may never become", AMBER, "no exceptions", dash=True)
    p.note(824, 484, "· a fallback that bypasses permission\n· a second charge after an unknown outcome\n· a payout rail, a wallet, or a pool of merchant money\n· a brand on a QR code we issue ourselves\n· a source of truth the platform mirrors without verification", AMBER[1], 10.5, 700, italic=False)

    p.note(48, 738, "Onboarding is a commercial act. Permission is a written act. Production credentials are an issued artefact. The diagram keeps them apart because conflating them is how merchants end up routing to a provider nobody approved.", MUTE, 10, 1100)
    p.arrow(468, 300, 492, 300, "")
    p.arrow(1012, 300, 1036, 300, "")
    p.note(48, 770, "Two providers at launch, each with a written scope. A third is added by runbook, not by configuration alone.", MUTE, 10, 1100)

# ---------------------------------------------------------------- 08 UPI
def p08(p):
    p.zone(48, 170, 360, 230, "1 · Initiation", BLUE, "through the provider only")
    p.box(66, 200, 324, 74, "Payment created", "via engine → provider order", BLUE, size=11.5)
    p.box(66, 284, 324, 74, "Intent or QR", "provider-issued, never ours", BLUE, size=11.5)
    p.note(66, 372, "Both flows are the provider's. We render what it returns.", MUTE, 9.5, 320)

    p.zone(432, 170, 360, 230, "2 · Customer evidence", GREEN, "in the UPI app")
    p.box(450, 200, 324, 74, "Customer approves", "in their own PSP app", GREEN, size=11.5)
    p.box(450, 284, 324, 74, "UTR appears", "a bank reference, not a result", GREEN, size=11.5)
    p.note(450, 372, "A UTR proves a transfer was initiated, not that it settled.", MUTE, 9.5, 320)

    p.zone(816, 170, 360, 230, "3 · Provider confirmation", PURPLE, "the only authority")
    p.box(834, 200, 324, 74, "Signed webhook", "verified in the engine", PURPLE, size=11.5)
    p.box(834, 284, 324, 74, "Status read", "when the webhook is late", PURPLE, size=11.5)
    p.note(834, 372, "No other source may promote a payment.", MUTE, 9.5, 320)

    p.zone(1200, 170, 352, 230, "4 · Final status", AMBER, "what the merchant sees")
    p.box(1218, 200, 316, 74, "Succeeded / failed", "provider-confirmed", AMBER, size=11.5)
    p.box(1218, 284, 316, 74, "Pending verification", "unknown, not failed", AMBER, size=11.5)

    p.zone(48, 432, 1024, 250, "Pending verification — the state that decides whether the product is trusted", PURPLE)
    p.box(70, 462, 230, 88, "Task opened", "on timeout or silence", PURPLE, size=11)
    p.box(316, 462, 230, 88, "Scheduled reads", "15 s · 1 m · 5 m · 15 m", PURPLE, size=11)
    p.box(562, 462, 230, 88, "Lease", "one worker, one payment", PURPLE, size=11)
    p.box(808, 462, 242, 88, "Escalation", "ageing → operator", PURPLE, size=11)
    p.note(70, 578, "Verification reads status. It never creates an authorisation and never retries the debit. A lease prevents two workers checking the same payment and racing to different conclusions.", MUTE, 9.5, 980)
    p.note(70, 620, "The customer is told the truth throughout: 'we are checking with your bank'. That sentence is a design output, not a support script.", MUTE, 9.5, 980)

    p.zone(1096, 432, 456, 250, "Never, in any version", RED, "draw the boundary once", dash=True)
    p.note(1116, 464, "· issue our own UPI QR\n· rotate or pool beneficiary accounts\n· connect to NPCI or a bank directly\n· scrape a consumer app for status\n· treat a UTR as success\n· deploy the UPI Gateway application", RED[1], 10.5, 416, italic=False)

    p.note(48, 716, "The UPI Gateway repository contributed four behaviours — verifier state contract, UTR evidence with an attempt cap, timestamped HMAC, verification lease. The Laravel application is not deployed.", MUTE, 10, 1180)
    p.note(48, 748, "Source of truth per status: initiation = platform session · processing = engine · succeeded/failed = provider evidence via engine · pending = platform, derived.", MUTE, 10, 1180)
    for i, x in enumerate([408, 792, 1176]):
        p.arrow(x, 285, x + 24, 285, "")

# ---------------------------------------------------------------- 09 REFUNDS
def p09(p):
    p.zone(48, 170, 1504, 96, "Eligibility — checked before anything is sent", BLUE)
    for i, (n, s) in enumerate([("Original payment", "must be SUCCEEDED"), ("Not already reversed", "one refund per capture"),
                                ("Full amount only", "partials deferred"), ("Tenant + scope", "owner or operator role")]):
        p.box(66 + i*370, 196, 350, 52, n, s, BLUE, size=11)

    steps = ["1 Request", "2 Validate", "3 Eligibility", "4 Idempotency", "5 Execute", "6 Provider", "7 Verify", "8 Sync"]
    for i, s in enumerate(steps):
        p.box(48 + i*188, 300, 172, 66, s, "", BLUE, size=11.5)
        if i < 7: p.arrow(220 + i*188, 333, 236 + i*188, 333, "")

    p.zone(48, 400, 860, 250, "Ambiguous response", RED, "the path that prevents a second refund", dash=True)
    p.box(70, 430, 250, 78, "No response", "within SLA", RED, size=11)
    p.box(344, 430, 250, 78, "Verify first", "read refund status", RED, size=11)
    p.box(618, 430, 268, 78, "Confirmed or not", "provider decides", RED, size=11)
    p.note(70, 540, "A refund is never retried on ambiguity. Two refunds against one capture is the exact failure this path exists to prevent.", RED[1], 10, 800)
    p.note(70, 570, "If the provider cannot confirm, the case becomes an operator task with a due date — not a retry, and not a silent write-off.", MUTE, 9.5, 800)
    p.note(70, 606, "Refunds settle on the provider's schedule, to the customer's original instrument. The platform records, it does not move money.", MUTE, 9.5, 800)

    p.zone(932, 400, 620, 250, "What we deliberately did not build in v1", GREY, "named, not forgotten")
    p.note(954, 432, "Partial refunds — the state machine and provider mapping are not designed for them, and a half-built version produces balance drift nobody can reconcile.\n\nRefund of a refund, store credit, or wallet balance — each drags the product toward holding funds, which it must never do.", GREY[1], 10.5, 570, italic=False)

    p.note(48, 686, "Refund authority sits with Hyperswitch. The platform stores refund_ref, mirrors the result, emits refund.* events, and keeps the audit trail.", MUTE, 10, 860)
    p.note(48, 712, "A refund is a separate lifecycle, not a status on the payment. That separation is why a late reversal cannot corrupt a successful payment record.", MUTE, 10, 860)

# ---------------------------------------------------------------- 10 CREDENTIALS
def p10(p):
    p.zone(48, 170, 1504, 96, "The two copies", PURPLE, "one logical secret, two ciphertexts")
    p.box(70, 196, 700, 52, "Platform vault — authoritative", "we hold the version of record, the audit trail and the rotation state", PURPLE, size=11.5)
    p.box(794, 196, 736, 52, "Engine copy — encrypted, used, unreadable by us", "required because the engine calls the provider", PURPLE, size=11.5)

    steps = [("1 Submit", "secure channel, never email"), ("2 Encrypt", "AES-256-GCM, per-merchant key"),
             ("3 Provision", "encrypted copy to engine"), ("4 Record", "connector id + version"),
             ("5 Rotate", "new version pending"), ("6 Verify", "engine verifies credentials"),
             ("7 Activate", "only after verification"), ("8 Revoke old", "after overlap period")]
    for i, (n, s) in enumerate(steps):
        col, row = i % 4, i // 4
        p.box(48 + col*380, 300 + row*104, 356, 84, n, s, PURPLE if i < 4 else BLUE, size=11.5)
    for i in range(3): p.arrow(404 + i*380, 342, 428 + i*380, 342, "")
    p.arrow(1352, 386, 1352, 404, "")
    for i in range(3): p.arrow(428 + i*380, 446, 404 + i*380, 446, "")

    p.zone(48, 524, 740, 200, "When it fails", RED, "each has a defined outcome", dash=True)
    p.note(70, 556, "Provisioning fails → current version stays active; the merchant is told, not left with a half-rotated account.\n\nVerification fails → roll back to the active version and record why.\n\nRevocation → routing disabled immediately and the engine connector account removed.", RED[1], 10.5, 690, italic=False)

    p.zone(812, 524, 740, 200, "What never happens", RED, "no exceptions", dash=True)
    p.note(834, 556, "· a credential in a browser, a mobile app, a log line, an export, or a support ticket\n· a provider secret in the engine database in plaintext\n· a rotation that leaves two versions able to route\n· a revocation that waits for a deployment", RED[1], 10.5, 690, italic=False)

    p.note(48, 748, "This is the one place the architecture keeps two copies of a secret, and it is a deliberate trade: the engine must authenticate to providers, and it offers no way to call back for a credential at runtime.", MUTE, 10, 1180)
