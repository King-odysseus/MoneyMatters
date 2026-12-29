import React, { useId, useState } from "react";

// Library-free SVG charts, styled like frontend/src/mockup/charts.jsx so the
// live app and the preview share the same look. No chart package needed.
// Colours come from the HeroUI variables, so every chart follows the light and
// dark theme on its own.
export const TONE = {
  primary: "hsl(var(--heroui-primary))",
  success: "hsl(var(--heroui-success))",
  warning: "hsl(var(--heroui-warning))",
  danger: "hsl(var(--heroui-danger))",
  secondary: "hsl(var(--heroui-secondary))",
  track: "hsl(var(--heroui-default-200))",
  text: "hsl(var(--heroui-default-500))",
  grid: "hsl(var(--heroui-default-200) / 0.7)",
};

const compact = (n) => (Math.abs(n) >= 1000 ? `${Math.round(n / 100) / 10}k` : String(Math.round(n)));

// Smooth line through the points using monotone cubic interpolation: the
// curve never passes beyond the values it joins, so a month of zero spending
// cannot dip below the axis and peaks are not exaggerated.
function smoothPath(points) {
  if (points.length < 2) return "";
  const slopes = points.slice(1).map(([x, y], i) => (y - points[i][1]) / (x - points[i][0] || 1));
  const tangents = points.map((_, i) => {
    const before = slopes[i - 1] ?? slopes[i];
    const after = slopes[i] ?? slopes[i - 1];
    // Flat at turning points; elsewhere the harmonic mean stays small enough
    // to keep each segment between its two ends.
    return before * after <= 0 ? 0 : (2 * before * after) / (before + after);
  });
  let d = `M${points[0][0]},${points[0][1]}`;
  for (let i = 0; i < points.length - 1; i++) {
    const [x1, y1] = points[i];
    const [x2, y2] = points[i + 1];
    const third = (x2 - x1) / 3;
    d += ` C${x1 + third},${y1 + tangents[i] * third} ${x2 - third},${y2 - tangents[i + 1] * third} ${x2},${y2}`;
  }
  return d;
}

/**
 * Line and area chart with hover tooltip.
 * series: [{ name, color, values, fill }] (fill false draws the line only), labels: x axis labels (same length as values).
 */
// A line needs two points, so a single month is drawn as a flat line.
export function AreaLines({ series, labels, ...props }) {
  if (labels.length !== 1) return <Lines series={series} labels={labels} {...props} />;
  const twice = series.map((s) => ({ ...s, values: [s.values[0], s.values[0]] }));
  return <Lines series={twice} labels={["", labels[0]]} {...props} />;
}

