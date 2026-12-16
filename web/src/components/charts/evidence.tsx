import Link from "next/link";
import { useState } from "react";
import type { Schemas } from "@/lib/api";
import { Panel } from "@/components/md/bits";
import { HelpButton } from "@/components/md/help";
import type { useDrill } from "./chart-panel";
import { hours } from "./wait-trend";

export type Review = Schemas["ReviewEvidence"];
export type ReportProps = { data: Schemas["InsightsView"]; rows: Review[]; drill: ReturnType<typeof useDrill> };
export const rate = (n: number, base: number) => base ? Math.round(100 * n / base) + "%" : "—";
export const linkStyle = "font-medium text-action hover:underline disabled:text-muted-ink disabled:no-underline";
export function gaps(rows: Review[]) {
  const groups = new Map<string, Review[]>();
  for (const row of rows) for (const label of row.missing) {
    if (!groups.has(label)) groups.set(label, []);
    groups.get(label)!.push(row);
  }
  return [...groups].sort(([a,x],[b,y]) => y.length - x.length || a.localeCompare(b));
}

export function Bottlenecks({ data, rows, drill, manager }: ReportProps & { manager: boolean }) {
  const [mine, setMine] = useState(false);
  const scope = mine ? rows.filter(r => r.authored) : rows;
  const decided = scope.filter(r => r.first);
  const approved = decided.filter(r => r.first === "approve");
  const complete = scope.filter(r => !r.missing.length && r.first === "approve");
  const ranked = gaps(scope);
  const show = (title: string, reviews: Review[]) => drill.open({ title, reviews, clock: data.clock });
  return <>
    <Panel className="p-5">
      <div className="flex items-center gap-2">
        <h2 className="t-card">Time from ready to merge</h2><HelpButton id="insights.split" />
      </div>
      <p className="t-meta mt-1">Medians in {data.unit} for merged MRs. Each stage has its own median. The total measures the whole journey.</p>
      <div className="mt-4 grid gap-4 md:grid-cols-2">
        {data.split.map(bar => <div key={bar.key} className="rounded-lg border border-line-soft p-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <button disabled={!bar.n} className={linkStyle} onClick={() => show(bar.label, rows.filter(r => bar.ids.includes(r.id)))}>
              {bar.label} · {bar.n} MRs
            </button>
            <strong className="num text-xl">{hours(bar.total_hours)}</strong>
          </div>
          {bar.n ? <dl className="mt-3 space-y-1 text-[13px]">
            {bar.segments.map(s => <div key={s.key} className="flex justify-between gap-2">
              <dt className="text-muted-ink">{s.label}</dt><dd className="num">{hours(s.hours)}</dd>
            </div>)}
          </dl> : <p className="t-meta mt-2">No matching merges</p>}
        </div>)}
      </div>
    </Panel>
    <Panel className="p-5">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="t-card">What’s missing from submissions?</h2>
        <HelpButton id="insights.checklist" />
        <label className="ml-auto flex items-center gap-2 text-[13px]">
          <input type="checkbox" checked={mine} onChange={e => setMine(e.target.checked)} /> Authored by me
        </label>
      </div>
      <p className="mt-2 text-[13px] text-muted-ink">
        {scope.length} arrivals · <button className={linkStyle} disabled={!approved.length} onClick={() => show("Approved on first decision", approved)}>
          {approved.length} of {decided.length} decided MRs approved first
        </button> · {scope.length - decided.length} undecided
      </p>
      {ranked.length ? <ul className="my-4 divide-y divide-line-soft">
        {ranked.map(([label, group]) => <li key={label}>
          <button className="grid min-h-12 w-full grid-cols-[1fr_auto] items-center gap-4 text-left text-[13px] hover:bg-subtle sm:grid-cols-[1fr_2fr_7rem]"
            onClick={() => show("Missing " + label, group)}>
            <span className={linkStyle}>{label}</span>
            <span className="hidden rounded-full bg-inset sm:block"><span className="block h-1.5 rounded-full bg-action" style={{ width: rate(group.length, scope.length) }} /></span>
            <span className="num text-right">{group.length} of {scope.length} · {rate(group.length,scope.length)}</span>
          </button>
        </li>)}
      </ul> : <p className="my-4 text-sm">{scope.length ? "No recorded gaps." : "No submissions in this selection."}</p>}
      <div className="flex flex-wrap gap-4 text-[13px]">
        <button className={linkStyle} disabled={!complete.length} onClick={() => show("Complete and approved first", complete)}>
          {complete.length} complete first-pass examples
        </button>
        {manager && <Link className={linkStyle} href="/manage/fields">Edit required fields →</Link>}
      </div>
    </Panel>
  </>;
}
