"use client";

import {
  DndContext,
  type DragEndEvent,
  DragOverlay,
  defaultDropAnimationSideEffects,
  type DragStartEvent,
  PointerSensor,
  KeyboardSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";

import { Avatar, ErrorState, Loading, PageHeader, Panel, PanelHeader, Why } from "@/components/md/bits";
import { ConfirmAction } from "@/components/md/confirm";
import { MarkOutDialog } from "@/components/rotation/mark-out";
import { can, useMe } from "@/components/shell/providers";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { api, type Schemas, unwrap, useApiQuery } from "@/lib/api";
import { dur, reducedMotion } from "@/lib/motion";
import { cn } from "@/lib/utils";

type Day = Schemas["RotationDay"];
type Person = Schemas["PersonRef"];
type Pending =
  | { kind: "reassign"; date: string; master: string | null; secondary: string | null; label: string }
  | { kind: "swap"; a: string; b: string; label: string };

const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"];

function parse(d: string) {
  const [y, m, dd] = d.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, dd));
}
function iso(d: Date) {
  return d.toISOString().slice(0, 10);
}
function addDays(d: Date, n: number) {
  return new Date(d.getTime() + n * 86400000);
}
function monday(d: Date) {
  const wd = (d.getUTCDay() + 6) % 7;
  return addDays(d, -wd);
}
function label(d: string, withWeekday = true) {
  const x = parse(d);
  const day = x.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
  return withWeekday ? day : x.toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" });
}

/** A person chip you can drag onto a day's master or secondary slot. */
function DraggablePerson({ p, from }: { p: Person; from: string }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: `person:${p.id}:${from}`, data: { person: p } });
  return (
    <button
      ref={setNodeRef}
      type="button"
      {...listeners}
      {...attributes}
      className={cn(
        "inline-flex cursor-grab items-center gap-2 rounded-md border border-line bg-panel px-2 py-1.5 text-[13px] font-medium text-ink active:cursor-grabbing",
        isDragging && "opacity-40",
      )}
    >
      <Avatar person={p} size={22} />
      {p.name}
    </button>
  );
}

function Slot({ day, role, person, editable, children }: { day: Day; role: "master" | "secondary"; person: Person | null | undefined; editable: boolean; children: React.ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id: `slot:${day.date}:${role}`, disabled: !editable, data: { day, role } });
  return (
    <div ref={setNodeRef} className={cn("rounded-md", isOver && "bg-tint outline-2 outline-action outline-dashed")} aria-label={`${role} ${person?.name ?? "nobody"}`}>
      {children}
    </div>
  );
}

function DayCell({ day, selected, onSelect, editable }: { day: Day | undefined; selected: boolean; onSelect: (d: string) => void; editable: boolean }) {
  const drag = useDraggable({ id: `day:${day?.date}`, disabled: !editable || !day?.master, data: { day } });
  const drop = useDroppable({ id: `daydrop:${day?.date}`, disabled: !editable, data: { day } });
  if (!day) return <div className="min-h-[96px] border-r border-line-soft bg-subtle/50" />;
  const n = parse(day.date).getUTCDate();
  const tag = day.holiday ?? (day.is_today ? "Today" : day.pinned ? "Pinned" : "");
  return (
    <div
      ref={drop.setNodeRef}
      onClick={() => onSelect(day.date)}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && onSelect(day.date)}
      aria-label={`${label(day.date)}${day.master ? `: ${day.master.name} master, ${day.secondary?.name ?? "nobody"} secondary` : ""}`}
      className={cn(
        "flex min-h-[96px] cursor-pointer flex-col gap-1.5 border-r border-line-soft p-2.5 text-left outline-none",
        (day.is_past || !day.is_workday) && "bg-subtle/60",
        day.is_past && "opacity-70",
        day.is_today && "shadow-[inset_0_3px_0_var(--md-blue)]",
        selected && "shadow-[inset_0_0_0_2px_var(--md-blue)]",
        drop.isOver && "bg-tint",
        day.understaffed && "bg-bad-soft",
      )}
    >
      <span className="num flex items-center gap-1.5 text-[12px] font-semibold text-muted-ink">
        {n}
        {tag ? (
          <span className={cn("text-[11px] font-bold", day.is_today ? "text-action" : day.pinned ? "text-navy dark:text-blue-4" : "text-muted-ink")}>
            {tag}
          </span>
        ) : null}
      </span>
      {day.is_workday && day.master ? (
        <>
          <Slot day={day} role="master" person={day.master} editable={editable}>
            <span
              ref={drag.setNodeRef}
              {...drag.listeners}
              {...drag.attributes}
              className={cn("flex items-center gap-2", editable && "cursor-grab", drag.isDragging && "opacity-40")}
            >
              {/* QA 8 Dec #7: a click (under the 6 px drag threshold) bubbles up and selects the day. */}
              <Avatar person={day.master} size={24} variant={day.is_today ? "master" : "default"} />
              <span className="text-[13px] font-semibold text-ink">{day.master.name}</span>
            </span>
          </Slot>
          <Slot day={day} role="secondary" person={day.secondary} editable={editable}>
            <span className="text-[12px] text-muted-ink">2nd {day.secondary?.name ?? "nobody"}</span>
          </Slot>
        </>
      ) : day.is_workday ? (
        <span className="text-[12px] font-semibold text-bad">Nobody available</span>
      ) : null}
    </div>
  );
}

