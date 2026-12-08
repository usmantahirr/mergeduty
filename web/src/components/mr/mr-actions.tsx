"use client";

import { useSearchParams } from "next/navigation";
import { useState } from "react";

import { ExternalLink, MoreHorizontal } from "lucide-react";

import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger, MenuItem } from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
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
  // Today's "p" shortcut opens the drawer with ?action=pass: the Pass on list opens straight away.
  const params = useSearchParams();
  const [passOpen, setPassOpen] = useState(params.get("action") === "pass");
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

  const canTake = can(me, "mr.take") && mr.state === "opened" && !mine && mr.bots.repo_mode !== "watching";
  // EXISTING-BOTS §2: on a watched repo the older bot picks reviewers, so no Take or Pass on.
  const canPass = can(me, "mr.reassign") && mr.state === "opened" && (mine || me?.role === "manager") && mr.bots.repo_mode !== "watching";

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

  const primary =
    mr.primary_action === "resolve" && canDecide ? (
      <Button onClick={() => resolve.mutate(undefined)} disabled={resolve.isPending}>
        {mr.primary_label}
      </Button>
    ) : mr.primary_action === "request" && canDecide ? (
      <Button onClick={() => start("request")}>{mr.primary_label}</Button>
    ) : mr.primary_action === "dependents" && canDecide ? (
      <Button onClick={() => start("approve")}>{mr.primary_label}</Button>
    ) : mr.primary_action === "pass" && canPass ? null : (
      <Button asChild>
        <a href={mr.web_url} target="_blank" rel="noreferrer">
          {mr.primary_action === "gitlab" ? mr.primary_label : "Review in GitLab"}
          <ExternalLink className="size-3.5" aria-hidden />
        </a>
      </Button>
    );

  return (
    <div className="flex flex-wrap items-center gap-2">
      {/* Readability pass (8 Dec): one primary button, the next step from domain/queue.py; the rest secondary. */}
      {primary}
      {canDecide && mr.primary_action !== "request" ? (
        <Button variant="outline" onClick={() => start("request")}>
          Request information
        </Button>
      ) : null}
      {canTake ? (
        <Button variant="outline" onClick={() => take.mutate(undefined)} disabled={take.isPending}>
          Take
        </Button>
      ) : null}
      {canPass ? (
        <Select
          value={passTo}
          open={passOpen}
          onOpenChange={setPassOpen}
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
      {canDecide && (!escalated || mr.primary_action !== "resolve") && (mr.critical || !escalated) ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" className="w-9 px-0" aria-label="More actions">
              <MoreHorizontal className="size-4" aria-hidden />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            {escalated ? (
              <MenuItem label="Resolve escalation" onSelect={() => resolve.mutate(undefined)} />
            ) : (
              <MenuItem label="Escalate" reason="Posts in the team channel and tags the area owners" onSelect={() => start("escalate")} />
            )}
            {mr.critical && mr.primary_action !== "dependents" ? (
              <MenuItem label="Record dependents check" onSelect={() => start("approve")} />
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
      {mr.primary_action !== "gitlab" ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <Button variant="ghost" className="w-9 px-0" asChild>
              <a href={mr.web_url} target="_blank" rel="noreferrer" aria-label="Open in GitLab">
                <ExternalLink className="size-4" aria-hidden />
              </a>
            </Button>
          </TooltipTrigger>
          <TooltipContent>Open in GitLab</TooltipContent>
        </Tooltip>
      ) : null}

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
