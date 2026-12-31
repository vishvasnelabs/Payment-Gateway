import { Link } from "react-router-dom";
import { PageHead } from "../components.js";

type Status = "soon" | "blocked";

/**
 * A screen that does not exist yet says so, and says why.
 *
 * The alternative — an empty table — is a claim: "there is nothing here". For a
 * module that has not been built, that claim is false, and a merchant reading it
 * concludes they have no data rather than no feature.
 */
export function Planned({
  title, stage, note, status = "soon",
}: { title: string; stage: string; note: string; status?: Status }) {
  const blocked = status === "blocked";
  return (
    <div>
      <PageHead title={title} sub="Not built yet — and what would unblock it" />
      <div className="card">
      <div className="row" style={{ marginBottom: 8 }}>
        <span
          className="pill"
          style={{
            background: blocked ? "var(--colour-danger-tint)" : "var(--colour-warning-tint)",
            color: blocked ? "var(--colour-danger)" : "var(--colour-warning)",
          }}
        >
          {blocked ? "Blocked" : "In development"}
        </span>
      </div>

      <p className="hint" style={{ marginBottom: 12 }}>
        {blocked ? "Cannot be built yet" : "Planned"} — {stage}
      </p>

      <p style={{ marginTop: 0, maxWidth: "70ch" }}>{note}</p>

      <div className="row" style={{ marginTop: 20 }}>
        <Link className="btn btn-secondary" to="/">Back to dashboard</Link>
        <Link className="btn btn-secondary" to="/payments">Payments</Link>
        {status === "blocked" && (
          <span className="hint">Logged as an open item against the platform contract, not the console.</span>
        )}
      </div>
      </div>
    </div>
  );
}
