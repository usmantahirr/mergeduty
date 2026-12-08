"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { can, useMe } from "@/components/shell/providers";
import { api, type Schemas, unwrap, useAction } from "@/lib/api";

type Kind = "request" | "escalate" | "approve" | null;

/** Take, Request information, Escalate, Record approval, Pass on, Open in GitLab (E-1..E-5, RK-5, A-7). */
export function MrActions({ mr }: { mr: Schemas["MRDetail"] }) {
  const me = useMe();
  const [open, setOpen] = useState<Kind>(null);
  const [note, setNote] = useState("");
  const [checked, setChecked] = useState(false);
  const [passTo, setPassTo] = useState<string>("");
  const id = mr.id;
  const path = { params: { path: { mr_id: id } } };

  const take = useAction(() => unwrap(api.POST("/api/mrs/{mr_id}/take", { ...path, body: { preview: false } })));
  const pass = useAction((to: string) => unwrap(api.POST("/api/mrs/{mr_id}/pass", { ...path, body: { to } })));
  const decide = useAction(async (k: Exclude<Kind, null>) => {
    if (k === "request") return unwrap(api.POST("/api/mrs/{mr_id}/request-info", { ...path, body: { note } }));
    if (k === "escalate") return unwrap(api.POST("/api/mrs/{mr_id}/escalate", { ...path, body: { note } }));
    return unwrap(api.POST("/api/mrs/{mr_id}/record-approval", { ...path, body: { note, checked_dependents: checked } }));
  });
  const resolve = useAction(() => unwrap(api.POST("/api/mrs/{mr_id}/resolve-escalation", path)));

  const canDecide = can(me, "mr.decide") && mr.state === "opened";
  const mine = me?.person && mr.assignee?.id === me.person.id;
  const escalated = mr.escalation?.state === "open";
  const pool = me?.personas?.engineer ?? [];

  const start = (k: Kind) => {
    setNote("");
    setChecked(false);
    setOpen(k);
  };

  const titles = {
    request: ["Request information", `A comment on ${mr.ref} asks ${mr.author.name} for the missing items. ${mr.author.name} also gets a DM with the template link.`],
    escalate: ["Escalate", `Posts in the team channel, tags ${mr.author.name} and the area owners, and opens an escalation owned by today's secondary.`],
    approve: ["Record dependents check", "This MR destroys a Critical resource. Record that you checked what depends on it; approve in GitLab as usual. MergeDuty never approves."],
  } as const;

  return (
    <div className="flex flex-wrap items-center gap-2">
      {canDecide ? (
        <>
          <Button variant={mr.suggest_request_info ? "default" : "outline"} onClick={() => start("request")}>
            Request information
          </Button>
          {escalated ? (
            <Button variant="outline" onClick={() => resolve.mutate(undefined)}>
              Resolve escalation
            </Button>
          ) : (
            <Button variant="outline" onClick={() => start("escalate")}>
              Escalate
            </Button>
          )}
          {mr.critical ? (
            <Button variant="outline" onClick={() => start("approve")}>
              Record dependents check
            </Button>
          ) : null}
        </>
      ) : null}
      {/* EXISTING-BOTS §2: on a watched repo the older bot picks reviewers, so no Take or Pass on. */}
      {can(me, "mr.take") && mr.state === "opened" && !mine && mr.bots.repo_mode !== "watching" ? (
        <Button variant="outline" onClick={() => take.mutate(undefined)} disabled={take.isPending}>
          Take
        </Button>
      ) : null}
      {can(me, "mr.reassign") && mr.state === "opened" && (mine || me?.role === "manager") && mr.bots.repo_mode !== "watching" ? (
        <Select
          value={passTo}
          onValueChange={(v) => {
            setPassTo("");
            pass.mutate(v);
          }}
        >
          <SelectTrigger className="h-9 w-[128px] bg-panel" aria-label="Pass on to">
            <SelectValue placeholder="Pass on to" />
          </SelectTrigger>
          <SelectContent>
            {pool
              .filter((p) => p.id !== mr.assignee?.id)
              .map((p) => (
                <SelectItem key={p.id} value={p.id}>
                  {p.full_name}
                </SelectItem>
              ))}
          </SelectContent>
        </Select>
      ) : null}
      <Button variant="outline" asChild>
        <a href={mr.web_url} target="_blank" rel="noreferrer">
          Open in GitLab
        </a>
      </Button>

      <Dialog open={open !== null} onOpenChange={(o) => !o && setOpen(null)}>
        {open ? (
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>
                {titles[open][0]} · {mr.ref}
              </DialogTitle>
              <DialogDescription>{titles[open][1]}</DialogDescription>
            </DialogHeader>
            {open === "escalate" ? (
              <div className="rounded-md bg-subtle px-3 py-2.5 text-[13px]">
                <div className="mb-1 font-semibold">Owners who will be tagged</div>
                {mr.owners.length ? (
                  <ul className="space-y-0.5">
                    {mr.owners.map((o) => (
                      <li key={o.pattern}>
                        <span className="font-mono text-[12px]">{o.pattern}</span> → {o.owners.map((p) => p.name).join(", ")}{" "}
                        <span className="text-[12px] text-muted-ink">({o.source === "codeowners" ? "CODEOWNERS" : "portal"})</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <span className="text-muted-ink">No owner rule matches; the post goes to the team channel.</span>
                )}
              </div>
            ) : null}
            {open === "request" && mr.suggest_request_info ? (
              <p className="rounded-md bg-bad-soft px-3 py-2 text-[13px] text-bad">
                The plan destroys something the MR does not declare. Request information first, never a judgment call.
              </p>
            ) : null}
            <div className="space-y-1.5">
              <Label htmlFor="note">Note {open === "approve" ? "(optional)" : "for the author (optional)"}</Label>
              <Textarea id="note" value={note} onChange={(e) => setNote(e.target.value)} rows={3} />
            </div>
            {open === "approve" && mr.critical ? (
              <label className="flex items-start gap-2.5 rounded-md border border-bad-line bg-bad-soft px-3 py-2.5 text-[13px] text-ink">
                <Checkbox checked={checked} onCheckedChange={(v) => setChecked(v === true)} className="mt-0.5" />
                <span>
                  <strong className="font-semibold">I checked what depends on this.</strong> This MR destroys a Critical
                  resource. Your tick is stored in the audit log.
                </span>
              </label>
            ) : null}
            <DialogFooter>
              <Button variant="outline" onClick={() => setOpen(null)}>
                Cancel
              </Button>
              <Button
                disabled={decide.isPending || (open === "approve" && mr.critical && !checked)}
                onClick={() => decide.mutate(open, { onSuccess: () => setOpen(null) })}
              >
                {titles[open][0]}
              </Button>
            </DialogFooter>
          </DialogContent>
        ) : null}
      </Dialog>
    </div>
  );
}
