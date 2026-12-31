import { Breadcrumbs } from "./Breadcrumbs.js";
import { AuthProvider, useAuth } from "./auth.js";
import { Login } from "./screens/Login.js";
import { BrowserRouter, Link, NavLink, Navigate, Route, Routes, useLocation, useNavigationType, useNavigate } from "react-router-dom";
import { metaFor } from "./titles.js";
import { Suspense, lazy, useEffect, useRef, useState } from "react";
import { useApi, type Meta } from "./api.js";
import { Planned } from "./screens/Planned.js";
import { ScreenBoundary } from "./ScreenBoundary.js";
import { GlobalSearch, type SearchPage } from "./GlobalSearch.js";

const PasswordChange = lazy(() => import("./screens/PasswordChange.js").then((m) => ({ default: m.PasswordChange })));
const Signup = lazy(() => import("./screens/Signup.js").then((m) => ({ default: m.Signup })));
const ForgotPassword = lazy(() => import("./screens/ForgotPassword.js").then((m) => ({ default: m.ForgotPassword })));
const VerifyEmail = lazy(() => import("./screens/VerifyEmail.js").then((m) => ({ default: m.VerifyEmail })));
const BusinessOnboarding = lazy(() => import("./screens/BusinessOnboarding.js").then((m) => ({ default: m.BusinessOnboarding })));
const GetStarted = lazy(() => import("./screens/GetStarted.js").then((m) => ({ default: m.GetStarted })));
const Overview = lazy(() => import("./screens/Overview.js").then((m) => ({ default: m.Overview })));
const Payments = lazy(() => import("./screens/Payments.js").then((m) => ({ default: m.Payments })));
const PaymentDetail = lazy(() => import("./screens/PaymentDetail.js").then((m) => ({ default: m.PaymentDetail })));
const Refunds = lazy(() => import("./screens/Refunds.js").then((m) => ({ default: m.Refunds })));
const Verification = lazy(() => import("./screens/Verification.js").then((m) => ({ default: m.Verification })));
const Checkout = lazy(() => import("./screens/Checkout.js").then((m) => ({ default: m.Checkout })));
const Onboarding = lazy(() => import("./screens/Onboarding.js").then((m) => ({ default: m.Onboarding })));
const Reconciliation = lazy(() => import("./screens/Reconciliation.js").then((m) => ({ default: m.Reconciliation })));
const Providers = lazy(() => import("./screens/Providers.js").then((m) => ({ default: m.Providers })));
const Keys = lazy(() => import("./screens/Keys.js").then((m) => ({ default: m.Keys })));
const Webhooks = lazy(() => import("./screens/Webhooks.js").then((m) => ({ default: m.Webhooks })));
const UpiAdapterConnect = lazy(() => import("./screens/UpiAdapterConnect.js").then((m) => ({ default: m.UpiAdapterConnect })));
const UpiAdapter = lazy(() => import("./screens/UpiAdapter.js").then((m) => ({ default: m.UpiAdapter })));
const WorkspaceSwitcher = lazy(() => import("./screens/WorkspaceSwitcher.js").then((m) => ({ default: m.WorkspaceSwitcher })));
const SettingsOverview = lazy(() => import("./screens/SettingsOverview.js").then((m) => ({ default: m.SettingsOverview })));
const Merchants = lazy(() => import("./screens/Merchants.js").then((m) => ({ default: m.Merchants })));
const SecuritySettings = lazy(() => import("./screens/SecuritySettings.js").then((m) => ({ default: m.SecuritySettings })));
const AnalyticsScreen = lazy(() => import("./screens/Analytics.js").then((m) => ({ default: m.Analytics })));
const Cost = lazy(() => import("./screens/Cost.js").then((m) => ({ default: m.Cost })));
const ProviderHealth = lazy(() => import("./screens/ProviderHealth.js").then((m) => ({ default: m.ProviderHealth })));
const DeveloperGuide = lazy(() => import("./screens/DeveloperGuide.js").then((m) => ({ default: m.DeveloperGuide })));
const Roles = lazy(() => import("./screens/Roles.js").then((m) => ({ default: m.Roles })));
const Team = lazy(() => import("./screens/Team.js").then((m) => ({ default: m.Team })));
const RoutingRules = lazy(() => import("./screens/RoutingRules.js").then((m) => ({ default: m.RoutingRules })));
const Notifications = lazy(() => import("./screens/Notifications.js").then((m) => ({ default: m.Notifications })));
const RoutingDecisions = lazy(() => import("./screens/RoutingDecisions.js").then((m) => ({ default: m.RoutingDecisions })));
const Connectors = lazy(() => import("./screens/Connectors.js").then((m) => ({ default: m.Connectors })));
const ConnectorCategory = lazy(() => import("./screens/Connectors.js").then((m) => ({ default: m.ConnectorCategory })));
const ConnectProvider = lazy(() => import("./screens/ConnectProvider.js").then((m) => ({ default: m.ConnectProvider })));
const Configuration = lazy(() => import("./screens/Configuration.js").then((m) => ({ default: m.Configuration })));
const ProviderDetail = lazy(() => import("./screens/ProviderDetail.js").then((m) => ({ default: m.ProviderDetail })));
const CheckoutStudio = lazy(() => import("./screens/CheckoutStudio.js").then((m) => ({ default: m.CheckoutStudio })));
const Disputes = lazy(() => import("./screens/Disputes.js").then((m) => ({ default: m.Disputes })));
const Reports = lazy(() => import("./screens/Reports.js").then((m) => ({ default: m.Reports })));
const OpsVisibility = lazy(() => import("./screens/OpsVisibility.js").then((m) => ({ default: m.OpsVisibility })));
const BusinessProfiles = lazy(() => import("./screens/BusinessProfiles.js").then((m) => ({ default: m.BusinessProfiles })));