function Lines({ series, labels, format = (n) => `£${n.toLocaleString("en-GB")}`, height = 240 }) {
  const uid = useId().replace(/:/g, "");
  const [hover, setHover] = useState(null);
  const W = 640;
  const H = height;
  const pad = { l: 44, r: 12, t: 12, b: 26 };
  const count = labels.length;
  const all = series.flatMap((s) => s.values);
  const top = Math.max(1, Math.ceil(Math.max(...all) / 1000) * 1000);
  const x = (i) => pad.l + (i * (W - pad.l - pad.r)) / Math.max(1, count - 1);
  const y = (v) => pad.t + (1 - v / top) * (H - pad.t - pad.b);
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => f * top);

  const move = (e) => {
    const box = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - box.left) / box.width) * W;
    const idx = Math.round(((px - pad.l) / (W - pad.l - pad.r)) * (count - 1));
    setHover(Math.min(count - 1, Math.max(0, idx)));
  };

  const summary = series.map((s) => `${s.name} from ${format(Math.min(...s.values))} to ${format(Math.max(...s.values))}`).join(", ");

  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Line chart. ${summary}.`} className="h-auto w-full"
        onMouseMove={move} onMouseLeave={() => setHover(null)}>
        <defs>
          {series.map((s, i) => (
            <linearGradient key={s.name} id={`${uid}-g${i}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" style={{ stopColor: s.color, stopOpacity: 0.32 }} />
              <stop offset="100%" style={{ stopColor: s.color, stopOpacity: 0 }} />
            </linearGradient>
          ))}
        </defs>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} strokeDasharray="3 5" style={{ stroke: TONE.grid }} />
            <text x={pad.l - 8} y={y(t) + 4} textAnchor="end" fontSize="11" style={{ fill: TONE.text }}>{compact(t)}</text>
          </g>
        ))}
        {labels.map((l, i) => (
          <text key={l} x={x(i)} y={H - 6} textAnchor="middle" fontSize="11" style={{ fill: TONE.text }}>{l}</text>
        ))}
        {series.map((s, i) => {
          const pts = s.values.map((v, j) => [x(j), y(v)]);
          const line = smoothPath(pts);
          const area = `${line} L${x(count - 1)},${y(0)} L${x(0)},${y(0)} Z`;
          return (
            <g key={s.name}>
              {s.fill !== false && <path d={area} fill={`url(#${uid}-g${i})`} />}
              <path d={line} fill="none" strokeWidth="2.5" strokeLinecap="round" style={{ stroke: s.color }} />
            </g>
          );
        })}
        {hover !== null && (
          <g>
            <line x1={x(hover)} x2={x(hover)} y1={pad.t} y2={H - pad.b} strokeDasharray="4 4" style={{ stroke: TONE.text }} />
            {series.map((s) => (
              <circle key={s.name} cx={x(hover)} cy={y(s.values[hover])} r="5" strokeWidth="2.5" style={{ stroke: s.color, fill: "white" }} />
            ))}
          </g>
        )}
      </svg>
      {hover !== null && (
        <div className="mm-glass pointer-events-none absolute top-2 rounded-xl px-3 py-2 text-xs shadow-medium"
          style={{ left: `${(x(hover) / W) * 100}%`, transform: `translateX(${hover > count / 2 ? "-110%" : "10%"})` }}>
          <p className="mb-1 font-semibold">{labels[hover]}</p>
          {series.map((s) => (
            <p key={s.name} className="flex items-center gap-2">
              <span className="h-2 w-2 rounded-full" style={{ background: s.color }} />
              <span className="text-default-500">{s.name}</span>
              <span className="ml-auto pl-3 font-semibold tabular-nums">{format(s.values[hover])}</span>
            </p>
          ))}
        </div>
      )}
      <ul className="mt-2 flex flex-wrap gap-4 text-xs text-default-500">
        {series.map((s) => (
          <li key={s.name} className="flex items-center gap-2"><span className="h-2 w-2 rounded-full" style={{ background: s.color }} />{s.name}</li>
        ))}
      </ul>
    </div>
  );
}

/** Half circle gauge. value and max set the fill; children show in the middle. */
export function Gauge({ value, max = 100, color = TONE.primary, track = TONE.track, size = 200, label, children }) {
  const r = 80;
  const half = Math.PI * r;
  const share = Math.min(1, Math.max(0, value / max));
  const arc = "M20,100 A80,80 0 0 1 180,100";
  return (
    <div className="relative mx-auto" style={{ width: size }}>
      <svg viewBox="0 0 200 112" role="img" aria-label={label} className="h-auto w-full">
        <path d={arc} fill="none" strokeWidth="16" strokeLinecap="round" style={{ stroke: track }} />
        <path d={arc} fill="none" strokeWidth="16" strokeLinecap="round" strokeDasharray={`${half * share} ${half}`}
          style={{ stroke: color, transition: "stroke-dasharray 600ms ease" }} />
      </svg>
      <div className="absolute inset-x-0 bottom-0 flex flex-col items-center leading-tight">{children}</div>
    </div>
  );
}

