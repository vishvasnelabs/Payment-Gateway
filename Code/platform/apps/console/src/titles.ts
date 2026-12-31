/**
 * Page titles, in one place.
 *
 * The browser tab and the page heading must agree, and neither may be typed twice: a screen that
 * prints its own <h1> and a shell that prints another is how a page ends up saying "Routing rules"
 * twice. Screens read from here through <PageHead />, and the shell uses the same map for
 * document.title.
 */

export const TITLES: Array<[RegExp, string, string]> = [
  [/^\/$/, "Dashboard", "Volume, success rate and what needs attention"],
  [/^\/payments\/[^/]+$/, "Payment detail", "One payment, end to end"],
  [/^\/payments$/, "Payments", "Every payment, filterable and drillable"],
  [/^\/refunds$/, "Refunds", "Refunds and their provider outcomes"],
  [/^\/verification$/, "Verification queue", "Payments waiting for a provider answer"],
  [/^\/checkout$/, "Take a payment", "Create a QR request or a hosted payment link"],
  [/^\/onboarding$/, "Provider permissions", "Onboarding and the evidence behind it"],
  [/^\/reconciliation$/, "Reconciliation", "Settlement files matched against recorded payments"],
  [/^\/providers$/, "Providers", "Connectors, capability and permission evidence"],
  [/^\/keys$/, "API key", "The server key for your website checkout"],
  [/^\/webhooks$/, "Webhook", "Receive payment updates on your server"],
  [/^\/team$/, "Team", "People, roles and access"],
  [/^\/team\/roles$/, "Roles and permissions", "Who can do what"],
  [/^\/orchestration\/performance$/, "Provider performance", "Volume and success by provider"],
  [/^\/orchestration\/routing-rules$/, "Routing rules", "How a payment picks a provider"],
  [/^\/orchestration\/decisions$/, "Routing decisions", "What each payment chose, and why"],
  [/^\/checkout-studio$/, "Checkout Studio", "Preview your checkout and choose what customers see"],
  [/^\/connectors\/configuration\/providers\/[^/]+$/, "Provider details", "Connected provider configuration and capabilities"],
  [/^\/connectors\/configuration$/, "Configuration", "Connected providers and services in this workspace"],
  [/^\/analytics\/payments$/, "Payment analytics", "Volume, method mix and where payments fail"],
  [/^\/analytics\/success$/, "Success rate analytics", "Approval and failure by provider, over time"],
  [/^\/analytics\/cost$/, "Cost analytics", "Estimated from the rates you declared"],
  [/^\/analytics\/provider-health$/, "Provider health", "Approval behaviour from your own payments"],
  [/^\/analytics\/reconciliation$/, "Reconciliation analytics", "How settlement compares to the ledger"],
  [/^\/subscriptions$/, "Subscriptions", "Mandates and their next charge"],
  [/^\/disputes$/, "Disputes", "Chargebacks, evidence and deadlines"],
  [/^\/connectors$/, "Connectors", "Providers by what they do"],
  [/^\/connectors\/([a-z-]+)$/, "Connectors", "Providers by what they do"],
  [/^\/analytics\//, "Analytics", "Aggregates over your payment data"],
  [/^\/reports/, "Reports & accounting", "Export live ledger, evidence and audit data"],
  [/^\/operations\/visibility/, "Operational visibility", "Live queues, alerts and evidence needing attention"],
  [/^\/developers\/guide$/, "How to integrate", "Connect your website to Nelabs"],
  [/^\/settings\/merchant$/, "Merchant profile", "The merchant's own record: what it is called, and what Nelabs does not hold"],
  [/^\/settings\/profiles/, "Business profiles", "Separate business names with live ledger views"],
  [/^\/settings\//, "Settings", "Merchant and workspace configuration"],
];

export function metaFor(path: string): { title: string; sub: string } {
  for (const [re, title, sub] of TITLES) if (re.test(path)) return { title, sub };
  return { title: "Nelabs", sub: "" };
}