/* ── icons: 16px, currentColor ────────────────────────────────────────────── */

const ICON = {
  home: "M3 10.5 8 6l5 4.5V14H9.8v-3H6.2v3H3z",
  payments: "M2 5h12v8H2zM2 8h12M5 10.5h2",
  refunds: "M6 4 3 7l3 3M3 7h6a3.5 3.5 0 1 1 0 7H6",
  connectors: "M5 2v4M11 2v4M4 6h8v3a4 4 0 0 1-8 0zM8 13v2",
  // Operations is the live work on money that already exists: refunds, verification,
  // reconciliation. A ticked circle, not a plug — it is not about connecting anything.
  operations: "M8 2.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11zM5.4 8.2l1.9 1.9 3.3-3.7",
  // Orchestration is how a payment picks its provider: rules and the decisions they produce.
  // Sliders, because the work is setting and reading policy, not moving money.
  orchestration: "M2 5h4M9 5h5M2 11h7M12 11h2M8 3.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3zM11 9.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3z",
  keys: "M9 3a4 4 0 1 0 2.6 7l2.4 2.4 1.4-1.4M11 8l2 2",
  // Analytics reads aggregates; bars say that more plainly than a house, which the dashboard uses.
  analytics: "M2.5 13.5h11M4 13V9M7 13V5.5M10 13V8M13 13V3.5",
  // Settings is configuration, not credentials — those belong to Developers.
  settings: "M8 5.8a2.2 2.2 0 1 0 0 4.4 2.2 2.2 0 0 0 0-4.4zM8 1.8v1.8M8 12.4v1.8M1.8 8h1.8M12.4 8h1.8M3.6 3.6l1.3 1.3M11.1 11.1l1.3 1.3M12.4 3.6l-1.3 1.3M4.9 11.1l-1.3 1.3",
  webhooks: "M8 2 5 8h2.5L6 14l5-7H8.5z",
  team: "M6 7a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM2 14c0-2.2 1.8-3.5 4-3.5S10 11.8 10 14M11 8.5A1.8 1.8 0 1 0 11 5M12 13.6c0-1.6.9-2.6 2-2.6",
} as const;

