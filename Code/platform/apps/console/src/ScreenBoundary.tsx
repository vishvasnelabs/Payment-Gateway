import { Component, type ReactNode } from "react";

/**
 * A screen that throws must say so. React 18 unmounts the tree on an uncaught render
 * error, which leaves an empty page - the worst possible failure for a payments console,
 * because it looks like "nothing here" rather than "something broke".
 */
export class ScreenBoundary extends Component<
  { children: ReactNode; name: string },
  { error: Error | null }
> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  render() {
    if (this.state.error) {
      return (
        <div className="card" role="alert" style={{ borderColor: "var(--colour-danger)" }}>
          <h2 style={{ marginTop: 0 }}>This screen could not be displayed</h2>
          <p style={{ margin: "var(--space-2) 0" }}>
            {this.props.name} failed while rendering. Nothing was changed by this error — no
            payment was created, altered or sent anywhere.
          </p>
          <p className="hint" style={{ margin: "0 0 var(--space-3)" }}>
            <span className="mono">{this.state.error.message}</span>
          </p>
          <div className="row">
            <button className="btn btn-secondary btn-sm" onClick={() => location.reload()}>Reload</button>
            <a className="btn btn-secondary btn-sm" href="/">Back to the dashboard</a>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
