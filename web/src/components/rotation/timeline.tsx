"use client";

/**
 * Rotation › Timeline (redesign 8 Dec, reference layout A): one row per person in pool order, one column per working
 * day of the month. D (on duty, yellow) and B (backup, blue tint) badges; out of office is a hatched amber
 * band in the person's own row; on duty while out is a red cell with a warning. Names stay pinned on the left; the
 * right column counts on-duty days and turns amber outside the fair share.
 *
 * Editing: click a cell to select the day (the side panel opens it). Drag a D or B badge along its row to move that
 * duty to another day. Keyboard: arrows move between cells, Enter selects the day, Space picks up a badge, arrows
 * move it along the row, Space drops it and Esc cancels.
 */
import { DndContext, type DragEndEvent, PointerSensor, useDraggable, useDroppable, useSensor, useSensors } from "@dnd-kit/core";
import { CalendarOff, CircleCheck, CircleHelp, Pin, TriangleAlert } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Avatar } from "@/components/md/bits";
import { cn } from "@/lib/utils";

import { type Day, dayLabel, parse } from "./day-panel";

type Person = { id: string; name: string; full_name: string; initials: string };
export type Move = { person: Person; role: "master" | "secondary"; from: string; to: string };

const HATCH = "repeating-linear-gradient(135deg, color-mix(in oklab, var(--md-warn-strong) 18%, transparent) 0 3px, transparent 3px 8px)";

type Status = "conflict" | "confirmed" | "unverified";

function Availability({ status }: { status: Status }) {
  if (status === "conflict") return <TriangleAlert aria-hidden className="size-3.5 text-bad" />;
  if (status === "confirmed") return <CircleCheck aria-hidden className="size-3.5 text-good" />;
  return <CircleHelp aria-hidden className="size-3.5 text-warn" />;
}

// DW-21. Keep the role at the cell centre. Status marks never take up space in its layout.
function Badge({ role, pinned, warn, status }: {
  role: "master" | "secondary"; pinned?: boolean; warn?: string; status?: Status;
}) {
  return (
    <span data-duty={role} className={cn(
      "relative inline-flex h-[22px] w-6 shrink-0 items-center justify-center rounded-md text-xs leading-none font-bold",
      role === "master" ? "bg-duty text-on-duty" : "border border-tint-2 bg-tint text-pill-ink",
    )}>
      {role === "master" ? "D" : "B"}
      {pinned && <Pin aria-hidden className="absolute -top-1.5 -left-2 size-3 rounded-sm bg-panel text-muted-ink" />}
      {warn && <TriangleAlert aria-hidden className="absolute -bottom-1.5 -left-2 size-3 rounded-sm bg-panel text-warn" />}
      {status && <span className="absolute -top-1.5 -right-2 rounded-full bg-panel"><Availability status={status} /></span>}
    </span>
  );
}

function DragBadge({ id, data, disabled, children }: { id: string; data: object; disabled: boolean; children: React.ReactNode }) {
  const d = useDraggable({ id, data, disabled });
  return (
    <span ref={d.setNodeRef} {...d.listeners} className={cn("inline-flex", !disabled && "cursor-grab", d.isDragging && "relative z-10 opacity-60")}
      style={d.transform ? { transform: `translate(${d.transform.x}px, 0)` } : undefined}>
      {children}
    </span>
  );
}

function Cell({ id, rowPerson, children, ...rest }: { id: string; rowPerson: string } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  const drop = useDroppable({ id, data: { rowPerson } });
  return (
    <button ref={drop.setNodeRef} type="button" {...rest} className={cn(rest.className, drop.isOver && "bg-tint")}>
      {children}
    </button>
  );
}