function Icon({ d }: { d: string }) {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor"
      strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

/* ── navigation: grouped, expandable, honest about what exists ─────────────── */

type Badge = "soon" | "blocked" | "demo" | "operator";
interface NavItem { to: string; label: string; badge?: Badge; /** action needed to see this entry; absent = everyone signed in */ action?: string; children?: NavItem[] }
interface NavGroup { id: string; label: string; icon: keyof typeof ICON; items: NavItem[]; defaultOpen?: boolean }
interface NavLeaf { to: string; label: string }

const GROUPS: NavGroup[] = [
  {
    id: "payments", label: "Payments", icon: "payments", defaultOpen: true,
    items: [
      { to: "/payments", label: "All transactions" },
      { to: "/payments?status=PENDING_VERIFICATION", label: "Pending payments" },
      { to: "/payments?status=FAILED", label: "Failed payments" },
      { to: "/checkout", label: "Take a payment", action: "payment:create" },
    ],
  },
  {
    id: "connectors", label: "Connectors", icon: "connectors", defaultOpen: true,
    items: [
      { to: "/connectors", label: "All connectors", action: "provider:manage" },
      { to: "/connectors/payment-processors", label: "Payment processors", action: "provider:manage" },
      { to: "/connectors/configuration", label: "Configuration", action: "provider:manage" },
      // Directly below processors, as asked: UPI is a first-class connection in this market.
      { to: "/connectors/upi-adapter", label: "UPI collections", action: "provider:manage" },
      { to: "/connectors/three-ds", label: "3DS authenticators", action: "provider:manage" },
      { to: "/connectors/fraud", label: "Fraud & risk", action: "provider:manage" },
      { to: "/connectors/method-auth", label: "Method authentication", action: "provider:manage" },
      { to: "/connectors/tax", label: "Tax processor", action: "provider:manage" },
    ],
  },
  {
    // Split out of Payments. Nine children under one heading was not a hierarchy, and the
    // reference keeps money movement and money checking apart.
    id: "operations", label: "Operations", icon: "operations", defaultOpen: true,
    items: [
      { to: "/refunds", label: "Refunds" },
      {
        to: "/verification",
        label: "Payment verification",
        action: "payment:verify",
        children: [
          { to: "/verification", label: "Verification queue" },
          { to: "/reconciliation", label: "Reconciliation" },
        ],
      },
      // Operations, as in the reference: disputes are an operational queue, not a payment filter.
      { to: "/disputes", label: "Disputes" },
      { to: "/operations/visibility", label: "Operational visibility" },
    ],
  },
  {
    id: "orchestration", label: "Orchestration", icon: "orchestration",
    items: [
      { to: "/checkout-studio", label: "Checkout Studio", action: "provider:manage" },
      { to: "/orchestration/routing-rules", label: "Routing rules", action: "routing:manage" },
      { to: "/orchestration/performance", label: "Provider performance", action: "payment:verify" },
      { to: "/orchestration/decisions", label: "Routing decisions", action: "payment:verify" },
    ],
  },

  {
    id: "analytics", label: "Analytics", icon: "analytics",
    items: [
      { to: "/analytics/payments", label: "Payment analytics" },
      { to: "/reports", label: "Reports & accounting" },
      { to: "/analytics/cost", label: "Cost analytics", action: "merchant:manage" },
      { to: "/analytics/provider-health", label: "Provider performance", action: "provider:manage" },
    ],
  },
  {
    id: "developers", label: "Developers", icon: "keys", defaultOpen: true,
    items: [
      { to: "/developers/guide", label: "How to integrate", action: "key:manage" },
      { to: "/keys", label: "API key", action: "key:manage" },
      { to: "/webhooks", label: "Webhook", action: "webhook:manage" },
    ],
  },
  {
    id: "team", label: "Team", icon: "team",
    items: [
      { to: "/team", label: "Team", action: "user:manage" },
      { to: "/team/roles", label: "Roles and permissions", action: "user:manage" },
    ],
  },
  {
    id: "settings", label: "Settings", icon: "settings",
    items: [
      { to: "/settings", label: "Overview" },
      { to: "/settings/merchants", label: "Merchants", action: "merchant:manage" },
      { to: "/settings/profiles", label: "Business profiles", action: "merchant:manage" },
      { to: "/settings/security", label: "Access & security" },
    ],
  },
];

const BADGE_LABEL: Record<Badge, string> = { soon: "Soon", blocked: "Blocked", demo: "Demo", operator: "Operator" };


/** Active means the path AND the query match, so /payments and /payments?status=FAILED are different places. */

/** Their home greets the merchant by time of day. Local clock, no invented name. */
function greeting(): string {
  const h = new Date().getHours();
  if (h < 12) return "Good morning";
  if (h < 17) return "Good afternoon";
  return "Good evening";
}

function isActive(to: string, pathname: string, search: string): boolean {
  const [rawPath, query] = to.split("?");
  const path = rawPath ?? "";
  if (path === pathname) {
    const current = new URLSearchParams(search);
    if (query) {
      // A quick filter stays active when an additional window parameter is present
      // (for example ?status=FAILED&days=30), but never for a different filter value.
      const wanted = new URLSearchParams(query);
      return [...wanted.entries()].every(([key, value]) => current.get(key) === value);
    }
    // "All transactions" is the unfiltered status view; a days window or search query does not
    // turn it off, while choosing Pending/Failed hands the highlight to that specific filter.
    if (path === "/payments") return !current.has("status");
    return true;
  }
  // Nested detail pages keep their parent destination highlighted in the sidebar.
  const detailUnder =
    (path === "/payments" && /^\/payments\/[^/]+$/.test(pathname)) ||
    (path === "/connectors/configuration" && pathname.startsWith("/connectors/configuration/providers/")) ||
    (path === "/connectors/upi-adapter" && pathname === "/connectors/upi-adapter/connect") ||
    (path.startsWith("/connectors/") && path !== "/connectors" && pathname.startsWith(`${path}/connect/`));
  if (detailUnder) return query ? search === `?${query}` : true;
  return false;
}

function Shell({ children, meta }: { children: React.ReactNode; meta: Meta | null }) {
  const location = useLocation();
  const { pathname, search, key: locationKey } = location;
  const navigationType = useNavigationType();
  const navigate = useNavigate();
  const { title, sub } = metaFor(pathname);
  // The Configuration directory renders its own single breadcrumb and page header (matching the
  // Connected Provider Directory design), so the global breadcrumb/role-notice strip is hidden there.
  const directoryPage = pathname === "/connectors/configuration" || pathname.startsWith("/connectors/configuration/providers/");
  const quietChrome = directoryPage || pathname === "/checkout-studio";
  useEffect(() => { document.title = `${title} — Nelabs`; }, [title]);

  // Browser back/forward restores the scroll the merchant left; a fresh navigation starts at the
  // top of its page. The shell itself scrolls with the document, so one key covers every route.
  useEffect(() => {
    const thisKey = locationKey;
    const moveTo = (y: number) => {
      if (typeof window === "undefined") return;
      const isJsdom = /jsdom/i.test(navigator.userAgent || "");
      const clamped = Math.max(0, y);
      if (!isJsdom && typeof window.scrollTo === "function") window.scrollTo(0, clamped);
      else { document.documentElement.scrollTop = clamped; document.body.scrollTop = clamped; }
    };
    if (navigationType === "POP") {
      const remembered = savedScroll.current[thisKey] ?? 0;
      if (typeof window !== "undefined" && typeof window.requestAnimationFrame === "function") {
        window.requestAnimationFrame(() => moveTo(remembered));
      } else moveTo(remembered);
    } else {
      moveTo(0);
    }
    return () => {
      if (typeof window !== "undefined") savedScroll.current[thisKey] = window.scrollY || document.documentElement.scrollTop || 0;
    };
  }, [locationKey, navigationType]);

  const [rail, setRail] = useState(false);
  // On a phone the sidebar is a drawer. Closed by default; Escape and the backdrop close it.
  const [navOpen, setNavOpen] = useState(false);
  const navRef = useRef<HTMLElement | null>(null);
  const savedScroll = useRef<Record<string, number>>({});
  // The sidebar is part of the layout, not a modal: toggling it must keep both the page scroll
  // and the navigation's own scroll where the user left them.
  const changeRail = (next: boolean) => {
    const pageScroll = typeof window !== "undefined" ? window.scrollY || document.documentElement.scrollTop || 0 : 0;
    const navScroll = navRef.current?.scrollTop ?? 0;
    setRail(next);
    const restore = () => {
      if (navRef.current) navRef.current.scrollTop = navScroll;
      if (typeof window === "undefined") return;
      const isJsdom = /jsdom/i.test(navigator.userAgent || "");
      if (!isJsdom && typeof window.scrollTo === "function") {
        window.scrollTo(0, pageScroll);
      } else {
        document.documentElement.scrollTop = pageScroll;
        document.body.scrollTop = pageScroll;
      }
      // Let width-aware widgets recalculate against the new content width.
      window.dispatchEvent(new Event("resize"));
    };
    if (typeof window !== "undefined" && typeof window.requestAnimationFrame === "function") {
      window.requestAnimationFrame(restore);
    } else {
      restore();
    }
  };
  useEffect(() => { setNavOpen(false); }, [pathname]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setNavOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const { me: signedIn } = useAuth();
  const allowed = (a?: string) => !a || Boolean(signedIn?.actions.includes(a));
  const visibleGroups = GROUPS
    .map((g) => ({ ...g, items: g.items.filter((i) => allowed(i.action)) }))
    .filter((g) => g.items.length > 0);
  const candidates: SearchPage[] = [
    { to: "/", label: "Overview dashboard", group: "Home" },
    ...visibleGroups.flatMap((g) => g.items.flatMap((i) => [
      { to: i.to, label: i.label, group: g.label },
      ...(i.children ?? []).map((c) => ({ to: c.to, label: c.label, group: g.label })),
    ])),
    { to: "/get-started", label: "Get started", group: "Home" },
    { to: "/notifications", label: "Notifications", group: "Operations" },
    ...(allowed("merchant:manage") ? [{ to: "/onboarding", label: "Onboarding setup", group: "Settings" }] : []),
    ...(allowed("payment:verify") ? [{ to: "/analytics/reconciliation", label: "Reconciliation analytics", group: "Analytics" }] : []),
  ];
  const searchPages = candidates.filter((p, i, all) =>
    all.findIndex((x) => x.to === p.to && x.label === p.label) === i);
  const [expanded, setExpanded] = useState<Record<string, boolean>>(() => {
    const open: Record<string, boolean> = {};
    for (const g of GROUPS) open[g.id] = Boolean(g.defaultOpen);
    return open;
  });

  // Opening the screen that lives in a collapsed group should not hide it.
  useEffect(() => {
    for (const g of GROUPS) {
      if (g.items.some((i) => isActive(i.to, pathname, search))) {
        setExpanded((e) => (e[g.id] ? e : { ...e, [g.id]: true }));
      }
    }
  }, [pathname, search]);

  // Keep the active destination visible inside the scrollable sidebar without moving the page.
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.requestAnimationFrame !== "function") return;
    const frame = window.requestAnimationFrame(() => {
      const nav = navRef.current;
      const active = nav?.querySelector('a[aria-current="page"]') as HTMLElement | null;
      if (!nav || !active) return;
      const navRect = nav.getBoundingClientRect();
      const itemRect = active.getBoundingClientRect();
      if (itemRect.height === 0 || navRect.height === 0) return;
      if (itemRect.top < navRect.top + 8) nav.scrollTop -= navRect.top + 10 - itemRect.top;
      else if (itemRect.bottom > navRect.bottom - 8) nav.scrollTop += itemRect.bottom - navRect.bottom + 10;
    });
    return () => window.cancelAnimationFrame(frame);
  }, [pathname, search, expanded]);

  const initials = (meta?.tenant ?? "NL")
    .split(/[^a-zA-Z0-9]+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("") || "NL";

  return (
    <div className={`shell${rail ? " is-collapsed" : ""}${navOpen ? " nav-open" : ""}`}>
      {/* The sidebar has 25 tab stops before the page; keyboard users get a way past it. */}
      <a className="skip-link" href="#main-content">Skip to content</a>
      {/* Their shell opens with a narrow icon rail: the workspace mark, then the account.
          Everything here is Nelabs - the rail is layout, not borrowed content. */}
      <div className="rail">
        {/* The mark doubles as the way back: once the sidebar is collapsed it is the only
            brand element on screen, so clicking it must reopen the navigation. */}
        <button
          type="button"
          className="rail-mark"
          aria-label={rail ? "Expand navigation" : "Nelabs home"}
          aria-expanded={rail ? false : true}
          title={rail ? "Expand navigation" : "Nelabs"}
          onClick={() => { if (rail) changeRail(false); else navigate("/"); }}
        >N</button>
        <span className="rail-avatar" aria-hidden="true">{initials}</span>
      </div>

      <button
        type="button"
        className="nav-scrim"
        aria-label="Close navigation"
        tabIndex={navOpen ? 0 : -1}
        onClick={() => setNavOpen(false)}
      />

      <aside className="sidebar" id="nav-drawer">
        <div className="side-head">
          <div className="side-logo">
            <span className="mark" aria-hidden="true">N</span>
            <span className="word">Nelabs</span>
          </div>
          <button
            type="button"
            className="side-collapse"
            aria-label={rail ? "Expand navigation" : "Collapse navigation"}
            aria-expanded={!rail}
            onClick={() => changeRail(!rail)}
          >
            <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.7"
              strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              {rail ? <path d="M6 3l5 5-5 5" /> : <path d="M10 3 5 8l5 5" />}
            </svg>
          </button>
        </div>

        <div className="side-account">
          <div className="caption">Workspace</div>
          <Suspense fallback={<div className="account-btn"><span className="who"><span className="n">{meta?.tenant ?? "…"}</span></span></div>}>
            <WorkspaceSwitcher tenant={meta?.tenant ?? undefined} />
          </Suspense>
        </div>

        <nav className="nav" aria-label="Main" ref={navRef}>
          <NavLink to="/" end className="nav-leaf">
            <Icon d={ICON.home} />
            <span>Home</span>
          </NavLink>

          <div className="nav-section">My modules</div>

          {visibleGroups.map((group) => {
            const isOpen = expanded[group.id] ?? false;
            const hasActive = group.items.some((i) => isActive(i.to, pathname, search));
            return (
              <div key={group.id} className="nav-group">
                <button
                  type="button"
                  className="nav-group-head"
                  aria-expanded={isOpen}
                  aria-controls={`group-${group.id}`}
                  onClick={() => setExpanded((e) => ({ ...e, [group.id]: !isOpen }))}
                  data-active={hasActive ? "true" : undefined}
                >
                  <Icon d={ICON[group.icon]} />
                  <span>{group.label}</span>
                  <svg className={`chev ${isOpen ? "chev-open" : ""}`} width="14" height="14" viewBox="0 0 16 16"
                    fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"
                    aria-hidden="true"><path d="M4 6.5 8 10.5l4-4" /></svg>
                </button>

                {isOpen && (
                  <div id={`group-${group.id}`} className="nav-items">
                    {group.items.map((item) => {
                      const active = isActive(item.to, pathname, search);
                      return (
                        <div key={item.to}>
                          <Link
                            to={item.to}
                            className="nav-item"
                            aria-current={active ? "page" : undefined}
                            title={item.badge ? `${item.label} — not available yet` : item.label}
                          >
                            <span>{item.label}</span>
                            {item.badge && (
                              <span className={`nav-badge nav-badge-${item.badge}`}>{BADGE_LABEL[item.badge]}</span>
                            )}
                          </Link>
                          {item.children && (
                            <div className="nav-sub">
                              {item.children.map((child) => {
                                const childActive = isActive(child.to, pathname, search);
                                return (
                                  <Link
                                    key={child.to}
                                    to={child.to}
                                    className="nav-item nav-item-sub"
                                    aria-current={childActive ? "page" : undefined}
                                  >
                                    <span>{child.label}</span>
                                  </Link>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </nav>

        <AccountIdentity meta={meta} />
      </aside>

      <div className="main">
        <header className="topbar">
          <button
            type="button"
            className={`nav-toggle nav-toggle-mobile${rail ? " is-brand-expand" : ""}`}
            aria-label={rail ? "Expand navigation" : navOpen ? "Close navigation" : "Open navigation"}
            aria-expanded={rail ? false : navOpen}
            title={rail ? "Expand sidebar" : navOpen ? "Close navigation" : "Open navigation"}
            onClick={() => {
              // Collapsed: the Nelabs logo expands the sidebar again. On narrow widths the
              // same button opens the navigation drawer.
              if (rail) {
                changeRail(false);
                if (typeof window !== "undefined" && window.innerWidth <= 1024) setNavOpen(true);
              } else setNavOpen((o) => !o);
            }}
          >
            {rail ? (
              <span className="collapsed-brand-mark" aria-hidden="true">N</span>
            ) : (
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6"
                strokeLinecap="round" aria-hidden="true"><path d="M3 4.5h10M3 8h10M3 11.5h10" /></svg>
            )}
          </button>
          {/* The header holds navigation and search only. The environment is stated in the sidebar
              account card ("Test environment") and in each page's sandbox banner. */}
          <GlobalSearch pages={searchPages} />

        </header>

        <main className="content" id="main-content" tabIndex={-1}>
          {!quietChrome && <Breadcrumbs groups={GROUPS} />}
          

          {children}
        </main>
      </div>
    </div>
  );
}

/** A route chunk arriving is still a load, so it gets a loading shape. */
function RouteFallback() {
  return (
    <div className="card" role="status" aria-busy="true">
      <p className="hint">Loading…</p>
      {[0, 1, 2].map((i) => (
        <div key={i} style={{ display: "flex", gap: 12, padding: "10px 0" }}>
          <div className="skeleton" style={{ width: "25%" }} />
          <div className="skeleton" style={{ width: "15%" }} />
          <div className="skeleton" style={{ width: "20%", marginLeft: "auto" }} />
        </div>
      ))}
    </div>
  );
}

function SignedIn() {
  const meta = useApi<Meta>("/api/meta");

  return (
      <Shell meta={meta.data}>
        <Suspense fallback={<RouteFallback />}>
          <ScreenBoundary name={location.pathname || "This screen"}>
          <Routes>
            <Route path="/" element={<Overview meta={meta.data} />} />
            <Route path="/get-started" element={<GetStarted />} />
            <Route path="/checkout" element={<Guard action="payment:create"><Checkout meta={meta.data} /></Guard>} />
            <Route path="/onboarding" element={<Guard action="merchant:manage"><Onboarding meta={meta.data} /></Guard>} />
            <Route path="/reconciliation" element={<Guard action="payment:verify"><Reconciliation meta={meta.data} /></Guard>} />
            <Route path="/payments" element={<Payments meta={meta.data} />} />
            <Route path="/payments/:id" element={<PaymentDetail meta={meta.data} />} />
            <Route path="/refunds" element={<Refunds meta={meta.data} />} />
            <Route path="/verification" element={<Guard action="payment:verify"><Verification meta={meta.data} /></Guard>} />
            <Route path="/providers" element={<Guard action="provider:manage"><Providers meta={meta.data} /></Guard>} />
            <Route path="/connectors" element={<Guard action="provider:manage"><Connectors meta={meta.data} /></Guard>} />
            <Route path="/connectors/:category/connect/:provider" element={<Guard action="provider:manage"><ConnectProvider /></Guard>} />
            <Route path="/connectors/payment-processors" element={<Guard action="provider:manage"><ConnectorCategory meta={meta.data} /></Guard>} />
            <Route path="/disputes" element={<Disputes meta={meta.data} />} />
            <Route path="/notifications" element={<Notifications meta={meta.data} />} />
            {/* Payment links merged into Take a payment; keep old bookmarks working. */}
            <Route path="/payment-links" element={<Navigate to="/checkout" replace />} />
            <Route path="/analytics/cost" element={<Guard action="merchant:manage"><Cost meta={meta.data} /></Guard>} />
            <Route path="/analytics/provider-health" element={<Guard action="provider:manage"><ProviderHealth /></Guard>} />
            <Route path="/team" element={<Guard action="user:manage"><Team meta={meta.data} /></Guard>} />
            <Route path="/team/roles" element={<Guard action="user:manage"><Roles /></Guard>} />
            <Route path="/orchestration/decisions" element={<Guard action="payment:verify"><RoutingDecisions meta={meta.data} /></Guard>} />
            <Route path="/orchestration/routing-rules" element={<Guard action="routing:manage"><RoutingRules meta={meta.data} /></Guard>} />
            <Route path="/connectors/upi-adapter" element={<Guard action="provider:manage"><UpiAdapter meta={meta.data} /></Guard>} />
            <Route path="/connectors/upi-adapter/connect" element={<Guard action="provider:manage"><UpiAdapterConnect meta={meta.data} /></Guard>} />
            <Route path="/connectors/three-ds" element={<Guard action="provider:manage"><ConnectorCategory meta={meta.data} /></Guard>} />
            <Route path="/connectors/fraud" element={<Guard action="provider:manage"><ConnectorCategory meta={meta.data} /></Guard>} />
            <Route path="/connectors/method-auth" element={<Guard action="provider:manage"><ConnectorCategory meta={meta.data} /></Guard>} />
                        <Route path="/connectors/tax" element={<Guard action="provider:manage"><ConnectorCategory meta={meta.data} /></Guard>} />
            <Route path="/keys" element={<Guard action="key:manage"><Keys meta={meta.data} /></Guard>} />
            <Route path="/webhooks" element={<Guard action="webhook:manage"><Webhooks meta={meta.data} /></Guard>} />
            <Route path="/orchestration/performance" element={<Guard action="payment:verify"><Providers meta={meta.data} /></Guard>} />
            {/* The placeholder that used to live here is now the real page under Analytics.
                A bookmark from before the move should land on it, not on a 404. */}
            <Route path="/orchestration/health" element={<Navigate to="/analytics/provider-health" replace />} />

            {/* Everything below is navigable and honest about why it is empty.
                A menu entry that opens an empty table would claim "nothing here";
                these screens say what is missing and what would unblock it. */}
            <Route path="/connectors/configuration" element={<Guard action="provider:manage"><Configuration /></Guard>} />
            <Route path="/connectors/configuration/providers/:providerKey" element={<Guard action="provider:manage"><ProviderDetail /></Guard>} />
            <Route path="/checkout-studio" element={<Guard action="provider:manage"><CheckoutStudio /></Guard>} />
            <Route path="/analytics/payments" element={<AnalyticsScreen meta={meta.data} />} />
            <Route path="/reports" element={<Reports meta={meta.data} />} />
            <Route path="/operations/visibility" element={<OpsVisibility meta={meta.data} />} />
                        <Route path="/analytics/reconciliation" element={<Guard action="payment:verify"><Reconciliation meta={meta.data} /></Guard>} />
            <Route path="/developers/guide" element={<Guard action="key:manage"><DeveloperGuide /></Guard>} />
            <Route path="/developers/docs" element={<Navigate to="/developers/guide" replace />} />
            {/* Every old settings address lands on the one merchant page: there is one record, one page. */}
            <Route path="/settings/workspace" element={<Navigate to="/settings/merchants" replace />} />
            <Route path="/settings/merchant" element={<Navigate to="/settings/merchants" replace />} />
            <Route path="/settings/return-domains" element={<Navigate to="/settings/merchants#return-domains" replace />} />
            <Route path="/settings" element={<SettingsOverview meta={meta.data} />} />
            <Route path="/settings/security" element={<SecuritySettings meta={meta.data} />} />
            <Route path="/forgot-password" element={<Navigate to="/settings/security" replace />} />
            <Route path="/settings/merchants" element={<Guard action="merchant:manage"><Merchants meta={meta.data} /></Guard>} />
            <Route path="/settings/profiles" element={<Guard action="merchant:manage"><BusinessProfiles meta={meta.data} /></Guard>} />
            <Route path="/connectors/:category" element={<Guard action="provider:manage"><ConnectorCategory meta={meta.data} /></Guard>} />
            <Route path="*" element={<Planned title="Not found" stage="—" status="soon" note="There is no screen at this address." />} />
          </Routes>
          </ScreenBoundary>
        </Suspense>
      </Shell>
  );
}

/** Nothing renders until we know who is asking. A blank page while loading would read as an empty console. */
function AuthGate() {
  const { me, loading } = useAuth();
  const loc = useLocation();
  if (loading) {
    return <div className="auth-boot" role="status">Checking your session…</div>;
  }
  if (!me) {
    // Public registration pages: the only screens reachable without a session besides the login page.
    const pub = loc.pathname === "/signup" ? <Signup />
      : loc.pathname === "/verify" ? <VerifyEmail />
      : loc.pathname === "/onboarding" ? <BusinessOnboarding />
      : loc.pathname === "/forgot-password" ? <ForgotPassword /> : null;
    if (pub) return <Suspense fallback={<div className="auth-boot" role="status">Loading…</div>}>{pub}</Suspense>;
    return <Login />;
  }
  // A password set by someone else only buys this screen; the BFF refuses the rest of the console.
  if (me.mustChangePassword) {
    return (
      <Suspense fallback={<div className="auth-boot" role="status">Loading…</div>}>
        <PasswordChange />
      </Suspense>
    );
  }
  // Keyed on the person and workspace: switching re-mounts, so no screen keeps the previous tenant's data.
  return <SignedIn key={`${me.email}:${me.tenant}`} />;
}

/** A page a role cannot open says so, instead of rendering controls the server would refuse. */
function NoAccess({ action }: { action: string }) {
  const { me } = useAuth();
  const why = me?.role === "viewer"
    ? "Viewer is read-only by design: payments, refunds, disputes and reports can be read, but no setup or configuration page opens."
    : me?.role === "operator"
      ? "An operator runs payments; this page is configuration, which belongs to an owner or admin."
      : "Ask an owner or admin if this page is part of your job.";
  return (
    <section className="panel" data-testid="no-access">
      <div className="panel-head"><h2>Not available for your role</h2><span className="caption">needs {action}</span></div>
      <p style={{ padding: "0 16px 6px", maxWidth: 640 }}>{why}</p>
      <p className="hint" style={{ padding: "0 16px 16px" }}>
        You are signed in as <strong>{me?.role ?? "a role"}</strong>. <Link to="/payments">Go to payments</Link>
      </p>
    </section>
  );
}

function Guard({ action, children }: { action: string; children: React.ReactNode }) {
  const { me } = useAuth();
  // No session means a screen rendered on its own (tests); the server still enforces its own rules.
  if (!me || me.actions.includes(action)) return <>{children}</>;
  return <NoAccess action={action} />;
}

/** Signed-in account, anchored to the bottom-left of the sidebar. */
function AccountIdentity({ meta }: { meta: Meta | null }) {
  const { me, logout } = useAuth();
  if (!me) return null;
  const name = (me.name ?? "").trim();
  const source = name || me.email;
  const words = source.split(/[^a-zA-Z0-9]+/).filter(Boolean);
  const initials = (words.length > 1 ? words.slice(0, 2).map((w) => w[0]).join("") : source.slice(0, 2)).toUpperCase() || "NL";
  const envLabel = meta?.acceptingPayments === true ? "Live credentials" : "Test environment";
  return (
    <div className="side-user account-footer" data-testid="account-footer">
      <span className="avatar side-avatar" aria-hidden="true">{initials}</span>
      <span className="id side-account-id">
        <span className="a side-email" title={me.email}>{me.email}</span>
        <span className="b side-account-meta">
          <span className="tag role-tag">{me.role}</span>
          <span className="side-env">{envLabel}</span>
        </span>
      </span>
      <button
        type="button"
        className="side-signout"
        aria-label="Sign out"
        title="Sign out"
        onClick={() => { void logout().then(() => window.location.replace("/")); }}
      >
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5"
          strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M6 2.5H3.5A1.5 1.5 0 0 0 2 4v8a1.5 1.5 0 0 0 1.5 1.5H6" />
          <path d="M10.5 11 14 8l-3.5-3M14 8H6" />
        </svg>
      </button>
    </div>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <AuthGate />
      </AuthProvider>
    </BrowserRouter>
  );
}

