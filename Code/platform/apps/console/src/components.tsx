/**
 * Shared presentation. Every component here has a five-state story or explicitly
 * has none, and none of them invents a number.
 */
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { money, moneyCompact, percent, countOf, timestamp, relative, shortId } from "../../ui/src/format.js";
import type { Source } from "./api.js";

import { useLocation } from "react-router-dom";
import { metaFor } from "./titles.js";

export { money, moneyCompact, percent, countOf, timestamp, relative, shortId };

/** Says, on every screen, whether the figures are real. */
export function SourceBadge({ source }: { source: Source | null }) {
  if (!source) return null;
  return (
    <span
      className={`source source-${source}`}
      title={source === "live"
        ? "Read from the platform API in this request"
        : "Generated locally from fixtures — not real payments"}
    >
      {source === "live" ? "Live" : "Demo"}
    </span>
  );
}

/** One label per method, used everywhere, so two screens cannot disagree. */
export function methodLabel(method: string): string {
  switch (method) {
    case "upi_collect": return "UPI collect";
    case "upi_intent": return "UPI intent";
    case "upi_qr": return "UPI QR";
    case "card": return "Card";
    default: return method;
  }
}

const TONE: Record<string, string> = {
  SUCCEEDED: "success", CREATED: "info", PROCESSING: "info",
  REQUIRES_ACTION: "warning", PENDING_VERIFICATION: "warning",
  FAILED: "danger", REVERSED: "muted",
};

const LABEL: Record<string, string> = {
  SUCCEEDED: "Succeeded", CREATED: "Created", PROCESSING: "Processing",
  REQUIRES_ACTION: "Action needed", PENDING_VERIFICATION: "Checking",
  FAILED: "Failed", REVERSED: "Reversed",
};

const TONE_STYLE: Record<string, { bg: string; fg: string }> = {
  success: { bg: "var(--colour-success-tint)", fg: "var(--colour-success)" },
  warning: { bg: "var(--colour-warning-tint)", fg: "var(--colour-warning)" },
  info: { bg: "var(--colour-info-tint)", fg: "var(--colour-info)" },
  danger: { bg: "var(--colour-surface)", fg: "var(--colour-danger)" },
  muted: { bg: "var(--colour-surface-raised)", fg: "var(--colour-muted)" },
};

/**
 * A page's own heading.
 *
 * One per page, rendered by the page: the shell used to print a heading too, which is how
 * "Routing rules" appeared twice. A screen with actions passes children, so the title and the
 * buttons that belong to it stay in one block.
 */
export function PageHead({ title, sub, children }: { title?: string; sub?: string; children?: React.ReactNode }) {
  const { pathname } = useLocation();
  const meta = metaFor(pathname);
  const heading = title ?? meta.title;
  const caption = sub ?? meta.sub;
  return (
    <div className="page-head">
      <div>
        <h1>{heading}</h1>
        {caption && <p className="sub">{caption}</p>}
      </div>
      {children ? <div className="page-actions">{children}</div> : null}
    </div>
  );
}

export function StatusPill({ status }: { status: string }) {
  const tone = TONE_STYLE[TONE[status] ?? "muted"]!;
  return (
    <span className="pill" style={{ background: tone.bg, color: tone.fg }} data-testid="status-pill">
      {LABEL[status] ?? status}
    </span>
  );
}

export function LoadingState({ rows = 5, label }: { rows?: number; label: string }) {
  return (
    <div role="status" aria-busy="true" aria-live="polite">
      <p className="hint" style={{ marginBottom: "var(--space-3)" }}>{label}</p>
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} style={{ display: "flex", gap: "var(--space-3)", padding: "var(--space-3) 0" }}>
          <div className="skeleton" style={{ width: "22%" }} />
          <div className="skeleton" style={{ width: "14%" }} />
          <div className="skeleton" style={{ width: "10%" }} />
          <div className="skeleton" style={{ width: "16%", marginLeft: "auto" }} />
        </div>
      ))}
      {/* No zeroes, no totals: an unknown number shown as ₹0 is read as fact. */}
    </div>
  );
}

export function EmptyState({ title, body, action }: { title: string; body: string; action?: ReactNode }) {
  return (
    <div className="state">
      <h3>{title}</h3>
      <p style={{ margin: "0 0 var(--space-4)" }}>{body}</p>
      {action}
    </div>
  );
}

export function ErrorState({
  title = "We could not load this", message, trace, onRetry,
}: { title?: string; message: string; trace?: string | null; onRetry?: () => void }) {
  return (
    <div className="banner banner-error" role="alert">
      <div>
        <strong>{title}.</strong> {message}
        <div className="row" style={{ marginTop: "var(--space-2)" }}>
          {onRetry && <button className="btn btn-secondary btn-sm" onClick={onRetry}>Try again</button>}
          {trace && <span className="hint">Trace <code>{trace}</code></span>}
        </div>
      </div>
    </div>
  );
}

export function PartialBanner({ what }: { what: string }) {
  return (
    <div className="banner banner-warn" role="status">
      <div><strong>Partially loaded.</strong> {what}</div>
    </div>
  );
}

