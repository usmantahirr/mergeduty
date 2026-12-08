"use client";

/**
 * Rotation › Timeline (redesign 8 Dec, reference layout A): one row per person in pool order, one column per working
 * day of the month. M (merge master, yellow) and S (secondary, blue tint) badges; out of office is a hatched amber
 * band in the person's own row; on duty while out is a red cell with a warning. Names stay pinned on the left; the
 * right column counts merge-master days and turns amber outside the fair share.
 *
 * Editing: click a cell to select the day (the side panel opens it). Drag an M or S badge along its row to move that
 * duty to another day. Keyboard: arrows move between cells, Enter selects the day, Space picks up a badge, arrows
 * move it along the row, Space drops it and Esc cancels.
 */
import { DndContext, type DragEndEvent, PointerSensor, useDraggable, useDroppable, useSensor, useSensors } from "@dnd-kit/core";
import { Pin, TriangleAlert } from "lucide-react";
import { useRef, useState } from "react";

import { Avatar } from "@/components/md/bits";
import { cn } from "@/lib/utils";

import { type Day, dayLabel, parse } from "./day-panel";

type Person = { id: string; name: string; full_name: string; initials: string };
export type Move = { person: Person; role: "master" | "secondary"; from: string; to: string };

const HATCH = "repeating-linear-gradient(135deg, color-mix(in oklab, var(--md-warn-strong) 22%, transparent) 0 4px, transparent 4px 8px)";

function Badge({ role, pinned, warn, title }: { role: "master" | "secondary"; pinned: boolean; warn?: string; title: string }) {
  return (
    <span className="relative inline-flex items-center" title={title}>
      <span
        className={cn(
          "inline-flex h-5 min-w-[22px] items-center justify-center rounded px-1 text-[11px] font-bold",
          role === "master" ? "bg-duty text-on-duty" : "bg-tint text-pill-ink",
        )}
      >
        {role === "master" ? "M" : "S"}
      </span>
      {pinned ? <Pin aria-label="pinned" className="absolute -top-1.5 -right-2 size-3 text-muted-ink" /> : null}
      {warn ? <TriangleAlert aria-label={warn} className="absolute -right-2 -bottom-1.5 size-3 text-warn" /> : null}
    </span>
  );
}

