"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

import { AtSign, ChevronDown, ExternalLink, Hash, MoreHorizontal, UserCheck } from "lucide-react";

import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger, MenuItem } from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Checkbox } from "@/components/ui/checkbox";
import { ConfirmAction } from "@/components/md/confirm";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { can, useMe } from "@/components/shell/providers";
import { api, type Schemas, unwrap, useAction } from "@/lib/api";

type Kind = "resolve" | "request" | "escalate" | "approve" | "take" | null;

/** N-13: a link from a webhook post or an email opens the confirm with the action ready. Nothing runs on load. */
const FROM_LINK: Record<string, Kind> = { take: "take", request_info: "request", escalate: "escalate" };
/** MR id and action of links whose dialog has already opened in this page load. */
const OPENED_FROM_LINK = new Set<string>();

/** Take, Request information, Escalate, Record approval, Pass on, Open in GitLab (E-1..E-5, RK-5, A-7). */
export function MrActions({ mr }: { mr: Schemas["MRDetail"] }) {
  const me = useMe();
  const params = useSearchParams();
  const waiting = mr.flags.some(f => f.kind === "info_requested");

  const [note, setNote] = useState("");
  const [checked, setChecked] = useState(false);
  const [passTo, setPassTo] = useState<string>("");
  // Today's "p" shortcut opens the drawer with ?action=pass: the Pass on list opens straight away.
  const [passOpen, setPassOpen] = useState(params.get("action") === "pass");
  const id = mr.id;
  const path = { params: { path: { mr_id: id } } };

  const cache = useQueryClient();
  const [previewVersion, setPreviewVersion] = useState(mr.escalate_to.version);
  const stale = previewVersion !== mr.escalate_to.version;
  const update = useAction(() => unwrap(api.POST("/api/demo/author-update/{mr_id}", path)));
  const decide = useAction(async (k: Exclude<Kind, null | "request" | "take">) => {
    if (k === "resolve") return unwrap(api.POST("/api/mrs/{mr_id}/resolve-escalation", { ...path, body: { note } }));
    if (k === "escalate") return unwrap(api.POST("/api/mrs/{mr_id}/escalate", {
      ...path, body: { note, version: previewVersion },
    }));
    return unwrap(api.POST("/api/mrs/{mr_id}/record-approval", { ...path, body: { note, checked_dependents: checked } }));
  }, { inlineErrors: true });

  const canDecide = mr.author.id !== me?.person?.id && can(me, "mr.decide") && mr.state === "opened";
  const escalated = mr.escalation?.state === "open";
  const pool = mr.pass_candidates;

  const canTake = mr.can_take && can(me, "mr.take");
  // The API checks the owner, repository mode, active pool and today's absences.
  const canPass = can(me, "mr.reassign") && pool.length > 0;

  const linked = (): Kind => {
    const intent = FROM_LINK[params.get("action") ?? ""];
    if (intent === "take" && canTake) return intent;
    if (intent === "request" && canDecide && !waiting) return intent;
    if (intent === "escalate" && canDecide && !escalated) return intent;
    return null;
  };
  // A link's ?action= opens its dialog once per page load, also when the signed-in person loads after the MR and
  // when the drawer remounts these actions (closing the dialog must not bring it back).
  const linkKey = `${id}:${params.get("action") ?? ""}`;
  const [open, setOpen] = useState<Kind>(() => {
    const intent = OPENED_FROM_LINK.has(linkKey) ? null : linked();
    if (intent) OPENED_FROM_LINK.add(linkKey);
    return intent;
  });
  const fromLink = linked();
  useEffect(() => {
    if (!fromLink || OPENED_FROM_LINK.has(linkKey)) return;
    OPENED_FROM_LINK.add(linkKey);
    setOpen(fromLink);
  }, [fromLink, linkKey]);

  const start = (k: Kind) => {
    decide.reset();
    setNote("");
    setChecked(false);
    setPreviewVersion(mr.escalate_to.version);
    setOpen(k);
  };

  const titles = {
    resolve: ["Resolve escalation", "Record the outcome and who confirmed it. GitLab approvals stay unchanged."],
    escalate: ["Escalate", `Posts in the team channel, tags ${mr.author.name} and the area owners, and names who follows up.`],
    approve: ["Record dependents check", "Record what you checked. Only GitLab can approve a merge request."],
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
        <Button variant="outline" onClick={() => start("take")}>
          Take
        </Button>
      ) : null}
      {canPass ? (
        <Select
          value=""
          open={passOpen}
          onOpenChange={setPassOpen}
          onValueChange={setPassTo}
        >
          <SelectTrigger className={mr.primary_action === "pass" ? "h-9 w-[140px] bg-action text-on-action data-placeholder:text-on-action dark:bg-action" : "h-9 w-[128px] bg-panel"} aria-label="Pass on to">
            <SelectValue placeholder="Pass on to" />
          </SelectTrigger>
          <SelectContent>
            {pool.map((p) => (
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

      {passTo && <ConfirmAction open title={"Pass " + mr.ref + " to " + pool.find(p => p.id === passTo)?.name + "?"}
        ready={pool.some(p => p.id === passTo)} onOpenChange={() => setPassTo("")}
        confirmLabel="Pass it on" inputsKey={JSON.stringify([id, passTo])}
        run={(preview, version) => unwrap(api.POST("/api/mrs/{mr_id}/pass", {
          ...path, body: { to: passTo, preview, version },
        }))} />}
      {open === "take" && <ConfirmAction open title={"Take " + mr.ref + "?"}
        body={mr.assignee ? "You will replace " + mr.assignee.name + " as the owner." : "You will become the owner."}
        confirmLabel="Take" onOpenChange={() => setOpen(null)} inputsKey={id}
        run={(preview, version) => unwrap(api.POST("/api/mrs/{mr_id}/take", {
          ...path, body: { preview, version },
        }))} />}
      {open === "request" && <ConfirmAction open title={"Request information · " + mr.ref}
        confirmLabel="Post comment" inputsKey={JSON.stringify([id, note])} onOpenChange={() => setOpen(null)}
        run={(preview, version) => unwrap(api.POST("/api/mrs/{mr_id}/request-info", {
          ...path, body: { note, preview, version },
        }))}>
        <div className="space-y-2">
          <Label htmlFor="author-note">Additional note for {mr.author.name} (optional)</Label>
          <Textarea id="author-note" value={note} onChange={e => setNote(e.target.value)} rows={2} />
        </div>
      </ConfirmAction>}
      <Dialog open={open !== null && open !== "request" && open !== "take"} onOpenChange={(o) => !o && setOpen(null)}>
        {open && open !== "request" && open !== "take" ? (
          <DialogContent className="sm:max-w-md" onOpenAutoFocus={(e) => {
            // Start in the note, not on the "?" help button: its tooltip opens on focus and would take the first Escape.
            e.preventDefault();
            document.getElementById("note")?.focus();
          }}>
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
            <div className="space-y-1.5">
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
            </div>
            {open === "approve" && mr.critical ? (
              <label className="flex items-start gap-2.5 rounded-md border border-bad-line bg-bad-soft px-3 py-2.5 text-[13px] text-ink">
                <Checkbox checked={checked} onCheckedChange={(v) => setChecked(v === true)} className="mt-0.5" />
                <span>
                  <strong className="font-semibold">I checked what depends on this.</strong> This change carries Critical risk. Your tick is stored in the audit log.
                </span>
              </label>
            ) : null}
            {open === "escalate" && stale ? <div role="alert" className="space-y-2 text-warn">
              <p>Assignments or recipients may have changed. Check the updated names above.</p>
              <Button variant="outline" size="sm" onClick={() => {
                decide.reset();
                setPreviewVersion(mr.escalate_to.version);
              }}>Use updated preview</Button>
            </div> : decide.error && <p role="alert" className="text-bad">{decide.error.message}</p>}
            <DialogFooter>
              <Button variant="outline" onClick={() => setOpen(null)}>
                Cancel
              </Button>
              <Button
                disabled={decide.isPending || (open === "escalate" && stale) || (open === "resolve" && !note.trim()) || (open === "approve" && mr.critical && !checked)}
                onClick={() => decide.mutate(open, {
                  onSuccess: () => setOpen(null),
                  onError: () => { if (open === "escalate") void cache.invalidateQueries(); },
                })}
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
      {mr.assignee && <p>{mr.assignee.full_name} keeps the review.</p>}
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
          {e.owner ? `${e.owner.full_name} follows up until resolved` : "No individual assigned. The team channel receives the escalation."}
        </li>
      </ul>
    </div>
  );
}
