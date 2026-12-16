"use client";

import { useState } from "react";

import { Panel, PanelHeader } from "@/components/md/bits";
import { plus } from "@/components/rotation/period";
import { ConfirmAction } from "@/components/md/confirm";
import { MarkOutDialog } from "@/components/rotation/mark-out";
import { useMe } from "@/components/shell/providers";
import { Button } from "@/components/ui/button";
import { useMr } from "@/components/mr/mr-detail";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { api, type Schemas, unwrap, useApiQuery } from "@/lib/api";

/** What an engineer can do for themselves. Every change notifies the manager and is audited. */
export function SelfService({ today }: { today: string }) {
  const me = useMe();
  const duty = useApiQuery(["my-duty"], () => unwrap(api.GET("/api/my-duty")));
  const todayView = useApiQuery(["today"], () => unwrap(api.GET("/api/today")));
  const [out, setOut] = useState(false);
  const [handover, setHandover] = useState(false);
  const [swap, setSwap] = useState(false);
  const [pass, setPass] = useState(false);
  const [accounts, setAccounts] = useState(false);
  const d = duty.data;
  const t = todayView.data?.today;
  const isMaster = !!me?.person && t?.master?.id === me.person.id;
  const items = [
    { title: "Mark me out of office", note: "Usually read from Google Calendar; add a range here if it isn't there", btn: "Add dates", on: () => setOut(true), show: true },
    { title: "Hand over today", note: t?.secondary ? `${t.secondary.name} goes on duty; both are told` : "Only the person on duty today can hand over", btn: "Hand over", on: () => setHandover(true), show: isMaster },
    { title: "Swap one of my days", note: "The other person can review and accept in My duty", btn: "Request swap", on: () => setSwap(true), show: !!d?.next_days.length },
    { title: "Pass an MR to someone else", note: "They get a DM with the summary", btn: "Reassign", on: () => setPass(true), show: !!d?.open_assigned.length },
    { title: "My accounts", note: "GitLab, Slack and calendar, found from your email", btn: "Check", on: () => setAccounts(true), show: true },
  ].filter((i) => i.show);
  if (!me?.person) return null;
  return (
    <Panel>
      <PanelHeader help="people.self" title="Duty actions" />
      <ul className="divide-y divide-line-soft px-5 pb-2">
        {items.map((i) => (
          <li key={i.title} className="flex items-center gap-3 py-3">
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-semibold">{i.title}</div>
              <div className="text-[12px] text-muted-ink">{i.note}</div>
            </div>
            <Button variant="outline" size="sm" onClick={i.on}>{i.btn}</Button>
          </li>
        ))}
      </ul>
      <MarkOutDialog open={out} onOpenChange={setOut} people={[]} fixedPerson={me.person} defaultDate={today} />
      <ConfirmAction
        open={handover}
        onOpenChange={setHandover}
        schedule title="Hand over today?"
        body="Started reviews stay with you. Check the transfers below. Future shifts stay as planned."
        confirmLabel="Hand over"
        run={(preview, version) => unwrap(api.POST("/api/rotation/handover", { body: { preview, version } }))}
      />
      {d && swap ? <SwapDialog open={swap} onOpenChange={setSwap} mine={d.next_days} /> : null}
      {d && pass ? <PassDialog open={pass} onOpenChange={setPass} mrs={d.open_assigned} /> : null}
      <Dialog open={accounts} onOpenChange={setAccounts}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Your linked accounts</DialogTitle>
            <DialogDescription>Matched from your sign-in email. Ask a manager to correct any mismatch.</DialogDescription>
          </DialogHeader>
          <dl className="divide-y divide-line-soft rounded-md border border-line text-[13px]">
            {Object.entries(d?.linked ?? {}).map(([k, v]) => (
              <div key={k} className="flex justify-between gap-3 px-3 py-2">
                <dt className="text-muted-ink">{k}</dt>
                <dd className="font-mono text-[12px]">{v}</dd>
              </div>
            ))}
          </dl>
        </DialogContent>
      </Dialog>
    </Panel>
  );
}

function label(d: string) {
  const [y, m, dd] = d.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, dd)).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
}

