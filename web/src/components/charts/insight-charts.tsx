"use client";

import { useState } from "react";
import {
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import type { Schemas } from "@/lib/api";
import { drawIn } from "@/lib/motion";
import { CHART, ChartTooltip, LegendDot, axisProps, useChartColors } from "./chart-panel";

type Week = Schemas["WeekRow"];

/** 1. Arrivals (bars, left axis) and median hours to first review (line, right axis), launch marker. */
export function WaitsCombo({ weeks, onBar, unit }: { weeks: Week[]; onBar: (w: Week) => void; unit: string }) {
  const c = useChartColors();
  const ax = axisProps(c);
  const launch = weeks.find((w) => w.after_launch)?.label;
  const data = weeks.map((w) => ({ ...w, "MRs arrived": w.arrived, "Median to first review": w.median_hours }));
  return (
    <>
      <div className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-muted-ink">
        {/* Text audit: short legend; the long names are in the tooltip and the "?". */}
        <LegendDot color={CHART.before}>Before launch</LegendDot>
        <LegendDot color={CHART.after}>After</LegendDot>
        <LegendDot color={CHART.spike}>Spike</LegendDot>
        <span title={`Median ${unit} to first review, right axis`}><LegendDot color={CHART.action}>Median wait</LegendDot></span>
      </div>
      <div ref={drawIn("waits")} className="h-[260px]">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data} margin={{ top: 16, right: 4, left: -16, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke={c.grid} />
            <XAxis dataKey="label" {...ax} interval={1} />
            <YAxis yAxisId="n" {...ax} allowDecimals={false} />
            <YAxis yAxisId="h" orientation="right" {...ax} unit=" h" />
            <Tooltip cursor={{ fill: c.subtle }} content={<ChartTooltip unit={{ "Median to first review": "h" }} />} />
            <Bar yAxisId="n" dataKey="MRs arrived" radius={[4, 4, 0, 0]} isAnimationActive={false} onClick={(_, i) => onBar(weeks[i])} className="cursor-pointer">
              {weeks.map((w) => (
                <Cell key={w.label} fill={w.spike ? c.spike : w.after_launch ? c.after : c.before} />
              ))}
            </Bar>
            <Line yAxisId="h" dataKey="Median to first review" stroke={c.action} strokeWidth={2.5} dot={{ r: 3, fill: c.action }} isAnimationActive={false} connectNulls />
            {launch ? (
              <ReferenceLine yAxisId="n" x={launch} stroke={c.action} strokeDasharray="5 5" label={{ value: "Launch", position: "insideTopLeft", fill: c.ink, fontSize: 11 }} />
            ) : null}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </>
  );
}

const WHO: Record<string, string> = {
  opened_to_assigned: "MergeDuty",
  assigned_to_review: "Our reviewers",
  waiting_on_author: "Authors",
  review_to_merge: "Authors (merge after approval)",
};

/** 2. Where does the time go: median working hours per stage. */
export function StageBars({ stages }: { stages: Schemas["StageRow"][] }) {
  const max = Math.max(0.1, ...stages.map((s) => s.median_hours ?? 0));
  return (
    <ul className="space-y-3.5">
      {stages.map((s) => (
        <li key={s.key}>
          <div className="text-[13px] font-medium text-ink" title={`${WHO[s.key]} · ${s.count} MRs`}>{s.label}</div>
          <div className="mt-1.5 flex items-center gap-2.5">
            <div className="h-2.5 flex-1 rounded-full bg-subtle">
              <div
                className="h-2.5 rounded-full"
                style={{
                  width: `${Math.max(2, ((s.median_hours ?? 0) / max) * 100)}%`,
                  background: s.key === "waiting_on_author" || s.key === "review_to_merge" ? CHART.action : CHART.after,
                }}
              />
            </div>
            <span className="num w-14 shrink-0 text-right text-[13px] font-semibold">
              {s.median_hours === null ? "n/a" : `${s.median_hours} h`}
            </span>
          </div>
        </li>
      ))}
    </ul>
  );
}

/** 8. Share of MRs first-reviewed within the target this week (only once a target exists). */
export function TargetGauge({ share }: { share: number }) {
  const r = 80;
  const len = Math.PI * r;
  return (
    <svg viewBox="0 0 200 112" className="mx-auto block w-[220px]" role="img" aria-label={`${Math.round(share * 100)} percent within target`}>
      <path d="M20 100 A80 80 0 0 1 180 100" fill="none" stroke="var(--md-subtle)" strokeWidth="18" strokeLinecap="round" />
      <path
        d="M20 100 A80 80 0 0 1 180 100"
        fill="none"
        stroke={share >= 0.8 ? "var(--md-good)" : "var(--md-warn-strong)"}
        strokeWidth="18"
        strokeLinecap="round"
        strokeDasharray={`${len * share} ${len}`}
      />
      <text x="100" y="92" textAnchor="middle" className="num" fill="var(--md-ink)" fontSize="26" fontWeight="700">
        {Math.round(share * 100)}%
      </text>
    </svg>
  );
}

/** 7. Arrival heatmap, weekday by hour (a CSS grid). */
export function ArrivalHeatmap({ heat }: { heat: Schemas["Heatmap"] }) {
  const max = Math.max(1, ...heat.grid.flat());
  return (
    <div className="overflow-x-auto">
      <div className="grid min-w-[520px] gap-1" style={{ gridTemplateColumns: `40px repeat(${heat.hours.length}, minmax(0, 1fr))` }}>
        <span />
        {heat.hours.map((h) => (
          <span key={h} className="num text-center text-[11px] text-muted-ink">
            {h}
          </span>
        ))}
        {heat.days.map((d, di) => (
          <div key={d} className="contents">
            <span className="self-center text-[12px] font-medium text-muted-ink">{d}</span>
            {heat.grid[di].map((v, hi) => {
              const t = v / max;
              return (
                <span
                  key={hi}
                  title={`${d} ${heat.hours[hi]}:00, ${v} MRs`}
                  // Text audit: colour only; the count is on hover and for screen readers.
                  role="img"
                  aria-label={`${d} ${heat.hours[hi]}:00, ${v} MRs`}
                  className="h-8 rounded-sm"
                  style={{ background: v ? `color-mix(in oklab, var(--md-blue) ${Math.round(12 + t * 88)}%, var(--md-panel))` : "var(--md-subtle)" }}
                />
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}

/** 6. First reviews per engineer with the fair-share band (pool average plus or minus one). */
/** The load chart's legend, moved into its "?" (text audit). */
export function loadNote(load: Schemas["LoadView"]): string {
  return `Outlined band: fair share ${load.band_low} to ${load.band_high} (within 25% of the average ${load.average}). Orange: outside it for 2 or more weeks. First reviews in the period; visible to each person and managers only.`;
}

export function LoadBars({ load }: { load: Schemas["LoadView"] }) {
  const max = Math.max(load.band_high, ...load.rows.map((r) => r.first_reviews), 1);
  const pct = (v: number) => `${(v / max) * 100}%`;
  return (
    <ul className="space-y-2">
      {load.rows.map((r) => {
        const inside = !r.needs_attention;
        return (
          <li key={r.person.id} className="flex items-center gap-2.5 text-[13px]">
            <span className="w-9 shrink-0 font-semibold">{r.person.name}</span>
            <div className="relative h-3 flex-1 rounded-full bg-subtle">
              <div className="h-3 rounded-full" style={{ width: pct(r.first_reviews), background: inside ? CHART.action : CHART.attention }} />
              <div
                className="absolute -inset-y-1 rounded-sm border-x-2 border-navy/60 bg-navy/5 dark:border-blue-4/70"
                style={{ left: pct(load.band_low), width: pct(load.band_high - load.band_low) }}
                aria-hidden
              />
            </div>
            <span className="num w-[86px] shrink-0 text-right text-muted-ink">
              {r.first_reviews}
              {r.out_days ? ` · ${r.out_days} d out` : ""}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

export function RiskWeeks({ weeks }: { weeks: Schemas["RiskWeek"][] }) {
  const c = useChartColors();
  const ax = axisProps(c);
  const data = weeks.map((w) => ({ label: w.label, Critical: w.critical, High: w.high, Medium: w.medium, Undeclared: w.undeclared }));
  return (
    <>
      <div className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-muted-ink">
        <LegendDot color="var(--md-navy)">Critical</LegendDot>
        <LegendDot color={CHART.action}>High</LegendDot>
        <LegendDot color={CHART.after}>Medium</LegendDot>
        <LegendDot color="var(--md-bad)">Undeclared (marker)</LegendDot>
      </div>
      <div ref={drawIn("risk")} className="h-[200px]">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data} margin={{ top: 8, right: 4, left: -20, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke={c.grid} />
            <XAxis dataKey="label" {...ax} />
            <YAxis {...ax} allowDecimals={false} />
            <Tooltip content={<ChartTooltip unit={{}} />} cursor={{ fill: c.subtle }} />
            <Bar dataKey="Critical" stackId="r" fill={c.navy} isAnimationActive={false} />
            <Bar dataKey="High" stackId="r" fill={c.action} isAnimationActive={false} />
            <Bar dataKey="Medium" stackId="r" fill={c.after} radius={[4, 4, 0, 0]} isAnimationActive={false} />
            <Line dataKey="Undeclared" stroke="transparent" dot={{ r: 5, fill: c.bad, stroke: c.panel, strokeWidth: 2 }} isAnimationActive={false} />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </>
  );
}

/** 5. Missing fields: share of MRs missing each field before launch vs the last 4 weeks, sorted (audit 7 Dec). */
export function FieldBars({ rates }: { rates: Schemas["FieldRate"][] }) {
  const [all, setAll] = useState(false);
  // Text audit: the 4 fields that moved most; the rest under "Show all".
  const moved = [...rates].sort((a, b) => Math.abs(b.before - b.recent) - Math.abs(a.before - a.recent));
  const shown = all ? rates : rates.filter((r) => moved.slice(0, 4).includes(r));
  const max = Math.max(0.01, ...rates.flatMap((r) => [r.before, r.recent]));
  const pct = (v: number) => `${Math.round(v * 100)}%`;
  return (
    <>
      <div className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-muted-ink">
        <LegendDot color={CHART.before}>Before launch</LegendDot>
        <LegendDot color={CHART.blue4}>Last 4 weeks</LegendDot>
      </div>
      <ul className="space-y-2.5">
        {shown.map((r) => (
          <li key={r.field} className="grid grid-cols-[150px_minmax(0,1fr)_88px] items-center gap-3 text-[13px]">
            <span className={r.field === "expected_destroys" ? "font-semibold text-ink" : "text-ink"}>{r.label}</span>
            <div className="space-y-1">
              <div className="h-1.5 rounded-full" style={{ width: `${(r.before / max) * 100}%`, background: CHART.before, minWidth: 2 }} />
              <div
                className="h-2.5 rounded-full"
                style={{ width: `${(r.recent / max) * 100}%`, background: r.field === "expected_destroys" ? CHART.action : CHART.blue4, minWidth: 2 }}
              />
            </div>
            <span className="num text-right text-[12px] text-muted-ink">
              {pct(r.before)} → <strong className="text-ink">{pct(r.recent)}</strong>
            </span>
          </li>
        ))}
      </ul>
      {rates.length > 4 ? (
        <button type="button" onClick={() => setAll(!all)} className="md-hit mt-2 text-[13px] font-semibold text-action">
          {all ? "Show 4" : `Show all ${rates.length}`}
        </button>
      ) : null}
    </>
  );
}
