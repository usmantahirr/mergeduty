"use client";

import { CalendarDays, ChevronLeft, ChevronRight, X } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";

import { bounds, defaultPeriod, type Period, periods, plus, validDate } from "@/components/rotation/period";
import { PlanDialog, describe, type Edit } from "@/components/rotation/plan-dialog";
import { ErrorState, Loading, PageHeader, Panel, PanelHeader } from "@/components/md/bits";
import { DayList } from "@/components/rotation/day-list";
import { DayPanel, dayLabel } from "@/components/rotation/day-panel";
import { MarkOutDialog } from "@/components/rotation/mark-out";
import { Timeline } from "@/components/rotation/timeline";
import { can, useMe } from "@/components/shell/providers";
import { Button } from "@/components/ui/button";
import { api, unwrap, useApiQuery } from "@/lib/api";
import { cn } from "@/lib/utils";

type View = "timeline" | "list";

function useNarrow(): boolean {
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 1023px)");
    const on = () => setNarrow(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return narrow;
}

/** The person's own view choice, stored in this browser and saved only when they click the switch. */
function useSavedView(person: string | null): [View | null, (v: View) => void] {
  const key = `mergeduty.rotation.view.${person ?? "anon"}`;
  const [saved, setSaved] = useState<View | null>(null);
  useEffect(() => {
    try {
      const v = localStorage.getItem(key);
      setSaved(v === "timeline" || v === "list" ? v : null);
    } catch {
      setSaved(null);
    }
  }, [key]);
  const save = (v: View) => {
    setSaved(v);
    try {
      localStorage.setItem(key, v);
    } catch {
      // ignore
    }
  };
  return [saved, save];
}

type Summary = "coverage" | "checks" | "out" | "load";
const inRange = (x: string, a: string, b: string) => x < a ? a : x > b ? b : x;

