"use client";

/**
 * The Rotation side panel (redesign 8 Dec), shared by Timeline and List: who's on the selected day, why (automatic,
 * pinned and by whom, who was skipped, who is on duty while out), and Change who's on, Swap with a day and Mark
 * someone out. Keep edit state above the two layouts so resizing does not reset a swap or assignment.
 */
import { Pin, TriangleAlert } from "lucide-react";
import { useState } from "react";

import { Avatar, Panel, PanelHeader } from "@/components/md/bits";
import { Availability } from "./availability";
import type { Edit } from "./plan-dialog";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { Checkbox } from "@/components/ui/checkbox";
import type { Schemas } from "@/lib/api";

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
  const pair = [day.master, day.secondary].filter((p): p is Person => !!p && unreadable.has(p.id));
  const blind = pair.filter(p => day.unverified.includes(p.id));
  for (const p of pair) {
    if (day.confirmed.includes(p.id)) out.push({ text: p.name + " · manually confirmed", warn: false });
  }
  for (const p of blind) {
    if (day.declined?.includes(p.id)) out.push({ text: p.name + " declined · needs cover", warn: true });
    else if (day.pending?.includes(p.id)) out.push({ text: p.name + " · awaiting reply", warn: false });
  }
  if (blind.length && opts.calendar !== false) out.push({ text: `${blind.map((p) => p.name).join(" and ")}: calendar can't be read`, warn: true });
  const outNames = day.out.filter((p) => !day.clash.some((c) => c.id === p.id)).map((p) => p.name);
  if (outNames.length && opts.out !== false) out.push({ text: `${outNames.join(", ")} out`, warn: false });
  return out;
}

type Role = "master" | "secondary";
type Props = {
  day: Day;
  narrow: boolean;
  sheet: boolean;
  setSheet: (open: boolean) => void;
  data: Schemas["RotationView"];
  choices: Day[];
  editable: boolean;
  onMarkOut: (date: string) => void;
  onReview: (edits: Edit[]) => void;
};

