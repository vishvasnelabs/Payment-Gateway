import { useState } from "react";
import { Link } from "react-router-dom";
import { postJson, useApi, type Meta } from "../api.js";
import { countOf, timestamp } from "../components.js";
import { useAuth } from "../auth.js";

/**
 * Settings — the landing page.
 *
 * A settings hub is read like an operations snapshot: environment and payment readiness first, then
 * the workspace record, who can reach it, the people and roles behind that access, and the developer
 * integrations that use the same workspace. Every figure is read from the endpoint that owns it;
 * loading and failed reads stay visibly distinct from real zeroes. Detail and editing remain on the
 * page that owns each object.
 */

interface MerchantPayload { merchant?: { id: string; name: string; status?: string; createdAt?: string } }
interface TeamMember { id: string; email: string; name?: string; role: string; status: string }
interface KeyRow { id: string; label?: string; role?: string; lastUsedAt?: string }
interface SessionRow { id: string; current: boolean }
interface Event { at: string; action: string; actor: string; target: string | null }
interface WebhooksPayload {
  endpoints?: Array<{ id: string; url?: string; active?: boolean }>;
  deliveries?: Array<{ status?: string }>;
}
interface RedirectDomainsPayload { source?: "live" | "demo"; data?: string[] }

const SAY: Record<string, string> = {
  "session.started": "Signed in",
  "session.switched": "Switched workspace",
  "session.revoked": "Ended a session",
  "key.created": "Issued an API key",
  "key.rotated": "Rotated an API key",
  "key.revoked": "Revoked an API key",
  "user.invited": "Invited a person",
  "user.role_changed": "Changed a role",
  "user.removed": "Removed a person",
  "merchant.updated": "Renamed the merchant",
  "merchant.created": "Created a merchant",
  "merchant.status_changed": "Changed a merchant's status",
  "provider.connected": "Connected a provider",
  "payment.manual_review": "Recorded a manual review",
};

interface WireMockStatus {
  source: "live" | "demo";
  label: string;
  provider: string;
  simulated: boolean;
  environment: string;
  url: string;
  reachable: boolean;
  status: "running" | "stopped";
  command: string;
  note: string;
  livePaymentsAffected: boolean;
}

/** Owner-only developer/testing diagnostics. Never rendered for other roles. */
function WireMockOwnerTestingCard() {
  const { me } = useAuth();
  const isOwner = me?.role === "owner";
  const info = useApi<WireMockStatus>("/api/owner/testing/wiremock", { enabled: isOwner });
  const [busy, setBusy] = useState<"start" | "stop" | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  if (!isOwner) return null;
  const d = info.data;
  const control = async (action: "start" | "stop") => {
    setBusy(action);
    setActionError(null);
    try {
      await postJson<WireMockStatus & { ok: boolean }>(`/api/owner/testing/wiremock/${action}`, {}, "POST");
      info.reload();
    } catch (e) {
      setActionError(e instanceof Error ? e.message : `WireMock ${action} failed`);
      info.reload();
    } finally {
      setBusy(null);
    }
  };
  return (
    <section className="panel" aria-label="Owner testing" style={{ marginTop: 16 }}>
      <div className="panel-head">
        <div>
          <h2>Developer / Testing</h2>
          <p>Owner-only diagnostics for the local WireMock test provider. This is not part of live provider configuration.</p>
        </div>
        <span className="tag">TEST ONLY</span>
      </div>
      {info.state === "loading" && <p className="empty-note" style={{ margin: "0 16px 16px" }}>Checking WireMock test provider…</p>}
      {info.state === "error" && (
        <p className="empty-note" role="alert" style={{ margin: "0 16px 16px" }}>
          WireMock diagnostics are unavailable{authHint(info.error)}.
        </p>
      )}
      {actionError && (
        <p className="empty-note" role="alert" style={{ margin: "0 16px 16px" }}>
          {actionError}
        </p>
      )}
      {d && (
        <div className="settings-item">
          <div>
            <div className="si-title">WireMock</div>
            <div className="si-note">
              Simulated provider for automated routing tests — no real money, not selectable in live checkout,
              and never counted as a verified payment outcome.
            </div>
            <dl className="defs" style={{ marginTop: 10 }}>
              <div><dt>Status</dt><dd>{d.status === "running" ? "Running" : "Stopped"}</dd></div>
              <div><dt>Test URL</dt><dd className="mono">{d.url}</dd></div>
              <div><dt>Scope</dt><dd>Automated tests only · {d.livePaymentsAffected ? "live payments affected" : "live payments unaffected"}</dd></div>
              <div><dt>Start command</dt><dd className="mono">{d.command}</dd></div>
            </dl>
            <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
              {d.status === "running" ? (
                <button type="button" className="btn btn-secondary" disabled={busy !== null}
                  onClick={() => void control("stop")}>
                  {busy === "stop" ? "Stopping…" : "Stop WireMock"}
                </button>
              ) : (
                <button type="button" className="btn btn-primary" disabled={busy !== null}
                  onClick={() => void control("start")}>
                  {busy === "start" ? "Starting…" : "Start WireMock"}
                </button>
              )}
              <button type="button" className="btn btn-secondary" disabled={busy !== null} onClick={info.reload}>
                Refresh
              </button>
            </div>
            <p className="hint" style={{ marginTop: 8 }}>{d.note}</p>
          </div>
        </div>
      )}
    </section>
  );
}

