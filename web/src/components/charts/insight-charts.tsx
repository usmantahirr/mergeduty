"use client";

import { useRef, useState } from "react";

import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { Schemas } from "@/lib/api";
import { CHART, LegendDot } from "./chart-panel";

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

/**
 * 5. When do MRs arrive (Research 8 Dec: GitHub contribution-graph style). 5 weekdays × 10 hours of fixed 18 px squares,
 * no numbers; colour in 5 levels (0 = empty, 1–4 = quartiles of the non-zero counts). Tooltip and aria-label per
 * cell ("Fri 16:00 · 12 MRs · last 12 weeks"); the grid is one tab stop and the arrow keys move between cells. A small
 * tick above the grid marks the notify time at its true position.
 */
const CELL = 18;
const GAP = 3;

function levels(values: number[]): (v: number) => number {
  const nz = values.filter((v) => v > 0).sort((a, b) => a - b);
  if (!nz.length) return () => 0;
  const q = (p: number) => nz[Math.min(nz.length - 1, Math.floor(p * nz.length))];
  const [q1, q2, q3] = [q(0.25), q(0.5), q(0.75)];
  return (v) => (v <= 0 ? 0 : v <= q1 ? 1 : v <= q2 ? 2 : v <= q3 ? 3 : 4);
}

export function ArrivalHeatmap({ heat, period }: { heat: Schemas["Heatmap"]; period: string }) {
  const level = levels(heat.grid.flat());
  const [focus, setFocus] = useState<[number, number]>([0, 0]);
  const grid = useRef<HTMLDivElement>(null);
  const hh = (h: number) => String(h).padStart(2, "0");
  const label = (d: number, h: number) => `${heat.days[d]} ${hh(heat.hours[h])}:00 · ${heat.grid[d][h]} MRs · ${period}`;
  const [nh, nm] = heat.notify_at.split(":").map(Number);
  const first = heat.hours[0];
  const notifyX = nh >= first && nh < first + heat.hours.length ? (nh - first + nm / 60) * (CELL + GAP) : null;
  const move = (e: React.KeyboardEvent) => {
    const d: Record<string, [number, number]> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
    if (!d[e.key]) return;
    e.preventDefault();
    const next: [number, number] = [Math.min(4, Math.max(0, focus[0] + d[e.key][0])), Math.min(heat.hours.length - 1, Math.max(0, focus[1] + d[e.key][1]))];
    setFocus(next);
    grid.current?.querySelector<HTMLElement>(`[data-cell="${next[0]}-${next[1]}"]`)?.focus();
  };
  const width = heat.hours.length * (CELL + GAP) - GAP;
  return (
    <div className="flex w-fit flex-col gap-2">
      <div className="flex">
        <span className="w-9 shrink-0" />
        <div className="relative" style={{ width, height: 30 }}>
          {notifyX !== null ? (
            <span className="absolute top-0 flex -translate-x-1/2 flex-col items-center" style={{ left: notifyX }} aria-hidden>
              <span className="t-meta whitespace-nowrap">{heat.notify_at} message</span>
              <span className="mt-0.5 h-1.5 w-px bg-faint-ink" />
            </span>
          ) : null}
        </div>
      </div>
      <div className="flex">
        <span className="w-9 shrink-0" />
        <div className="flex" style={{ gap: GAP }}>
          {heat.hours.map((h, i) => (
            <span key={h} className="num t-meta text-left" style={{ width: CELL }}>
              {i % 2 === 0 ? hh(h) : ""}
            </span>
          ))}
        </div>
      </div>
      <div className="flex">
        <div className="flex w-9 shrink-0 flex-col" style={{ gap: GAP }}>
          {heat.days.map((d, i) => (
            <span key={d} className="t-meta leading-[18px]" style={{ height: CELL }}>
              {i % 2 === 0 ? d : ""}
            </span>
          ))}
        </div>
        <div ref={grid} role="grid" aria-label={`MRs by weekday and hour, ${period}`} onKeyDown={move} className="flex flex-col" style={{ gap: GAP }}>
          {heat.grid.map((row, d) => (
            <div key={d} role="row" className="flex" style={{ gap: GAP }}>
              {row.map((v, h) => {
                const lv = level(v);
                const isFocus = focus[0] === d && focus[1] === h;
                return (
                  <Tooltip key={h}>
                    <TooltipTrigger asChild>
                      <span
                        role="gridcell"
                        data-cell={`${d}-${h}`}
                        tabIndex={isFocus ? 0 : -1}
                        aria-label={label(d, h)}
                        onFocus={() => setFocus([d, h])}
                        className="rounded-[3px] outline-none focus-visible:ring-2 focus-visible:ring-action focus-visible:ring-offset-1"
                        style={{
                          width: CELL,
                          height: CELL,
                          background: lv ? `var(--md-heat-${lv})` : "var(--md-inset)",
                          boxShadow: lv ? undefined : "inset 0 0 0 1px var(--md-line)",
                        }}
                      />
                    </TooltipTrigger>
                    <TooltipContent>{label(d, h)}</TooltipContent>
                  </Tooltip>
                );
              })}
            </div>
          ))}
        </div>
      </div>
      <div className="t-meta flex items-center justify-end gap-1" aria-hidden>
        Less
        {[0, 1, 2, 3, 4].map((lv) => (
          <span
            key={lv}
            className="inline-block rounded-[3px]"
            style={{ width: 12, height: 12, background: lv ? `var(--md-heat-${lv})` : "var(--md-inset)", boxShadow: lv ? undefined : "inset 0 0 0 1px var(--md-line)" }}
          />
        ))}
        More
      </div>
    </div>
  );
}