export function Timeline({
  days,
  people,
  selected,
  onSelect,
  editable,
  unreadable,
  fair,
  onMove,
}: {
  days: Day[];
  people: Person[];
  selected: string | null;
  onSelect: (d: string) => void;
  editable: boolean;
  unreadable: Set<string>;
  fair: [number, number];
  onMove: (m: Move) => void;
}) {
  // Working days, plus holidays that fall on a weekday (shaded, no duty). Weekends are left out.
  const cols = days.filter((d) => d.is_workday || (d.holiday && parse(d.date).getUTCDay() % 6 !== 0));
  const [focus, setFocus] = useState<[number, number]>(() => [
    0, Math.max(0, cols.findIndex(d => selected ? d.date === selected : d.is_today)),
  ]);
  const [carry, setCarry] = useState<{ person: Person; role: "master" | "secondary"; from: number; at: number } | null>(null);
  const grid = useRef<HTMLDivElement>(null);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

  const roleOf = (p: Person, d: Day): "master" | "secondary" | null => (d.master?.id === p.id ? "master" : d.secondary?.id === p.id ? "secondary" : null);
  const movable = (d: Day) => editable && d.editable;
  useEffect(() => {
    const node = grid.current;
    const target = node?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!node || !target) return;
    const reveal = () => {
      const left = node.querySelector<HTMLElement>('[role="rowheader"]')?.offsetWidth ?? 0;
      const right = node.querySelector<HTMLElement>(".rotation-total")?.offsetWidth ?? 0;
      const x = target.offsetLeft - node.scrollLeft;
      const width = node.clientWidth - left - right;
      if (x < left || x + target.offsetWidth > node.clientWidth - right) {
        node.scrollLeft = target.offsetLeft - left - (width - target.offsetWidth) / 2;
      }
    };
    reveal();
    const observer = new ResizeObserver(reveal);
    observer.observe(node);
    return () => observer.disconnect();
  }, [selected, cols.length]);
  const focusCell = (r: number, c: number) => {
    setFocus([r, c]);
    grid.current?.querySelector<HTMLButtonElement>(`[data-cell="${r}-${c}"]`)?.focus();
  };
  const onKey = (e: React.KeyboardEvent, r: number, c: number) => {
    const delta: Record<string, [number, number]> = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] };
    if (carry) {
      // Moving a badge along its row: left and right only; Space drops, Escape cancels.
      if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        e.preventDefault();
        const at = Math.min(cols.length - 1, Math.max(0, carry.at + delta[e.key][1]));
        setCarry({ ...carry, at });
        focusCell(r, at);
      } else if (e.key === " ") {
        e.preventDefault();
        const to = cols[carry.at];
        if (carry.at !== carry.from && movable(to)) onMove({ person: carry.person, role: carry.role, from: cols[carry.from].date, to: to.date });
        setCarry(null);
      } else if (e.key === "Escape") {
        e.preventDefault();
        setCarry(null);
        focusCell(r, carry.from);
      }
      return;
    }
    if (delta[e.key]) {
      e.preventDefault();
      focusCell(Math.min(people.length - 1, Math.max(0, r + delta[e.key][0])), Math.min(cols.length - 1, Math.max(0, c + delta[e.key][1])));
    } else if (e.key === "Enter") {
      e.preventDefault();
      onSelect(cols[c].date);
    } else if (e.key === " ") {
      e.preventDefault();
      const role = roleOf(people[r], cols[c]);
      if (role && movable(cols[c])) setCarry({ person: people[r], role, from: c, at: c });
    }
  };
  const onDragEnd = (e: DragEndEvent) => {
    const src = e.active.data.current as { person: Person; role: "master" | "secondary"; from: string } | undefined;
    const dst = e.over?.data.current as { rowPerson: string } | undefined;
    const to = e.over ? String(e.over.id).split("|")[1] : null;
    if (!src || !dst || !to || dst.rowPerson !== src.person.id || to === src.from) return;
    const day = cols.find((d) => d.date === to);
    if (day && movable(day)) onMove({ person: src.person, role: src.role, from: src.from, to });
  };

  const template = "var(--person-width) repeat(" + cols.length + ", minmax(44px, 1fr)) var(--total-width)";
  const spansMonths = cols[0]?.date.slice(0,7) !== cols.at(-1)?.date.slice(0,7);
  const hasUnavailable = people.some(p => unreadable.has(p.id));
  return (
    <DndContext sensors={sensors} onDragEnd={onDragEnd}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line px-4 py-2.5 text-xs text-muted-ink sm:px-5 [&>span]:inline-flex [&>span]:items-center [&>span]:gap-1.5">
        <span><Badge role="master" /> On duty</span>
        <span><Badge role="secondary" /> Backup</span>
        <span><i className="size-4 rounded-sm" style={{ backgroundImage: HATCH }} />Out</span>
        {hasUnavailable && <span><CalendarOff className="size-3.5 text-warn" aria-hidden />Calendar unavailable</span>}
        {cols.some(d => d.unverified.length > 0) && <span><Availability status="unverified" />Unverified</span>}
        {cols.some(d => d.confirmed.length > 0) && <span><Availability status="confirmed" />Confirmed</span>}
        {cols.some(d => d.pinned) && <span><Pin className="size-3.5" aria-hidden />Pinned</span>}
      </div>
      <div className="md-scroll relative max-h-[65dvh] overflow-auto" ref={grid}>
        <div role="grid" aria-label="Duty by person and day" aria-rowcount={people.length + 1} className="rotation-grid grid min-w-full" style={{
          gridTemplateColumns: template, minWidth: "calc(var(--person-width) + " + cols.length * 44 + "px + var(--total-width))",
        }}>
          <div role="row" className="contents">
            <div role="columnheader" className="left-0 flex items-center border-b border-line px-3 text-xs font-medium text-muted-ink sm:px-5">
              Person
            </div>
            {cols.map((d, c) => {
              const x = parse(d.date);
              return (
                <div
                  key={d.date}
                  role="columnheader"
                  title={d.holiday ?? dayLabel(d.date)}
                  aria-current={d.is_today ? "date" : undefined}
                  data-selected={d.date === selected}
                  className={cn(
                    "rotation-date flex flex-col items-center justify-center border-b border-line py-1.5 text-[11px] leading-4 text-muted-ink",
                    x.getUTCDay() === 1 && c > 0 && "border-l-2 border-l-line",
                    d.holiday && "bg-inset",
                  )}
                >
                  {spansMonths && <span>{x.toLocaleDateString("en-GB", {month:"short", timeZone:"UTC"})}</span>}
                  {x.toLocaleDateString("en-GB", { weekday: "short", timeZone: "UTC" })}
                  <b className={cn("num grid size-6 place-items-center rounded-full text-[13px] font-semibold",
                    d.is_today ? "bg-action text-on-action" : d.is_past ? "text-faint-ink" : "text-ink")}>{x.getUTCDate()}</b>
                </div>
              );
            })}
            <div role="columnheader" className="right-0 grid grid-cols-2 items-center border-b border-l border-line text-center text-xs font-semibold text-muted-ink"
              aria-label="On duty and backup totals" title={"On duty / backup totals · expected on duty " + fair.join("–")}>
              <span>D</span><span>B</span>
            </div>
          </div>

          {people.map((p, r) => {
            const count = cols.filter((d) => d.master?.id === p.id).length;
            const backups = cols.filter((d) => d.secondary?.id === p.id).length;
            return (
              <div key={p.id} role="row" className="contents">
                <div role="rowheader" className="sticky left-0 z-10 flex h-10 items-center gap-2 border-b border-line-soft bg-panel px-3 text-[13px] font-semibold text-ink sm:px-5">
                  <Avatar person={p} size={22} />
                  <span className="truncate">{p.name}</span>
                  {unreadable.has(p.id) && <span className="shrink-0 text-warn" title="Calendar unavailable">
                    <CalendarOff className="size-3.5" aria-label="Calendar unavailable" />
                  </span>}
                </div>
                {cols.map((d, c) => {
                  const role = roleOf(p, d);
                  const out = d.out.some((o) => o.id === p.id);
                  const clash = d.clash.some((o) => o.id === p.id) || d.declined?.includes(p.id);
                  const skipWarn = role === "secondary" || (role === "master" && !d.secondary) ? d.skipped.map((s) => `${s.person.name} skipped (${s.why})`).join("; ") : "";
                  const isFocus = focus[0] === r && focus[1] === c;
                  const carrying = carry && carry.person.id === p.id && carry.at === c;
                  const status = clash ? "conflict" : d.confirmed.includes(p.id) ? "confirmed" :
                    d.unverified.includes(p.id) ? "unverified" : undefined;
                  const calendar = d.declined?.includes(p.id) ? ", declined" : d.confirmed.includes(p.id) ? ", manually confirmed" :
                    d.unverified.includes(p.id) ? ", availability unverified" : "";
                  const label = `${dayLabel(d.date)}, ${p.name}${role === "master" ? ", on duty" : role === "secondary" ? ", backup" : ""}${out ? ", out" : ""}${clash ? ", availability conflict" : ""}${d.holiday ? `, ${d.holiday}` : ""}${calendar}`;
                  const title = [label, role && d.pinned && "Pinned", skipWarn].filter(Boolean).join(" · ");
                  return (
                    <Cell
                      key={d.date}
                      id={`${p.id}|${d.date}`}
                      rowPerson={p.id}
                      role="gridcell"
                      data-cell={`${r}-${c}`}
                      tabIndex={isFocus ? 0 : -1}
                      aria-label={title}
                      title={title}
                      data-conflict={!!clash}
                      aria-selected={selected === d.date}
                      onClick={() => {
                        setFocus([r, c]);
                        onSelect(d.date);
                      }}
                      onKeyDown={(e) => onKey(e, r, c)}
                      className={cn(
                        "flex h-10 items-center justify-center border-b border-l border-line-soft outline-none focus-visible:shadow-[inset_0_0_0_2px_var(--md-blue)]",
                        parse(d.date).getUTCDay() === 1 && c > 0 && "border-l-2 border-l-line",
                        d.is_today && "bg-tint/30",
                        d.holiday && "bg-inset",
                        d.is_past && "[&>span]:opacity-70",
                        clash && "bg-bad-soft",
                        carrying && "shadow-[inset_0_0_0_2px_var(--md-warn-strong)]",
                      )}
                      style={out && !clash ? { backgroundImage: HATCH } : undefined}
                    >
                      {!role && status === "conflict" && <Availability status={status} />}
                      {role ? (
                        <DragBadge id={`badge|${p.id}|${d.date}`} data={{ person: p, role, from: d.date }} disabled={!movable(d)}>
                          <Badge role={role} pinned={d.pinned} warn={skipWarn || undefined} status={status} />
                        </DragBadge>
                      ) : null}
                    </Cell>
                  );
                })}
                <div
                  role="gridcell"
                  aria-label={count + " on duty, " + backups + " backup"}
                  className="rotation-total num sticky right-0 z-10 grid h-10 grid-cols-2 items-center border-b border-l border-line-soft bg-panel text-center text-[13px] font-semibold"
                  title={count < fair[0] || count > fair[1] ? "Outside the on-duty range (" + fair.join("–") + ")" : undefined}
                >
                  <span className={cn(!count && "text-faint-ink", (count < fair[0] || count > fair[1]) && "text-warn")}>{count}</span>
                  <span className={backups ? "text-ink" : "text-faint-ink"}>{backups}</span>
                </div>
              </div>
            );
          })}
        </div>
      </div>
      {carry ? (
        <p role="status" className="border-t border-line-soft px-4 py-2 text-[13px] text-ink">
          Moving {carry.person.name}&apos;s {carry.role === "master" ? "on-duty" : "backup"} day: left and right arrows to choose, Space to drop, Escape to cancel.
        </p>
      ) : null}
    </DndContext>
  );
}