function authHint(error: string | null): string {
  return error ? ` (${error})` : "";
}

const ROLE_ORDER = ["owner", "admin", "operator", "viewer"] as const;

function roleBreakdown(users: TeamMember[]): string {
  const parts: string[] = [];
  for (const role of ROLE_ORDER) {
    const n = users.filter((u) => u.role === role).length;
    if (n > 0) parts.push(`${n} ${role}`);
  }
  return parts.length > 0 ? parts.join(" · ") : "no roles assigned";
}

function memberName(m: TeamMember): string {
  return m.name?.trim() || m.email;
}

function initialOf(m: TeamMember): string {
  return (memberName(m).trim()[0] ?? "?").toUpperCase();
}

export function SettingsOverview({ meta }: { meta: Meta | null }) {
  const merchant = useApi<MerchantPayload>("/api/settings/merchant");
  const team = useApi<{ members?: TeamMember[]; users?: TeamMember[]; data?: TeamMember[] }>("/api/team");
  const keys = useApi<{ data?: KeyRow[]; keys?: KeyRow[] }>("/api/keys");
  const sessions = useApi<{ data?: SessionRow[] }>("/api/security/sessions");
  const events = useApi<{ data?: Event[] }>("/api/security/events");
  const webhooks = useApi<WebhooksPayload>("/api/webhooks");
  const returnDomains = useApi<RedirectDomainsPayload>("/api/settings/redirect-domains");

  const m = merchant.data?.merchant;
  const users = team.data?.members ?? team.data?.users ?? team.data?.data ?? [];
  const activeUsers = users.filter((u) => u.status === "active");
  const invitedUsers = users.filter((u) => u.status === "invited");
  const keyRows = keys.data?.data ?? keys.data?.keys ?? [];
  const keyCount = keyRows.length;
  const sessionRows = sessions.data?.data ?? [];
  const sessionsCount = sessionRows.length;
  const hasCurrentSession = sessionRows.some((s) => s.current);
  const recent = (events.data?.data ?? []).slice(0, 4);
  const endpoints = webhooks.data?.endpoints ?? [];
  const deliveries = webhooks.data?.deliveries ?? [];
  const failedDeliveries = deliveries.filter((d) => d.status === "failed").length;
  const hosts = returnDomains.data?.data ?? [];

  const reading = (state: string) => state === "loading";
  const failed = (state: string) => state === "error";
  const settled = (state: string) => state === "full" || state === "empty";

  const isLive = meta?.source === "live";
  const teamNote = reading(team.state)
    ? "Reading the team…"
    : failed(team.state)
      ? "The team could not be read."
      : users.length === 0
        ? "No one can sign in yet."
        : activeUsers.length === 0
          ? `${countOf(invitedUsers.length)} invited — no active people yet`
          : `${roleBreakdown(activeUsers)}${invitedUsers.length > 0 ? ` · ${invitedUsers.length} invited` : ""}`;
  const keysSummary = reading(keys.state)
    ? "…"
    : failed(keys.state)
      ? "—"
      : countOf(keyCount);
  const keysNote = reading(keys.state)
    ? "Reading API keys…"
    : failed(keys.state)
      ? "API keys could not be read."
      : keyCount === 0
        ? "No machine credentials issued."
        : `machine credential${keyCount === 1 ? "" : "s"} for this merchant`;

  return (
    <div className="settings-hub">
      <div className="page-head" style={{ marginBottom: 16 }}>
        <div>
          <h1>Settings</h1>
          <p className="sub">Workspace profile, access, team and integrations — what is set up, who can use it, and what changed recently.</p>
        </div>
      </div>

      {/* 0 · operational snapshot — every value is read from the service that owns it */}
      <section className="settings-summary" aria-label="Workspace overview">
        <Link className="settings-summary-item" to="/settings/merchants">
          <span className="settings-summary-label">Environment</span>
          <strong className="settings-summary-value">{isLive ? "Live" : "Sandbox"}</strong>
          <span className="settings-summary-note">{isLive ? "Real money · production records" : "Simulated data · no real payments"}</span>
        </Link>
        <Link
          className={`settings-summary-item${isLive ? (meta?.acceptingPayments === true ? " is-good" : " is-warn") : ""}`}
          to="/connectors/configuration"
        >
          <span className="settings-summary-label">Payments</span>
          <strong className="settings-summary-value">
            {isLive ? (meta?.acceptingPayments === true ? "Accepted" : "Not accepting") : "Simulated"}
          </strong>
          <span className="settings-summary-note">
            {isLive
              ? (meta?.acceptingPayments === true ? "A provider permission is in force" : "No provider permission in force")
              : "Demo data only — no real money moves"}
          </span>
        </Link>
        <Link className="settings-summary-item" to="/team">
          <span className="settings-summary-label">People with access</span>
          <strong className="settings-summary-value">{failed(team.state) ? "—" : reading(team.state) ? "…" : countOf(activeUsers.length)}</strong>
          <span className="settings-summary-note">{teamNote}</span>
        </Link>
        <Link className="settings-summary-item" to="/keys">
          <span className="settings-summary-label">API keys</span>
          <strong className="settings-summary-value">{keysSummary}</strong>
          <span className="settings-summary-note">{keysNote}</span>
        </Link>
      </section>

      <div className="settings-grid">
        {/* 1 · the workspace itself */}
        <section className="panel" aria-label="This workspace">
          <div className="panel-head">
            <h2>This workspace</h2>
            <span className={`tag ${m?.status === "active" ? "ok" : "quiet"}`}>
              {reading(merchant.state) ? "reading…" : failed(merchant.state) ? "unavailable" : m?.status ?? "unknown"}
            </span>
          </div>
          {failed(merchant.state) ? (
            <p className="empty-note" role="alert" style={{ margin: "0 16px 16px" }}>
              The workspace record could not be read. Nothing here is guessed.
            </p>
          ) : (
            <dl className="defs" style={{ padding: "4px 16px 8px" }}>
              <div><dt>Merchant</dt><dd>{reading(merchant.state) ? "…" : m?.name ?? "—"}</dd></div>
              <div><dt>ID</dt><dd className="mono">{reading(merchant.state) ? "…" : m?.id ?? "—"}</dd></div>
              <div><dt>Mode</dt><dd>{isLive ? "Live — real money" : "Sandbox — simulated"}</dd></div>
              <div><dt>Payments</dt><dd>{isLive ? (meta?.acceptingPayments === true ? "accepted" : "not accepted — no provider permission in force") : "simulated demo — no real money moves"}</dd></div>
              <div><dt>Created</dt><dd>{m?.createdAt ? timestamp(m.createdAt) : "—"}</dd></div>
            </dl>
          )}
          <div className="settings-panel-foot">
            <p className="hint" style={{ margin: 0 }}>
              Name, suspend and archive live on <Link to="/settings/merchants">Merchants</Link>, together with every
              other account on this platform.
            </p>
            <Link className="link-btn" to="/settings/merchants">Edit merchant profile</Link>
          </div>
        </section>

        {/* 2 · sessions and machine credentials */}
        <section className="panel" aria-label="Access">
          <div className="panel-head">
            <h2>Access</h2>
            <Link className="link-btn" to="/settings/security">Manage security</Link>
          </div>
          <div className="settings-item">
            <div>
              <div className="si-title">Sessions signed in</div>
              <div className="si-note">
                {reading(sessions.state) ? "Reading…"
                  : failed(sessions.state) ? "Sessions could not be read."
                  : sessionsCount === 0 ? "No browser is signed in."
                  : `${sessionsCount} session${sessionsCount === 1 ? "" : "s"}${hasCurrentSession ? " — this browser is one of them." : "."}`}
              </div>
            </div>
            <Link className="link-btn" to="/settings/security">Sessions</Link>
          </div>
          <div className="settings-item">
            <div>
              <div className="si-title">API keys</div>
              <div className="si-note">
                {reading(keys.state) ? "Reading…"
                  : failed(keys.state) ? "API keys could not be read."
                  : keyCount === 0 ? "No API keys issued yet."
                  : `${countOf(keyCount)} machine credential${keyCount === 1 ? "" : "s"} for this merchant.`}
              </div>
            </div>
            <Link className="link-btn" to="/keys">API keys</Link>
          </div>
          <div className="settings-item">
            <div>
              <div className="si-title">Sign-in &amp; password</div>
              <div className="si-note">Change your password or connect Firebase sign-in on Access &amp; security.</div>
            </div>
            <Link className="link-btn" to="/settings/security">Security</Link>
          </div>
        </section>

        {/* 3 · people and roles */}
        <section className="panel" aria-label="Team & roles">
          <div className="panel-head">
            <div>
              <h2>Team &amp; roles</h2>
              <p>People who can sign in to this workspace and what their role is.</p>
            </div>
            <span className="si-links">
              <Link className="link-btn" to="/team">Team</Link>
              <Link className="link-btn" to="/team/roles">Roles</Link>
            </span>
          </div>
          <div className="settings-item">
            <div>
              <div className="si-title">People who can sign in</div>
              <div className="si-note">
                {reading(team.state) ? "Reading…"
                  : failed(team.state) ? "The team could not be read."
                  : users.length === 0 ? "Nobody yet — invite the first person from Team."
                  : activeUsers.length === 0
                    ? `No one is active yet${invitedUsers.length > 0 ? ` — ${countOf(invitedUsers.length)} invited` : ""}.`
                    : `${countOf(activeUsers.length)} active ${activeUsers.length === 1 ? "person" : "people"} · ${roleBreakdown(activeUsers)}${invitedUsers.length > 0 ? ` · ${invitedUsers.length} invited` : ""}`}
              </div>
            </div>
            <Link className="link-btn" to="/team">Manage team</Link>
          </div>
          {reading(team.state) && <p className="empty-note" style={{ margin: "0 16px 16px" }}>Reading the team…</p>}
          {failed(team.state) && (
            <p className="empty-note" role="alert" style={{ margin: "0 16px 16px" }}>
              The team list could not be read just now. Nothing here is guessed.
            </p>
          )}
          {settled(team.state) && users.length > 0 && (
            <ul className="settings-member-list" aria-label="Team members">
              {users.slice(0, 4).map((u) => (
                <li className="settings-member" key={u.id}>
                  <span className="settings-avatar" aria-hidden="true">{initialOf(u)}</span>
                  <span className="settings-member-copy">
                    <strong>{memberName(u)}</strong>
                    {u.name ? <span>{u.email}</span> : null}
                  </span>
                  <span className={`settings-role-tag is-${u.role}`}>{u.role}</span>
                  <span className={`settings-status-tag${u.status === "active" ? " is-active" : ""}`}>{u.status}</span>
                </li>
              ))}
              {users.length > 4 && (
                <li className="settings-member-more">
                  and {users.length - 4} more on <Link to="/team">Team</Link>
                </li>
              )}
            </ul>
          )}
        </section>

        {/* 4 · developer integrations tied to this merchant */}
        <section className="panel" aria-label="Developer & integrations">
          <div className="panel-head">
            <div>
              <h2>Developer &amp; integrations</h2>
              <p>How to integrate, webhooks and checkout return hosts.</p>
            </div>
            <span className="si-links">
              <Link className="link-btn" to="/webhooks">Webhook</Link>
              <Link className="link-btn" to="/developers/guide">How to integrate</Link>
            </span>
          </div>
          <div className="settings-item">
            <div>
              <div className="si-title">Webhook endpoints</div>
              <div className="si-note">
                {reading(webhooks.state) ? "Reading…"
                  : failed(webhooks.state) ? "Webhook endpoints could not be read."
                  : endpoints.length === 0 ? "No webhook endpoints registered yet."
                  : `${countOf(endpoints.length)} endpoint${endpoints.length === 1 ? "" : "s"} receiving events${failedDeliveries > 0 ? ` · ${failedDeliveries} failed deliver${failedDeliveries === 1 ? "y" : "ies"} in recent deliveries` : " · no failed recent deliveries"}.`}
              </div>
            </div>
            <Link className="link-btn" to="/webhooks">Manage</Link>
          </div>
          <div className="settings-item">
            <div>
              <div className="si-title">Return domains</div>
              <div className="si-note">
                {reading(returnDomains.state) ? "Reading…"
                  : failed(returnDomains.state) ? "Return domains could not be read."
                  : hosts.length === 0 ? "No return domains configured — hosted checkout has no allowlisted host to send payers back to."
                  : `${hosts.length} host${hosts.length === 1 ? "" : "s"} allowlisted for return after hosted checkout: ${hosts.slice(0, 2).join(", ")}${hosts.length > 2 ? `, and ${hosts.length - 2} more` : ""}.`}
              </div>
            </div>
            <Link className="link-btn" to="/settings/merchants#return-domains">Manage</Link>
          </div>
          <div className="settings-item">
            <div>
              <div className="si-title">Website integration</div>
              <div className="si-note">The four steps to connect your website checkout, plus the server key and webhook it needs.</div>
            </div>
            <Link className="link-btn" to="/developers/guide">How to integrate</Link>
          </div>
        </section>
      </div>

      <WireMockOwnerTestingCard />

      {/* 5 · what changed: read from the trail, never summarised into a number */}
      <section className="panel" aria-label="Recently changed" style={{ marginTop: 16 }}>
        <div className="panel-head">
          <div>
            <h2>Recently changed</h2>
            <p>Audit-trail entries written by the platform as things happen.</p>
          </div>
          <span className="si-links">
            <Link className="link-btn" to="/notifications">Notifications</Link>
            <Link className="link-btn" to="/settings/security">Full trail</Link>
          </span>
        </div>
        {reading(events.state) && <p className="empty-note" style={{ margin: "0 16px 16px" }}>Reading the trail…</p>}
        {failed(events.state) && (
          <p className="empty-note" role="alert" style={{ margin: "0 16px 16px" }}>
            The trail could not be read just now. Nothing here is guessed.
          </p>
        )}
        {settled(events.state) && recent.length === 0 && (
          <p className="empty-note" style={{ margin: "0 16px 16px" }}>
            Nothing recorded yet. Signing in, inviting a person or issuing a key each appears here.
          </p>
        )}
        {recent.length > 0 && (
          <ul className="recent-list">
            {recent.map((e, i) => (
              <li key={`${e.at}-${i}`}>
                <span className="when">{timestamp(e.at)}</span>
                <span className="what" title={e.action}>{SAY[e.action] ?? e.action}</span>
                <span className="who">{e.actor}</span>
              </li>
            ))}
          </ul>
        )}
        {meta?.source !== "live" && (
          <p className="hint" style={{ margin: "0 16px 16px" }}>
            Sandbox activity, so the shape of the trail is visible before this console is connected.
          </p>
        )}
      </section>
    </div>
  );
}
