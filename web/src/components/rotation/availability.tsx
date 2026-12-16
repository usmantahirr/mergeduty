"use client";

import { useState } from "react";
import { ConfirmAction } from "@/components/md/confirm";
import { Button } from "@/components/ui/button";
import { api, type Schemas, unwrap } from "@/lib/api";
import { shortDay } from "./schedule-impact";

type Check = Schemas["AvailabilityCheck"];
type Reply = Schemas["AvailabilityBody"]["action"];

export function Availability({ checks, day }: { checks: Check[]; day?: Schemas["RotationDay"] }) {
  const [dialog, setDialog] = useState<{ action: Reply; check: Check }>();
  if (!checks.length) return null;
  const replying = !day;
  return <div className="space-y-3">
    <h3 className="font-semibold">{replying ? "Can you cover these shifts?" : "Availability checks"}</h3>
    {checks.map(check => {
      const waiting = day?.pending?.includes(check.person.id);
      const declined = day?.declined?.includes(check.person.id);
      const role = check.role === "primary" ? "On duty" : "Backup";
      return <div key={check.key} className="space-y-2 border-t border-line pt-3">
        <p className="text-sm font-medium">{replying ? shortDay(check.day) : check.person.full_name} · {role}</p>
        {!replying && <p className="text-[13px] text-warn">{declined ? "Declined · choose new cover" : waiting ? "Waiting for a reply in My duty" : "Calendar unavailable"}</p>}
        <div className="flex flex-wrap gap-2">
          {replying ? <>
            <Button size="sm" onClick={() => setDialog({ check, action: "confirm" })}>I can cover</Button>
            <Button size="sm" variant="outline" onClick={() => setDialog({ check, action: "decline" })}>Unavailable</Button>
          </> : <>
            {!waiting && <Button size="sm" variant="outline" onClick={() => setDialog({ check, action: "request" })}>{declined ? "Ask again" : "Ask in My duty"}</Button>}
            {!declined && <Button size="sm" variant="outline" onClick={() => setDialog({ check, action: "confirm" })}>Confirm manually</Button>}
          </>}
        </div>
      </div>;
    })}
    {dialog && <ConfirmAction open onOpenChange={open => { if (!open) setDialog(undefined); }}
      title={dialog.action === "request" ? "Request availability?" : dialog.action === "decline" ? "Let the manager know?" : "Confirm this shift?"}
      body={dialog.action === "request" ? "The reviewer can reply in My duty. Delivery is simulated in this workspace."
        : dialog.action === "decline" ? "This shift will be flagged for replacement. You stay assigned until a manager changes it."
        : replying ? "Your manager will see your reply. The schedule stays the same." : "Only confirm if you’ve checked directly with the reviewer."}
      confirmLabel={dialog.action === "request" ? "Send request" : dialog.action === "decline" ? "Mark unavailable" : "Confirm shift"}
      run={(preview, version) => unwrap(api.POST("/api/rotation/availability", { body: { preview, version, action: dialog.action, keys: [dialog.check.key] } }))} />}
  </div>;
}
