"use client";

/**
 * Rotation › List (redesign 8 Dec, reference layout C): one row per working day with the merge master, the secondary
 * and the notes (pinned by whom, skipped, on duty while out, calendar can't be read, who's out). Week separator rows,
 * today tinted, holidays as "Christmas Day · no duty". The default on phones and for large teams.
 */
import { Pin, TriangleAlert } from "lucide-react";

import { Avatar } from "@/components/md/bits";
import { cn } from "@/lib/utils";

import { type Day, dayLabel, dayNotes, parse } from "./day-panel";

export function DayList({ days, selected, onSelect, unreadable, mine }: { days: Day[]; selected: string | null; onSelect: (d: string) => void; unreadable: Set<string>; mine: string | null }) {
  const rows = days.filter(
    (d) => (d.is_workday || (d.holiday && parse(d.date).getUTCDay() % 6 !== 0)) && (!mine || d.master?.id === mine || d.secondary?.id === mine),
  );
  let lastWeek = "";
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-[14px] sm:min-w-[560px]">
        <thead>
          <tr className="text-left">
            {["Day", "Merge master", "Secondary", "Notes"].map((h) => (
              <th key={h} scope="col" className={cn("t-group border-b border-line-soft px-4 py-2.5", h === "Notes" && "max-sm:hidden")}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((d) => {
            const x = parse(d.date);
            const monday = new Date(x.getTime() - ((x.getUTCDay() + 6) % 7) * 86400000).toISOString().slice(0, 10);
            const sep = !mine && monday !== lastWeek && lastWeek !== "";
            lastWeek = monday;
            const notes = dayNotes(d, unreadable);
            const open = () => onSelect(d.date);
            return [
              sep ? (
                <tr key={`w-${monday}`} aria-hidden>
                  <td colSpan={4} className="h-7 bg-inset px-4 text-[12px] font-semibold text-faint-ink">
                    Week of {parse(monday).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" })}
                  </td>
                </tr>
              ) : null,
              <tr
                key={d.date}
                tabIndex={0}
                aria-selected={selected === d.date}
                onClick={open}
                onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), open())}
                className={cn(
                  "h-11 cursor-pointer border-b border-line-soft outline-none hover:bg-hover focus-visible:bg-hover",
                  d.is_today && "bg-tint/50",
                  d.is_past && "text-muted-ink",
                  selected === d.date && "shadow-[inset_3px_0_0_var(--md-blue)]",
                )}
              >
                <td className="px-4 whitespace-nowrap">
                  <span className="font-semibold">{dayLabel(d.date)}</span>
                  {d.is_today ? <span className="ml-1.5 text-[12px] font-semibold text-action">Today</span> : null}
                  {/* Phones: the notes sit under the day instead of in their own column. */}
                  {notes.length && !d.holiday ? (
                    <span className="block text-[12px] whitespace-normal text-muted-ink sm:hidden">
                      {notes.map((n) => (
                        <span key={n.text} className={cn("mr-2 inline-flex items-center gap-1", n.warn && "font-semibold text-warn")}>
                          {n.pin ? <Pin className="size-3" aria-hidden /> : n.warn ? <TriangleAlert className="size-3" aria-hidden /> : null}
                          {n.text}
                        </span>
                      ))}
                    </span>
                  ) : null}
                </td>
                {d.holiday ? (
                  <td colSpan={3} className="px-4 text-muted-ink">
                    {d.holiday} · no duty
                  </td>
                ) : (
                  <>
                    <td className="px-4">
                      <span className="inline-flex items-center gap-2">
                        {d.master ? <Avatar person={d.master} size={22} /> : null}
                        {d.master?.name ?? "Nobody"}
                      </span>
                    </td>
                    <td className="px-4">
                      <span className="inline-flex items-center gap-2">
                        {d.secondary ? <Avatar person={d.secondary} size={22} /> : null}
                        {d.secondary?.name ?? "Nobody"}
                      </span>
                    </td>
                    <td className="px-4 text-[12px] text-muted-ink max-sm:hidden">
                      {notes.map((n, i) => (
                        <span key={n.text} className={cn("inline-flex items-center gap-1", n.warn && "font-semibold text-warn")}>
                          {i > 0 ? <span className="mx-1 text-faint-ink">·</span> : null}
                          {n.pin ? <Pin className="size-3" aria-hidden /> : n.warn ? <TriangleAlert className="size-3" aria-hidden /> : null}
                          {n.text}
                        </span>
                      ))}
                    </td>
                  </>
                )}
              </tr>,
            ];
          })}
          {!rows.length ? (
            <tr>
              <td colSpan={4} className="px-4 py-8 text-center text-muted-ink">
                {mine ? "No duty days this month." : "No working days this month."}
              </td>
            </tr>
          ) : null}
        </tbody>
      </table>
    </div>
  );
}
