import { useEffect, useState } from "react";
import { Link } from "react-router-dom";

/**
 * The four home-page KPI cards.
 *
 * The reference design puts a coloured accent on top, an icon tile beside a change pill, the figure,
 * its label and description, and a small visualisation at the bottom. The rules that survive from
 * before: every figure comes from /api/overview, each card links to the list that produced it, and
 * nothing is animated continuously — the motion happens once, when the data arrives.
 *
 * The change pills are computed from the window before this one, which the API returns as
 * `previous`. When there is nothing to compare against, the pill is omitted rather than guessed.
 */

type Tone = "blue" | "green" | "purple" | "orange";

const ACCENT: Record<Tone, string> = {
  blue: "linear-gradient(90deg,#3B82F6,#2563EB)",
  green: "linear-gradient(90deg,#22C55E,#16A34A)",
  purple: "linear-gradient(90deg,#A855F7,#7C3AED)",
  orange: "linear-gradient(90deg,#FB923C,#F97316)",
};

const ICON: Record<Tone, string> = {
  // stack of layers
  blue: "M8 2.2 14 5.6 8 9 2 5.6zM2 8.4 8 11.8l6-3.4M2 11.2 8 14.6l6-3.4",
  // shield with a tick
  green: "M8 2.2 13 4v4.2c0 2.8-2.1 4.9-5 5.6-2.9-.7-5-2.8-5-5.6V4zM5.8 8.2l1.6 1.6 3-3.2",
  // payment card
  purple: "M2 5.2A1.2 1.2 0 0 1 3.2 4h9.6A1.2 1.2 0 0 1 14 5.2v5.6A1.2 1.2 0 0 1 12.8 12H3.2A1.2 1.2 0 0 1 2 10.8zM2 7.2h12M4.4 9.4h2.2",
  // arrow turning back
  orange: "M4.6 5.4H10a3.4 3.4 0 0 1 0 6.8H6.4M4.6 5.4l2-2M4.6 5.4l2 2",
};

const prefersReducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/**
 * Counts a number up once, when it arrives.
 *
 * Driven by a timer rather than requestAnimationFrame: a tab that is loaded in the background, or
 * one the browser decides not to paint, throttles rAF to nothing — and a counter that never runs
 * leaves a KPI card reading ₹0.00, which is a false figure, not a slow animation. The timer keeps
 * stepping, and a final timeout writes the exact target whatever happens in between.
 */
function useCountUp(target: number | null, duration = 1000): number | null {
  const [value, setValue] = useState<number | null>(target === null ? null : target);

  useEffect(() => {
    if (target === null) { setValue(null); return; }
    if (prefersReducedMotion()) { setValue(target); return; }
    const start = Date.now();
    setValue(0);
    const step = () => {
      const p = Math.min(1, (Date.now() - start) / duration);
      const eased = 1 - Math.pow(1 - p, 3);
      setValue(target * eased);
    };
    const timer = setInterval(step, 16);
    const finish = setTimeout(() => { setValue(target); clearInterval(timer); }, duration + 60);
    return () => { clearInterval(timer); clearTimeout(finish); };
  }, [target, duration]);

  return value;
}

/** Adds a class one frame after mount, so CSS transitions run instead of being applied at once. */
function useEntered(): boolean {
  const [entered, setEntered] = useState(false);
  useEffect(() => {
    if (prefersReducedMotion()) { setEntered(true); return; }
    // A timeout, not rAF: an entrance class that never lands leaves the visuals at zero too.
    const id = setTimeout(() => setEntered(true), 30);
    return () => clearTimeout(id);
  }, []);
  return entered;
}

function tone(positive: boolean | null): "up" | "down" | "flat" {
  if (positive === null) return "flat";
  return positive ? "up" : "down";
}

export interface KpiChange {
  /** Absolute change, already in the unit the pill shows (percent, or percentage points). */
  value: number;
  unit: "percent" | "pp";
  /** Whether this change is good news; null hides the pill. */
  favourable: boolean | null;
}

/** Percentage change between two totals, or null when there is no honest baseline. */
export function pctChange(current: number, previous: number): number | null {
  if (!Number.isFinite(current) || !Number.isFinite(previous) || previous <= 0) return null;
  return ((current - previous) / previous) * 100;
}

