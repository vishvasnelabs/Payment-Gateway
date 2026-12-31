import { useApi } from "../api.js";
import { LoadingState, ErrorState } from "../components.js";

/**
 * Roles and permissions.
 *
 * Read-only on purpose: the four roles are the platform's enforcement model, and letting a
 * merchant redefine them from a browser would make the API's matrix a suggestion. The page
 * renders the matrix the server actually enforces, so the two cannot drift.
 */

interface Payload { source: "live" | "demo"; roles: Array<{ role: string; actions: string[] }> }

const ACTION_COPY: Record<string, string> = {
  "payment:create": "Take a payment",
  "payment:read": "View payments",
  "payment:verify": "Verify a payment against its provider",
  "payment:override": "Mark paid / override payment status",
  "refund:create": "Create a refund",
  "webhook:manage": "Manage webhook endpoints",
  "key:manage": "Manage API keys",
  "user:manage": "Manage members",
  "permission:manage": "Grant or revoke provider permissions",
  "provider:manage": "Connect or disconnect providers",
  "routing:manage": "Change the routing order",
  "audit:read": "Read the audit trail",
};

export function Roles() {
  const res = useApi<Payload>("/api/team/roles");
  if (res.state === "loading") return <div className="card"><LoadingState rows={5} label="Reading the role matrix…" /></div>;
  if (res.state === "error") return <div className="card"><ErrorState title="We could not read the role matrix" message={res.error ?? "unknown error"} onRetry={res.reload} /></div>;

  const roles = res.data?.roles ?? [];
  const actions = [...new Set(roles.flatMap((r) => r.actions))].sort();

  return (
    <div>
      <div className="page-head" style={{ marginBottom: 16 }}>
        <div>
          <h1>Roles and permissions</h1>
          <p className="sub">Four roles, enforced on every request. This table is the enforcement, not a description of it.</p>
        </div>
      </div>

      <div className="roles-summary" aria-label="Roles at a glance">
        {roles.map((r) => (
          <div className="roles-summary-card" key={r.role}>
            <span className="roles-summary-role">{r.role}</span>
            <strong>{r.actions.length}</strong>
            <span className="roles-summary-note">{r.actions.length === 1 ? "permission" : "permissions"}</span>
          </div>
        ))}
      </div>

      <div className="panel roles-panel">
        <div className="panel-head">
          <div>
            <h2>Permission matrix</h2>
            <p>Every API action and the roles allowed to perform it.</p>
          </div>
          <span className="caption">read-only · enforced by the platform</span>
        </div>
        <div className="table-wrap">
          <table className="ref roles-matrix">
            <thead>
              <tr>
                <th>Action</th>
                {roles.map((r) => <th key={r.role} className="num">{r.role}</th>)}
              </tr>
            </thead>
            <tbody>
              {actions.map((a) => (
                <tr key={a}>
                  <td>
                    {ACTION_COPY[a] ?? a}
                    <span className="mono" style={{ display: "block", fontSize: 11.5, color: "#667085" }}>{a}</span>
                  </td>
                  {roles.map((r) => (
                    <td key={`${a}-${r.role}`} className="num">
                      {r.actions.includes(a)
                        ? <span className="tag ok" aria-label="allowed">✓</span>
                        : <span className="hint" aria-label="not allowed">—</span>}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <p className="hint" style={{ marginTop: 12 }}>
        Roles cannot be edited here. Changing what a role may do is a product decision that has to land in the
        platform's matrix, in the tests that pin it, and in this page at the same time.
      </p>
    </div>
  );
}
