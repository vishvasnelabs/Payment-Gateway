from deck_lib import *

# ---------------------------------------------------------------- 11 DATA
def p11(p):
    p.zone(48, 170, 620, 372, "Platform PostgreSQL", GREEN, "we own it")
    tables = [("merchant · app_user · api_key", "tenancy"), ("provider_account", "config + version"),
              ("provider_permission", "scope + evidence"),
              ("payment_ref · payment_event", "public id + mirror"), ("routing_decision", "candidates + reasons"),
              ("refund_ref", "full refunds"), ("upi_task", "verification + UTR"),
              ("settlement_file · settlement_line", "matched money"), ("cost_attribution", "fee + tax"),
              ("webhook_endpoint · delivery", "retries + DLQ"), ("audit_event", "append-only")]
    for i, (n, s) in enumerate(tables):
        p.box(66, 198 + i*31, 382, 27, n, s, GREEN, size=9.2)
    p.note(462, 204, "RETENTION", MUTE, 9, 176, italic=False)
    p.note(462, 222, "financial 8 y\noperational 24 m\npayloads 90 d\naudit 24 m+\n\nmerchant rows\ntenant-scoped;\nglobal rows by\nexplicit policy", MUTE, 9.2, 176)

    p.zone(692, 170, 420, 372, "Engine PostgreSQL", PURPLE, "never joined", dash=True)
    for i, (n, s) in enumerate([("payments · attempts", "authoritative state"), ("refunds", "authoritative result"),
                                ("merchant_connector_account", "encrypted credentials"), ("webhook events", "verified + deduped"),
                                ("routing metadata", "engine-internal")]):
        p.box(710, 198 + i*62, 384, 48, n, s, PURPLE, size=10.5)
    p.note(710, 512, "Read through the API only. No foreign key crosses this boundary — an engine id is a reference, not a relation.", MUTE, 9, 384)

    p.zone(1136, 170, 416, 372, "Supporting stores", TEAL)
    for i, (n, s) in enumerate([("Redis", "cache · queues · locks"), ("Object storage", "settlement originals, evidence"),
                                ("KMS", "KEK · rotation"), ("Search (deferred)", "not in v1")]):
        p.box(1154, 198 + i*78, 380, 62, n, s, TEAL, size=10.5)

    p.zone(48, 566, 742, 216, "Authoritative vs mirrored", AMBER, "the distinction that prevents drift")
    p.box(70, 594, 700, 44, "Authoritative in the platform", "merchant, permission, decision, public id, settlement, cost, audit, delivery", GREEN, size=10.5)
    p.box(70, 646, 700, 44, "Mirrored from the engine", "payment state, refund result, provider references, connector id", PURPLE, size=10.5)
    p.box(70, 698, 700, 44, "Derived, never stored as truth", "success rate, provider health, ageing, cost per payment", GREY, size=10.5)

    p.zone(814, 566, 738, 216, "Tenancy", RED, "enforced twice")
    p.note(836, 598, "Every merchant-owned table carries merchant_id, and the repository guard refuses a query without tenant context.\n\nGlobal rows — permission records, provider catalogue, settlement field maps — carry no tenant and are read through a separate, audited path.\n\nCross-tenant access returns 404.", RED[1], 10.2, 690, italic=False)

    p.note(48, 812, "One transaction boundary for the platform's records: an approval, its outbox row and its audit entry commit together or not at all. That is why these tables live in one database rather than behind a service boundary.", MUTE, 9.8, 1180)

