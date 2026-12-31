import importlib, deck_lib, deck_pages_a as A, deck_pages_b as B, deck_flows as F
importlib.reload(deck_lib)

PAGES = [
    (1, "Context", "System context and trust boundary",
     "Who touches the platform, what it owns, and what leaves the boundary. Providers sit outside; merchant money never enters.",
     A.p01),
    (2, "Surfaces", "Three surfaces, three levels of trust",
     "The console configures, the checkout pays, the admin repairs. None of them holds a provider credential.",
     A.p02),
    (3, "Entry", "API gateway and platform entry",
     "Every request crosses one edge, and the tenant comes from the token — never from the body.",
     A.p03),
    (4, "Contract", "The payment contract",
     "One payment id, seven statuses, one error envelope. The engine may change; the contract cannot.",
     A.p04),
    (5, "Routing", "Routing and permission",
     "Permission first, then capability, then health, then cost. A provider without written permission is not a candidate, whatever its uptime.",
     A.p05),
    (6, "Engine", "Hyperswitch — the execution boundary",
     "It owns payment and refund execution. It is pinned, unmodified, and reached through one client.",
     A.p06),
    (7, "Providers", "Provider integration and settlement",
     "Connectors are configuration, not code. Settlement goes provider to merchant; it never touches us.",
     A.p07),
    (8, "UPI", "UPI initiation, evidence and confirmation",
     "Four things are not the same thing: initiation, customer evidence, provider confirmation, final status.",
     A.p08),
    (9, "Refunds", "Refund lifecycle",
     "Full refunds only in v1. A refund is verified, never retried blind.",
     A.p09),
    (10, "Credentials", "Credential provisioning and rotation",
     "The vault is authoritative. The engine holds an encrypted copy it can use and we cannot read.",
     A.p10),
    (11, "Data", "Data architecture and ownership",
     "Sixteen platform tables, one engine database we never join, and one rule that keeps them apart.",
     B.p11),
    (12, "Events", "Event and webhook architecture",
     "Inbound provider events stop at the engine. Outbound merchant events start at the platform. At-least-once, and said out loud.",
     B.p12),
    (13, "Money", "Reconciliation and cost intelligence",
     "Match first, cost second. An unmatched line never becomes a cost figure, and an exception is a deliverable.",
     B.p13),
    (14, "Security", "Security and privacy architecture",
     "Controls sit on the path they protect, not in a box at the end of the document. Six attack paths shown blocked.",
     B.p14),
    (15, "Deployment", "Deployment architecture",
     "Four images, two hosts, one pinned engine. Production differs by gates and credentials, not by topology.",
     B.p15),
    (16, "Failure", "Failure and recovery",
     "Six failure classes, one retry ladder, no blind resend. Unknown is never converted into failed.",
     B.p16),
    (17, "Gates", "Approval gates before a live rupee",
     "Eight gates, all mandatory, none substitutable — and a defined outcome if one fails.",
     B.p17),
    (18, "Operations", "Observability and operations",
     "Seven signals with thresholds, and no operator with a database prompt on production.",
     B.p18),
    (19, "States", "State and status architecture",
     "Six lifecycles, one invariant: an external effect changes state only on a verified event, never on a request.",
     B.p19),
    (20, "Traceability", "Capability to component map",
     "Every capability traced to the service, the tables, the test and the phase that own it. Gaps are shown as gaps.",
     B.p20),
    (21, "Flow · payment", "Payment flow, end to end",
     "Fourteen exchanges from merchant request to merchant webhook. Every box is a module; every arrow carries a direction and a label.",
     F.p21),
    (22, "Flow · routing", "Intelligent routing flow",
     "Permission, capability, limits, rule, health, cost — in that order, with every exclusion named.",
     F.p22),
    (23, "Flow · UPI", "UPI payment flow",
     "Initiation, customer action, provider confirmation, and the pending branch that decides whether the product is trusted.",
     F.p23),
    (24, "Flow · refunds", "Refund flow",
     "Full refunds only, and the ambiguous path that prevents a second refund.",
     F.p24),
    (25, "Flow · credentials", "Provider onboarding and credential flow",
     "Commercial, then written, then technical — and a rotation that can always roll back.",
     F.p25),
    (26, "Flow · events", "Webhook and event flow",
     "Two directions, two owners: provider events verified in the engine, merchant events signed by the platform.",
     F.p26),
    (27, "Flow · settlement", "Reconciliation and settlement flow",
     "Ingest, parse, match in tiers, attribute, and refuse to explain what cannot be explained.",
     F.p27),
    (28, "Flow · failure", "Failure handling and recovery flow",
     "Six classes, one rule: unknown is never converted into failed, and no retry can authorise twice.",
     F.p28),
]

svgs = []
TOTAL = len(PAGES)
for num, section, title, rule, fn in PAGES:
    svgs.append(deck_lib.make(num, section, title, rule, fn, total=TOTAL))

pages_html = "\n".join(svgs)
html = f"""<!doctype html><html><head><meta charset="utf-8"><title>Nelabs Payments — Visual Architecture v1.2</title>
<style>
  @page {{ size: 1600px 1000px; margin: 0; }}
  html, body {{ margin:0; padding:0; background:#fff; }}
  svg {{ display:block; page-break-after: always; break-after: page; }}
  svg:last-child {{ page-break-after: auto; }}
</style></head><body>{pages_html}</body></html>"""
open("NELABS_PAYMENTS_VISUAL_ARCHITECTURE_v1.2.html", "w").write(html)
print("pages:", len(svgs), "| bytes:", len(html))
