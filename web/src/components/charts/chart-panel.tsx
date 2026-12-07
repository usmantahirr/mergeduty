"use client";

import { useTheme } from "next-themes";
import { useEffect, useState } from "react";

import { Panel } from "@/components/md/bits";
import { HelpButton } from "@/components/md/help";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

/**
 * Every chart answers one question (Research chart brief): the question is the title, one computed sentence
 * answers it, and "Use it" says what to do. Chart card pattern adapted from BoardUI (MIT), see THIRD_PARTY.md.
 */
export function ChartPanel({
  question,
  answer,
  useIt,
  children,
  className,
  legend,
  help,
}: {
  help: import("@/help/registry").HelpId;
  question: string;
  answer: string;
  useIt?: string;
  children: React.ReactNode;
  className?: string;
  legend?: React.ReactNode;
}) {
  return (
    <Panel className={className}>
      <div className="flex flex-col gap-3 px-5 pt-4 pb-4">
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
          <h2 className="text-[15px] font-semibold text-ink">{question}</h2>
          <p className="num mt-1 text-[13px] leading-relaxed text-ink">{answer}</p>
          </div>
          <HelpButton id={help} />
        </div>
        {legend ? <div className="flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-muted-ink">{legend}</div> : null}
        <div className="min-w-0">{children}</div>
        {useIt ? (
          <p className="border-t border-line-soft pt-3 text-[12px] leading-relaxed text-muted-ink">
            <strong className="font-semibold text-ink">Use it:</strong> {useIt}
          </p>
        ) : null}
      </div>
    </Panel>
  );
}

export function LegendDot({ color, children, dashed }: { color: string; children: React.ReactNode; dashed?: boolean }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span
        className="inline-block h-2.5 w-2.5 rounded-sm"
        style={dashed ? { borderLeft: `2px dashed ${color}`, width: 2 } : { background: color }}
      />
      {children}
    </span>
  );
}

/** Clicking a bar opens the MRs behind it. */
export function useDrill() {
  const [drill, setDrill] = useState<{ title: string; ids: string[] } | null>(null);
  const node = (
    <Dialog open={!!drill} onOpenChange={(o) => !o && setDrill(null)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{drill?.title}</DialogTitle>
          <DialogDescription>{drill?.ids.length ?? 0} merge requests. Open one to see its detail.</DialogDescription>
        </DialogHeader>
        <ul className="max-h-[360px] divide-y divide-line-soft overflow-y-auto rounded-md border border-line">
          {drill?.ids.map((id) => {
            const [repo, iid] = id.split(/-(?=\d+$)/);
            return (
              <li key={id}>
                <a href={`?mr=${id}`} onClick={() => setDrill(null)} className="num flex items-center gap-2 px-3 py-2 text-[13px] no-underline hover:bg-subtle">
                  <span className="font-mono font-semibold">!{iid}</span>
                  <span className="text-muted-ink">{repo}</span>
                </a>
              </li>
            );
          })}
        </ul>
      </DialogContent>
    </Dialog>
  );
  return { open: setDrill, node };
}

const VARS = {
  action: "--md-blue",
  before: "--md-chart-before",
  after: "--md-blue-3",
  spike: "--md-chart-strong",
  attention: "--md-warn-strong",
  bad: "--md-bad",
  blue4: "--md-blue-4",
  tint2: "--md-tint-2",
  grid: "--md-line",
  ink: "--md-ink",
  muted: "--md-muted",
  navy: "--md-navy",
  panel: "--md-panel",
  subtle: "--md-subtle",
} as const;
export type ChartColors = Record<keyof typeof VARS, string>;

/** CSS variables don't work in SVG presentation attributes, so read the theme's colours as values. */
export function useChartColors(): ChartColors {
  const { resolvedTheme } = useTheme();
  const read = () => {
    const out = {} as ChartColors;
    const cs = typeof window === "undefined" ? null : getComputedStyle(document.documentElement);
    for (const [k, v] of Object.entries(VARS)) out[k as keyof ChartColors] = cs?.getPropertyValue(v).trim() || "#888";
    return out;
  };
  const [c, setC] = useState<ChartColors>(read);
  useEffect(() => {
    const t = setTimeout(() => setC(read()), 0);
    return () => clearTimeout(t);
  }, [resolvedTheme]);
  return c;
}

/** For HTML (not SVG) elements, CSS variables are fine. */
export const CHART = {
  action: "var(--md-blue)",
  before: "var(--md-chart-before)",
  after: "var(--md-blue-3)",
  spike: "var(--md-chart-strong)",
  attention: "var(--md-warn-strong)",
  blue4: "var(--md-blue-4)",
  tint2: "var(--md-tint-2)",
  grid: "var(--md-line)",
  ink: "var(--md-ink)",
  muted: "var(--md-muted)",
};

export function axisProps(c: ChartColors) {
  return { tick: { fill: c.muted, fontSize: 11 }, axisLine: { stroke: c.grid }, tickLine: false } as const;
}

export function ChartTooltip({ active, payload, label, unit }: { active?: boolean; payload?: { name?: string; value?: number | string; color?: string }[]; label?: string; unit?: Record<string, string> }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="num rounded-md border border-line bg-panel px-3 py-2 text-[12px] text-ink shadow-sm">
      <div className="mb-1 font-semibold">{label}</div>
      {payload.map((p) => (
        <div key={p.name} className="flex items-center gap-2">
          <span className="inline-block size-2 rounded-sm" style={{ background: p.color }} />
          <span className="text-muted-ink">{p.name}</span>
          <span className="ml-auto font-semibold">
            {p.value ?? "n/a"}
            {p.name && unit?.[p.name] ? ` ${unit[p.name]}` : ""}
          </span>
        </div>
      ))}
    </div>
  );
}
