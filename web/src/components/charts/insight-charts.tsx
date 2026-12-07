"use client";

import {
  Area,
  AreaChart,
  Bar,
  BarChart,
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
import { CHART, ChartTooltip, LegendDot, axisProps } from "./chart-panel";

type Week = Schemas["WeekRow"];

/** 1. Arrivals (bars, left axis) and median hours to first review (line, right axis), launch marker. */
export function WaitsCombo({ weeks, onBar, unit }: { weeks: Week[]; onBar: (w: Week) => void; unit: string }) {
  const launch = weeks.find((w) => w.after_launch)?.label;
  const data = weeks.map((w) => ({ ...w, "MRs arrived": w.arrived, "Median to first review": w.median_hours }));
  return (
    <>
      <div className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-muted-ink">
        <LegendDot color={CHART.before}>MRs arrived before launch</LegendDot>
        <LegendDot color={CHART.after}>MRs arrived after launch</LegendDot>
        <LegendDot color={CHART.spike}>Spike week</LegendDot>
        <LegendDot color={CHART.action}>Median {unit} to first review (right axis)</LegendDot>
      </div>
      <div className="h-[260px]">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data} margin={{ top: 16, right: 4, left: -16, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke={CHART.grid} />
            <XAxis dataKey="label" {...axisProps} />
            <YAxis yAxisId="n" {...axisProps} allowDecimals={false} />
            <YAxis yAxisId="h" orientation="right" {...axisProps} unit=" h" />
            <Tooltip cursor={{ fill: "var(--md-subtle)" }} content={<ChartTooltip unit={{ "Median to first review": "h" }} />} />
            <Bar yAxisId="n" dataKey="MRs arrived" radius={[4, 4, 0, 0]} onClick={(_, i) => onBar(weeks[i])} className="cursor-pointer">
              {weeks.map((w) => (
                <Cell key={w.label} fill={w.spike ? CHART.spike : w.after_launch ? CHART.after : CHART.before} />
              ))}
            </Bar>
            <Line yAxisId="h" dataKey="Median to first review" stroke={CHART.action} strokeWidth={2.5} dot={{ r: 3, fill: CHART.action }} isAnimationActive={false} connectNulls />
            {launch ? (
              <ReferenceLine yAxisId="n" x={launch} stroke={CHART.action} strokeDasharray="5 5" label={{ value: "MergeDuty launched", position: "insideTopLeft", fill: CHART.ink, fontSize: 11 }} />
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
          <div className="flex items-baseline justify-between gap-2 text-[13px]">
            <span className="font-medium text-ink">{s.label}</span>
            <span className="num text-[12px] text-muted-ink">
              {WHO[s.key]} · {s.count} MRs
            </span>
          </div>
          <div className="mt-1.5 flex items-center gap-2.5">
            <div className="h-2.5 flex-1 rounded-full bg-subtle">
              <div
                className="h-2.5 rounded-full"
                style={{
                  width: `${Math.max(2, ((s.median_hours ?? 0) / max) * 100)}%`,
                  background: s.key === "waiting_on_author" || s.key === "review_to_merge" ? CHART.spike : CHART.action,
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

const BAND = [CHART.spike, CHART.action, CHART.blue4, CHART.after, CHART.tint2];

/** 5. Missing fields per MR per week, one band per field; expected destroys in orange. */
export function MissingArea({ weeks, fields }: { weeks: Week[]; fields: { key: string; label: string }[] }) {
  const ordered = [...fields].sort((a, b) => (a.key === "expected_destroys" ? -1 : b.key === "expected_destroys" ? 1 : 0));
  const data = weeks.map((w) => {
    const row: Record<string, number | string> = { label: w.label };
    for (const f of ordered) row[f.label] = w.arrived ? Math.round(((w.missing_by_field[f.key] ?? 0) / w.arrived) * 100) / 100 : 0;
    return row;
  });
  const launch = weeks.find((w) => w.after_launch)?.label;
  return (
    <>
      <div className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-muted-ink">
        {ordered.map((f, i) => (
          <LegendDot key={f.key} color={f.key === "expected_destroys" ? CHART.spike : BAND[(i % 4) + 1]}>
            {f.label}
          </LegendDot>
        ))}
      </div>
      <div className="h-[200px]">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data} margin={{ top: 8, right: 4, left: -20, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke={CHART.grid} />
            <XAxis dataKey="label" {...axisProps} />
            <YAxis {...axisProps} />
            <Tooltip content={<ChartTooltip unit={{}} />} />
            {ordered.map((f, i) => {
              const c = f.key === "expected_destroys" ? CHART.spike : BAND[(i % 4) + 1];
              return <Area key={f.key} type="monotone" dataKey={f.label} stackId="1" stroke={c} fill={c} fillOpacity={0.85} isAnimationActive={false} />;
            })}
            {launch ? <ReferenceLine x={launch} stroke={CHART.ink} strokeDasharray="4 4" /> : null}
          </AreaChart>
        </ResponsiveContainer>
      </div>
      <p className="num mt-1 text-[11px] text-muted-ink">Missing fields per MR, by week. Dashed line: launch.</p>
    </>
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
                  className="num flex h-8 items-center justify-center rounded-sm text-[11px] font-semibold"
                  style={{
                    background: v ? `color-mix(in oklab, var(--md-blue) ${Math.round(12 + t * 88)}%, var(--md-panel))` : "var(--md-subtle)",
                    color: t > 0.5 ? "var(--md-on-blue)" : "var(--md-ink)",
                  }}
                >
                  {v || ""}
                </span>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}

/** 6. First reviews per engineer with the fair-share band (pool average plus or minus one). */
export function LoadBars({ load }: { load: Schemas["LoadView"] }) {
  const max = Math.max(load.band_high, ...load.rows.map((r) => r.first_reviews), 1);
  const pct = (v: number) => `${(v / max) * 100}%`;
  return (
    <ul className="space-y-2">
      {load.rows.map((r) => {
        const inside = r.first_reviews >= load.band_low && r.first_reviews <= load.band_high;
        return (
          <li key={r.person.id} className="flex items-center gap-2.5 text-[13px]">
            <span className="w-9 shrink-0 font-semibold">{r.person.name}</span>
            <div className="relative h-3 flex-1 rounded-full bg-subtle">
              <div className="absolute inset-y-0 rounded-sm bg-tint-2/70" style={{ left: pct(load.band_low), width: pct(load.band_high - load.band_low) }} aria-hidden />
              <div className="relative h-3 rounded-full" style={{ width: pct(r.first_reviews), background: inside ? CHART.action : CHART.spike }} />
            </div>
            <span className="num w-[86px] shrink-0 text-right text-muted-ink">
              {r.first_reviews}
              {r.out_days ? ` · ${r.out_days} d out` : ""}
            </span>
          </li>
        );
      })}
      <li className="num pt-1 text-[11px] text-muted-ink">
        Shaded band: fair share {load.band_low} to {load.band_high} (pool average {load.average} ± 1). Orange: outside it.
      </li>
    </ul>
  );
}

export function RiskWeeks({ weeks }: { weeks: Schemas["RiskWeek"][] }) {
  const data = weeks.map((w) => ({ label: w.label, Critical: w.critical, High: w.high, Medium: w.medium, Undeclared: w.undeclared }));
  return (
    <>
      <div className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-muted-ink">
        <LegendDot color="var(--md-navy)">Critical</LegendDot>
        <LegendDot color={CHART.action}>High</LegendDot>
        <LegendDot color={CHART.after}>Medium</LegendDot>
        <LegendDot color={CHART.spike}>Undeclared (marker)</LegendDot>
      </div>
      <div className="h-[200px]">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data} margin={{ top: 8, right: 4, left: -20, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke={CHART.grid} />
            <XAxis dataKey="label" {...axisProps} />
            <YAxis {...axisProps} allowDecimals={false} />
            <Tooltip content={<ChartTooltip unit={{}} />} cursor={{ fill: "var(--md-subtle)" }} />
            <Bar dataKey="Critical" stackId="r" fill="var(--md-navy)" />
            <Bar dataKey="High" stackId="r" fill={CHART.action} />
            <Bar dataKey="Medium" stackId="r" fill={CHART.after} radius={[4, 4, 0, 0]} />
            <Line dataKey="Undeclared" stroke="transparent" dot={{ r: 5, fill: CHART.spike, stroke: "var(--md-panel)", strokeWidth: 2 }} isAnimationActive={false} />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </>
  );
}

export { BarChart };
