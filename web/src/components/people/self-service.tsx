"use client";

import { useState } from "react";

import { Panel, PanelHeader } from "@/components/md/bits";
import { ConfirmAction } from "@/components/md/confirm";
import { MarkOutDialog } from "@/components/rotation/mark-out";
import { useMe } from "@/components/shell/providers";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { api, type Schemas, unwrap, useAction, useApiQuery } from "@/lib/api";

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
    { title: "Hand over today", note: t?.secondary ? `${t.secondary.name} becomes merge master; both are told` : "Only today's merge master can hand over", btn: "Hand over", on: () => setHandover(true), show: isMaster },
    { title: "Swap one of my days", note: "The other person accepts in Slack", btn: "Request swap", on: () => setSwap(true), show: !!d?.next_days.length },
    { title: "Pass an MR to someone else", note: "They get a DM with the summary", btn: "Reassign", on: () => setPass(true), show: !!d?.open_assigned.length },
    { title: "My accounts", note: "GitLab, Slack and calendar, found from your email", btn: "Check", on: () => setAccounts(true), show: true },
  ].filter((i) => i.show);
  if (!me?.person) return null;
  return (
    <Panel>
      <PanelHeader help="people.self" title={`Your settings (${me.person.name})`} />
      <p className="px-5 pt-3 text-[12px] text-muted-ink">Changes notify the manager and go in the audit log.</p>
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
        title={`Hand today over to ${t?.secondary?.name ?? "the secondary"}?`}
        confirmLabel="Hand over"
        run={(preview) => unwrap(api.POST("/api/rotation/handover", { body: { preview } }))}
      />
      {d ? <SwapDialog open={swap} onOpenChange={setSwap} mine={d.next_days} /> : null}
      {d ? <PassDialog open={pass} onOpenChange={setPass} mrs={d.open_assigned} /> : null}
      <Dialog open={accounts} onOpenChange={setAccounts}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Your linked accounts</DialogTitle>
            <DialogDescription>Matched from your sign-in email. Ask an admin if one is wrong.</DialogDescription>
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
  const rot = useApiQuery(["rotation"], () => unwrap(api.GET("/api/rotation/days")), { enabled: open });
  const [myDate, setMyDate] = useState("");
  const [other, setOther] = useState("");
  const send = useAction(() => {
    const [od, op] = other.split("|");
    return unwrap(api.POST("/api/rotation/swap-requests", { body: { my_date: myDate, other: op, other_date: od } }));
  });
  const theirs = (rot.data?.days ?? []).filter(
    (d) => !d.is_past && d.is_workday && d.master && d.master.id !== me?.person?.id && d.date !== myDate,
  );
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Request a swap</DialogTitle>
          <DialogDescription>The other person gets a Slack DM with Accept and Decline. Nothing changes until they accept.</DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5">
          <Label>My day</Label>
          <Select value={myDate} onValueChange={setMyDate}>
            <SelectTrigger className="w-full"><SelectValue placeholder="Pick one of your duty days" /></SelectTrigger>
            <SelectContent>
              {mine.map((d) => (
                <SelectItem key={d.date} value={d.date}>
                  {label(d.date)} · {d.master?.id === me?.person?.id ? "merge master" : "secondary"}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label>Their day</Label>
          <Select value={other} onValueChange={setOther}>
            <SelectTrigger className="w-full"><SelectValue placeholder="Pick a day and person" /></SelectTrigger>
            <SelectContent>
              {theirs.slice(0, 30).map((d) => (
                <SelectItem key={d.date} value={`${d.date}|${d.master!.id}`}>
                  {label(d.date)} · {d.master!.full_name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button disabled={!myDate || !other || send.isPending} onClick={() => send.mutate(undefined, { onSuccess: () => onOpenChange(false) })}>
            Send request
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function PassDialog({ open, onOpenChange, mrs }: { open: boolean; onOpenChange: (o: boolean) => void; mrs: Schemas["QueueItem"][] }) {
  const me = useMe();
  const [mr, setMr] = useState("");
  const [to, setTo] = useState("");
  const pass = useAction(() => unwrap(api.POST("/api/mrs/{mr_id}/pass", { params: { path: { mr_id: mr } }, body: { to, preview: false } })));
  const pool = (me?.personas?.engineer ?? []).filter((p) => p.id !== me?.person?.id);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Pass an MR to someone else</DialogTitle>
          <DialogDescription>They get a DM with the summary and the buttons. The manager sees it in the audit log.</DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5">
          <Label>MR</Label>
          <Select value={mr} onValueChange={setMr}>
            <SelectTrigger className="w-full"><SelectValue placeholder="Pick one of your MRs" /></SelectTrigger>
            <SelectContent>{mrs.map((m) => <SelectItem key={m.id} value={m.id}>{m.ref} {m.title}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label>To</Label>
          <Select value={to} onValueChange={setTo}>
            <SelectTrigger className="w-full"><SelectValue placeholder="Pick a person" /></SelectTrigger>
            <SelectContent>{pool.map((p) => <SelectItem key={p.id} value={p.id}>{p.full_name}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button disabled={!mr || !to || pass.isPending} onClick={() => pass.mutate(undefined, { onSuccess: () => onOpenChange(false) })}>Pass it on</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
