import { Link, useLocation } from "react-router-dom";

/**
 * Where the merchant is, and how to get back.
 *
 * Derived from the same navigation tree the sidebar renders, so a new page cannot appear in one place
 * and be missing from the other. The last crumb is the current page and is not a link; everything
 * before it is.
 */

export interface Crumb { label: string; to?: string }

export function crumbsFor(pathname: string, groups: Array<{ id: string; label: string; items: Array<{ to: string; label: string }> }>): Crumb[] {
  const here = pathname === "/" ? "/" : pathname.replace(/\/+$/, "");
  const all = groups.flatMap((g) => g.items.map((i) => ({ ...i, group: g })));

  // Exact first: /connectors/upi-adapter is its own page, not a detail of /connectors.
  const exact = all.find((i) => i.to.split("?")[0]!.replace(/\/+$/, "") === here);
  if (exact) {
    // Pages whose own name is the group name (Team, Settings overview patterns) should not
    // repeat themselves as "Team / Team".
    if (exact.label === exact.group.label) {
      return [{ label: "Home", to: "/" }, { label: exact.label }];
    }
    return [
      { label: "Home", to: "/" },
      { label: exact.group.label, to: exact.group.items[0]!.to.split("?")[0] },
      { label: exact.label },
    ];
  }

  // Then the deepest list page that contains this path, so /payments/pay_1 reads under All transactions.
  const parents = all
    .filter((i) => { const t = i.to.split("?")[0]!.replace(/\/+$/, ""); return t !== "/" && here.startsWith(t + "/"); })
    .sort((a, b) => b.to.length - a.to.length);
  if (parents[0]) {
    const target = parents[0].to.split("?")[0]!.replace(/\/+$/, "");
    // Several siblings can share one target ("All transactions" and "Pending payments" both live at
    // /payments); the unfiltered list page is the parent, not whichever happens to sort first.
    const siblings = all.filter((i) => i.to.split("?")[0]!.replace(/\/+$/, "") === target);
    const parent = siblings.find((i) => !i.to.includes("?")) ?? parents[0];
    const leaf = here.endsWith("/connect") ? "Connect a provider"
      : target.startsWith("/payments") ? "Payment detail"
      : parents[0].label;
    return [
      { label: "Home", to: "/" },
      { label: parent.group.label, to: parent.group.items[0]!.to.split("?")[0] },
      { label: parent.label, to: target },
      ...(leaf === parent.label ? [] : [{ label: leaf }]),
    ];
  }
  return [{ label: "Home", to: "/" }];
}

export function Breadcrumbs({ groups }: { groups: Array<{ id: string; label: string; items: Array<{ to: string; label: string }> }> }) {
  const { pathname } = useLocation();
  const crumbs = crumbsFor(pathname, groups);
  if (crumbs.length <= 1) return null;
  return (
    <nav className="crumbs" aria-label="Breadcrumb">
      <ol>
        {crumbs.map((c, i) => {
          const last = i === crumbs.length - 1;
          return (
            <li key={`${c.label}-${i}`}>
              {c.to && !last ? <Link to={c.to}>{c.label}</Link> : <span aria-current={last ? "page" : undefined}>{c.label}</span>}
              {!last && <span className="sep" aria-hidden="true">/</span>}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