function DragBadge({ id, data, disabled, children }: { id: string; data: object; disabled: boolean; children: React.ReactNode }) {
  const d = useDraggable({ id, data, disabled });
  return (
    <span ref={d.setNodeRef} {...d.listeners} {...d.attributes} tabIndex={-1} className={cn(!disabled && "cursor-grab", d.isDragging && "opacity-40")}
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
  const [focus, setFocus] = useState<[number, number]>([0, Math.max(0, cols.findIndex((d) => d.is_today))]);
  const [carry, setCarry] = useState<{ person: Person; role: "master" | "secondary"; from: number; at: number } | null>(null);
  const grid = useRef<HTMLDivElement>(null);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

  const roleOf = (p: Person, d: Day): "master" | "secondary" | null => (d.master?.id === p.id ? "master" : d.secondary?.id === p.id ? "secondary" : null);
  const movable = (d: Day) => editable && d.is_workday && !d.is_past;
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

  const template = `minmax(104px, 160px) repeat(${cols.length}, minmax(26px, 1fr)) 48px`;
  return (
    <DndContext sensors={sensors} onDragEnd={onDragEnd}>
      <div className="overflow-x-auto" ref={grid}>
        <div role="grid" aria-label="Duty by person and day" aria-rowcount={people.length + 1} className="grid min-w-[720px]" style={{ gridTemplateColumns: template }}>
          <div role="columnheader" className="sticky left-0 z-10 flex items-end border-b border-line-soft bg-panel px-3 pb-1.5 text-[11px] text-faint-ink">
            Person
          </div>
          {cols.map((d, c) => {
            const x = parse(d.date);
            return (
              <div
                key={d.date}
                role="columnheader"
                title={d.holiday ?? dayLabel(d.date)}
                className={cn(
                  "border-b border-line-soft pt-2 pb-1.5 text-center text-[11px] leading-tight text-faint-ink",
                  x.getUTCDay() === 1 && c > 0 && "border-l-2 border-l-line",
                  d.is_today && "bg-tint/60",
                  d.holiday && "bg-inset",
                )}
              >
                {x.toLocaleDateString("en-GB", { weekday: "short", timeZone: "UTC" }).slice(0, 2)}
                <b className={cn("num block text-[13px] font-semibold", d.is_today ? "text-action" : d.is_past ? "text-faint-ink" : "text-ink")}>{x.getUTCDate()}</b>
              </div>
            );
          })}
          <div role="columnheader" className="border-b border-line-soft pb-1.5 text-center text-[11px] leading-tight text-faint-ink" title={`Merge-master days this month. Fair share ${fair[0]}–${fair[1]}`}>
            <span className="block pt-2">M</span>days
          </div>

          {people.map((p, r) => {
            const count = cols.filter((d) => d.master?.id === p.id).length;
            return (
              <div key={p.id} role="row" className="contents">
                <div role="rowheader" className="sticky left-0 z-10 flex h-10 items-center gap-2 border-b border-line-soft bg-panel px-3 text-[13px] font-semibold text-ink">
                  <span className="max-[1600px]:hidden">
                    <Avatar person={p} size={22} />
                  </span>
                  <span className="truncate">{p.name}</span>
                  {unreadable.has(p.id) ? (
                    <span className="ml-auto inline-flex items-center gap-0.5 text-[11px] font-semibold text-warn" title="Calendar can't be read">
                      <TriangleAlert className="size-3" aria-hidden />
                      cal
                    </span>
                  ) : null}
                </div>
                {cols.map((d, c) => {
                  const role = roleOf(p, d);
                  const out = d.out.some((o) => o.id === p.id);
                  const clash = d.clash.some((o) => o.id === p.id);
                  const skipWarn = role === "secondary" || (role === "master" && !d.secondary) ? d.skipped.map((s) => `${s.person.name} skipped (${s.why})`).join("; ") : "";
                  const isFocus = focus[0] === r && focus[1] === c;
                  const carrying = carry && carry.person.id === p.id && carry.at === c;
                  const title = `${dayLabel(d.date)}, ${p.name}${role === "master" ? ", merge master" : role === "secondary" ? ", secondary" : ""}${out ? ", out" : ""}${clash ? ", on duty while out" : ""}${d.holiday ? `, ${d.holiday}` : ""}`;
                  return (
                    <Cell
                      key={d.date}
                      id={`${p.id}|${d.date}`}
                      rowPerson={p.id}
                      role="gridcell"
                      data-cell={`${r}-${c}`}
                      tabIndex={isFocus ? 0 : -1}
                      aria-label={title}
                      aria-selected={selected === d.date}
                      onClick={() => {
                        setFocus([r, c]);
                        onSelect(d.date);
                      }}
                      onKeyDown={(e) => onKey(e, r, c)}
                      className={cn(
                        "flex h-10 items-center justify-center border-b border-l border-line-soft outline-none focus-visible:shadow-[inset_0_0_0_2px_var(--md-blue)]",
                        parse(d.date).getUTCDay() === 1 && c > 0 && "border-l-2 border-l-line",
                        d.is_today && "bg-tint/40",
                        d.holiday && "bg-inset",
                        d.is_past && "opacity-60",
                        clash && "bg-bad-soft",
                        selected === d.date && "bg-action/10",
                        carrying && "shadow-[inset_0_0_0_2px_var(--md-warn-strong)]",
                      )}
                      style={out && !clash ? { backgroundImage: HATCH } : undefined}
                    >
                      {clash ? <TriangleAlert aria-hidden className="mr-0.5 size-3 text-bad" /> : null}
                      {role ? (
                        <DragBadge id={`badge|${p.id}|${d.date}`} data={{ person: p, role, from: d.date }} disabled={!movable(d)}>
                          <Badge role={role} pinned={d.pinned} warn={skipWarn || undefined} title={title} />
                        </DragBadge>
                      ) : null}
                    </Cell>
                  );
                })}
                <div
                  className={cn("num flex h-10 items-center justify-center border-b border-l border-line-soft text-[13px] font-semibold", count < fair[0] || count > fair[1] ? "text-warn" : "text-ink")}
                  title={count < fair[0] || count > fair[1] ? `Outside the fair share (${fair[0]}–${fair[1]})` : undefined}
                >
                  {count}
                </div>
              </div>
            );
          })}
        </div>
      </div>
      {carry ? (
        <p role="status" className="border-t border-line-soft px-4 py-2 text-[13px] text-ink">
          Moving {carry.person.name}&apos;s {carry.role === "master" ? "merge master" : "secondary"} day: left and right arrows to choose, Space to drop, Escape to cancel.
        </p>
      ) : null}
    </DndContext>
  );
}
