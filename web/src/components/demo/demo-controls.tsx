"use client";

import Link from "next/link";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Why } from "@/components/md/bits";
import { HoldButton } from "@/components/md/motion-bits";
import { api, unwrap, useAction, useApiQuery } from "@/lib/api";

/** DEMO.md controls: simulated clock, inject an MR scenario, mark someone out, reset. Manager or admin only. */
export function DemoControls({ compact }: { compact?: boolean }) {
  const q = useApiQuery(["demo"], () => unwrap(api.GET("/api/demo")));
  const [scenario, setScenario] = useState("undeclared-destroy");
  const [count, setCount] = useState("9");
  const [person, setPerson] = useState("");
  const [at, setAt] = useState("");
  const clock = useAction((body: { action: string; to?: string }) => unwrap(api.POST("/api/demo/clock", { body: { action: body.action, to: body.to ?? null } })));
  const inject = useAction(() => unwrap(api.POST("/api/demo/inject", { body: { scenario, count: scenario === "burst" ? Number(count) : 1 } })));
  const out = useAction(() => {
    const day = q.data!.now.slice(0, 10);
    return unwrap(api.POST("/api/demo/mark-out", { body: { person, start: day, end: day, title: "", preview: false } }));
  });
  const reset = useAction(() => unwrap(api.POST("/api/demo/reset")));
  const olderBot = useAction(() => unwrap(api.POST("/api/demo/older-bot")));
  const flood = useAction(() => unwrap(api.POST("/api/demo/flood")));
  const d = q.data;
  if (!d) return <p className="text-[13px] text-muted-ink">Loading the demo clock…</p>;
  const sc = d.scenarios.find((s) => s.key === scenario);
  const section = "space-y-2.5 border-t border-line-soft pt-3.5 first:border-0 first:pt-0";
  return (
    <div className="flex flex-col gap-3.5">
      <div className={section}>
        <div className="flex items-baseline justify-between">
          <span className="text-[13px] font-semibold">Clock</span>
          <span className="num font-mono text-[13px]">{d.now_label}</span>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <Button size="sm" onClick={() => clock.mutate({ action: "next_morning" })}>Jump to 08:45 next working day</Button>
          <Button size="sm" variant="outline" onClick={() => clock.mutate({ action: "plus_hour" })}>+1 hour</Button>
          <Button size="sm" variant="outline" onClick={() => clock.mutate({ action: "end_of_day" })}>To 18:00</Button>
          {!compact ? <Button size="sm" variant="outline" onClick={() => clock.mutate({ action: "play_week" })}>Play a week</Button> : null}
        </div>
        {!compact ? (
          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-0 space-y-1">
              <Label htmlFor="demo-at" className="text-[12px]">Or set a time (forward only)</Label>
              <Input id="demo-at" type="datetime-local" className="h-9 w-[220px] max-w-full" value={at} onChange={(e) => setAt(e.target.value)} />
            </div>
            <Button size="sm" variant="outline" disabled={!at} onClick={() => clock.mutate({ action: "set", to: at })}>Set clock</Button>
            {!at ? <span className="pb-2"><Why>Pick a time first</Why></span> : null}
          </div>
        ) : null}
        <p className="text-[12px] text-muted-ink">Every 08:45 that passes runs the morning messages and assigns waiting MRs.</p>
      </div>
      <div className={section}>
        <span className="text-[13px] font-semibold">Inject an MR</span>
        <div className="flex flex-wrap items-center gap-1.5">
          <Select value={scenario} onValueChange={setScenario}>
            <SelectTrigger aria-label="MR scenario" className="h-9 w-[220px]"><SelectValue /></SelectTrigger>
            <SelectContent>
              {d.scenarios.map((s) => (
                <SelectItem key={s.key} value={s.key} disabled={!s.remaining}>
                  {s.label} ({s.remaining} left)
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {scenario === "burst" ? <Input type="number" min={1} max={sc?.remaining ?? 15} className="h-9 w-[70px]" value={count} onChange={(e) => setCount(e.target.value)} aria-label="How many" /> : null}
          <Button size="sm" disabled={!sc?.remaining || inject.isPending} onClick={() => inject.mutate(undefined)}>Open MR</Button>
        </div>
        <p className="text-[12px] text-muted-ink">A burst of 9 shows overflow: the person on duty holds 8, the rest go to the backup in one batched DM.</p>
      </div>
      <div className={section}>
        <span className="text-[13px] font-semibold">A busy day</span>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" disabled={flood.isPending} onClick={() => flood.mutate(undefined)}>
            Flood the queue (45 MRs)
          </Button>
          <Button size="sm" variant="ghost" disabled={reset.isPending} onClick={() => reset.mutate(undefined)}>
            Reset
          </Button>
        </div>
      </div>
      {!compact ? (
        <div className={section}>
          <span className="text-[13px] font-semibold">Older bot still running on a taken-over repo</span>
          <div>
            <Button size="sm" variant="outline" className="h-auto min-h-8 max-w-full py-1.5 text-left whitespace-normal" disabled={olderBot.isPending} onClick={() => olderBot.mutate(undefined)}>
              Open an MR, then let the older bot change its reviewer
            </Button>
          </div>
          <p className="text-[12px] text-muted-ink">Shows the &quot;Two systems are assigning reviewers&quot; warning on Connections and the repo row.</p>
        </div>
      ) : null}
      <div className={section}>
        <span className="text-[13px] font-semibold">Mark someone out today</span>
        <div className="flex gap-1.5">
          <Select value={person} onValueChange={setPerson}>
            <SelectTrigger className="h-9 w-[180px]"><SelectValue placeholder="Pick a person" /></SelectTrigger>
            <SelectContent>{d.pool.map((p) => <SelectItem key={p.id} value={p.id}>{p.full_name}</SelectItem>)}</SelectContent>
          </Select>
          <Button size="sm" variant="outline" disabled={!person || out.isPending} onClick={() => out.mutate(undefined)}>Mark out</Button>
          {!person ? <span className="self-center"><Why>Pick a person first</Why></span> : null}
        </div>
        <p className="text-[12px] text-muted-ink">Like a calendar entry: if they hold today, the day is handed over.</p>
      </div>
      <div className={section}>
        <div className="flex flex-wrap items-center gap-2">
          <HoldButton disabled={reset.isPending} onConfirm={() => reset.mutate(undefined)} label="Hold to reset demo data to Monday 7 December, 08:52">
            Hold to reset demo data
          </HoldButton>
          <Link href="/slack" className="md-hit text-[13px] font-semibold">Open the chat view</Link>
        </div>
      </div>
    </div>
  );
}