export function DayPanel({ day, data, choices, editable, narrow, sheet, setSheet, onMarkOut, onReview }: Props) {
  const [mode, setMode] = useState<"assign" | "swap" | null>(null);
  const [lead, setLead] = useState(day.master?.id ?? "");
  const [backup, setBackup] = useState(day.secondary?.id ?? "");
  const [role, setRole] = useState<Role>("master");
  const [more, setMore] = useState<string[]>([]);
  const [kind, setKind] = useState<"swap" | Role>("master");
  const [target, setTarget] = useState("");
  const pool = data.pool;
  const unreadable = new Set(data.calendar_unreadable);
  const notes = dayNotes(day, unreadable, { out: false, calendar: !editable });
  const targets = choices.filter(d => d.editable && d.date !== day.date);
  const recommended = day.recommendations?.[role];
  const availableDays = [day, ...targets.filter(d => more.includes(d.date))];
  const people = [...data.fairness].sort((a,b) => Number(b.person.id === recommended) - Number(a.person.id === recommended));
  const person = (id: string) => pool.find(p => p.id === id)?.name ?? "Choose";
  const changed = lead !== day.master?.id || backup !== day.secondary?.id;
  const conflicts = availableDays.filter(d => d.out.some(o => o.id === lead || o.id === backup));
  const bulkDates = availableDays.filter(d => d.master?.id !== lead || d.secondary?.id !== backup);
  const label = (d: Day) => dayLabel(d.date) + " · " + (d.master?.name ?? "Gap") + " / " + (d.secondary?.name ?? "Gap");
  const selected = targets.find(d => d.date === target);
  const content = <Panel className="min-w-0 wrap-anywhere">
    <PanelHeader help="rotation.day" title={dayLabel(day.date) + (day.is_today ? " · Today" : "")} />
    <div className="grid gap-4 p-4 text-[14px]">
      {!day.is_workday ? <p>{day.holiday || "Non-working day"} · no duty.</p> : <>
        <dl className="grid grid-cols-[5rem_minmax(0,1fr)] items-center gap-2">
          {(["master", "secondary"] as const).map(slot => <div key={slot} className="contents">
            <dt className="text-[13px] text-muted-ink">{slot === "master" ? "On duty" : "Backup"}</dt>
            <dd className="flex items-center gap-2 font-medium"><Avatar person={day[slot]} size={24} />{day[slot]?.full_name ?? "Needs cover"}</dd>
          </div>)}
          {!!day.out.length && <><dt className="text-[13px] text-muted-ink">Out</dt><dd>{day.out.map(p => p.name).join(", ")}</dd></>}
        </dl>
        {!!notes.length && <ul className="space-y-1 text-[13px] text-muted-ink">{notes.map(n => <li key={n.text} className={n.warn ? "text-warn" : ""}>
          {n.pin ? <Pin className="mr-1 inline size-3" /> : n.warn && <TriangleAlert className="mr-1 inline size-3" />}{n.text}
        </li>)}</ul>}
        {editable && day.editable && <>
          <Availability day={day} checks={day.checks ?? []} />
          {!mode ? <div className="grid gap-2 border-t border-line pt-4">
            <Button onClick={() => setMode("assign")}>Change who’s on</Button>
            <Button variant="outline" onClick={() => setMode("swap")}>Move or swap shifts</Button>
            <Button variant="outline" onClick={() => onMarkOut(day.date)}>Mark someone out</Button>
          </div> : <div className="grid min-w-0 gap-3 border-t border-line pt-4">
            {mode === "assign" ? <>
              <div className="flex flex-wrap gap-1">
                {(["master","secondary"] as const).map(slot => <Button key={slot} size="sm" variant={role === slot ? "default" : "outline"}
                  aria-pressed={role === slot} onClick={() => setRole(slot)}>
                  {slot === "master" ? "On duty · " + person(lead) : "Backup · " + person(backup)}
                </Button>)}
              </div>
              <p className="text-xs text-muted-ink">Open reviews now · duty and backup totals for this period. Suggestions favour verified availability, lighter schedules and spare capacity.</p>
              <div className="md-scroll max-h-60 overflow-y-auto" role="group" aria-label="Reviewers">
                {people.map(({person: p, open_mrs, master, secondary}) => {
                  const out = availableDays.find(d => d.out.some(o => o.id === p.id));
                  const selected = (role === "master" ? lead : backup) === p.id;
                  const other = (role === "master" ? backup : lead) === p.id;
                  const status = out ? "Out " + dayLabel(out.date) : other ? "Other role" : unreadable.has(p.id) ? "Unverified"
                    : recommended === p.id && !more.length ? "Suggested" : "Available";
                  return <button key={p.id} type="button" disabled={!!out} aria-pressed={selected}
                    className="grid w-full gap-0.5 rounded-md px-2 py-2 text-left text-[13px] hover:bg-subtle disabled:text-muted-ink aria-pressed:bg-tint"
                    onClick={() => {
                      if (role === "master") { setLead(p.id); if (other) {setBackup(lead); setRole("secondary");} }
                      else {setBackup(p.id); if (other) {setLead(backup); setRole("master");} }
                    }}>
                    <span className="flex flex-wrap justify-between gap-1 font-medium">{p.full_name}
                      <span className={out || unreadable.has(p.id) ? "text-warn" : "text-action"}>{status}</span>
                    </span>
                    <span className="num text-xs text-muted-ink">{open_mrs} open · {master} on duty · {secondary} backup</span>
                  </button>;
                })}
              </div>
              <details><summary className="text-[13px] font-medium text-action">Apply this pair to more dates ({more.length})</summary>
                <div className="max-h-44 overflow-y-auto">{targets.map(d => <label key={d.date} className="flex items-center gap-2 py-2 text-[13px]">
                  <Checkbox checked={more.includes(d.date)} onCheckedChange={v => setMore(v ? [...more, d.date] : more.filter(x => x !== d.date))} />
                  {label(d)}
                </label>)}</div>
              </details>
              {!!conflicts.length && <p className="text-[13px] text-warn">A selected reviewer is out on {conflicts.map(d => dayLabel(d.date)).join(", ")}.</p>}
              <Button disabled={!lead || !backup || (!changed && !more.length) || !bulkDates.length || !!conflicts.length}
                onClick={() => onReview(bulkDates
                  .map(d => ({kind:"set", day:d.date, master:lead, secondary:backup})))}>Review changes</Button>
            </> : <>
              <label className="grid gap-1 font-medium">Exchange
                <select className="h-10 w-full rounded-md border border-line bg-panel px-2" value={kind}
                  onChange={e => setKind(e.target.value as typeof kind)}>
                  <option value="master">On duty only</option><option value="secondary">Backup only</option><option value="swap">Both roles</option>
                </select>
              </label>
              <label className="grid min-w-0 gap-1 font-medium">Date · on duty / backup
                <select className="h-10 w-full min-w-0 rounded-md border border-line bg-panel px-2 text-[13px]" value={target} onChange={e => setTarget(e.target.value)}>
                  <option value="">Choose a working day</option>
                  {targets.map(d => <option key={d.date} value={d.date}>{label(d)}{d.unverified.length ? " · Check" : ""}{d.pinned ? " · Pinned" : ""}</option>)}
                </select>
              </label>
              {selected && <div className="space-y-1 text-[13px] text-muted-ink">
                {[selected.master, selected.secondary].map((p,i) => <p key={i}>{i ? "Backup" : "On duty"} · {p?.full_name ?? "Missing"} {p && " · " + data.fairness.find(f => f.person.id === p.id)?.open_mrs + " open"}</p>)}
                {dayNotes(selected, unreadable).map(n => <p key={n.text} className={n.warn ? "text-warn" : ""}>{n.text}</p>)}
              </div>}
              <Button disabled={!selected} onClick={() => onReview([{kind, day:day.date, other:target}])}>Review exchange</Button>
            </>}
            <Button variant="ghost" onClick={() => setMode(null)}>Cancel</Button>
          </div>}
        </>}
        {!editable && day.editable && <p className="text-[13px] text-muted-ink">Ask for a swap in <a href="/my-duty">My duty</a>.</p>}
        {day.is_past && <p className="text-[13px] text-muted-ink">Past duty is locked.</p>}
      </>}
    </div>
  </Panel>;

  if (!narrow) return <aside className="md-scroll sticky top-[calc(var(--bar-height)+12px)] max-h-[calc(100dvh-var(--bar-height)-28px)] min-w-0">{content}</aside>;
  return <Sheet open={sheet || mode !== null} onOpenChange={open => {
    if (!open) setMode(null);
    setSheet(open);
  }}>
    <SheetContent side="bottom" className="max-h-[85dvh] overflow-y-auto rounded-t-xl border-line bg-ground p-3">
      <SheetTitle className="sr-only">{dayLabel(day.date)}</SheetTitle>
      {content}
    </SheetContent>
  </Sheet>;
}
