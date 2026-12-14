"use client";

/**
 * Rotation (redesign 8 Dec): two views behind a switch, Timeline (people × days) and List (one row per day), with one
 * side panel for the selected day. Both views only render GET /api/rotation/days for the month, so a day's on-duty person and
 * backup always match between them and Today. The pool order is edited in Manage › People and pool, not here.
 *
 * Default view: the person's own saved choice (saved only when they click the switch); otherwise List on screens
 * under 1024 px or when the pool has more than `timeline_max_people` (rotation setting, 10), Timeline otherwise.
 */
import { ChevronDown } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";

import { FairBars } from "@/components/charts/insight-charts";
import { ErrorState, Loading, PageHeader, Panel, PanelHeader } from "@/components/md/bits";
import { ConfirmAction } from "@/components/md/confirm";
import { HelpButton } from "@/components/md/help";
import { DayList } from "@/components/rotation/day-list";
import { DayPanel, dayLabel } from "@/components/rotation/day-panel";
import { MarkOutDialog } from "@/components/rotation/mark-out";
import { type Move, Timeline } from "@/components/rotation/timeline";
import { can, useMe } from "@/components/shell/providers";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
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

function monthBounds(month: string): { start: string; end: string; title: string } {
  const [y, m] = month.split("-").map(Number);
  const start = new Date(Date.UTC(y, m - 1, 1));
  const end = new Date(Date.UTC(y, m, 0));
  return {
    start: start.toISOString().slice(0, 10),
    end: end.toISOString().slice(0, 10),
    title: start.toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }),
  };
}

function shiftMonth(month: string, n: number): string {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
}