function RotationInner() {
  const me = useMe();
  const router = useRouter();
  const params = useSearchParams();
  const narrow = useNarrow();
  const person = me?.person?.id ?? null;
  const [saved, saveView] = useSavedView(person);
  const today = me?.now.slice(0, 10) ?? "";
  const requested = params.get("date") ?? "";
  const legacy = (params.get("month") ?? "") + "-01";
  const editable = can(me, "rotation.reassign");
  const periodParam = params.get("period");
  const period: Period = periodParam && Object.hasOwn(periods, periodParam) ? periodParam as Period :
    validDate(legacy) ? "month" : defaultPeriod(editable);
  const max = today ? plus(today, 120) : "";
  const min = today ? plus(today, -90) : "";
  const selected = inRange(validDate(requested) ? requested : validDate(legacy) ? legacy : today, min, max);
  const startParam = params.get("start") ?? "";
  const anchor = validDate(startParam) && selected >= startParam && selected <= bounds(startParam, period).end ? startParam : selected;
  const range = bounds(anchor || "2000-01-01", period);
  const start = range.start < min ? min : range.start;
  const end = range.end > max ? max : range.end;
  const q = useApiQuery(["rotation", start, end], () => unwrap(api.GET("/api/rotation/days", {
    params: { query: { start, end } },
  })), { enabled: !!today });
  const upcoming = useApiQuery(["rotation", today, max], () => unwrap(api.GET("/api/rotation/days", {
    params: { query: { start: today, end: max } },
  })), { enabled: !!today && editable });
  const [sheet, setSheet] = useState(() => validDate(requested) && !params.has("period"));
  useEffect(() => { if (!narrow && window.matchMedia("(min-width: 1024px)").matches) setSheet(false); }, [narrow]);
  const [mine, setMine] = useState(false);
  const [filter, setFilter] = useState<Summary | null>(null);
  const [review, setReview] = useState<Edit[] | null>(null);
  const [markOut, setMarkOut] = useState<string | null>(params.get("action") === "mark-out" ? selected : null);
  const [draft, setDraft] = useState<Edit[]>([]);
  const storage = "mergeduty.planner." + person;
  useEffect(() => {
    if (!editable) return;
    try {
      const stored = JSON.parse(sessionStorage.getItem(storage) ?? "null");
      if (Array.isArray(stored) && stored.every(e => validDate(e.day))) setDraft(stored);
    } catch { /* Session storage may be unavailable. */ }
  }, [storage, editable]);
  function saveDraft(next: Edit[]) {
    setDraft(next);
    try { sessionStorage.setItem(storage, JSON.stringify(next)); } catch { /* Keep the in-memory draft. */ }
  }
  if (q.error) return <ErrorState error={q.error} />;
  const data = q.data;
  if (!data || !me) return <Loading rows={5} />;
  const view = saved ?? (narrow || period === "quarter" ? "list" : data.size_view);
  const inPool = data.pool.some(p => p.id === person);
  const unreadable = new Set(data.calendar_unreadable);
  const missing = data.days.filter(d => d.is_workday && d.is_past && !d.source);
  const visible = data.days.filter(d => !missing.includes(d));
  const workdays = visible.filter(d => d.is_workday);
  const assigned = workdays.filter(d => !d.understaffed && !d.clash.length && !d.declined?.length);
  const gaps = workdays.filter(d => !d.is_past && !assigned.includes(d));
  const checks = workdays.filter(d => !d.is_past && d.unverified.some(pid => !d.declined?.includes(pid)));
  const absences = workdays.filter(d => d.out.length);
  const due = workdays.find(d => !d.is_past && (d.master?.id === person || d.secondary?.id === person));
  const checkCount = checks.reduce((n, d) => n + d.unverified.filter(pid => !d.declined?.includes(pid)).length, 0);
  const awayDays = absences.length;
  const summary: [Summary, string, string, boolean][] = [
    ["coverage", "Coverage", gaps.length ? gaps.length + (gaps.length === 1 ? " day needs cover" : " days need cover") : workdays.length ? assigned.length + " of " + workdays.length + " days assigned" : "No recorded shifts", !!gaps.length],
    ["checks", "Availability", checkCount + (checkCount === 1 ? " shift to check" : " shifts to check"), !!checks.length],
    ["out", "Time off", new Set(absences.flatMap(d => d.out.map(o => o.id))).size + " away · " + awayDays + (awayDays === 1 ? " day" : " days"), false],
    ["load", "Workload", data.fairness.filter(f => (f.open_mrs ?? 0) >= data.limit).length + " at limit now · " + data.fair_share + " target", false],
  ];
  const filtered = filter === "coverage" && gaps.length ? gaps : filter === "checks" ? checks : filter === "out" ? absences : visible;
  const days = mine ? filtered.filter(d => d.master?.id === person || d.secondary?.id === person) : filtered;
  const day = days.find(d => d.date === selected) ?? days.find(d => d.is_workday);
  const go = (date: string, periodNext = period, rangeStart = start, focus = false) => {
    const next = new URLSearchParams({ period: periodNext, date });
    if (periodNext === "fortnight") next.set("start", rangeStart);
    if (!focus) {setFilter(null);setMine(false);setSheet(false);}
    router.replace("/rotation?" + next, { scroll: false });
    if (focus && narrow) setSheet(true);
  };
  const shift = (delta: number) => {
    const next = bounds(anchor, period, delta);
    go(inRange(next.start, min, max), period, next.start);
  };
  const select = (d: string) => go(d, period, range.start, true);
  const panel = day && <DayPanel key={day.date + ":" + data.version + ":" + draft.length}
    narrow={narrow} sheet={sheet} setSheet={setSheet} day={day} data={data} choices={upcoming.data?.days ?? data.days}
    editable={editable} onMarkOut={setMarkOut} onReview={setReview} />;
  const draftDates = draft.flatMap(e => e.other ? [e.day, e.other] : [e.day]);
  return <div className="flex min-w-0 flex-col gap-5">
    <PageHeader title="Rotation" sub={data.rotation_name + " · " + data.time_zone}>
      {due && <Button variant="ghost" onClick={() => {setMine(false);setFilter(null);select(due.date);}}>My next shift · {dayLabel(due.date)}</Button>}
      {(can(me,"rotation.mark_out") || can(me,"rotation.mark_out_self")) && <Button onClick={() => setMarkOut(day && day.date >= today ? day.date : today)}>
        {can(me,"rotation.mark_out") ? "Mark someone out" : "Mark myself out"}
      </Button>}
    </PageHeader>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex flex-wrap items-center gap-1">
        <Button size="sm" variant="outline" aria-label="Previous period" disabled={start <= min} onClick={() => shift(-1)}><ChevronLeft /></Button>
        <h2 className="num px-1 text-[15px] font-semibold sm:px-3">{range.title}</h2>
        <Button size="sm" variant="outline" aria-label="Next period" disabled={end >= max} onClick={() => shift(1)}><ChevronRight /></Button>
        <Button size="sm" variant="ghost" onClick={() => go(today,period,today)}>Today</Button>
      </div>
      <div className="rotation-switch" role="group" aria-label="Planning period">
        {(Object.keys(periods) as Period[]).map(p => <button key={p} aria-pressed={p === period}
          onClick={() => go(day?.date ?? selected, p, day?.date ?? selected)}>{periods[p]}</button>)}
      </div>
    </div>
    {(start !== range.start || end !== range.end) && <p className="t-helper">Showing the available schedule from {dayLabel(start)} to {dayLabel(end)}. Planning extends 120 days ahead.</p>}
    <section className="rotation-summary" aria-label="Coverage in selected period">
      {summary.map(([key,title,value,warn]) => <button type="button" key={key} aria-pressed={filter === key} onClick={() => {
        setFilter(filter === key ? null : key);setMine(false);
      }}>
        <span className="text-[13px] text-muted-ink">{title}</span>
        <strong className={cn("text-[15px] font-semibold", warn && (key === "coverage" ? "text-bad" : "text-warn"))}>{value}</strong>
      </button>)}
    </section>
    {filter === "load" && <Panel>
      <PanelHeader help="rotation.fairness" title="Duty distribution" meta={"Fair share · " + data.fair_share + " on duty"} />
      <div className="overflow-x-auto"><table className="w-full text-right text-[13px] whitespace-nowrap">
        <thead className="text-muted-ink"><tr>{["Reviewer","On duty","Backup","Days out","Open now"].map(h => <th key={h} className="px-4 py-2 font-medium first:text-left">{h}</th>)}</tr></thead>
        <tbody>{data.fairness.map(f => <tr key={f.person.id} className="num border-t border-line-soft [&>td]:px-4 [&>td]:py-2">
          <td className="text-left">{f.person.full_name}</td><td>{f.master}</td><td>{f.secondary}</td><td>{f.out_days}</td>
          <td className={(f.open_mrs ?? 0) >= data.limit ? "font-semibold text-warn" : ""}>{f.open_mrs} / {data.limit}</td>
        </tr>)}</tbody>
      </table></div>
    </Panel>}
    {editable && !!draft.length && <section className="rounded-lg border border-line bg-tint p-4 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <strong className="mr-auto font-semibold">Draft · {draftDates.length} dates</strong>
        <Button size="sm" variant="outline" onClick={() => saveDraft([])}>Discard</Button>
        <Button size="sm" onClick={() => setReview([])}>Review draft</Button>
      </div>
      <p className="my-2 text-[13px]">Saved in this tab. The calendar shows published assignments.</p>
      {draft.map((e,i) => <div key={e.day} className="flex items-center justify-between gap-1 text-[13px]">
        {describe(e)}{e.kind === "set" && " · " + [e.master,e.secondary].map(id => data.pool.find(p => p.id === id)?.name ?? id).join(" / ")}
        <Button size="icon-sm" variant="ghost" aria-label={"Remove " + describe(e)} onClick={() => saveDraft(draft.filter((_,idx) => i !== idx))}><X /></Button>
      </div>)}
    </section>}
    <div className="flex flex-wrap items-center gap-3">
      <div role="group" aria-label="View" className="rotation-switch">
        {(["timeline","list"] as const).map(v => <button key={v} aria-pressed={view === v} onClick={() => saveView(v)}>{v === "timeline" ? "Timeline" : "List"}</button>)}
      </div>
      {inPool && <button className="text-[13px] font-medium text-action" aria-pressed={mine} onClick={() => {setMine(!mine);setFilter(null);}}>{mine ? "Show everyone" : "My days"}</button>}
      {filter && <button className="flex items-center gap-1 text-[13px] text-action" onClick={() => setFilter(null)}>{summary.find(s => s[0] === filter)?.[1]} <X size={14} /></button>}
      <label className="ml-auto flex max-w-full items-center gap-2 text-[13px] text-muted-ink">
        <CalendarDays size={16} /><input type="date" aria-label="Jump to date" className="min-w-0 rounded-md border border-line bg-panel p-2 text-ink"
          min={min} max={max} value={day?.date ?? selected} onChange={e => {
            const v = e.target.value;
            if (validDate(v) && v >= min && v <= max) go(v, period, v);
          }} />
      </label>
    </div>
    {!!missing.length && <p className="t-helper">{missing.length} past working days without saved assignments are excluded from this view.</p>}
    {upcoming.error && <p role="alert" className="text-warn">Other dates couldn’t load. Only dates in this period are available for swaps.</p>}
    {!days.some(d => d.is_workday) ? <p className="dawn-empty">No matching duty days in this period.</p> :
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_clamp(308px,29vw,340px)]">
        <Panel className="min-w-0 overflow-hidden">
          <PanelHeader help="rotation.calendar" title={view === "timeline" ? "Duty calendar" : "Duty days"} meta={days.filter(d => d.is_workday).length + " working days"} />
          {view === "timeline" ? <Timeline
            key={start + end + filter + String(mine)}
            days={days} people={mine ? data.pool.filter(p => p.id === person) : data.pool}
            selected={day?.date ?? null} onSelect={select} editable={editable} unreadable={unreadable}
            fair={filter && filter !== "load" ? [0,days.length] : [data.range_fair[0] ?? 0,data.range_fair[1] ?? 0]}
            onMove={m => setReview([{kind:m.role,day:m.from,other:m.to}])} /> :
            <DayList days={days} selected={day?.date ?? null} onSelect={select} unreadable={unreadable}
              canManage={can(me,"read.connections")} mine={mine ? person : null}
              unreadableNames={data.pool.filter(p => days.some(d => !d.is_past && d.unverified.includes(p.id))).map(p => p.name)} />}
        </Panel>
        {panel}
      </div>}
    {editable && review && <PlanDialog edits={[...draft,...review]} onClose={() => setReview(null)}
      onStage={review.length ? () => {saveDraft([...draft,...review]);setReview(null);setSheet(false);} : undefined}
      onPublished={() => {saveDraft([]);setSheet(false);}} />}
    <MarkOutDialog open={markOut !== null} onOpenChange={o => !o && setMarkOut(null)} people={data.pool}
      fixedPerson={can(me,"rotation.mark_out") ? null : me.person} defaultDate={markOut || today} />
  </div>;
}

export default function RotationPage() {
  const me = useMe();
  return <Suspense fallback={<Loading rows={5} />}><RotationInner key={me?.role + ":" + me?.person?.id} /></Suspense>;
}
