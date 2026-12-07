"use client";

import { useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useMe } from "@/components/shell/providers";
import { HoldButton } from "@/components/md/motion-bits";
import { api, unwrap, useAction, useApiQuery } from "@/lib/api";
import { ROLE_LABELS, type Role, useSession } from "@/lib/session";

function hhmm(iso: string | undefined) {
  const m = iso?.match(/T(\d\d:\d\d)/);
  return m ? m[1] : "";
}

/** All demo tools in one place (audit B6): simulated clock, who you are signed in as, chat, controls, reset. */
export function DemoPill({ onNavigate }: { onNavigate?: () => void }) {
  const me = useMe();
  const qc = useQueryClient();
  const { role, person, setSession } = useSession();
  const [open, setOpen] = useState(false);
  const demo = useApiQuery(["demo"], () => unwrap(api.GET("/api/demo")), { enabled: open && !!me?.demo_mode });
  const clock = useAction((action: string) => unwrap(api.POST("/api/demo/clock", { body: { action, to: null } })));
  const reset = useAction(() => unwrap(api.POST("/api/demo/reset")));
  if (!me?.demo_mode) return null;
  const canControl = me.permissions.includes("demo.control");
  const options = (Object.keys(ROLE_LABELS) as Role[]).flatMap((r) => (me.personas?.[r] ?? []).map((p) => ({ key: `${r}:${p.id}`, r, p })));
  const switchTo = (key: string) => {
    const [r, pid] = key.split(":");
    setSession({ role: r as Role, person: pid });
    qc.invalidateQueries();
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="num inline-flex h-9 items-center gap-2 rounded-full border border-line bg-panel px-3 text-[12px] font-semibold text-ink hover:bg-subtle"
          aria-label="Demo tools"
        >
          <span className="rounded-full bg-duty px-1.5 py-px text-[10px] font-bold tracking-[0.06em] text-on-duty uppercase">Demo</span>
          {hhmm(me.now)}
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[340px] space-y-4 p-4">
        <div className="space-y-2">
          <div className="flex items-baseline justify-between">
            <span className="text-[13px] font-semibold">Clock</span>
            <span className="num font-mono text-[13px]">{demo.data?.now_label ?? hhmm(me.now)}</span>
          </div>
          {canControl ? (
            <div className="flex flex-wrap gap-1.5">
              <Button size="sm" onClick={() => clock.mutate("next_morning")}>08:45 next working day</Button>
              <Button size="sm" variant="outline" onClick={() => clock.mutate("plus_hour")}>+1 hour</Button>
            </div>
          ) : null}
        </div>
        <div className="space-y-1.5">
          <span className="text-[13px] font-semibold">Signed in as</span>
          <Select value={`${role}:${person}`} onValueChange={switchTo}>
            <SelectTrigger className="h-9 w-full"><SelectValue /></SelectTrigger>
            <SelectContent>
              {(Object.keys(ROLE_LABELS) as Role[]).map((r) => (
                <SelectGroup key={r}>
                  <SelectLabel>{ROLE_LABELS[r]}</SelectLabel>
                  {options.filter((o) => o.r === r).map((o) => (
                    <SelectItem key={o.key} value={o.key}>{o.p.full_name}</SelectItem>
                  ))}
                </SelectGroup>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line pt-3 text-[13px] font-semibold">
          <Link href="/slack" onClick={() => { setOpen(false); onNavigate?.(); }}>Chat and email</Link>
          {canControl ? <Link href="/demo" onClick={() => { setOpen(false); onNavigate?.(); }}>Demo controls</Link> : null}
          {canControl ? (
            <HoldButton className="ml-auto h-8 px-2.5 text-[12px]" disabled={reset.isPending} onConfirm={() => reset.mutate(undefined)} label="Hold to reset demo data">
              Hold to reset
            </HoldButton>
          ) : null}
        </div>
      </PopoverContent>
    </Popover>
  );
}
