"use client";

/**
 * The recharts charts (Insights waits, Team risk weeks and outcomes). Kept in their own module and loaded with
 * next/dynamic, so recharts stays out of every other page's bundle (performance pass, 8 Dec).
 */
import {
  Area,
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Sankey } from "recharts";

import type { Schemas } from "@/lib/api";
import { drawIn } from "@/lib/motion";

import { CHART, ChartTooltip, LegendDot, axisProps, useChartColors } from "./chart-panel";

type Week = Schemas["TrendWeek"];

/**
 * Wait trend (Insights rebuild): weekly median line, p90 as a band, launch and target lines, MRs per week as a grey
 * strip along the bottom (its own hidden scale, so no second axis). No legend; the "?" explains the marks.
 */
export function WaitTrend({ weeks, target, onWeek }: { weeks: Week[]; target?: number | null; onWeek: (w: Week) => void }) {
  const c = useChartColors();
  const ax = axisProps(c);
  const launch = weeks.find((w) => w.after_launch)?.label;
  const maxN = Math.max(1, ...weeks.map((w) => w.count));
  const data = weeks.map((w) => ({
    label: w.label,
    Median: w.median_hours,
    p90: w.median_hours != null && w.p90_hours != null ? [w.median_hours, w.p90_hours] : null,
    MRs: w.count,
  }));
  return (
    <div ref={drawIn("trend")} className="h-[150px]" data-words-skip>
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={data} margin={{ top: 14, right: 8, left: -16, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke={c.grid} />
          <XAxis dataKey="label" {...ax} interval="preserveStartEnd" />
          <YAxis yAxisId="h" {...ax} unit=" h" width={52} />
          <YAxis yAxisId="n" hide domain={[0, maxN * 4]} />
          <Tooltip
            cursor={{ fill: c.subtle }}
            content={({ active, payload, label }) => {
              if (!active || !payload?.length) return null;
              const w = weeks.find((x) => x.label === label);
              if (!w) return null;
              return (
                <div className="num rounded-md border border-line bg-panel px-3 py-2 text-[12px] text-ink shadow-sm">
                  <div className="mb-1 font-semibold">Week of {w.label}</div>
                  <div>Median {w.median_hours ?? "n/a"} h · p90 {w.p90_hours ?? "n/a"} h</div>
                  <div className="text-muted-ink">
                    {w.count} MRs{w.still_waiting ? `, ${w.still_waiting} still waiting` : ""}
                  </div>
                </div>
              );
            }}
          />
          <Bar yAxisId="n" dataKey="MRs" fill={c.before} radius={[2, 2, 0, 0]} isAnimationActive={false} onClick={(_, i) => onWeek(weeks[i])} className="cursor-pointer" />
          <Area yAxisId="h" dataKey="p90" fill={c.action} fillOpacity={0.14} stroke="none" isAnimationActive={false} connectNulls />
          <Line yAxisId="h" dataKey="Median" stroke={c.action} strokeWidth={2.5} dot={{ r: 2.5, fill: c.action }} isAnimationActive={false} connectNulls />
          {launch ? (
            <ReferenceLine yAxisId="h" x={launch} stroke={c.muted} strokeDasharray="4 4" label={{ value: "Launch", position: "insideTopLeft", fill: c.ink, fontSize: 11 }} />
          ) : null}
          {target ? (
            <ReferenceLine yAxisId="h" y={target} stroke={c.attention} strokeDasharray="4 4" label={{ value: `Target ${target} h`, position: "insideTopRight", fill: c.ink, fontSize: 11 }} />
          ) : null}
        </ComposedChart>
      </ResponsiveContainer>
    </div>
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

export function TeamSankey({ nodes, links }: { nodes: Schemas["SankeyNode"][]; links: Schemas["SankeyLink"][] }) {
  const c = useChartColors();
  const outcomeColor: Record<string, string> = {
    "Approved first time": c.action,
    "Information requested": c.spike,
    Escalated: c.navy,
  };
  if (!links.length) return <p className="text-[13px] text-muted-ink">No decided MRs in this period.</p>;
  return (
    <div ref={drawIn("team-flow")} className="h-[280px]">
      <ResponsiveContainer width="100%" height="100%">
        <Sankey
          data={{ nodes: nodes.map((n) => ({ name: n.name })), links }}
          nodePadding={18}
          nodeWidth={10}
          margin={{ top: 8, right: 160, bottom: 8, left: 8 }}
          link={{ stroke: c.after, strokeOpacity: 0.5 }}
          node={(props: { x: number; y: number; width: number; height: number; index: number; payload: { name: string } }) => {
            const { x, y, width, height, payload } = props;
            const isOutcome = payload.name in outcomeColor;
            return (
              <g>
                <rect x={x} y={y} width={width} height={height} fill={isOutcome ? outcomeColor[payload.name] : c.before} rx={2} />
                <text x={x + width + 6} y={y + height / 2} dy={4} fontSize={12} fill={c.ink}>
                  {payload.name}
                </text>
              </g>
            );
          }}
        >
          <Tooltip />
        </Sankey>
      </ResponsiveContainer>
    </div>
  );
}