/** One striped band per person across the days they are out in this week (not a chip on every day). */
function OutBands({ row }: { row: (Day | undefined)[] }) {
  const spans: { person: Person; from: number; to: number }[] = [];
  row.forEach((d, i) => {
    for (const p of d?.out ?? []) {
      const open = spans.find((s) => s.person.id === p.id && s.to === i - 1);
      if (open) open.to = i;
      else spans.push({ person: p, from: i, to: i });
    }
  });
  if (!spans.length) return null;
  return (
    <div className="grid grid-cols-5 gap-y-1 px-1 pb-1.5">
      {spans.map((s) => (
        <span
          key={`${s.person.id}-${s.from}`}
          className="mx-1 truncate rounded-sm px-2 py-0.5 text-[11px] font-semibold text-warn"
          style={{
            gridColumn: `${s.from + 1} / ${s.to + 2}`,
            backgroundImage: "repeating-linear-gradient(135deg, var(--md-warn-soft) 0 6px, transparent 6px 10px)",
            boxShadow: "inset 0 0 0 1px var(--md-warn-soft)",
          }}
          title={`${s.person.full_name} out of office`}
        >
          {s.person.name} out
        </span>
      ))}
    </div>
  );
}

function RotationInner() {
  const me = useMe();
  const router = useRouter();
  const params = useSearchParams();
  const q = useApiQuery(["rotation"], () => unwrap(api.GET("/api/rotation/days")));
  const editable = can(me, "rotation.reassign");
  const [cursor, setCursor] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(params.get("date"));
  const [pending, setPending] = useState<Pending | null>(null);
  const [dragging, setDragging] = useState<Person | null>(null);
  const [markOut, setMarkOut] = useState(params.get("action") === "mark-out");
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }), useSensor(KeyboardSensor));

  const data = q.data;
  const byDate = useMemo(() => new Map((data?.days ?? []).map((d) => [d.date, d])), [data]);
  const today = data?.today ?? "";
  const anchor = cursor ?? today;
  useEffect(() => {
    if (!selected && today) setSelected(today);
  }, [today, selected]);

  if (q.error) return <ErrorState error={q.error} />;
  if (!data) return <Loading rows={5} />;

  // Grid: weekdays of the month (month view) or of the week (week view).
  const a = parse(anchor);
  // Month view only (audit 7 Dec): five weekday columns already read as weeks.
  const first = new Date(Date.UTC(a.getUTCFullYear(), a.getUTCMonth(), 1));
  const start = monday(first);
  const last = new Date(Date.UTC(a.getUTCFullYear(), a.getUTCMonth() + 1, 0));
  let weeks = Math.ceil((last.getTime() - start.getTime()) / (7 * 86400000)) + 1;
  if (addDays(start, (weeks - 1) * 7) > last) weeks -= 1;
  const rows: (Day | undefined)[][] = [];
  for (let w = 0; w < weeks; w++) rows.push([0, 1, 2, 3, 4].map((i) => byDate.get(iso(addDays(start, w * 7 + i)))));
  const title = a.toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
  const step = (n: number) => {
    const next = new Date(Date.UTC(a.getUTCFullYear(), a.getUTCMonth() + n, 1));
    const nIso = iso(next);
    if (nIso < data.start.slice(0, 8) + "01" || nIso > data.end) return;
    setCursor(nIso);
  };

  const sel = selected ? byDate.get(selected) : undefined;
  const onDragStart = (e: DragStartEvent) => {
    const d = e.active.data.current as { person?: Person; day?: Day };
    setDragging(d.person ?? d.day?.master ?? null);
  };
  const onDragEnd = (e: DragEndEvent) => {
    setDragging(null);
    if (!e.over) return;
    const src = e.active.data.current as { person?: Person; day?: Day };
    const dst = e.over.data.current as { day: Day; role?: "master" | "secondary" };
    if (!dst?.day || dst.day.is_past || !dst.day.is_workday) return;
    if (src.day && src.day.date !== dst.day.date) {
      setPending({ kind: "swap", a: src.day.date, b: dst.day.date, label: `Swap ${label(src.day.date)} and ${label(dst.day.date)}?` });
      return;
    }
    if (src.person) {
      const role = dst.role ?? "master";
      const master = role === "master" ? src.person.id : (dst.day.master?.id ?? null);
      const secondary = role === "secondary" ? src.person.id : (dst.day.secondary?.id === src.person.id ? null : (dst.day.secondary?.id ?? null));
      setPending({
        kind: "reassign",
        date: dst.day.date,
        master,
        secondary,
        label: `Make ${src.person.name} ${role === "master" ? "merge master" : "secondary"} on ${label(dst.day.date)}?`,
      });
    }
  };
  const fair = data.fairness;
  const maxDays = Math.max(1, ...fair.map((f) => f.master));

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={`Rotation · ${title}`} sub={`${data.rotation_name} · morning message ${data.notify_at}`}>
        <div className="flex items-center gap-1">
          <Button variant="outline" size="sm" onClick={() => step(-1)} aria-label="Previous">
            ←
          </Button>
          <Button variant="outline" size="sm" onClick={() => setCursor(today)}>
            Today
          </Button>
          <Button variant="outline" size="sm" onClick={() => step(1)} aria-label="Next">
            →
          </Button>
        </div>
        {can(me, "rotation.mark_out") || can(me, "rotation.mark_out_self") ? (
          <Button variant="outline" onClick={() => setMarkOut(true)}>
            {can(me, "rotation.mark_out") ? "Mark someone out" : "Mark myself out"}
          </Button>
        ) : null}
      </PageHeader>

      <DndContext sensors={sensors} onDragStart={onDragStart} onDragEnd={onDragEnd}>
        <div className={cn("grid items-start gap-5", editable && "xl:grid-cols-[minmax(0,1fr)_330px]")}>
          <div className="flex min-w-0 flex-col gap-3">
            {editable ? (
              <Panel>
                <PanelHeader help="rotation.pool" title="Pool" meta="drag onto a day" />
                <div className="flex flex-wrap items-center gap-2 px-4 py-3">
                {data.pool.map((p) => (
                  <DraggablePerson key={p.id} p={p} from="pool" />
                ))}
                </div>
              </Panel>
            ) : null}
            <Panel className="overflow-hidden">
              <PanelHeader help="rotation.calendar" title="Duty days" />
              <div className="overflow-x-auto">
                <div className="min-w-[680px]">
                  <div className="grid grid-cols-5 border-b border-line">
                    {WEEKDAYS.map((w) => (
                      <div key={w} className="px-3 py-2 text-[12px] font-semibold text-muted-ink">
                        {w}
                      </div>
                    ))}
                  </div>
                  {rows.map((row, ri) => (
                    <div key={ri} className="border-b border-line-soft">
                      <div className="grid grid-cols-5">
                        {row.map((c, i) => (
                          <DayCell key={c?.date ?? `x${ri}-${i}`} day={c} selected={c?.date === selected} onSelect={setSelected} editable={editable && !!c && !c.is_past && c.is_workday} />
                        ))}
                      </div>
                      <OutBands row={row} />
                    </div>
                  ))}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-4 border-t border-line px-4 py-3 text-[12px] text-muted-ink">
                <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-action" />Today</span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-2.5 rounded-sm" style={{ backgroundImage: "repeating-linear-gradient(135deg, var(--md-warn-strong) 0 2px, transparent 2px 4px)" }} />
                  Out of office (calendar or set here)
                </span>
                <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-subtle" />Holiday or past</span>
                <span><strong className="text-navy dark:text-blue-4">Pinned</strong> set by hand, never recomputed</span>
              </div>
            </Panel>
          </div>

          {editable ? (
          <aside className="flex flex-col gap-5">
            <DayEditor day={sel} pool={data.pool} editable={editable} onDone={() => router.refresh()} days={data.days} />
            <Panel>
              <PanelHeader help="rotation.fairness" title="Next 30 days per person" />
              <div className="space-y-2 px-5 py-3">
                <p className="text-[12px] text-muted-ink">Days as merge master. Fair share is {data.fair_share}.</p>
                {fair.map((f) => (
                  <div key={f.person.id} className="flex items-center gap-2.5 text-[13px]">
                    <span className="w-9 shrink-0 font-semibold">{f.person.name}</span>
                    <div className="h-2 flex-1 rounded-full bg-subtle">
                      <div className="h-2 rounded-full bg-action" style={{ width: `${(f.master / maxDays) * 100}%` }} />
                    </div>
                    <span className="num w-[86px] shrink-0 text-right text-muted-ink">
                      {f.master} {f.master === 1 ? "day" : "days"}
                      {f.out_days ? ` · ${f.out_days} out` : ""}
                    </span>
                  </div>
                ))}
              </div>
            </Panel>
          </aside>
          ) : null}
        </div>
        {/* Lifted chip while dragging; on drop it settles into the slot over the panel duration (motion.css). */}
        <DragOverlay
          dropAnimation={
            reducedMotion()
              ? null
              : { duration: dur.panel() * 1000, easing: "cubic-bezier(0.23, 1, 0.32, 1)", sideEffects: defaultDropAnimationSideEffects({ styles: { active: { opacity: "0.4" } } }) }
          }
        >
          {dragging ? (
            <span className="inline-flex scale-[1.02] cursor-grabbing items-center gap-2 rounded-md border border-action bg-panel px-2 py-1.5 text-[13px] font-semibold shadow-lg">
              <Avatar person={dragging} size={22} />
              {dragging.name}
            </span>
          ) : null}
        </DragOverlay>
      </DndContext>

      {pending ? (
        <ConfirmAction
          open
          onOpenChange={(o) => !o && setPending(null)}
          title={pending.label}
          body="The day is pinned: automatic recomputation never changes it. The people whose duty changes get a Slack DM."
          confirmLabel="Save and notify"
          run={(preview) =>
            pending.kind === "swap"
              ? unwrap(api.POST("/api/rotation/swap", { body: { a: pending.a, b: pending.b, preview } }))
              : unwrap(api.POST("/api/rotation/reassign", { body: { date: pending.date, master: pending.master, secondary: pending.secondary, preview } }))
          }
        />
      ) : null}
      <MarkOutDialog
        open={markOut}
        onOpenChange={setMarkOut}
        people={data.pool}
        fixedPerson={can(me, "rotation.mark_out") ? null : me?.person}
        defaultDate={selected && selected >= today ? selected : today}
      />
    </div>
  );
}

