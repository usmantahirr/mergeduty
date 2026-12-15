"use client";

import { useState } from "react";
import type { Schemas } from "@/lib/api";
import { cn } from "@/lib/utils";

type Week = Schemas["TrendWeek"];
export const hours = (value: number | null) => value == null ? "—" : +value.toFixed(2) + " h";
const blue = "var(--md-blue)";
const edge = "var(--md-chart-strong)";

export function WaitTrend({ data, onWeek, onWaiting }: {
  data: Schemas["InsightsView"]; onWeek: (w: Week) => void; onWaiting: (w: Week) => void;
}) {
  const [focus, setFocus] = useState<number | null>(null);
  const { trend, target_hours: target } = data;
  const n = trend.length;
  const active = trend[focus ?? n - 1];
  const start = n - parseInt(data.period, 10);
  const peak = Math.max(...trend.map(w => w.count), 1);
  const top = 4 * Math.ceil(Math.max(1, target ?? 0, ...trend.map(w => w.p90_hours ?? 0)) / 4);
  const y = (v: number) => 144 - 140 * v / top;
  return <>
    <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted-ink">
      <span><span className="mr-1 inline-block w-4 border-t-[3px] align-middle" style={{ borderColor: blue }} /> Median</span>
      <span><span className="mr-1 inline-block h-2.5 w-4 border-t-2 bg-tint align-middle" style={{ borderColor: edge }} /> Up to p90</span>
      {target != null && <span className="text-warn">Dashed line · {hours(target)} target</span>}
      <span className="sm:ml-auto">12 complete weeks · {start ? "Selected period shaded" : "All selected"}</span>
    </div>
    <div className="num mt-3 min-h-6 text-[13px]">
      <strong>Week of {active.label}</strong> · {active.count} arrivals
      {active.median_hours != null && <> · Median {hours(active.median_hours)} · p90 {hours(active.p90_hours)}</>}
      {active.count > 0 && <> · {active.still_waiting} waiting</>}
    </div>
    <div data-words-skip dir="rtl" className="overflow-x-auto pb-1">
      <div dir="ltr" className="relative min-w-[644px] pl-14 text-[11px] text-muted-ink">
        {[0,1,2,3,4].map(t => <span key={t} className="num absolute left-0 w-12 -translate-y-1/2 text-right" style={{ top: y(t * top / 4) + 10 }}>{t * top / 4} h</span>)}
        <span className="absolute top-[181px] left-0">Arrivals</span>
        <span className="absolute bottom-3 left-0">Waiting</span>
        <div className="relative grid grid-cols-12" onMouseLeave={() => setFocus(null)}>
          <svg aria-hidden className="pointer-events-none absolute inset-x-0 top-[10px] h-[144px] w-full" viewBox="0 0 1200 144" preserveAspectRatio="none">
            {start > 0 && <rect x={100 * start} width={100 * (n-start)} height={144} fill={blue} opacity=".06" />}
            {[0,1,2,3,4].map(t => <path key={t} d={"M0 " + y(t * top / 4) + "h1200"} stroke="var(--md-line)" />)}
            {trend.map((w, i) => {
              const prev = trend[i-1];
              if (w.median_hours == null || w.p90_hours == null) return null;
              const x = 100 * i + 50;
              const a = y(w.median_hours), b = y(w.p90_hours);
              const from = prev?.median_hours == null || prev.p90_hours == null ? null : [y(prev.median_hours), y(prev.p90_hours)];
              return <g key={w.week}>
                {from && <>
                  <polygon points={[x-100,from[0],x-100,from[1],x,b,x,a].join(" ")} fill={blue} opacity=".12" />
                  <line x1={x-100} y1={from[0]} x2={x} y2={a} stroke={blue} strokeWidth={2.5} />
                  <line x1={x-100} y1={from[1]} x2={x} y2={b} stroke={edge} strokeWidth={1.5} />
                </>}
                <ellipse cx={x} cy={a} rx={5} ry={3} fill={blue} />
                <ellipse cx={x} cy={b} rx={4} ry={2.5} fill={edge} />
              </g>;
            })}
            {target != null && <path d={"M0 " + y(target) + "h1200"} stroke="var(--md-warn-strong)" strokeDasharray="5 5" />}
          </svg>
          {trend.map((w, i) => <div key={w.week} className={cn("relative text-center", focus === i && "bg-action/5")}
            onMouseEnter={() => setFocus(i)} onFocus={() => setFocus(i)} onBlur={() => setFocus(null)}>
            <button type="button" className="flex h-[224px] w-full flex-col items-center justify-end hover:text-action" disabled={!w.count}
              onClick={() => onWeek(w)} aria-label={w.label + ", " + w.count + " arrivals, median " + hours(w.median_hours) + ", p90 " + hours(w.p90_hours)}>
              <span className="w-2/5 rounded-t-sm bg-action/30" style={{ height: 24 * w.count / peak }} />
              <span className="num leading-5">{w.count}</span>
              <span className={cn("leading-6", i >= start && "font-semibold text-ink")}>{w.label}</span>
            </button>
            <button type="button" className="num min-h-10 w-full font-semibold text-action hover:underline disabled:text-muted-ink" disabled={!w.still_waiting}
              aria-label={w.still_waiting + " waiting from week of " + w.label} onClick={() => onWaiting(w)}>{w.still_waiting || "–"}</button>
          </div>)}
        </div>
      </div>
    </div>
  </>;
}