export function DemoBanner({ note }: { note: string }) {
  return (
    <div className="banner banner-info" role="note" style={{ marginBottom: "var(--space-4)" }}>
      <div>{note}</div>
    </div>
  );
}

/** A KPI that always links to the rows behind it. */
export function Kpi({
  label, value, meta, metaTitle, to, testId, spark, delta,
}: {
  label: string; value: string; meta?: string; to: string; testId?: string;
  /** The full meaning of a shortened meta line, on hover. */
  metaTitle?: string;
  /** Trend shape for the card. Direction without axes, so it cannot be misread. */
  spark?: number[];
  delta?: { value: number; label: string };
}) {
  // A change of exactly zero is neither good news nor bad: it must not wear a green arrow.
  const flat = delta !== undefined && Math.abs(delta.value) < 0.05;
  const up = !flat && (delta?.value ?? 0) > 0;
  // A sparkline of nothing but zeros draws a flat line that looks like a measurement.
  const hasSignal = spark !== undefined && spark.some((v) => v !== 0);
  return (
    <Link className="kpi" to={to} data-testid={testId ?? "kpi"}>
      <div className="label">{label}</div>
      <div className="value">
        {value}
        {delta && (
          <span className={`delta ${flat ? "delta-flat" : up ? "delta-up" : "delta-down"}`}>
            {flat ? "•" : up ? "▲" : "▼"} {Math.abs(delta.value).toFixed(1)}%
          </span>
        )}
      </div>
      {meta && <div className="meta" title={metaTitle}>{meta}{delta ? ` · ${delta.label}` : ""}</div>}
      {hasSignal && <Sparkline values={spark!} />}
    </Link>
  );
}

/** Volume over time, as an area — the shape a merchant reads at a glance. */
export function TrendChart({ data }: { data: Array<{ date: string; volume: number; count: number }> }) {
  const w = 720, h = 200, padX = 8, padTop = 16, padBottom = 26;
  const max = Math.max(1, ...data.map((d) => d.volume));
  const innerW = w - padX * 2;
  const innerH = h - padTop - padBottom;
  const x = (i: number) => padX + (data.length <= 1 ? innerW / 2 : (i / (data.length - 1)) * innerW);
  const y = (v: number) => padTop + innerH - (v / max) * innerH;

  const points = data.map((d, i) => `${x(i).toFixed(1)},${y(d.volume).toFixed(1)}`);
  const line = points.length > 0 ? `M${points.join(" L")}` : "";
  const area = points.length > 0
    ? `${line} L${x(data.length - 1).toFixed(1)},${(padTop + innerH).toFixed(1)} L${x(0).toFixed(1)},${(padTop + innerH).toFixed(1)} Z`
    : "";

  return (
    <svg className="chart" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" role="img"
      aria-label={`Payment volume over ${data.length} days, peak ${moneyCompact(max)}`}>
      {[0, 0.5, 1].map((f) => (
        <line key={f} className="grid-line" x1={padX} x2={w - padX}
          y1={padTop + innerH * f} y2={padTop + innerH * f} />
      ))}
      {area && <path className="area" d={area} />}
      {line && <path className="line" d={line} vectorEffect="non-scaling-stroke" />}
      {data.map((d, i) => (
        <circle key={d.date} className="point" cx={x(i)} cy={y(d.volume)} r={2.2} opacity={0.9}>
          <title>{`${d.date}: ${money(d.volume)} across ${countOf(d.count)} payments`}</title>
        </circle>
      ))}
      {data.length > 0 && (
        <>
          <text className="axis" x={padX} y={h - 6}>{dayLabel(data[0]!.date)}</text>
          <text className="axis" x={w - padX} y={h - 6} textAnchor="end">{dayLabel(data[data.length - 1]!.date)}</text>
          <text className="axis" x={padX} y={padTop - 4}>{moneyCompact(max)}</text>
          <text className="axis" x={padX} y={padTop + innerH / 2 - 3}>{moneyCompact(max / 2)}</text>
          <text className="axis" x={padX} y={padTop + innerH - 3}>₹0</text>
        </>
      )}
    </svg>
  );
}

/** "09 Nov" — unambiguous, unlike 11/09. */
function dayLabel(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return iso.slice(5);
  return d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", timeZone: "UTC" });
}

/** A 12-point trend in a KPI card — enough to show direction, no axes to misread. */
export function Sparkline({ values, tone = "primary" }: { values: number[]; tone?: "primary" | "danger" }) {
  const w = 64, h = 22;
  if (values.length < 2) return null;
  const max = Math.max(...values, 1);
  const min = Math.min(...values, 0);
  const span = max - min || 1;
  const pts = values.map((v, i) => {
    const x = (i / (values.length - 1)) * w;
    const y = h - ((v - min) / span) * h;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  return (
    <svg className="spark" width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true">
      <polyline points={pts.join(" ")} fill="none" strokeWidth="1.6" strokeLinecap="round"
        stroke={tone === "danger" ? "var(--colour-danger)" : "var(--colour-primary)"} opacity="0.9" />
    </svg>
  );
}