export function SwapDialog({ open, onOpenChange, mine }: { open: boolean; onOpenChange: (o: boolean) => void; mine: Schemas["RotationDay"][] }) {
  const me = useMe();
  const today = me?.now.slice(0, 10) ?? "";
  const until = today ? plus(today, 120) : "";
  const rot = useApiQuery(["rotation", today, until], () => unwrap(api.GET("/api/rotation/days", {
    params: { query: { start: today, end: until } },
  })), { enabled: open && !!today });
  const [myDate, setMyDate] = useState("");
  const [other, setOther] = useState("");
  const [od, op] = other.split("|");
  const offers = rot.data?.days.filter(d => d.master?.id === me?.person?.id || d.secondary?.id === me?.person?.id) ?? mine;
  const offered = offers.find(d => d.date === myDate);
  const shifts = (rot.data?.days ?? []).filter(d => !d.is_past && d.is_workday && d.date !== myDate)
    .flatMap(d => [d.master, d.secondary].flatMap((p, index) =>
      !p || p.id === me?.person?.id || offered?.out.some(o => o.id === p.id) || d.out.some(o => o.id === me?.person?.id)
        ? [] : [{ value: d.date + "|" + p.id, text: [label(d.date), index ? "Backup" : "On duty", p.full_name].join(" · ") }]));
  return (
    <ConfirmAction open={open} onOpenChange={onOpenChange} title="Request a swap" confirmLabel="Send request"
      body="These changes would take effect on acceptance. Only the request goes out now."
      inputsKey={myDate + other} ready={!!myDate && shifts.some(s => s.value === other)}
      run={(preview, version) => unwrap(api.POST("/api/rotation/swap-requests", {
        body: { my_date: myDate, other: op, other_date: od, preview, version },
      }))}>
      <div className="space-y-2">
        <Label htmlFor="offer">Your shift</Label>
        <Select value={myDate} onValueChange={v => { setMyDate(v); setOther(""); }}>
          <SelectTrigger id="offer" className="w-full"><SelectValue placeholder="Choose a shift" /></SelectTrigger>
          <SelectContent>{offers.map(d => <SelectItem key={d.date} value={d.date}>
            {label(d.date)} · {d.master?.id === me?.person?.id ? "On duty" : "Backup"}
          </SelectItem>)}</SelectContent>
        </Select>
        <Label htmlFor="receive">Shift to take</Label>
        <Select value={other} onValueChange={setOther} disabled={!myDate || !shifts.length}>
          <SelectTrigger id="receive" className="w-full"><SelectValue placeholder="Choose a date, role and person" /></SelectTrigger>
          <SelectContent>{shifts.map(s => <SelectItem key={s.value} value={s.value}>{s.text}</SelectItem>)}</SelectContent>
        </Select>
        {rot.error && <p role="alert">{rot.error.message}</p>}
        {myDate && rot.data && !shifts.length && <p role="status">No other shifts available.</p>}
      </div>
    </ConfirmAction>
  );
}

export function PassDialog({ open, onOpenChange, mrs }: { open: boolean; onOpenChange: (o: boolean) => void; mrs: Schemas["QueueItem"][] }) {
  const [mr, setMr] = useState("");
  const [to, setTo] = useState("");
  const detail = useMr(mr || null);
  const pool = detail.data?.pass_candidates ?? [];
  return (
    <ConfirmAction open={open} onOpenChange={onOpenChange} title="Pass an MR" confirmLabel="Pass it on"
      inputsKey={mr + "|" + to} ready={!!mr && pool.some(p => p.id === to)}
      run={(preview, version) => unwrap(api.POST("/api/mrs/{mr_id}/pass", {
        params: { path: { mr_id: mr } }, body: { to, preview, version },
      }))}>
      <div className="space-y-2">
        <Label htmlFor="pass-mr">Assigned MR</Label>
        <Select value={mr} onValueChange={v => { setMr(v); setTo(""); }}>
          <SelectTrigger id="pass-mr" className="w-full"><SelectValue placeholder="Choose an MR" /></SelectTrigger>
          <SelectContent>{mrs.map(m => <SelectItem key={m.id} value={m.id}>{m.ref} {m.title}</SelectItem>)}</SelectContent>
        </Select>
        <Label htmlFor="pass-to">Available reviewer</Label>
        <Select value={to} onValueChange={setTo} disabled={!pool.length}>
          <SelectTrigger id="pass-to" className="w-full"><SelectValue placeholder="Choose a reviewer" /></SelectTrigger>
          <SelectContent>{pool.map(p => <SelectItem key={p.id} value={p.id}>{p.full_name}</SelectItem>)}</SelectContent>
        </Select>
        {detail.error && <p role="alert">{detail.error.message}</p>}
        {mr && !detail.data && !detail.error && <p role="status">Checking availability…</p>}
        {detail.data && !pool.length && <p role="status">No eligible reviewers available.</p>}
      </div>
    </ConfirmAction>
  );
}