/** The load chart's legend and rules, shown in its "?" (text audit). */
export function loadNote(load: Schemas["LoadView"]): string {
  return `The shaded column is the fair share, ${load.band_low}–${load.band_high} first reviews (within 25% of the average ${load.average}, rounded to whole reviews). Blue: inside it. Amber: above it. Grey: below it. A "wks" tag counts the weeks someone sat outside it; "d out" days explain a low number and are never a problem.`;
}

export type FairRow = { id: string; name: string; value: number; outDays?: number; weeksOutside?: number };

/**
 * Fair-share bars (load redesign 8 Dec), shared by Team overview › Load and Rotation › Next 30 days.
 * The band is a shaded column behind the bars, labelled at its top. Bar colour follows today's position (inside blue,
 * above amber, below grey); persistence is a small "2 wks" tag, and out-of-office days a grey "5 d out" tag.
 */
export function FairBars({ rows, lo, hi, label = "Fair share" }: { rows: FairRow[]; lo: number; hi: number; label?: string }) {
  const max = Math.max(hi, ...rows.map((r) => r.value), 1) * 1.12;
  const pct = (v: number) => `${(v / max) * 100}%`;
  return (
    <div className="relative pt-6">
      <div className="pointer-events-none absolute inset-y-0 right-0 left-12" aria-hidden>
        <div className="absolute inset-y-0 rounded-sm bg-ink/[0.08]" style={{ left: pct(lo), width: pct(hi - lo) }}>
          <span className="num t-meta absolute top-1 left-1/2 -translate-x-1/2 whitespace-nowrap">
            {label} {lo}–{hi}
          </span>
        </div>
      </div>
      <ul className="relative" aria-label={`${label} ${lo} to ${hi}`}>
        {rows.map((r) => {
          const pos = r.value > hi ? "above" : r.value < lo ? "below" : "inside";
          const color = pos === "above" ? "var(--md-warn-strong)" : pos === "below" ? "color-mix(in oklab, var(--md-ink) 35%, transparent)" : CHART.action;
          return (
            <li key={r.id} className="flex h-7 items-center text-[13px]">
              <span className="w-12 shrink-0 truncate font-medium text-ink">{r.name}</span>
              <div className="relative flex h-full flex-1 items-center">
                <div className="h-2.5 rounded-full" style={{ width: pct(Math.max(r.value, 0.15)), background: color }} />
                <span className="ml-2 flex items-center gap-1.5 whitespace-nowrap">
                  <span className="num text-[13px] font-semibold text-ink">{r.value}</span>
                  {r.outDays ? <span className="num rounded bg-subtle px-1.5 text-[11px] font-semibold text-muted-ink">{r.outDays} d out</span> : null}
                  {pos !== "inside" && (r.weeksOutside ?? 0) >= 2 ? (
                    <span className="num rounded bg-subtle px-1.5 text-[11px] font-semibold text-muted-ink" title={`Outside the fair share for ${r.weeksOutside} weeks`}>
                      {r.weeksOutside} wks
                    </span>
                  ) : null}
                  <span className="sr-only">{pos === "inside" ? "inside the fair share" : `${pos} the fair share`}</span>
                </span>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function LoadBars({ load }: { load: Schemas["LoadView"] }) {
  return (
    <>
      <FairBars
        lo={load.band_low}
        hi={load.band_high}
        rows={load.rows.map((r) => ({ id: r.person.id, name: r.person.name, value: r.first_reviews, outDays: r.out_days, weeksOutside: r.weeks_outside }))}
      />
      <p className="t-meta mt-3">Visible to each person and managers only.</p>
    </>
  );
}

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
