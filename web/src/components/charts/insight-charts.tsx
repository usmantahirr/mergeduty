"use client";

import { useRef, useState } from "react";

import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { Schemas } from "@/lib/api";
import { CHART, LegendDot } from "./chart-panel";

/** A 12-week sparkline: grey before launch, blue since. Gaps where a week has no data. */
export function Sparkline({ values, launchIndex, label }: { values: (number | null)[]; launchIndex: number; label: string }) {
  const nums = values.filter((v): v is number => v != null);
  if (nums.length < 2) return <div className="h-7" />;
  const lo = Math.min(...nums);
  const hi = Math.max(...nums);
  const x = (i: number) => (values.length > 1 ? (i / (values.length - 1)) * 100 : 50);
  const y = (v: number) => 26 - (hi === lo ? 12 : ((v - lo) / (hi - lo)) * 24);
  const path = (from: number, to: number) => {
    let d = "";
    let pen = false;
    for (let i = from; i <= to && i < values.length; i++) {
      const v = values[i];
      if (v == null) {
        pen = false;
        continue;
      }
      d += `${pen ? "L" : "M"}${x(i).toFixed(1)} ${y(v).toFixed(1)} `;
      pen = true;
    }
    return d;
  };
  const cut = launchIndex < 0 ? values.length - 1 : launchIndex;
  return (
    <svg viewBox="0 0 100 28" preserveAspectRatio="none" className="h-7 w-full" role="img" aria-label={label}>
      {cut > 0 ? <path d={path(0, cut)} fill="none" stroke="var(--md-chart-before)" strokeWidth={1.5} vectorEffect="non-scaling-stroke" /> : null}
      {launchIndex >= 0 ? <path d={path(launchIndex, values.length - 1)} fill="none" stroke="var(--md-blue)" strokeWidth={2} vectorEffect="non-scaling-stroke" /> : null}
    </svg>
  );
}

