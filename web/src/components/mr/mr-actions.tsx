"use client";

import { useSearchParams } from "next/navigation";
import { useState } from "react";

import { AtSign, ChevronDown, ExternalLink, Hash, MoreHorizontal, UserCheck } from "lucide-react";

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

type Kind = "resolve" | "request" | "escalate" | "approve" | "take" | null;

/** N-13: a link from a webhook post or an email opens the confirm with the action ready. Nothing runs on load. */
const FROM_LINK: Record<string, Kind> = { take: "take", request_info: "request", escalate: "escalate" };

/** Take, Request information, Escalate, Record approval, Pass on, Open in GitLab (E-1..E-5, RK-5, A-7). */
export function MrActions({ mr }: { mr: Schemas["MRDetail"] }) {
  const me = useMe();
  const params = useSearchParams();
  const waiting = mr.flags.some(f => f.kind === "info_requested");
  const [open, setOpen] = useState<Kind>(() => waiting && params.get("action") === "request_info" ? null : FROM_LINK[params.get("action") ?? ""] ?? null);
  const [note, setNote] = useState("");
  const [checked, setChecked] = useState(false);
  const [passTo, setPassTo] = useState<string>("");
  // Today's "p" shortcut opens the drawer with ?action=pass: the Pass on list opens straight away.
  const [passOpen, setPassOpen] = useState(params.get("action") === "pass");
  const id = mr.id;
  const path = { params: { path: { mr_id: id } } };

  const update = useAction(() => unwrap(api.POST("/api/demo/author-update/{mr_id}", path)));
  const take = useAction(() => unwrap(api.POST("/api/mrs/{mr_id}/take", { ...path, body: { preview: false } })));
  const pass = useAction((to: string) => unwrap(api.POST("/api/mrs/{mr_id}/pass", { ...path, body: { to } })));
  const decide = useAction(async (k: Exclude<Kind, null>) => {
    if (k === "resolve") return unwrap(api.POST("/api/mrs/{mr_id}/resolve-escalation", { ...path, body: { note } }));
    if (k === "request") return unwrap(api.POST("/api/mrs/{mr_id}/request-info", { ...path, body: { note } }));
    if (k === "escalate") return unwrap(api.POST("/api/mrs/{mr_id}/escalate", { ...path, body: { note } }));
    return unwrap(api.POST("/api/mrs/{mr_id}/record-approval", { ...path, body: { note, checked_dependents: checked } }));
  });

  const canDecide = mr.author.id !== me?.person?.id && can(me, "mr.decide") && mr.state === "opened";
  const mine = me?.person && mr.assignee?.id === me.person.id;
  const escalated = mr.escalation?.state === "open";
  const pool = me?.personas?.engineer ?? [];

  const canTake = mr.author.id !== me?.person?.id && can(me, "mr.take") && mr.state === "opened" && !mine && mr.bots.repo_mode !== "watching";
  // EXISTING-BOTS §2: on a watched repo the older bot picks reviewers, so no Take or Pass on.
  const canPass = can(me, "mr.reassign") && mr.state === "opened" && (mine || me?.role === "manager") && mr.bots.repo_mode !== "watching";

  const start = (k: Kind) => {
    const change = mr.changes.find(c => c.declared === false && (c.action === "delete" || c.action === "replace"));
    setNote(k === "request" && mr.plan_exact && mr.suggest_request_info && change
      ? "Can you confirm the impact of changing " + change.address + " and how you’ll protect its dependents?" : "");
    setChecked(false);
    setOpen(k);
  };

  const titles = {
    resolve: ["Resolve escalation", "Record the outcome and who confirmed it. GitLab approvals stay unchanged."],
    request: ["Request information", `A comment on ${mr.ref} asks ${mr.author.name} for the missing items. ${mr.author.name} also gets a DM with the template link.`],
    escalate: ["Escalate", `Posts in the team channel, tags ${mr.author.name} and the area owners, and opens an escalation owned by today's secondary.`],
    approve: ["Record dependents check", "Record what you checked. Only GitLab can approve a merge request."],
    take: ["Take", mine
      ? `You already review ${mr.ref}.`
      : canTake
        ? `You become the reviewer of ${mr.ref}${mr.assignee ? ` instead of ${mr.assignee.name}` : ""}. ${mr.author.name} sees the change in GitLab.`
        : mr.state !== "opened" ? `${mr.ref} is no longer open.` : `You can't take ${mr.ref}: the older bot picks reviewers on this repo, or you're not in the pool.`],
  } as const;

  const primary =
    mr.primary_action === "request" && canDecide ? (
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
      {waiting && me?.demo_mode && can(me, "demo.control") && mr.plan_exact && mr.flags.some(f => f.kind === "undeclared_destroy") &&
        <Button variant="outline" disabled={update.isPending} onClick={() => update.mutate(undefined)}>Simulate author update</Button>}
      {canDecide && !waiting && mr.primary_action !== "request" ? (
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
              .filter((p) => p.id !== mr.assignee?.id && p.id !== mr.author.id)
              .map((p) => (
                <SelectItem key={p.id} value={p.id}>
                  {p.full_name}
                </SelectItem>
              ))}
          </SelectContent>
        </Select>
      ) : null}
      {canDecide ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" className="w-9 px-0" aria-label="More actions">
              <MoreHorizontal className="size-4" aria-hidden />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            {escalated ? (
              <MenuItem label="Resolve escalation" onSelect={() => start("resolve")} />
            ) : (
              <MenuItem label="Escalate" reason="Ask the area owners to decide" onSelect={() => start("escalate")} />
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
              <DialogTitle className="flex items-center gap-2">
                {titles[open][0]} · {mr.ref}
                {open === "escalate" ? (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <button type="button" aria-label="When to escalate" className="inline-flex size-5 items-center justify-center rounded-full border border-line text-[11px] font-semibold text-muted-ink hover:text-ink focus-visible:ring-2 focus-visible:ring-action focus-visible:outline-none">
                        ?
                      </button>
                    </TooltipTrigger>
                    <TooltipContent className="max-w-[280px]">
                      Escalate when an MR needs a decision from the area owners, not just a review: risky destroys, unclear ownership or a disagreement. It doesn&apos;t block the merge.
                    </TooltipContent>
                  </Tooltip>
                ) : null}
              </DialogTitle>
              <DialogDescription className={open === "escalate" ? "sr-only" : undefined}>{titles[open][1]}</DialogDescription>
            </DialogHeader>
            {open === "escalate" ? <EscalateWhat mr={mr} /> : null}
            {open === "request" && mr.plan_exact && mr.suggest_request_info ? (
              <p className="rounded-md bg-bad-soft px-3 py-2 text-[13px] text-bad">
                The plan destroys something the MR does not declare. Request information first, never a judgment call.
              </p>
            ) : null}
            {open === "take" ? null : (<div className="space-y-1.5">
              <Label htmlFor="note" className="text-[13px] font-semibold">
                {open === "resolve" ? "Outcome (required)" : open === "escalate" ? "Note (shown in the post)" : open === "approve" ? "Note (optional)" : "Note for the author (optional)"}
              </Label>
              <Textarea
                id="note"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                rows={3}
                className="min-h-24 focus-visible:border-line focus-visible:ring-2 focus-visible:ring-action"
              />
            </div>)}
            {open === "approve" && mr.critical ? (
              <label className="flex items-start gap-2.5 rounded-md border border-bad-line bg-bad-soft px-3 py-2.5 text-[13px] text-ink">
                <Checkbox checked={checked} onCheckedChange={(v) => setChecked(v === true)} className="mt-0.5" />
                <span>
                  <strong className="font-semibold">I checked what depends on this.</strong> This change carries Critical risk. Your tick is stored in the audit log.
                </span>
              </label>
            ) : null}
            {/* Research 8 Dec: the footer continues the dialog surface (no divider, no tint). */}
            <DialogFooter className="mx-0 mb-0 border-0 bg-transparent p-0 pt-1">
              <Button variant="outline" onClick={() => setOpen(null)}>
                Cancel
              </Button>
              <Button
                disabled={open === "take" ? take.isPending || !canTake : decide.isPending || (open === "resolve" && !note.trim()) || (open === "approve" && mr.critical && !checked)}
                onClick={() =>
                  open === "take"
                    ? take.mutate(undefined, { onSuccess: () => setOpen(null) })
                    : decide.mutate(open, { onSuccess: () => setOpen(null) })
                }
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

/** The Escalate dialog's "What happens": three rows with real names from the API (Research 8 Dec). */
function EscalateWhat({ mr }: { mr: Schemas["MRDetail"] }) {
  const [why, setWhy] = useState(false);
  const e = mr.escalate_to;
  const owners = e.owners.map((p) => p.name);
  const tagged = owners.length ? `${mr.author.name} (author), ${owners.length > 1 ? `${owners.slice(0, -1).join(", ")} and ${owners.at(-1)}` : owners[0]} (owners)` : `${mr.author.name} (author); no owner rule matches`;
  return (
    <div className="flex flex-col gap-2">
      <div className="text-[13px] font-semibold">What happens</div>
      <ul className="flex flex-col gap-2 text-[14px]">
        <li className="flex items-center gap-2.5">
          <Hash className="size-4 shrink-0 text-muted-ink" aria-hidden />
          Posts in {e.channel}
        </li>
        <li className="flex flex-col gap-1">
          <span className="flex items-center gap-2.5">
            <AtSign className="size-4 shrink-0 text-muted-ink" aria-hidden />
            Tags {tagged}
          </span>
          {mr.owners.length ? (
            <>
              <button type="button" aria-expanded={why} onClick={() => setWhy(!why)} className="ml-[26px] inline-flex w-fit items-center gap-1 text-[12px] font-semibold text-action">
                Why these owners
                <ChevronDown className={why ? "size-3 rotate-180" : "size-3"} aria-hidden />
              </button>
              {why ? (
                <ul className="ml-[26px] space-y-0.5 text-[12px] text-muted-ink">
                  {mr.owners.map((o) => (
                    <li key={o.pattern}>
                      <span className="font-mono text-ink">{o.pattern}</span> → {o.owners.map((p) => p.name).join(", ")} ({o.source === "codeowners" ? "CODEOWNERS" : "portal"})
                    </li>
                  ))}
                </ul>
              ) : null}
            </>
          ) : null}
        </li>
        <li className="flex items-center gap-2.5">
          <UserCheck className="size-4 shrink-0 text-muted-ink" aria-hidden />
          {e.owner ? `${e.owner.name} (today's secondary) owns it until it's resolved` : "The team channel owns it until it's resolved"}
        </li>
      </ul>
    </div>
  );
}