function DayEditor({ day, pool, editable, days }: { day: Day | undefined; pool: Person[]; editable: boolean; onDone: () => void; days: Day[] }) {
  const [master, setMaster] = useState<string>("");
  const [secondary, setSecondary] = useState<string>("");
  const [swapWith, setSwapWith] = useState<string>("");
  const [confirm, setConfirm] = useState<"save" | "swap" | null>(null);
  useEffect(() => {
    setMaster(day?.master?.id ?? "");
    setSecondary(day?.secondary?.id ?? "");
    setSwapWith("");
  }, [day]);
  if (!day) return null;
  const canEdit = editable && !day.is_past && day.is_workday;
  const changed = master !== (day.master?.id ?? "") || secondary !== (day.secondary?.id ?? "");
  const future = days.filter((d) => !d.is_past && d.is_workday && d.date !== day.date && d.master);
  const source = day.holiday
    ? "Public holiday, skipped"
    : !day.is_workday
      ? "Weekend"
      : day.pinned
        ? `Pinned · ${day.reason || day.source}`
        : day.is_past
          ? "Past day, kept as it was"
          : "Automatic from the rotation";
  return (
    <Panel>
      <PanelHeader help="rotation.day" title={label(day.date)} meta="selected day" />
      <div className="flex flex-col gap-4 p-5">
      <div className="text-[12px] text-muted-ink">{source}</div>
      {day.is_workday ? (
        <>
          <div className="space-y-1.5">
            <Label>Merge master</Label>
            <Select value={master} onValueChange={setMaster} disabled={!canEdit}>
              <SelectTrigger className="h-9 w-full"><SelectValue placeholder="Nobody" /></SelectTrigger>
              <SelectContent>{pool.map((p) => <SelectItem key={p.id} value={p.id}>{p.full_name}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>Secondary</Label>
            <Select value={secondary} onValueChange={setSecondary} disabled={!canEdit}>
              <SelectTrigger className="h-9 w-full"><SelectValue placeholder="Nobody" /></SelectTrigger>
              <SelectContent>{pool.filter((p) => p.id !== master).map((p) => <SelectItem key={p.id} value={p.id}>{p.full_name}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          {day.out.length ? <p className="text-[12px] text-warn">Out: {day.out.map((p) => p.name).join(", ")}</p> : null}
          {canEdit ? (
            <>
              <div className="rounded-md bg-subtle p-3 text-[12px] leading-relaxed text-ink">
                <strong>On save:</strong> the day is pinned, the old and new holders get a Slack DM, today&apos;s open MRs move
                with the master, and the audit log records the change. Undo for 30 seconds.
              </div>
              <div className="flex flex-wrap gap-2">
                <Button disabled={!changed || !master} onClick={() => setConfirm("save")}>Save and notify</Button>
                <Why>{!master ? "Pick a merge master first" : !changed ? "Change the master or secondary to save" : null}</Why>
                <Select value={swapWith} onValueChange={(v) => { setSwapWith(v); setConfirm("swap"); }}>
                  <SelectTrigger className="h-9 w-[170px]"><SelectValue placeholder="Swap with a day" /></SelectTrigger>
                  <SelectContent>
                    {future.slice(0, 25).map((d) => (
                      <SelectItem key={d.date} value={d.date}>{label(d.date)} · {d.master?.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </>
          ) : !editable && !day.is_past ? (
            <p className="text-[12px] text-muted-ink">Only the manager changes days. You can hand over your own day or ask for a swap on My duty.</p>
          ) : null}
        </>
      ) : null}
      {confirm ? (
        <ConfirmAction
          open
          onOpenChange={(o) => !o && setConfirm(null)}
          title={confirm === "save" ? `Save ${label(day.date)}?` : `Swap ${label(day.date)} and ${label(swapWith)}?`}
          confirmLabel="Save and notify"
          run={(preview) =>
            confirm === "save"
              ? unwrap(api.POST("/api/rotation/reassign", { body: { date: day.date, master: master || null, secondary: secondary || null, preview } }))
              : unwrap(api.POST("/api/rotation/swap", { body: { a: day.date, b: swapWith, preview } }))
          }
        />
      ) : null}
      </div>
    </Panel>
  );
}

export default function RotationPage() {
  return (
    <Suspense>
      <RotationInner />
    </Suspense>
  );
}