/** Where the time goes: one stacked bar per kind of MR, same scale; the longest segment overall is full blue. */
export function SplitBars({ bars }: { bars: Schemas["SplitBarView"][] }) {
  const max = Math.max(0.1, ...bars.map((b) => b.total_hours ?? 0));
  const longest = Math.max(0, ...bars.flatMap((b) => b.segments.map((g) => g.hours ?? 0)));
  return (
    <ul className="space-y-4">
      {bars.map((b) => (
        <li key={b.key}>
          <div className="flex items-baseline justify-between text-[13px]">
            <span className="font-medium text-ink">
              {b.label} <span className="num text-muted-ink">· {b.n} MRs</span>
            </span>
            <span className="num font-semibold text-ink">{b.total_hours == null ? "n/a" : `${b.total_hours} h`}</span>
          </div>
          <div className="mt-1.5 flex gap-0.5" style={{ width: `${((b.total_hours ?? 0) / max) * 100}%`, minWidth: 8 }}>
            {b.segments.map((g) => {
              const full = (g.hours ?? 0) === longest && longest > 0;
              return (
                <div key={g.key} className="min-w-0" style={{ flex: `${Math.max(g.hours ?? 0, 0.05)} 1 0` }} title={`${g.label}: ${g.hours ?? "n/a"} h`}>
                  <div className="h-3 rounded-sm" style={{ background: full ? CHART.action : CHART.after }} />
                </div>
              );
            })}
          </div>
          <div className="num t-meta mt-1.5" data-words-skip>
            {b.segments.map((g, i) => (
              <span key={g.key}>
                {i ? " · " : ""}
                <span className={(g.hours ?? 0) === longest && longest > 0 ? "font-semibold text-ink" : undefined}>{g.label}</span> {g.hours ?? "n/a"} h
              </span>
            ))}
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Checklist: share of MRs missing each field, before launch (thin grey) against the last 4 weeks (blue). */
export function ChecklistBars({ rates }: { rates: Schemas["FieldRate"][] }) {
  // Research 8 Dec: worst field now first; a field that got worse carries a small amber up-arrow tag.
  const rows = [...rates].filter((r) => r.before || r.recent).sort((a, b) => b.recent - a.recent);
  const max = Math.max(0.01, ...rows.flatMap((r) => [r.before, r.recent]));
  const pct = (v: number) => `${Math.round(v * 100)}%`;
  return (
    <ul className="space-y-2.5">
      {rows.map((r) => {
        const worse = Math.round(r.recent * 100) > Math.round(r.before * 100);
        return (
          <li key={r.field} className="grid grid-cols-[minmax(0,170px)_minmax(0,1fr)_116px] items-center gap-3 text-[13px]">
            <span className="text-ink">{r.label}</span>
            <div className="space-y-1">
              <div className="h-1.5 rounded-full" style={{ width: `${(r.before / max) * 100}%`, background: CHART.before, minWidth: 2 }} />
              <div className="h-2.5 rounded-full" style={{ width: `${(r.recent / max) * 100}%`, background: CHART.action, minWidth: 2 }} />
            </div>
            <span className="num flex items-center justify-end gap-1 text-[12px] text-muted-ink">
              <span data-words-skip className="whitespace-nowrap">
                {pct(r.before)} → <strong className="text-ink">{pct(r.recent)}</strong>
              </span>
              {worse ? (
                <span className="rounded bg-warn-soft px-1 text-[11px] font-semibold text-warn" title="Got worse since launch">
                  <span aria-hidden>↑</span>
                  <span className="sr-only">worse</span>
                </span>
              ) : null}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/** Quality: undeclared destroys per week, caught (blue) and approved anyway (amber), plus two before/after facts. */
export function QualityCard({ q, launchIndex }: { q: Schemas["QualityView"]; launchIndex: number }) {
  const max = Math.max(1, ...q.weeks.map((w) => w.caught + w.approved_anyway));
  const share = ([x, n]: number[]) => (n ? `${Math.round((100 * x) / n)}%` : "n/a");
  return (
    <div className="grid gap-5 sm:grid-cols-[minmax(0,1fr)_220px]">
      <div>
        <div className="relative flex h-[72px] items-end gap-1" role="img" aria-label="Undeclared destroys per week, caught and approved anyway">
          {q.weeks.map((w, i) => (
            <div key={w.label} className="relative flex flex-1 flex-col justify-end gap-px" style={{ height: "100%" }} title={`${w.label}: ${w.caught} caught, ${w.approved_anyway} approved anyway`}>
              {i === launchIndex ? (
                // Same dashed launch marker as the wait trend, at the start of the launch week.
                <span aria-hidden className="absolute inset-y-0 -left-0.5 border-l border-dashed border-muted-ink" />
              ) : null}
              {w.approved_anyway ? <div className="rounded-t-sm" style={{ height: `${(w.approved_anyway / max) * 100}%`, background: CHART.attention }} /> : null}
              {w.caught ? <div className={w.approved_anyway ? "" : "rounded-t-sm"} style={{ height: `${(w.caught / max) * 100}%`, background: CHART.action }} /> : null}
              {!w.caught && !w.approved_anyway ? <div className="h-px bg-line" /> : null}
            </div>
          ))}
        </div>
        <div className="num t-meta mt-1 flex gap-1" data-words-skip>
          {q.weeks.map((w, i) => (
            <span key={w.label} className="flex flex-1 justify-center overflow-visible whitespace-nowrap">
              {i === launchIndex ? "Launch" : i % 2 === 0 && Math.abs(i - launchIndex) > 1 ? w.label : ""}
            </span>
          ))}
        </div>
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-muted-ink">
          <LegendDot color={CHART.action}>Caught</LegendDot>
          <LegendDot color={CHART.attention}>Approved anyway</LegendDot>
        </div>
      </div>
      <dl className="space-y-3 text-[13px]">
        <div>
          <dt className="text-muted-ink">Approved with fields missing</dt>
          <dd className="num font-semibold text-ink">
            {share(q.approved_missing_before)} → {share(q.approved_missing_after)}
          </dd>
        </div>
        <div>
          <dt className="text-muted-ink">High findings open at merge</dt>
          <dd className="num font-semibold text-ink">
            {q.high_open_before} → {q.high_open_after}
          </dd>
        </div>
      </dl>
    </div>
  );
}

/**
 * 5. When do MRs arrive (Research 8 Dec: GitHub contribution-graph style). 5 weekdays × 10 hours of fixed 18 px squares,
 * no numbers; colour in 5 levels (0 = empty, 1–4 = quartiles of the non-zero counts). Tooltip and aria-label per
 * cell ("Fri 16:00 · 12 MRs · last 12 weeks"); the grid is one tab stop and the arrow keys move between cells. A small
 * tick above the grid marks the notify time at its true position.
 */
const CELL = 14;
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
  const fmt = (v: number) => `${v.toFixed(1)} MR${v.toFixed(1) === "1.0" ? "" : "s"} a week on average`;
  const label = (d: number, h: number) => `${heat.days[d]} ${hh(heat.hours[h])}:00 · ${fmt(heat.grid[d][h])}`;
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
    <div className="flex w-fit flex-col gap-2" data-words-skip>
      {/* Research 8 Dec: the notify time sits on the hour row, as a 6 px caret at its true x with its time beside it. */}
      <div className="flex">
        <span className="w-9 shrink-0" />
        <div className="relative h-4" style={{ width }}>
          {heat.hours.map((h, i) => {
            const x = i * (CELL + GAP);
            const clash = notifyX !== null && x > notifyX - 22 && x < notifyX + 40;
            return i % 2 === 0 && !clash ? (
              <span key={h} className="num t-meta absolute top-0 leading-4" style={{ left: x }}>
                {hh(h)}
              </span>
            ) : null;
          })}
          {notifyX !== null ? (
            <span className="absolute top-0 flex items-center gap-1 leading-4" style={{ left: notifyX - 3 }} title={`${heat.notify_at} message`}>
              <span aria-hidden className="mt-2 h-0 w-0 border-x-[3px] border-t-[6px] border-x-transparent border-t-faint-ink" />
              <span className="num t-meta text-faint-ink">{heat.notify_at}</span>
            </span>
          ) : null}
        </div>
      </div>
      <div className="flex">
        <div className="flex w-9 shrink-0 flex-col" style={{ gap: GAP }}>
          {heat.days.map((d, i) => (
            <span key={d} className="t-meta leading-[14px]" style={{ height: CELL }}>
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
