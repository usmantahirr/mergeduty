"use client";

/**
 * The Rotation side panel (redesign 8 Dec), shared by Timeline and List: who's on the selected day, why (automatic,
 * pinned and by whom, who was skipped, who is on duty while out), and Change who's on, Swap with a day and Mark
 * someone out. Sticky beside the views at 1024 px and up; a bottom sheet on phones (the page decides).
 */
import { Pin, TriangleAlert } from "lucide-react";
import { useEffect, useState } from "react";

import { Avatar, Panel, PanelHeader, Why } from "@/components/md/bits";
import { ConfirmAction } from "@/components/md/confirm";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { api, type Schemas, unwrap } from "@/lib/api";

export type Day = Schemas["RotationDay"];
type Person = Schemas["PersonRef"];

export function parse(d: string) {
  const [y, m, dd] = d.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, dd));
}

export function dayLabel(d: string) {
  return parse(d).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
}

/** The day's notes, in the order the List view and the panel show them. Facts only; the API decided them. */
export function dayNotes(
  day: Day,
  unreadable: Set<string>,
  opts: { calendar?: boolean; out?: boolean } = {},
): { text: string; warn: boolean; pin?: boolean }[] {
  const out: { text: string; warn: boolean; pin?: boolean }[] = [];
  if (day.pinned) out.push({ text: `Pinned${day.pinned_by ? ` by ${day.pinned_by}` : ""}${day.reason ? ` (${day.reason})` : ""}`, warn: false, pin: true });
  for (const s of day.skipped) out.push({ text: `${s.person.name} skipped (${s.why})`, warn: true });
  for (const c of day.clash) out.push({ text: `${c.name} is on duty while out`, warn: true });
  const blind = [day.master, day.secondary].filter((p): p is Person => !!p && unreadable.has(p.id));
  if (blind.length && opts.calendar !== false) out.push({ text: `${blind.map((p) => p.name).join(" and ")}: calendar can't be read`, warn: true });
  const outNames = day.out.filter((p) => !day.clash.some((c) => c.id === p.id)).map((p) => p.name);
  if (outNames.length && opts.out !== false) out.push({ text: `${outNames.join(", ")} out`, warn: false });
  return out;
}

