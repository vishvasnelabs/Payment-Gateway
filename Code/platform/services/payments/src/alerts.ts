/**
 * Alerts.
 *
 * The failures that matter are the ones nobody would otherwise look at: an engine
 * status we do not recognise, a payment in an unknown state, a refund that went
 * ambiguous. Each of them is a queue that will grow silently.
 */
export type AlertKind =
  | "engine_status_unmapped"
  | "payment_unknown_outcome"
  | "payment_correction"
  | "refund_ambiguous"
  | "permission_registry_unavailable"
  | "engine_circuit_open";

export interface Alert {
  kind: AlertKind;
  severity: "warn" | "page";
  detail: Record<string, unknown>;
  at: string;
}

type Sink = (a: Alert) => void;

let sink: Sink = (a) => process.stderr.write(JSON.stringify({ level: "alert", ...a }) + "\n");
const history: Alert[] = [];

export function setAlertSink(s: Sink | null): void {
  sink = s ?? ((a) => process.stderr.write(JSON.stringify({ level: "alert", ...a }) + "\n"));
}

export function raise(kind: AlertKind, detail: Record<string, unknown>, severity: Alert["severity"] = "warn"): Alert {
  const alert: Alert = { kind, severity, detail, at: new Date().toISOString() };
  history.push(alert);
  try { sink(alert); } catch { /* an alert that throws must not break the request */ }
  return alert;
}

export function recentAlerts(): Alert[] { return [...history]; }
export function resetAlerts(): void { history.length = 0; }