export function KpiCard({
  tone: t, label, meta, to, testId, value, format, change, visual,
}: {
  tone: Tone; label: string; meta: string; to: string; testId: string;
  /** Raw number to count up to; null renders an em dash, never a zero. */
  value: number | null;
  format: (n: number) => string;
  change: KpiChange | null;
  visual: React.ReactNode;
}) {
  const counted = useCountUp(value);
  const entered = useEntered();
  const shown = counted === null ? "—" : format(counted);

  return (
    <Link className={`kpi-ref kpi-${t} ${entered ? "is-in" : ""}`} to={to} data-testid={testId}>
      <span className="kpi-accent" style={{ background: ACCENT[t] }} aria-hidden="true" />
      <div className="kpi-top">
        <span className="kpi-icon" aria-hidden="true">
          <svg viewBox="0 0 16 16" width="18" height="18" fill="none" stroke="currentColor"
            strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
            <path d={ICON[t]} />
          </svg>
        </span>
        {change && change.favourable !== null && (
          <span className={`kpi-delta ${tone(change.favourable)}`}>
            {/* Direction is the sign of the change; colour is whether it is good news. Refunds
                falling is favourable and still a fall, so the two must not be the same variable. */}
            <span aria-hidden="true">{change.value >= 0 ? "↑" : "↓"}</span>{" "}
            {Math.abs(change.value).toFixed(change.unit === "pp" ? 1 : 1)}
            {change.unit === "pp" ? " pp" : "%"}
            <span className="sr-label">
              {" "}versus the previous period
            </span>
          </span>
        )}
      </div>

      <div className="kpi-value">{shown}</div>
      <div className="kpi-label">{label}</div>
      <div className="kpi-meta">{meta}</div>

      <div className="kpi-visual" aria-hidden="true">{visual}</div>
    </Link>
  );
}

/** Area sparkline. Draws itself once by animating the stroke's dash offset. */
export function VolumeArea({ values, tone: t = "blue" }: { values: number[]; tone?: Tone }) {
  const W = 220, H = 58;
  const pts = sparkPoints(values, W, H);
  if (!pts) return null;
  const line = pts.map(([x, y], i) => `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  const area = `${line} L${W},${H} L0,${H} Z`;
  const id = `kpi-area-${t}`;
  return (
    <svg className="vis vis-area" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="presentation">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="var(--kpi-accent)" stopOpacity="0.28" />
          <stop offset="100%" stopColor="var(--kpi-accent)" stopOpacity="0.02" />
        </linearGradient>
      </defs>
      <path className="vis-fill" d={area} fill={`url(#${id})`} />
      <path className="vis-line" d={line} pathLength={1} fill="none" stroke="var(--kpi-accent)" strokeWidth="2"
        strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

/** Ring that sweeps from empty to the rate. The label stays in HTML so it counts up crisply. */
export function RateRing({ rate }: { rate: number | null }) {
  const R = 26, C = 2 * Math.PI * R;
  const pct = rate === null ? 0 : Math.max(0, Math.min(1, rate));
  // Starts empty and sweeps to the value once, on the same tick as the cards.
  const entered = useEntered();
  const offset = entered ? C * (1 - pct) : C;
  return (
    <div className="vis vis-ring">
      <svg viewBox="0 0 64 64" role="presentation">
        <circle cx="32" cy="32" r={R} fill="none" stroke="#EEF2F7" strokeWidth="7" />
        <circle className="vis-arc" cx="32" cy="32" r={R} fill="none" stroke="var(--kpi-accent)" strokeWidth="7"
          strokeLinecap="round" strokeDasharray={C} strokeDashoffset={offset}
          transform="rotate(-90 32 32)" />
      </svg>
      <span className="vis-ring-label">{rate === null ? "—" : `${(pct * 100).toFixed(1)}%`}</span>
    </div>
  );
}

/** One bar per day, rising in sequence. */
export function PaymentBars({ values }: { values: number[] }) {
  const shown = values.slice(-16);
  if (shown.length === 0) return null;
  const max = Math.max(...shown, 1);
  return (
    <svg className="vis vis-bars" viewBox={`0 0 ${shown.length * 13} 58`} preserveAspectRatio="none" role="presentation">
      {shown.map((v, i) => {
        const h = Math.max(3, (v / max) * 54);
        return (
          <rect key={i} className="vis-bar" x={i * 13 + 1} y={58 - h} width="9" height={h} rx="2.5"
            fill="var(--kpi-accent)" style={{ transitionDelay: `${Math.min(i * 26, 380)}ms` }} />
        );
      })}
    </svg>
  );
}

function sparkPoints(values: number[], W: number, H: number): Array<[number, number]> | null {
  if (values.length < 2) return null;
  const max = Math.max(...values);
  if (max <= 0) return null;
  const step = W / (values.length - 1);
  return values.map((v, i) => [i * step, H - (v / max) * (H - 6) - 3] as [number, number]);
}