# ---------------------------------------------------------------- 12 EVENTS
def p12(p):
    p.zone(48, 170, 470, 300, "Inbound — provider to engine", PURPLE, "verified upstream")
    for i, (n, s) in enumerate([("Provider webhook", "signed, timestamped"), ("Signature + IP check", "inside Hyperswitch"),
                                ("Dedupe", "event id"), ("Engine state change", "authoritative")]):
        p.box(66, 198 + i*64, 434, 52, n, s, PURPLE, size=10.5)
    p.note(66, 462, "We never verify a provider signature ourselves — the engine already did, and a second implementation is a second opinion.", MUTE, 9, 430)

    p.zone(542, 170, 480, 300, "Inbound — engine to platform", BLUE, "our contract")
    for i, (n, s) in enumerate([("payment.updated", "event envelope v1"), ("Normalise", "seven statuses"),
                                ("Dedupe", "event id + payload hash"), ("Apply", "idempotent transition"),
                                ("Outbox", "commits with the state change")]):
        p.box(560, 198 + i*52, 444, 42, n, s, BLUE, size=10.5)

    p.zone(1046, 170, 506, 300, "Outbound — platform to merchant", GREEN, "the only egress")
    for i, (n, s) in enumerate([("Sign", "HMAC + timestamp"), ("Deliver", "per endpoint"), ("Retry", "8 attempts, backoff"),
                                ("Dead letter", "visible, replayable"), ("Replay", "from the merchant's own log")]):
        p.box(1064, 198 + i*52, 470, 42, n, s, GREEN, size=10.5)

    p.zone(48, 500, 1504, 250, "The envelope — same shape for every event", AMBER)
    p.box(70, 530, 220, 90, "event_id", "unique, immutable", AMBER, size=11)
    p.box(302, 530, 220, 90, "payment_id", "our public id", AMBER, size=11)
    p.box(534, 530, 240, 90, "type · occurred_at", "seven types, UTC", AMBER, size=11)
    p.box(786, 530, 250, 90, "dedupe_key", "stable across retries", AMBER, size=11)
    p.box(1048, 530, 230, 90, "correlation_id", "traces to the request", AMBER, size=11)
    p.box(1290, 530, 240, 90, "version", "additive only", AMBER, size=11)
    p.note(1298, 600, "ordering by state_version", MUTE, 8.6, 226)
    p.note(70, 648, "Delivery is at-least-once. Every consumer must be idempotent on event_id; a merchant that treats a redelivery as a new payment will double-count, and the documentation says so plainly.", MUTE, 9.8, 1420)
    p.note(70, 690, "The platform never promises 'exactly once'. It promises a stable id and a replay log, which is the honest version of the same promise.", MUTE, 9.8, 1420)

    p.note(48, 782, "Inbound provider events stop at the engine. Outbound merchant events start at the platform. Two directions, two owners, no shared payload parsing.", MUTE, 9.8, 1180)
    p.arrow(518, 300, 542, 300, "")
    p.arrow(1022, 300, 1046, 300, "")

# ---------------------------------------------------------------- 13 MONEY
def p13(p):
    p.zone(48, 170, 380, 260, "1 · Ingest", BLUE, "file first")
    for i, (n, s) in enumerate([("Settlement file", "CSV / XLSX / API"), ("Hash + store", "original immutable"),
                                ("Parse by version", "unknown column blocks"), ("Normalise", "line schema")]):
        p.box(66, 198 + i*54, 344, 44, n, s, BLUE, size=10.5)

    p.zone(452, 170, 420, 260, "2 · Match", PURPLE, "in tiers, worst last")
    for i, (n, s) in enumerate([("Tier 1 · provider ref", "exact, high confidence"), ("Tier 2 · amount + date + method", "tolerant window"),
                                ("Tier 3 · operator", "queued, with context"), ("Unmatched", "exception, never guessed")]):
        p.box(470, 198 + i*54, 384, 44, n, s, PURPLE, size=10.5)

    p.zone(896, 170, 656, 260, "3 · Attribute", GREEN, "three separate claims")
    p.box(914, 198, 200, 62, "Fee", "what the provider charged", GREEN, size=11)
    p.box(1124, 198, 200, 62, "Tax", "as reported", GREEN, size=11)
    p.box(1334, 198, 200, 62, "Net", "settled to merchant", GREEN, size=11)
    p.note(914, 280, "Never summed into a single 'cost' number. A merchant needs the fee, the tax and the net separately to reconcile their own books.", MUTE, 9.5, 610)
    p.note(914, 320, "Where the provider does not publish a field, the platform says 'not provided' rather than estimating it.", MUTE, 9.5, 610)

    p.zone(48, 456, 740, 250, "Exceptions are the product here", RED, "not the happy path", dash=True)
    p.note(70, 488, "· provider settled, platform has no payment → investigate, do not invent one\n· platform has a payment, provider never settled → ageing report, merchant informed\n· amount differs by more than ₹1 → blocked, human decides\n· refund settled but not recorded → matched by provider refund id\n\nA reconciliation product is judged on the lines it refuses to explain away.", RED[1], 10.2, 700, italic=False)

    p.zone(812, 456, 740, 250, "What the merchant sees", AMBER)
    p.note(834, 488, "A settlement view that answers three questions without a support ticket:\n\n1. what did the provider say it paid me?\n2. what does the platform believe it should have paid?\n3. which specific payments are unresolved, and who is looking?\n\nAnything the platform cannot answer is labelled, not hidden.", AMBER[1], 10.2, 700, italic=False)

    p.note(48, 726, "A cost is *verified* only when a settlement line produced it. Until then it is *estimated*, is labelled as such, and may not be used as a routing input — a fee estimate driving traffic is a guess moving a merchant's money.", RED[1], 9.8, 1180)
    p.note(48, 752, "Cost intelligence is a read-only consequence of reconciliation, not a parallel opinion about it.", MUTE, 9.8, 1180)
    for i, x in enumerate([428, 872]):
        p.arrow(x, 300, x + 24, 300, "")

