"use client";

import { useState } from "react";
import { ConfirmAction } from "@/components/md/confirm";
import { Checkbox } from "@/components/ui/checkbox";
import { api, type Schemas, unwrap } from "@/lib/api";
import { shortDay } from "./schedule-impact";

export type Edit = Schemas["PlanEdit"];
export function describe(edit: Edit) {
  const role = edit.kind === "master" ? "Move on duty" : edit.kind === "secondary" ? "Move backup" : edit.kind === "swap" ? "Swap both roles" : "Change reviewers";
  return role + " · " + shortDay(edit.day) + (edit.other ? " ↔ " + shortDay(edit.other) : "");
}

export function PlanDialog({ edits, onClose, onStage, onPublished }: {
  edits: Edit[]; onClose: () => void; onStage?: () => void; onPublished: () => void;
}) {
  const [recalculate, setRecalculate] = useState(false);
  return <ConfirmAction open schedule onOpenChange={open => { if (!open) onClose(); }}
    title={edits.length === 1 ? describe(edits[0]) : "Review schedule changes"}
    body="Selected dates will be pinned. Any review transfers happen when you publish."
    inputsKey={JSON.stringify([edits, recalculate])}
    confirmLabel={recalculate ? "Publish recalculation" : "Publish changes"}
    onStage={recalculate ? undefined : onStage} onSaved={onPublished}
    run={(preview, version) => unwrap(api.POST("/api/rotation/plan", { body: { edits, recalculate, preview, version } }))}>
    <label className="flex items-start gap-3 rounded-lg bg-subtle p-3">
      <Checkbox checked={recalculate} onCheckedChange={v => setRecalculate(v === true)} />
      <span className="grid gap-1">
        <span className="font-medium">Recalculate future rotation</span>
        <span className="text-[13px] text-muted-ink">{recalculate ? "Future assignments may shift for the entire 120-day schedule." : "Off · only your selected dates will change."}</span>
      </span>
    </label>
  </ConfirmAction>;
}