/** Full ring for small goals. */
export function Ring({ value, max = 100, color = TONE.success, size = 84, label, children }) {
  const r = 34;
  const full = 2 * Math.PI * r;
  const share = Math.min(1, Math.max(0, value / max));
  return (
    <div className="relative" style={{ width: size, height: size }}>
      <svg viewBox="0 0 80 80" role="img" aria-label={label} className="h-full w-full -rotate-90">
        <circle cx="40" cy="40" r={r} fill="none" strokeWidth="8" style={{ stroke: TONE.track }} />
        <circle cx="40" cy="40" r={r} fill="none" strokeWidth="8" strokeLinecap="round"
          strokeDasharray={`${full * share} ${full}`} style={{ stroke: color, transition: "stroke-dasharray 600ms ease" }} />
      </svg>
      <div className="absolute inset-0 flex items-center justify-center text-sm font-bold">{children}</div>
    </div>
  );
}

/** Donut with gaps between slices; hovering a slice or its legend row highlights it. */
export function DonutChart({ slices, centerTop, centerBottom, format = (n) => `£${n.toLocaleString("en-GB")}` }) {
  const [active, setActive] = useState(null);
  const total = slices.reduce((s, x) => s + x.value, 0);
  const r = 62;
  const full = 2 * Math.PI * r;
  const gap = 3;
  let offset = 0;
  return (
    <div className="flex flex-wrap items-center justify-center gap-6">
      <div className="relative h-44 w-44 shrink-0">
        <svg viewBox="0 0 160 160" role="img" aria-label={`Spending by category, ${format(total)} in total`} className="h-full w-full -rotate-90">
          {slices.map((s, i) => {
            const len = (s.value / total) * full;
            const dash = `${Math.max(0, len - gap)} ${full - Math.max(0, len - gap)}`;
            const start = offset;
            offset += len;
            return (
              <circle key={s.name} cx="80" cy="80" r={r} fill="none" strokeWidth={active === i ? 22 : 18}
                strokeDasharray={dash} strokeDashoffset={-start}
                style={{ stroke: s.color, opacity: active === null || active === i ? 1 : 0.35, transition: "all 150ms" }}
                onMouseEnter={() => setActive(i)} onMouseLeave={() => setActive(null)} />
            );
          })}
        </svg>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center leading-tight">
          <span className="text-xs text-default-500">{active === null ? centerTop : slices[active].name}</span>
          <span className="text-xl font-bold tabular-nums">{active === null ? centerBottom : format(slices[active].value)}</span>
        </div>
      </div>
      <ul className="flex min-w-40 flex-1 flex-col gap-1.5 text-sm">
        {slices.map((s, i) => (
          <li key={s.name} className="flex items-center gap-2 rounded-lg px-2 py-0.5"
            onMouseEnter={() => setActive(i)} onMouseLeave={() => setActive(null)}>
            <span className="h-2.5 w-2.5 rounded-full" style={{ background: s.color }} />
            <span className="flex-1 text-default-600">{s.name}</span>
            <span className="font-semibold tabular-nums">{format(s.value)}</span>
            <span className="w-9 text-right text-xs text-default-400">{Math.round((s.value / total) * 100)}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Tiny trend line for stat cards. */
export function Spark({ values, color = TONE.primary, label }) {
  const W = 96;
  const H = 32;
  // A single value would divide the x step by (length - 1) === 0 and produce
  // NaN coordinates (an invisible line). Repeat it once so a one-month series
  // still draws a visible flat line; an empty series is already guarded by the
  // caller (sparkOf returns [0, 0]).
  const vals = values.length === 1 ? [values[0], values[0]] : values;
  const lo = Math.min(...vals);
  const hi = Math.max(...vals);
  const pts = vals.map((v, i) => [(i * W) / (vals.length - 1), H - 3 - ((v - lo) / Math.max(1, hi - lo)) * (H - 6)]);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label} className="h-8 w-24 shrink-0">
      <path d={smoothPath(pts)} fill="none" strokeWidth="2.5" strokeLinecap="round" style={{ stroke: color }} />
    </svg>
  );
}