function RotationInner() {
  const me = useMe();
  const router = useRouter();
  const params = useSearchParams();
  const narrow = useNarrow();
  const person = me?.person?.id ?? null;
  const [saved, saveView] = useSavedView(person);
  const todayIso = me?.now?.slice(0, 10) ?? "";
  const month = params.get("month") ?? todayIso.slice(0, 7);
  const bounds = month ? monthBounds(month) : null;
  const q = useApiQuery(
    ["rotation", month],
    () => unwrap(api.GET("/api/rotation/days", { params: { query: { start: bounds!.start, end: bounds!.end } } })),
    { enabled: !!bounds, keepPrevious: true },
  );
  const next30 = useApiQuery(["rotation"], () => unwrap(api.GET("/api/rotation/days")));
  const [selected, setSelected] = useState<string | null>(params.get("date"));
  const [sheet, setSheet] = useState(false);
  const [mine, setMine] = useState(false);
  const [fairOpen, setFairOpen] = useState(false);
  const [move, setMove] = useState<Move | null>(null);
  const [markOut, setMarkOut] = useState<string | null>(params.get("action") === "mark-out" ? todayIso || "" : null);
  const editable = can(me, "rotation.reassign");
  const data = q.data;
  const unreadable = useMemo(() => new Set(data?.calendar_unreadable ?? []), [data]);

  useEffect(() => {
    if (!selected && data) setSelected(data.days.some((d) => d.date === data.today) ? data.today : (data.days.find((d) => d.is_workday)?.date ?? null));
  }, [data, selected]);

  if (q.error) return <ErrorState error={q.error} />;
  if (!data || !bounds) return <Loading rows={5} />;

  const sizeDefault = data.size_view as View;
  const view: View = saved ?? (narrow ? "list" : sizeDefault);
  const inPool = !!person && data.pool.some((p) => p.id === person);
  const people = mine && person ? data.pool.filter((p) => p.id === person) : data.pool;
  const day = data.days.find((d) => d.date === selected);
  const setMonth = (m: string) => {
    const next = new URLSearchParams(params.toString());
    next.set("month", m);
    router.replace(`/rotation?${next.toString()}`, { scroll: false });
    setSelected(null);
  };
  const select = (d: string) => {
    setSelected(d);
    if (narrow) setSheet(true);
  };
  const panel = (
    <DayPanel day={day} pool={data.pool} days={data.days} editable={editable} unreadable={unreadable} onMarkOut={(d) => setMarkOut(d)} />
  );
  const timelineHint = !saved && sizeDefault === "list" ? `Timeline fits up to ${data.timeline_max_people} people; switch any time` : null;
  const tab = (v: View, label: string) => {
    const btn = (
      <button
        type="button"
        role="tab"
        aria-selected={view === v}
        onClick={() => saveView(v)}
        className={cn("min-h-[30px] rounded-md px-3 text-[13px] font-semibold", view === v ? "bg-panel text-ink shadow-xs" : "text-muted-ink hover:text-ink")}
      >
        {label}
      </button>
    );
    return v === "timeline" && timelineHint ? (
      <Tooltip key={v}>
        <TooltipTrigger asChild>{btn}</TooltipTrigger>
        <TooltipContent>{timelineHint}</TooltipContent>
      </Tooltip>
    ) : (
      <span key={v}>{btn}</span>
    );
  };

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="Rotation">
        <div role="tablist" aria-label="View" className="inline-flex gap-0.5 rounded-lg bg-subtle p-[3px]">
          {tab("timeline", "Timeline")}
          {tab("list", "List")}
        </div>
        {inPool ? (
          <div role="group" aria-label="Show" className="inline-flex gap-0.5 rounded-lg bg-subtle p-[3px]">
            {(
              [
                [false, "Everyone"],
                [true, "My days"],
              ] as const
            ).map(([v, label]) => (
              <button
                key={label}
                type="button"
                aria-pressed={mine === v}
                onClick={() => setMine(v)}
                className={cn("min-h-[30px] rounded-md px-3 text-[13px] font-semibold", mine === v ? "bg-panel text-ink shadow-xs" : "text-muted-ink hover:text-ink")}
              >
                {label}
              </button>
            ))}
          </div>
        ) : null}
        <div className="flex items-center gap-1">
          <Button variant="outline" size="sm" aria-label="Previous month" onClick={() => setMonth(shiftMonth(month, -1))}>
            ←
          </Button>
          <span className="num min-w-[120px] text-center text-[14px] font-semibold">{bounds.title}</span>
          <Button variant="outline" size="sm" aria-label="Next month" onClick={() => setMonth(shiftMonth(month, 1))}>
            →
          </Button>
          <Button variant="outline" size="sm" onClick={() => setMonth(todayIso.slice(0, 7))}>
            Today
          </Button>
        </div>
        {can(me, "rotation.mark_out") || can(me, "rotation.mark_out_self") ? (
          <Button variant="outline" onClick={() => setMarkOut(selected && selected >= todayIso ? selected : todayIso)}>
            {can(me, "rotation.mark_out") ? "Mark someone out" : "Mark myself out"}
          </Button>
        ) : null}
      </PageHeader>

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        <Panel className={cn("min-w-0 overflow-hidden transition-opacity", q.isPlaceholderData && "opacity-60")}>
          <PanelHeader help="rotation.calendar" title={view === "timeline" ? "Who is on when" : "Duty days"} />
          {view === "timeline" ? (
            <Timeline
              days={data.days}
              people={people}
              selected={selected}
              onSelect={select}
              editable={editable}
              unreadable={unreadable}
              fair={[data.range_fair[0] ?? 0, data.range_fair[1] ?? 0]}
              onMove={setMove}
            />
          ) : (
            <DayList
              days={data.days}
              selected={selected}
              onSelect={select}
              unreadable={unreadable}
              unreadableNames={data.pool.filter((p) => unreadable.has(p.id)).map((p) => p.name)}
              mine={mine ? person : null}
            />
          )}
        </Panel>
        {!narrow ? <aside className="lg:sticky lg:top-[73px]">{panel}</aside> : null}
      </div>

      <Panel>
        <div className="flex items-center gap-2 px-5 py-4">
          <button type="button" aria-expanded={fairOpen} onClick={() => setFairOpen(!fairOpen)} className="flex flex-1 items-center gap-2 text-left">
            <span className="t-card">Next 30 days per person</span>
            <ChevronDown aria-hidden className={cn("size-4 text-muted-ink transition-transform", fairOpen && "rotate-180")} />
          </button>
          <HelpButton id="rotation.fairness" />
        </div>
        {fairOpen && next30.data ? (
          <div className="border-t border-line-soft px-5 py-3">
            <FairBars
              lo={Number(next30.data.fair_share.split(" to ")[0])}
              hi={Number(next30.data.fair_share.split(" to ").at(-1))}
              rows={next30.data.fairness.map((f) => ({ id: f.person.id, name: f.person.name, value: f.master, outDays: f.out_days }))}
            />
          </div>
        ) : null}
      </Panel>

      {narrow ? (
        <Sheet open={sheet && !!day} onOpenChange={setSheet}>
          <SheetContent side="bottom" className="max-h-[85dvh] overflow-y-auto rounded-t-xl border-line bg-ground p-3">
            <SheetTitle className="sr-only">{day ? dayLabel(day.date) : "Day"}</SheetTitle>
            {panel}
          </SheetContent>
        </Sheet>
      ) : null}

      {move ? (
        <ConfirmAction
          open
          onOpenChange={(o) => !o && setMove(null)}
          title={`Move ${move.person.name}'s ${move.role === "master" ? "on-duty" : "backup"} day from ${dayLabel(move.from)} to ${dayLabel(move.to)}?`}
          body={`Whoever has that role on ${dayLabel(move.to)} takes ${dayLabel(move.from)}. Both days are pinned; the people whose duty changes get a Slack DM.`}
          confirmLabel="Move and notify"
          run={(preview) => unwrap(api.POST("/api/rotation/move", { body: { from_date: move.from, to_date: move.to, role: move.role, preview } }))}
        />
      ) : null}
      <MarkOutDialog
        open={markOut !== null}
        onOpenChange={(o) => !o && setMarkOut(null)}
        people={data.pool}
        fixedPerson={can(me, "rotation.mark_out") ? null : me?.person}
        defaultDate={markOut || todayIso}
      />
    </div>
  );
}

export default function RotationPage() {
  return (
    <Suspense>
      <RotationInner />
    </Suspense>
  );
}
