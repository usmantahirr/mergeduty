"use client";

/**
 * The recharts charts (Insights waits, Team risk weeks and outcomes). Kept in their own module and loaded with
 * next/dynamic, so recharts stays out of every other page's bundle (performance pass, 8 Dec).
 */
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
import { Sankey } from "recharts";

import type { Schemas } from "@/lib/api";
import { drawIn } from "@/lib/motion";

import { CHART, ChartTooltip, LegendDot, axisProps, useChartColors } from "./chart-panel";

type Week = Schemas["WeekRow"];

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

