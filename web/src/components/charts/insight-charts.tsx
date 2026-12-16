"use client";

import { useRef, useState } from "react";

import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { Schemas } from "@/lib/api";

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
          {heat.days.map(d => (
            <span key={d} className="t-meta leading-[14px]" style={{ height: CELL }}>
              {d}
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
