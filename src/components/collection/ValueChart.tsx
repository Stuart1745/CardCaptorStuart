"use client";

import React, { useEffect, useRef, useState } from "react";

export interface Series { name: string; /** Tailwind classes for the color of the line, its key and its dot */ stroke: string; key: string; dot: string; values: number[] }
const dayMs = 86_400_000;
export const longDate = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

/** Round steps for an axis from about `lo` to `hi` */
function ticks(lo: number, hi: number, want: number): number[] {
  const raw = (hi - lo) / want || 1, p = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 2.5, 5, 10].map(m => m * p).find(s => s >= raw)!;
  const from = Math.max(0, Math.floor(lo / step) * step), out: number[] = [];
  for (let v = from; ; v += step) { out.push(Math.round(v * 100) / 100); if (v >= hi) return out; }
}

/** Dollars over time, one or two lines. Move over it, drag along it or use the arrow keys to read a day. */
export function ValueChart({ dates, series, format, label }: { dates: string[]; series: Series[]; format: (n: number) => string; label: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0), [at, setAt] = useState<number | null>(null);
  useEffect(() => {
    const o = new ResizeObserver(([e]) => setWidth(Math.round(e.contentRect.width)));
    if (box.current) o.observe(box.current);
    return () => o.disconnect();
  }, []);
  const n = dates.length, all = series.flatMap(s => s.values), top = Math.max(...all), low = Math.min(...all), height = width < 560 ? 240 : 320;
  // From zero unless the line would be flat against the top; the axis shows where it starts
  const steps = ticks(low > top * 0.6 ? low - (top - low) * 0.25 : 0, top || 1, 4), y0 = steps[0], y1 = steps[steps.length - 1];
  const axis = (v: number) => (v >= 10_000 ? `$${Math.round(v / 100) / 10}k` : y1 >= 20 || v === 0 ? `$${v.toLocaleString("en-US")}` : `$${v.toFixed(2)}`);
  const left = 12 + Math.max(...steps.map(s => axis(s).length)) * 7, right = 12, topPad = 12, bottom = 26;
  const t = (d: string) => Date.parse(d), t0 = t(dates[0]), span = Math.max(dayMs, t(dates[n - 1]) - t0);
  const x = (i: number) => left + ((t(dates[i]) - t0) / span) * (width - left - right), y = (v: number) => topPad + (1 - (v - y0) / (y1 - y0 || 1)) * (height - topPad - bottom);
  // Date marks: the first of a month or year, as many as fit
  const months = Math.max(1, span / dayMs / 30.4), every = [1, 2, 3, 6, 12, 24].find(m => months / m <= (width - left) / 76) ?? 36, marks: { at: number; text: string }[] = [];
  if (months < 2) { for (let i = 0; i <= 3; i++) { const d = t0 + (span * i) / 3; marks.push({ at: d, text: new Date(d).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }) }); } }
  else for (let d = new Date(t0), m = d.getUTCFullYear() * 12 + d.getUTCMonth() + 1; ; m++) { const when = Date.UTC(Math.floor(m / 12), m % 12, 1); if (when > t0 + span) break; if (m % every === 0) marks.push({ at: when, text: new Date(when).toLocaleDateString("en-US", m % 12 === 0 || every >= 12 ? { year: "numeric", timeZone: "UTC" } : { month: "short", timeZone: "UTC" }) }); }
  const find = (e: React.PointerEvent) => {
    const px = e.clientX - box.current!.getBoundingClientRect().left;
    let best = 0;
    for (let i = 1; i < n; i++) if (Math.abs(x(i) - px) < Math.abs(x(best) - px)) best = i;
    setAt(best);
  };
  const keys = (e: React.KeyboardEvent) => {
    const to = { ArrowLeft: Math.max(0, (at ?? n) - 1), ArrowRight: Math.min(n - 1, (at ?? -1) + 1), Home: 0, End: n - 1 }[e.key];
    if (to !== undefined) { e.preventDefault(); setAt(to); } else if (e.key === "Escape") setAt(null);
  };
  const said = at === null ? "" : `${longDate(dates[at])}: ${series.map(s => `${s.name} ${format(s.values[at])}`).join(", ")}`;
  return (
    <div ref={box} className="relative w-full" style={{ height }}>
      {width > 0 && (
        <svg width={width} height={height} role="application" aria-label={`${label}. Use the arrow keys to read a day.`} tabIndex={0} onKeyDown={keys} onBlur={() => setAt(null)}
          onPointerMove={find} onPointerDown={find} onPointerLeave={() => setAt(null)} className="block touch-pan-y select-none rounded-lg">
          {steps.map(s => (
            <g key={s}>
              <line x1={left} x2={width - right} y1={y(s)} y2={y(s)} className="stroke-paper-200 dark:stroke-paper-800" />
              <text x={left - 8} y={y(s) + 4} textAnchor="end" className="fill-paper-600 dark:fill-paper-300 text-xs tabular-nums">{axis(s)}</text>
            </g>
          ))}
          {marks.map((m, i) => { const mx = left + ((m.at - t0) / span) * (width - left - right); return <text key={m.at} x={mx} y={height - 6} textAnchor={mx > width - 40 ? "end" : i === 0 && mx < left + 20 ? "start" : "middle"} className="fill-paper-600 dark:fill-paper-300 text-xs">{m.text}</text>; })}
          {at !== null && <line x1={x(at)} x2={x(at)} y1={topPad} y2={height - bottom} className="stroke-paper-400 dark:stroke-paper-500" />}
          {series.map(s => <path key={s.name} d={s.values.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join("")} fill="none" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" className={s.stroke} />)}
          {at !== null && series.map(s => <circle key={s.name} cx={x(at)} cy={y(s.values[at])} r={5} strokeWidth={2} className={`${s.dot} stroke-white dark:stroke-paper-900`} />)}
        </svg>
      )}
      {at !== null && (
        <div aria-hidden className="absolute top-1 pointer-events-none px-3 py-2 rounded-lg text-sm shadow-lg bg-white dark:bg-paper-800 border border-paper-200 dark:border-paper-700 whitespace-nowrap"
          style={x(at) < width / 2 ? { left: x(at) + 12 } : { right: width - x(at) + 12 }}>
          <p className="text-xs text-paper-600 dark:text-paper-300">{longDate(dates[at])}</p>
          {series.map(s => <p key={s.name} className="flex items-center gap-2 tabular-nums"><span className={`w-3 h-0.5 ${s.key}`} /><strong>{format(s.values[at])}</strong> <span className="text-paper-600 dark:text-paper-300">{s.name}</span></p>)}
        </div>
      )}
      <p className="sr-only" aria-live="polite">{said}</p>
    </div>
  );
}