# ---------------------------------------------------------------- 14 SECURITY
def p14(p):
    p.zone(48, 170, 470, 350, "On the request path", BLUE, "every request")
    for i, (n, s) in enumerate([("TLS 1.2+", "HSTS, strong suites"), ("API key / session", "hashed, never stored raw"),
                                ("Role + scope", "checked per route"), ("Tenant guard", "token → merchant"),
                                ("Idempotency", "replay safe"), ("Input validation", "schema, size, method")]):
        p.box(66, 198 + i*52, 434, 42, n, s, BLUE, size=10.5)

    p.zone(542, 170, 470, 350, "On the trust boundaries", PURPLE, "every hop")
    for i, (n, s) in enumerate([("mTLS to engine", "client certificate"), ("15-min service token", "endpoint scoped"),
                                ("Provider webhook verify", "inside the engine"), ("Merchant webhook sign", "HMAC + timestamp"),
                                ("KMS + envelope crypto", "per-merchant key"), ("No raw PAN, no CVV", "provider-hosted pages")]):
        p.box(560, 198 + i*52, 434, 42, n, s, PURPLE, size=10.5)

    p.zone(1036, 170, 516, 350, "On the highest-value data", GREEN, "credentials and money truth")
    for i, (n, s) in enumerate([("Vault", "AES-256-GCM, versioned"), ("Rotation + revocation", "audited, immediate"),
                                ("Signed object URLs", "short TTL"), ("Audit trail", "append-only, immutable rows"),
                                ("Masked in console", "fingerprint only"), ("Deletion jobs", "verified, not issued")]):
        p.box(1054, 198 + i*52, 480, 42, n, s, GREEN, size=10.5)

    p.zone(48, 546, 1050, 232, "Six attack paths — tested, not asserted", RED, "each has a named test")
    attacks = ["cross-tenant read", "replayed webhook", "duplicate charge after timeout",
               "credential in logs", "insider replay without audit", "permission bypass via cache"]
    for i, a in enumerate(attacks):
        p.box(70 + (i % 3)*344, 578 + (i // 3)*72, 324, 54, a, "blocked · regression test", RED, size=10.5)

    p.zone(1122, 546, 430, 232, "PCI position", AMBER, "needs counsel")
    p.note(1142, 578, "No PAN or sensitive authentication data enters our systems: cards are collected on provider-hosted pages.\n\nScope is reduced, not eliminated. The attestation route and the breach timeline require a qualified opinion (Q4).", AMBER[1], 9.8, 392, italic=False)

    p.note(48, 806, "Security is drawn on the paths it protects rather than collected in one box at the end, because a control that is not on a path is a control nobody operates.", MUTE, 9.8, 1180)

# ---------------------------------------------------------------- 15 DEPLOYMENT
def p15(p):
    p.zone(48, 170, 1504, 96, "Ingress", GREY, "one entry")
    for i, (n, s) in enumerate([("Load balancer / proxy", "TLS termination"), ("WAF / rate limit", "per tenant"),
                                ("DNS + certificates", "managed"), ("Static assets", "CDN")]):
        p.box(66 + i*372, 196, 352, 52, n, s, GREY, size=11)

    p.zone(48, 290, 900, 300, "Application tier", BLUE, "stateless · two hosts")
    for i, (n, s) in enumerate([("platform-api ×2", "REST + checkout"), ("worker ×2", "events · webhooks"),
                                ("scheduler", "single lease holder"), ("admin", "same image, stricter session")]):
        p.box(66 + (i % 2)*444, 320 + (i // 2)*120, 424, 96, n, s, BLUE, size=11.5)

    p.zone(972, 290, 580, 300, "Engine tier", PURPLE, "same image, pinned digest", dash=True)
    for i, (n, s) in enumerate([("hyperswitch-server", "router API"), ("hyperswitch-web", "optional surface"),
                                ("scheduler", "engine jobs"), ("drainer", "events to OLAP")]):
        p.box(990 + (i % 2)*272, 320 + (i // 2)*120, 252, 96, n, s, PURPLE, size=10.5)

    p.zone(48, 616, 700, 210, "State", GREEN)
    for i, (n, s) in enumerate([("PostgreSQL", "platform"), ("PostgreSQL", "engine, separate"),
                                ("Redis", "cache · queues"), ("Object storage + KMS", "originals · keys")]):
        p.store(66 + i*172, 650, 150, 92, n, s, GREEN)

    p.zone(772, 616, 780, 210, "Environments — same images, different configuration", AMBER)
    for i, (n, s) in enumerate([("Local", "compose · fixtures"), ("Staging", "sandbox providers"),
                                ("Production", "real providers, gates passed")]):
        p.box(792 + i*252, 646, 232, 60, n, s, AMBER, size=11)
    p.note(792, 726, "CI gates: lint · typecheck · unit · contract · migration check · image scan · fund-neutrality grep · smoke.", MUTE, 9, 740)

    p.arrow(300, 266, 300, 290, "HTTPS", False, "#6B7280", 1.4)
    p.arrow(1200, 266, 1200, 290, "mTLS", False, "#2F5597", 1.4)
    p.arrow(300, 590, 300, 616, "read/write", True, "#2F855A", 1.4)
    p.add('<path d="M 1100 590 L 1100 602 L 700 602 L 700 610" fill="none" stroke="#2F5597" stroke-width="1.4" stroke-dasharray="6 4" marker-end="url(#ar)"/>')
    p.add('<rect x="830" y="593" width="86" height="16" rx="3" fill="#FFFFFF" opacity="0.94"/>')
    p.add('<text x="873" y="605" text-anchor="middle" font-family="Helvetica,Arial" font-size="9.5" fill="#6B7280">engine data</text>')
    p.note(48, 856, "Production differences that are not scale: real provider credentials, permission records, eight passed gates, and alerts routed to a human.", MUTE, 9.8, 1180)

# ---------------------------------------------------------------- 16 FAILURE
def p16(p):
    p.zone(48, 170, 640, 300, "What fails", RED, "and the class it belongs to")
    fails = [("Engine timeout", "outcome unknown"), ("Provider silent", "outcome unknown"),
             ("Provider declined", "confirmed failure"), ("Database unavailable", "platform fault"),
             ("Worker killed", "retriable"), ("Settlement file corrupt", "data fault")]
    for i, (n, s) in enumerate(fails):
        p.box(66 + (i % 2)*306, 198 + (i // 2)*88, 288, 72, n, s, RED, size=10.5)

    p.zone(712, 170, 400, 300, "The retry ladder", AMBER, "only for safe operations")
    for i, (n, s) in enumerate([("Attempt 1", "immediate"), ("Attempts 2–4", "backoff + jitter"),
                                ("Attempts 5–8", "longer backoff"), ("Dead letter", "manual, audited")]):
        p.box(730, 198 + i*58, 364, 48, n, s, AMBER, size=10.5)
    p.note(730, 442, "Never applied to a payment create.", RED[1], 9.5, 360)

    p.zone(1136, 170, 416, 300, "What the user sees", GREEN)
    p.note(1156, 202, "A named failure, not a spinner.\n\nA retry they can press when it is safe.\n\nPartial results kept and labelled.\n\nAn age, so 'pending' shows how long.\n\nNothing that says 'failed' when the truth is 'unknown'.", GREEN[1], 10.2, 380, italic=False)

    p.zone(48, 506, 1504, 190, "The rule that prevents the expensive failure", PURPLE)
    p.box(70, 540, 460, 74, "Unknown → verify", "status read, scheduled, leased", PURPLE, size=11.5)
    p.box(548, 540, 460, 74, "Never unknown → retry", "a retry can authorise twice", RED, size=11.5)
    p.box(1026, 540, 500, 74, "Never unknown → failover", "a second provider can charge twice", RED, size=11.5)
    p.note(70, 640, "Failover is allowed only on a provider-confirmed failure, and only before any authorisation is possible. That single sentence removes the most expensive bug class in this product.", MUTE, 9.8, 1440)

    p.note(48, 720, "Every failure writes an audit row with its class, the evidence and the operator who resolved it. A failure nobody can explain later is a failure that will happen again.", MUTE, 9.8, 1180)
    p.note(48, 736, "Policy by operation: payment create never · status read yes (immediate, 2 s, 5 s, 15 s, 1 m, 5 m) · refund create never on ambiguity · webhook delivery 8 attempts · settlement import 3 attempts.", MUTE, 9.8, 1180)
    p.note(48, 762, "The three drills run before launch: kill a worker mid-payment, time out a provider and confirm zero retries, and revoke a permission under load.", MUTE, 9.8, 1180)

# ---------------------------------------------------------------- 17 GATES
def p17(p):
    p.zone(48, 170, 1504, 210, "Eight gates — all mandatory, none substitutable", RED, "no live rupee until all eight")
    gates = [("G1", "Provider onboarding", "account + sandbox"), ("G2", "Written permission", "routing model, signed"),
             ("G3", "Legal opinion", "PG / PA classification"), ("G4", "Production credentials", "issued and verified"),
             ("G5", "Security approval", "pen-test closed"), ("G6", "PCI assessment", "attestation route"),
             ("G7", "Operational readiness", "runbooks · on-call · rollback"), ("G8", "Launch authorisation", "signed memo")]
    for i, (g, n, s) in enumerate(gates):
        p.box(64 + i*185, 206, 172, 74, f"{g} · {n}", s, RED, size=9.4, bid=f"g{i}")
    for i in range(7):
        p.route(f"g{i}", f"g{i+1}", "", False, "#C0392B", 1.3)

    p.zone(48, 404, 740, 250, "Who owns each gate", GREY)
    owners = [("Founder", "G1, G2, G4"), ("Compliance", "G3, G6"), ("Head of Engineering", "G5, G7"), ("Founder + counsel", "G8")]
    for i, (n, s) in enumerate(owners):
        p.box(66, 434 + i*52, 700, 42, n, s, GREY, size=10.5)

    p.zone(812, 404, 740, 250, "What happens if a gate fails", AMBER, "planned, not improvised")
    p.note(834, 436, "G2 fails → the platform is delivered as reconciliation and cost intelligence on one provider, with no routing claim.\n\nG3 narrows the model → fund-neutrality survives; the merchant-facing promise changes and the proposal is re-issued.\n\nG6 or G5 fails → cards are removed from scope; UPI-only launch, with the scope statement corrected.", AMBER[1], 10.2, 690, italic=False)

    p.note(48, 700, "These are drawn outside the software because they are not software. A diagram that shows permission as a checkbox inside the router is a diagram that will one day route without it.", MUTE, 9.8, 1180)
    p.note(48, 728, "G1 and G2 are deliberately separate: sandbox access is granted by a form, permission is granted by a person who can be held to it.", MUTE, 9.8, 1180)

# ---------------------------------------------------------------- 18 OPS
def p18(p):
    p.zone(48, 170, 1504, 230, "Seven signals, seven thresholds", BLUE, "what wakes someone up")
    sig = [("Payment success rate", "< 95% for 15 min"), ("Pending older than 30 min", "> 5 payments"),
           ("Duplicate-charge counter", "any value > 0"), ("Settlement match rate", "< 85% for a day"),
           ("Cost variance", "outside ₹1 per batch"), ("Engine error rate", "> 2% for 10 min"),
           ("Webhook delivery failures", "> 5% in an hour")]
    for i, (n, s) in enumerate(sig):
        p.box(66 + (i % 4)*372, 198 + (i // 4)*86, 352, 70, n, s, BLUE, size=10.5)

    p.zone(48, 424, 740, 230, "Observability", GREEN)
    p.note(70, 456, "One trace id from merchant request → permission check → engine call → webhook → settlement match. Logs are structured and redacted at write time, not at export.\n\nDashboards exist twice: a merchant view (their payments) and an operations view (the platform's health).", GREEN[1], 10.2, 700, italic=False)

    p.zone(812, 424, 740, 230, "Runbooks that exist before launch", AMBER)
    p.note(834, 456, "· provider outage: detect, verify, communicate, recover, write it up\n· stuck payment: inspect, verify, escalate — never re-create\n· credential rotation failure: rollback, who may authorise it\n· restore from backup: steps, verification, comms template\n\nEach is rehearsed by someone who did not write it.", AMBER[1], 10.2, 690, italic=False)

    p.zone(48, 678, 1504, 200, "From signal to action", PURPLE, "no operator edits a row")
    chain_boxes = [("Signal", "success rate, age, variance"), ("Threshold", "the number that wakes someone"),
                   ("Alert", "routed to on-call"), ("Runbook", "the documented response"),
                   ("Service action", "replay, re-verify, resolve"), ("Audit row", "who did what, when")]
    for i, (n, sub) in enumerate(chain_boxes):
        p.box(70 + i*248, 712, 220, 64, n, sub, PURPLE, size=10.5, bid=f"op{i}")
    for i in range(len(chain_boxes) - 1):
        p.route(f"op{i}", f"op{i+1}", "", False, "#6D5BD0", 1.4)
    p.note(70, 812, "The admin console calls the same services the API does. No operator has a psql prompt on production, and no fix bypasses an audit row. A support action that cannot be expressed as a service is a missing service, not a reason to open the database.", PURPLE[1], 9.6, 1440, italic=False)

# ---------------------------------------------------------------- 19 STATES
def p19(p):
    rows = [
      ("PUBLIC PAYMENT", ["CREATED", "REQUIRES_ACTION", "PROCESSING", "SUCCEEDED / FAILED"],
       "PENDING_VERIFICATION branches from PROCESSING when no event arrives; REVERSED follows a success; CANCELLED exists only before authorisation.", BLUE, ["", "", "", ""]),
      ("INTERNAL PROCESSING", ["RECEIVED", "RESERVED", "SUBMITTED", "CONFIRMED"],
       "SUBMITTED becomes UNKNOWN on timeout, and UNKNOWN resolves only by verification — never by a retry.", PURPLE, ["", "", "", ""]),
      ("PROVIDER OPERATION", ["accepted", "pending", "declined", "reversed", "unknown"],
       "Owned by the engine. The platform observes this state and never authors it.", GREEN, None),
      ("REFUND", ["REQUESTED", "SUBMITTED", "SUCCEEDED"],
       "FAILED and AMBIGUOUS branch to verification, never to a resubmit.", AMBER, ["", ""]),
      ("UPI TASK", ["OPEN", "SCHEDULED", "RESOLVED"],
       "ESCALATED when ageing passes the threshold; a UTR never closes it.", TEAL, ["", ""]),
      ("DELIVERY", ["QUEUED", "SUBMITTED", "DELIVERED"],
       "Submitted is not delivered; only a verified event or a status read closes it.", GREY, ["", ""])]
    y = 164
    for name, tokens, note, col, labels in rows:
        p.zone(48, y, 1504, 88, name, col)
        x = 76
        for i, t in enumerate(tokens):
            w = tw(t, 10.4) + 22
            bid = f"{name[:4]}{i}"
            p.box(x, y + 28, w, 26, t, "", col, size=10.4, bid=bid)
            if labels is not None and i > 0:
                lab = labels[i-1] if i-1 < len(labels) else ""
                p.route(f"{name[:4]}{i-1}", bid, lab, True if lab else False, "#4B5563", 1.3, size=8.4)
            x += w + (46 if labels is not None else 14)
        p.note(76, y + 72, note, MUTE, 8.6, 1420)
        y += 96

    p.zone(48, 748, 1504, 122, "The invariant, across all six", RED)
    p.note(70, 778, "No state that implies an external effect — paid, refunded, delivered, revoked, resolved — is set by the component that asked for it. Each waits for a verified provider event or a verification query.", RED[1], 10.4, 1440, italic=False)
    p.note(70, 816, "Cancellation is ours and pre-authorisation. Failure requires provider confirmation. Reversal happens after success, on the provider's initiative. Pending means we do not know — it has a deadline and an owner.", MUTE, 9.2, 1440)
    p.note(70, 840, "A newer verified engine state is applied, announced as a correction and raised as an incident; a stale one is discarded with a logged reason. Neither path is silent.", MUTE, 9.2, 1440)

# ---------------------------------------------------------------- 20 TRACEABILITY
def p20(p):
    steps = ["CAPABILITY", "MODULE", "TABLES", "TEST", "PHASE"]
    x = 48
    for i, t in enumerate(steps):
        w = 150 if t != "TABLES" else 130
        p.box(x, 156, w, 26, t, "", BLUE, size=8.6)
        if i < len(steps) - 1:
            p.arrow(x + w, 169, x + w + 18, 169, "", False, "#3B6FB6", 1.3)
        x += w + 18
    rows = [("Unified payment API", "payments_api", "payment_ref, payment_event", "idempotency suite", "P5"),
            ("Permission-gated routing", "permission_registry", "provider_permission, routing_decision", "revocation under load", "P6"),
            ("Provider execution", "engine_client", "engine tables (not ours)", "contract tests", "P6"),
            ("UPI verification", "upi_ops", "upi_task", "pending resolves unattended", "P7"),
            ("Refunds", "payments_api", "refund_ref", "ambiguous refund drill", "P6"),
            ("Credential lifecycle", "vault", "provider_account", "rotation rollback test", "P6"),
            ("Settlement matching", "settlement_ingest", "settlement_file, settlement_line", "3-month corpus ≥ 0.95", "P10"),
            ("Cost attribution", "cost_engine", "cost_attribution", "₹1 tolerance per batch", "P10"),
            ("Merchant webhooks", "webhooks_out", "webhook_endpoint, delivery", "at-least-once replay", "P6"),
            ("Tenant isolation", "tenancy", "every merchant table", "cross-tenant 404 suite", "P5"),
            ("Audit + compliance", "audit", "audit_event", "append-only constraint", "P5"),
            ("Admin repair", "admin", "same services", "no-direct-DB check", "P9")]
    y = 196
    p.add(f'<rect x="48" y="{y}" width="1504" height="26" fill="#0B1F3A"/>')
    cols = [(66, "CAPABILITY", 300), (376, "SERVICE", 200), (586, "TABLES", 420), (1016, "TEST", 380), (1406, "PHASE", 120)]
    for x, t, w in cols:
        p.add(f'<text x="{x}" y="{y+18}" font-family="Helvetica,Arial" font-size="9.5" font-weight="700" fill="#FFFFFF" letter-spacing="1.2">{t}</text>')
    for i, (a, b, c, d, e) in enumerate(rows):
        yy = y + 26 + i*42
        p.add(f'<rect x="48" y="{yy}" width="1504" height="42" fill="{"#F9FAFB" if i % 2 else "#FFFFFF"}"/>')
        p.add(f'<text x="66" y="{yy+26}" font-family="Helvetica,Arial" font-size="11" font-weight="700" fill="{INK}">{esc(a)}</text>')
        p.add(f'<text x="376" y="{yy+26}" font-family="Helvetica,Arial" font-size="10.5" fill="{BODY}">{esc(b)}</text>')
        p.add(f'<text x="586" y="{yy+26}" font-family="Helvetica,Arial" font-size="10.5" fill="{BODY}">{esc(c)}</text>')
        p.add(f'<text x="1016" y="{yy+26}" font-family="Helvetica,Arial" font-size="10.5" fill="{BODY}">{esc(d)}</text>')
        p.add(f'<text x="1406" y="{yy+26}" font-family="Helvetica,Arial" font-size="10.5" font-weight="700" fill="{BODY}">{esc(e)}</text>')

    p.zone(48, 730, 736, 150, "Capabilities with no v1 path", RED, "named, not dropped")
    p.note(70, 762, "Partial refunds · payouts and settlements to third parties · stored cards · subscriptions · multi-currency · direct UPI or bank connectivity. Each needs a capability we do not have, or a licence we do not hold.", RED[1], 9.8, 690, italic=False)

    p.zone(812, 730, 740, 150, "Read this before adding a feature", BLUE)
    p.note(834, 762, "If a capability cannot name its service, its tables, its workflow and its test, it is not ready to build. The map is the cheapest place to discover that — and every row ends at a test, not a screen.", BLUE[1], 9.8, 690, italic=False)
