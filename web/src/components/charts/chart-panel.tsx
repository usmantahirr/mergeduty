"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import type { Schemas } from "@/lib/api";
import { useRef, useState } from "react";

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

/** Preserve the evidence list and its last focused MR while the drawer is open. */
export function useDrill() {
  const params = useSearchParams();
  const [drill, setDrill] = useState<{
    title: string; reviews: (Schemas["ReviewEvidence"] | Schemas["Resolution"] | Schemas["OpenWork"])[]; list?: string; clock?: string;
  } | null>(null);
  const selected = useRef<string | null>(null);
  const node = (
    <Dialog open={!!drill && !params.has("mr")} onOpenChange={o => { if (!o) { selected.current = null; setDrill(null); } }}>
      <DialogContent className="sm:max-w-xl" onOpenAutoFocus={e => {
        if (selected.current) {
          const link = document.getElementById("drill-" + selected.current);
          if (link) { e.preventDefault(); link.focus(); }
        }
      }}>
        <DialogHeader>
          <DialogTitle>{drill?.title}</DialogTitle>
          <DialogDescription>{drill?.reviews.length ?? 0} {drill?.reviews.length === 1 ? "merge request" : "merge requests"} · {drill?.reviews[0] && "decision" in drill.reviews[0] ? "First decision date" : drill?.clock === "wall" ? "Clock hours" : "Working hours"}</DialogDescription>
        </DialogHeader>
        {drill?.list && <Link href={drill.list} className="font-semibold text-action">View this week in All MRs →</Link>}
        <ul className="divide-y divide-line-soft">
          {drill?.reviews.map(row => {
            const next = new URLSearchParams(params.toString());
            next.set("mr", row.id);
            return (
              <li key={row.id}>
                <Link id={"drill-" + row.id} href={"?" + next} scroll={false} onClick={() => { selected.current = row.id; }}
                  className="block wrap-anywhere rounded-md px-2 py-3 text-[13px] no-underline hover:bg-subtle">
                  <span className="font-semibold">{row.repo} {row.ref} · {row.title}</span>
                  <span className="num mt-1 block text-muted-ink">
                    {"responsible" in row ? <>{row.responsible} · {row.elapsed}
                      {" · " + (row.mode === "watching" ? "Watched" : "Managed")}
                      {row.waiting && " · First review pending"}</> : "decision" in row ? <>
                      {row.day} · {row.decision === "approve" ? "Approved" : row.decision === "request_info" ? "Information requested" : "Escalated"}
                      {row.actor && " · " + row.actor}
                      {row.by_backup && " · By backup"}
                      {row.state === "opened" ? " · Still open" : row.state === "merged" ? " · Merged" : " · Closed"}
                      {row.followup && <strong className="text-ink"> · Follow-up by {row.followup}</strong>}
                    </> : <>
                      {row.waiting ? "First review pending · " + row.duration : row.duration ? "First review in " + row.duration : "Closed without review"}
                      {row.reviewer ? " · " + row.reviewer : row.waiting ? " · Unassigned" : ""}
                      {" · " + (row.mode === "watching" ? "Watched" : "Managed")}
                      {!!row.supporting.length && " · Also reviewing " + row.supporting.join(", ")}
                      {row.mine && " · Yours"}
                      <span className="mt-0.5 block">
                        {row.team} · {row.first === "approve" ? "Approved first" : row.first === "request_info" ? "Asked for information" : row.first === "escalate" ? "Escalated" : "No decision"}
                        {" · " + (row.state === "opened" ? "Open" : row.state === "merged" ? "Merged" : "Closed")}
                        {row.followup && <strong className="text-ink"> · Follow-up by {row.followup}</strong>}
                        {row.finished_on && " " + row.finished_on}
                        {row.merge_minutes != null && " · Merged in " + +(row.merge_minutes / 60).toFixed(1) + " h"}
                        {row.missing.length > 0 && " · Missing " + row.missing.join(", ")}
                      </span>
                    </>}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      </DialogContent>
    </Dialog>
  );
  return { open: setDrill, node };
}
