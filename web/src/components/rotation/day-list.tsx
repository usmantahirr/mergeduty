"use client";

/**
 * Rotation › List (redesign 8 Dec, reference layout C): one row per working day with who is on duty, the backup
 * and the notes (pinned by whom, skipped, on duty while out, calendar can't be read, who's out). Week separator rows,
 * today tinted, holidays as "Christmas Day · no duty". The default on phones and for large teams.
 */
import { Pin, TriangleAlert } from "lucide-react";
import Link from "next/link";

import { Avatar } from "@/components/md/bits";
import { cn } from "@/lib/utils";

import { type Day, dayLabel, dayNotes, parse } from "./day-panel";

function CalWarn() {
  return (
    <span role="img" aria-label="Calendar can't be read" title="Calendar can't be read: time off may be missing" className="text-warn">
      <TriangleAlert className="size-3.5" aria-hidden />
    </span>
  );
}

export function DayList({
  days,
  selected,
  onSelect,
  unreadable,
  canManage,
  unreadableNames,
  mine,
}: {
  days: Day[];
  selected: string | null;
  onSelect: (d: string) => void;
  unreadable: Set<string>;
  canManage: boolean;
  unreadableNames: string[];
  mine: string | null;
}) {
  const rows = days.filter(
    (d) => (d.is_workday || (d.holiday && parse(d.date).getUTCDay() % 6 !== 0)) && (!mine || d.master?.id === mine || d.secondary?.id === mine),
  );
  if (!rows.length) return <p className="dawn-empty">{mine ? "No shifts for you in this period." : "No duty days in this period."}</p>;
  let lastWeek = "";
  return (
    <div className="md-scroll max-h-[68dvh] overflow-auto">
      {/* Research 8 Dec: the calendar problem once, above the table; rows keep only what is specific to the day. */}
      {unreadableNames.length ? (
        <p className="flex items-center gap-1.5 border-b border-line-soft bg-warn-soft px-4 py-2 text-[13px] text-warn">
          <TriangleAlert className="size-3.5 shrink-0" aria-hidden />
          {unreadableNames.join(" and ")}&apos;s {unreadableNames.length > 1 ? "calendars" : "calendar"} can&apos;t be read, so their time off may be missing.
          {canManage && <Link href="/manage/connections" className="font-semibold">
            Fix in Connections
          </Link>}
        </p>
      ) : null}
      <table className="dawn-days w-full text-[14px] sm:min-w-[560px]">
        <thead className="sticky top-0 z-10 bg-panel">
          <tr className="text-left">
            {["Day", "On duty", "Backup", "Notes"].map((h) => (
              <th key={h} scope="col" className={cn("t-group border-b border-line-soft px-4 py-2.5 whitespace-nowrap", h === "On duty" && "min-w-[140px]", h === "Notes" && "max-sm:hidden")}>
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
            const notes = dayNotes(d, unreadable, { calendar: false });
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
                  "h-11 cursor-pointer border-b border-line-soft hover:bg-hover focus-visible:bg-tint focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-action",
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
                        {d.master && d.unverified.includes(d.master.id) ? <CalWarn /> : null}
                      </span>
                    </td>
                    <td className="px-4">
                      <span className="inline-flex items-center gap-2">
                        {d.secondary ? <Avatar person={d.secondary} size={22} /> : null}
                        {d.secondary?.name ?? "Nobody"}
                        {d.secondary && d.unverified.includes(d.secondary.id) ? <CalWarn /> : null}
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
                {mine ? "No duty days in this period." : "No working days in this period."}
              </td>
            </tr>
          ) : null}
        </tbody>
      </table>
    </div>
  );
}