export function DayPanel({
  day,
  pool,
  days,
  editable,
  unreadable,
  onMarkOut,
}: {
  day: Day | undefined;
  pool: Person[];
  days: Day[];
  editable: boolean;
  unreadable: Set<string>;
  onMarkOut: (date: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [master, setMaster] = useState("");
  const [secondary, setSecondary] = useState("");
  const [swapWith, setSwapWith] = useState("");
  const [confirm, setConfirm] = useState<"save" | "swap" | null>(null);
  useEffect(() => {
    setMaster(day?.master?.id ?? "");
    setSecondary(day?.secondary?.id ?? "");
    setSwapWith("");
    setEditing(false);
  }, [day]);
  if (!day) return null;
  const canEdit = editable && !day.is_past && day.is_workday;
  const changed = master !== (day.master?.id ?? "") || secondary !== (day.secondary?.id ?? "");
  const future = days.filter((d) => !d.is_past && d.is_workday && d.date !== day.date && d.master);
  const notes = dayNotes(day, unreadable, { out: false });

  if (!day.is_workday) {
    return (
      <Panel>
        <PanelHeader help="rotation.day" title={dayLabel(day.date)} />
        <p className="px-5 py-4 text-[14px] text-muted-ink">
          {day.holiday ? `${day.holiday}: no duty.` : "Weekend: no duty."} MRs that arrive wait for the next working day&apos;s merge master.
        </p>
      </Panel>
    );
  }
  return (
    <Panel>
      <PanelHeader help="rotation.day" title={`${dayLabel(day.date)}${day.is_today ? " · today" : ""}`} />
      <div className="flex flex-col gap-4 p-5">
        <dl className="grid grid-cols-[100px_1fr] items-center gap-x-3 gap-y-2 text-[14px]">
          <dt className="t-meta">Merge master</dt>
          <dd className="flex items-center gap-2">
            {day.master ? <Avatar person={day.master} size={24} /> : null}
            <span className="font-semibold">{day.master?.full_name ?? "Nobody"}</span>
          </dd>
          <dt className="t-meta">Secondary</dt>
          <dd className="flex items-center gap-2">
            {day.secondary ? <Avatar person={day.secondary} size={24} /> : null}
            {day.secondary?.full_name ?? "Nobody"}
          </dd>
          {day.out.length ? (
            <>
              <dt className="t-meta">Out</dt>
              <dd>{day.out.map((p) => p.name).join(", ")}</dd>
            </>
          ) : null}
        </dl>
        <ul className="flex flex-col gap-1.5 text-[13px] leading-snug text-muted-ink">
          {notes.length ? null : <li>{day.is_past ? "Past day, kept as it was." : "Automatic from the pool order."}</li>}
          {notes.map((n) => (
            <li key={n.text} className={n.warn ? "flex items-start gap-1.5 font-semibold text-warn" : "flex items-start gap-1.5"}>
              {n.pin ? <Pin className="mt-0.5 size-3.5 shrink-0" aria-hidden /> : n.warn ? <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden /> : null}
              {n.text}
              {n.pin ? <span className="font-normal">. Never recomputed.</span> : null}
            </li>
          ))}
        </ul>

        {canEdit && editing ? (
          <div className="flex flex-col gap-3 rounded-lg border border-line-soft p-3">
            <div className="space-y-1.5">
              <Label>Merge master</Label>
              <Select value={master} onValueChange={setMaster}>
                <SelectTrigger className="h-9 w-full">
                  <SelectValue placeholder="Nobody" />
                </SelectTrigger>
                <SelectContent>
                  {pool.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.full_name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Secondary</Label>
              <Select value={secondary} onValueChange={setSecondary}>
                <SelectTrigger className="h-9 w-full">
                  <SelectValue placeholder="Nobody" />
                </SelectTrigger>
                <SelectContent>
                  {pool
                    .filter((p) => p.id !== master)
                    .map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {p.full_name}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button disabled={!changed || !master} onClick={() => setConfirm("save")}>
                Save and notify
              </Button>
              <Button variant="ghost" onClick={() => setEditing(false)}>
                Cancel
              </Button>
              <Why>{!master ? "Pick a merge master first" : !changed ? "Change the master or secondary to save" : null}</Why>
            </div>
          </div>
        ) : null}

        {canEdit ? (
          <div className="flex flex-wrap gap-2">
            {!editing ? <Button onClick={() => setEditing(true)}>Change who&apos;s on</Button> : null}
            {/* Research 8 Dec: a button like its neighbours that opens the day picker. */}
            <Popover>
              <PopoverTrigger asChild>
                <Button variant="outline">Swap with a day</Button>
              </PopoverTrigger>
              <PopoverContent align="start" className="max-h-[320px] w-[240px] overflow-y-auto p-1">
                {future.slice(0, 25).map((d) => (
                  <button
                    key={d.date}
                    type="button"
                    onClick={() => {
                      setSwapWith(d.date);
                      setConfirm("swap");
                    }}
                    className="flex w-full items-center justify-between rounded-md px-2.5 py-2 text-left text-[13px] hover:bg-hover focus-visible:bg-hover focus-visible:outline-none"
                  >
                    <span>{dayLabel(d.date)}</span>
                    <span className="text-muted-ink">{d.master?.name}</span>
                  </button>
                ))}
              </PopoverContent>
            </Popover>
            <Button variant="outline" onClick={() => onMarkOut(day.date)}>
              Mark someone out
            </Button>
          </div>
        ) : !editable && !day.is_past ? (
          <p className="text-[12px] text-muted-ink">Only the manager changes days. You can hand over your own day or ask for a swap on My duty.</p>
        ) : null}

        {confirm ? (
          <ConfirmAction
            open
            onOpenChange={(o) => !o && setConfirm(null)}
            title={confirm === "save" ? `Save ${dayLabel(day.date)}?` : `Swap ${dayLabel(day.date)} and ${dayLabel(swapWith)}?`}
            body="The day is pinned: automatic recomputation never changes it. The people whose duty changes get a Slack DM."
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
