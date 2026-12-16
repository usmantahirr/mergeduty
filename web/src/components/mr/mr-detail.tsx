"use client";

import { ChevronDown, CircleAlert, CircleCheck, CircleHelp, CircleX, Clock, FileCode2, Maximize2, X } from "lucide-react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useRef, useState } from "react";

import { Avatar, ErrorState, Loading, Panel, PanelHeader, RiskChip, Tag } from "@/components/md/bits";
import { IconButton, IconLink } from "@/components/md/icon-button";
import { SheetClose } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { can, useMe } from "@/components/shell/providers";
import { api, type Schemas, unwrap, useAction, useApiQuery } from "@/lib/api";
import { cn, compactDuration, whyTag } from "@/lib/utils";
import { MrActions } from "./mr-actions";

const ACTION_TONE: Record<string, "green" | "blue" | "red" | "amber"> = {
  create: "green",
  update: "blue",
  delete: "red",
  replace: "amber",
};
const SEV_TONE: Record<string, "red" | "amber" | "grey"> = { high: "red", medium: "amber", low: "grey", unknown: "grey" };

const ANSWER_TONE: Record<string, string> = { red: "text-bad", amber: "text-warn", green: "text-good", blue: "text-ink" };

function Chip({ children, title }: { children: React.ReactNode; title?: string }) {
  return (
    <span title={title} className="num inline-flex items-center gap-1 text-[13px] text-muted-ink">
      {children}
    </span>
  );
}

export function useMr(id: string | null) {
  return useApiQuery(["mr", id], () => unwrap(api.GET("/api/mrs/{mr_id}", { params: { path: { mr_id: id ?? "" } } })), {
    enabled: !!id,
  });
}

export function MrDetailView({ id, inDrawer }: { id: string; inDrawer?: boolean }) {
  const q = useMr(id);
  if (q.isLoading || q.error || !q.data) return <>
    {inDrawer && <SheetClose asChild><IconButton className="self-end" icon={X} label="Close (Esc)" /></SheetClose>}
    {q.isLoading ? <Loading rows={4} /> : <ErrorState error={q.error} />}
  </>;
  return <MrBody key={id} mr={q.data} inDrawer={inDrawer} />;
}

const historyDate = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

function DevelopmentHistory({ mr }: { mr: Schemas["MRDetail"] }) {
  const changes = mr.previous_changes;
  if (!changes.length) return null;
  const line = (change: Schemas["PreviousChange"]) => {
    const owners = mr.owners.find(row => row.path === change.path)?.owners ?? [];
    return <div key={change.path} className="flex items-start gap-2.5 text-[13px] leading-5 text-muted-ink">
      <FileCode2 aria-hidden className="mt-0.5 size-4 shrink-0" />
      <div className="min-w-0">
        <code className="block text-xs leading-5 text-ink [overflow-wrap:anywhere]">{change.path}</code>
        <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
          <span>Previous change · <span title={change.author.full_name} className="font-medium text-ink">{change.author.name}</span> ·{" "}
            <a className="font-medium text-action hover:underline" href={change.url} target="_blank" rel="noreferrer"
              aria-label={`Open ${change.ref} by ${change.author.full_name} in GitLab`}>{change.ref}</a>
            {" · "}<time dateTime={change.merged}>{historyDate.format(new Date(change.merged))}</time>
          </span>
          {!!owners.length && <span>Area {owners.length === 1 ? "owner" : "owners"} · {owners.map(p => p.name).join(", ")}</span>}
        </div>
      </div>
    </div>;
  };
  return <section aria-label="Previous changes">
    <div className="px-4 py-3 sm:px-5">
      <h2 className="t-card mb-2">File history</h2>
      {line(changes[0])}
      {changes.length > 1 && <details className="group mt-1.5 space-y-3">
        <summary className="flex min-h-7 cursor-pointer list-none items-center gap-1 pl-[26px] text-[13px] font-medium text-action hover:underline [&::-webkit-details-marker]:hidden">
          Other contributors · {changes.length - 1}
          <ChevronDown aria-hidden className="size-3.5 group-open:rotate-180" />
        </summary>
        {changes.slice(1).map(line)}
      </details>}
    </div>
  </section>;
}

function MrBody({ mr, inDrawer }: { mr: Schemas["MRDetail"]; inDrawer?: boolean }) {
  const path = usePathname();
  const origin = new URLSearchParams(useSearchParams().toString());
  origin.delete("mr");
  origin.delete("action");
  const back = path + (origin.size ? "?" + origin : "");
  const [showComment, setShowComment] = useState(false);
  const [allChanges, setAllChanges] = useState(false);
  const [showTimeline, setShowTimeline] = useState(false);
  const destroys = mr.changes.filter((c) => c.action === "delete" || c.action === "replace");
  const shown = allChanges ? mr.changes : destroys.length ? destroys : mr.changes.slice(0, 5);
  const resource = useRef<HTMLTableRowElement>(null);
  const evidence = evidenceLabel(mr);
  const escalation = mr.escalation;
  const focus = destroys.find(c => c.declared === false) ?? destroys[0];
  return (
    <div className="dawn-detail flex min-w-0 flex-col gap-4 [overflow-wrap:anywhere]">
      <header className="dawn-brief">
        <div className="flex items-center gap-2">
          <span className="dawn-date" title={mr.repo_path}>
            {mr.repo} / {mr.ref} {mr.envs.length > 0 && " · " + mr.envs.join(", ")}
          </span>
        </div>
        {/* Research 8 Dec: expand and close are one IconButton style, centred on the title's first line, 4 px apart. */}
        <div className="flex items-start gap-3">
          <h1 className="dawn-title min-w-0 flex-1">{mr.title}</h1>
          {inDrawer ? (
            <div className="-mr-1 flex h-7 shrink-0 items-center gap-1">
              <IconLink icon={Maximize2} label="Open the full page" href={"/mr?" + new URLSearchParams({ id: mr.id, back })} />
              <SheetClose asChild>
                <IconButton icon={X} label="Close (Esc)" />
              </SheetClose>
            </div>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <Chip title={`${mr.author.full_name}, ${mr.author_team} team`}>
            By {mr.author.name} · {mr.author_team}
          </Chip>
          {mr.assignee && <Chip title={mr.assignment_reason ?? undefined}>Review owner · {mr.assignee.name}</Chip>}
          {mr.bots.repo_mode === "watching" ?
            <Chip>GitLab reviewers · {mr.reviewers.map(r => r.full_name).join(", ") || "Unassigned"}</Chip>
            : !mr.assignee && <Chip>No reviewer yet</Chip>}
          <Chip title="Working hours since it was ready">
            <Clock className="size-3" aria-hidden /> {compactDuration(mr.age_label)}
          </Chip>
          {mr.ticket ? (
            <Chip title={mr.ticket.title}>
              {mr.ticket.key} · {mr.ticket.status}
            </Chip>
          ) : null}
        </div>
        <div className="border-t border-line pt-3">
          {evidence.warning && <p className="mb-1 text-[15px] font-semibold text-warn">{evidence.warning}</p>}
          {evidence.warning && !mr.plan_exact && <p className="text-sm">Verify the current plan in GitLab before deciding.</p>}
          {(!evidence.warning || mr.plan_exact || escalation?.state === "open") &&
            <p className={cn("text-[15px] font-semibold", ANSWER_TONE[mr.answer_tone] ?? "text-ink")}>
              {compactDuration(mr.answer)}
            </p>}
          {escalation?.state === "open" && <div className="mt-1.5 space-y-1 text-[13px] leading-5">
            {escalation.note && <p>{escalation.note}</p>}
            {!!escalation.tagged.length && <p className="text-muted-ink">Tagged · {escalation.tagged.map(p => p.name).join(", ")}</p>}
          </div>}
          {focus && <p className="mt-1 text-sm">
            {focus.risk && <RiskChip level={focus.risk} />} <button type="button" className="text-left font-mono text-[13px] text-action underline underline-offset-2 [overflow-wrap:anywhere]"
              onClick={() => { resource.current?.focus({ preventScroll: true }); resource.current?.scrollIntoView({ block: "center" }); }}>
              {focus.address}
            </button>
            {destroys.length > 1 && <span className="text-muted-ink"> +{destroys.length - 1} more</span>}
          </p>}
          <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-[13px] text-muted-ink">
            <span title={mr.plan_note}>{evidence.source}</span>
            <span>GitLab approvals · <strong className="text-ink">{mr.approvals_given} / {mr.approvals_required}</strong></span>
          </div>
        </div>
        {mr.updated_after_request && <p className="text-sm font-medium text-action">
          Updated since the request · Review the latest evidence
        </p>}
        {escalation && escalation.state !== "open" && <p className="text-[13px] text-muted-ink">
          <strong className="text-good">Escalation {escalation.state}</strong>
          {" · "}Follow-up by {escalation.owner?.name ?? "the team channel"}
          {!!escalation.tagged.length && " · Tagged " + escalation.tagged.map(p => p.name).join(", ")}
        </p>}
        {mr.latest_outcome && <div className="border-l-2 border-action pl-3 text-sm">
          <p>{mr.latest_outcome.text}</p>
          <time className="text-xs text-muted-ink" dateTime={mr.latest_outcome.at}>{mr.latest_outcome.label} · GitLab approvals unchanged</time>
        </div>}
        {mr.followup && mr.escalation?.state !== "open" &&
          <p className="text-sm text-muted-ink">{mr.followup.full_name} is following up with the GitLab reviewers.</p>}
        <MrActions mr={mr} />
      </header>

      <div className={cn("dawn-evidence grid", !inDrawer && "dawn-evidence-wide xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]")}>
        <div className="flex min-w-0 flex-col gap-5">
          <DevelopmentHistory mr={mr} />
          {inDrawer ? <ChecksPanel mr={mr} /> : null}
          <details className="dawn-disclosure">
            <summary>Summary and MR comment</summary>
            <PanelHeader help="mr.summary" title="Approver summary">
              <button type="button" className="md-hit text-[12px] font-semibold text-action hover:underline" onClick={() => setShowComment((v) => !v)}>
                {showComment ? "Show summary" : "Show the MR comment"}
              </button>
            </PanelHeader>
            <div className="flex flex-col gap-3 px-4 py-4 sm:px-5">
              {showComment ? (
                <pre className="max-h-[420px] overflow-auto rounded-md bg-subtle p-3 font-mono text-[12px] leading-relaxed whitespace-pre-wrap text-ink">
                  {mr.sticky_comment}
                </pre>
              ) : (
                <>
                  {/* Only what's new: plan, review and ticket are in Checks and the chips above. */}
                  {mr.what ? <p className="text-[14px] leading-relaxed text-ink">{mr.what}</p> : null}
                  <div className="flex flex-wrap gap-1.5">
                    {mr.areas.map((a) => (
                      <Chip key={a}>{a}</Chip>
                    ))}
                    {mr.envs.map((e) => (
                      <span key={e} className={cn("rounded-md px-2 py-0.5 text-[12px] font-semibold", e === "prod" ? "border border-bad-line text-bad" : "bg-subtle text-muted-ink")}>
                        {e}
                      </span>
                    ))}
                  </div>
                </>
              )}
            </div>
          </details>

          {mr.changes.length ? (
          <Panel>
            <PanelHeader help="mr.plan"
              title={allChanges || !destroys.length ? "Plan changes" : "Destroys and replacements"}
              meta={`${shown.length} of ${mr.changes.length}${mr.plan_source === "plan-summary bot" ? " · from the plan-summary bot" : mr.plan_exact ? "" : " · estimated"}`}
            >
              {mr.changes.length > (destroys.length || 5) ? (
                <Button variant="ghost" size="sm" onClick={() => setAllChanges((v) => !v)}>
                  {allChanges ? (destroys.length ? "Show destroys only" : "Show fewer") : `Show all ${mr.changes.length} changes`}
                </Button>
              ) : null}
            </PanelHeader>
            {shown.length ? (
              <div className="overflow-x-auto">
                <table className="dawn-resources w-full text-[13px]">
                  <thead>
                    <tr className="text-left text-[12px] text-muted-ink">
                      <th className="px-5 py-2 font-semibold">Resource</th>
                      <th className="px-2 py-2 font-semibold">Action</th>
                      <th className="px-2 py-2 font-semibold">Risk</th>
                      <th className="px-5 py-2 pl-2 font-semibold">Declared</th>
                    </tr>
                  </thead>
                  <tbody>
                    {shown.map((c) => (
                      <tr key={c.address} ref={c === focus ? resource : null} tabIndex={-1}
                        className="border-t border-line-soft align-top focus:bg-tint focus:outline-2 focus:outline-action">
                        <td className="px-5 py-2.5 font-mono text-[12px] break-all">
                          {c.address}
                          {c.why ? (
                            // Text audit rule 7: a short tag, the sentence on hover.
                            <span title={c.why} className="ml-2 inline-block rounded bg-subtle px-1.5 font-sans text-[11px] font-semibold text-muted-ink">
                              {whyTag(c.why)}
                            </span>
                          ) : null}
                        </td>
                        <td className="px-2 py-2.5">
                          <Tag tone={ACTION_TONE[c.action] ?? "grey"}>{c.action === "delete" ? "destroy" : c.action}</Tag>
                        </td>
                        <td className="px-2 py-2.5">{c.risk ? <RiskChip level={c.risk} /> : <span className="text-muted-ink">-</span>}</td>
                        <td className="px-5 py-2.5 pl-2"><span className="sm:hidden">Declared · </span>
                          {c.declared === null ? (
                            <span className="text-muted-ink">n/a</span>
                          ) : c.declared ? (
                            <span className="text-good">Yes</span>
                          ) : (
                            <span className="font-semibold text-bad">No</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
          </Panel>
          ) : null}

          {mr.comments.length ? (
            <details className="dawn-disclosure">
              <summary>Comments sent to {mr.author.name} · {mr.comments.length}</summary>
              <PanelHeader help="mr.comments" title="Comments MergeDuty posted" />
              {mr.comments.map((c, i) => (
                <pre key={i} className="border-t border-line-soft px-5 py-3 font-sans text-[13px] leading-relaxed whitespace-pre-wrap first:border-0">
                  {c.body.replace(/<\/?sub>/g, "")}
                </pre>
              ))}
            </details>
          ) : null}
        </div>

        <aside className="flex min-w-0 flex-col gap-5">
          {!inDrawer ? <ChecksPanel mr={mr} /> : null}

          <HintPanel mr={mr} />

          <Panel>
            {/* Audit 8 Dec: the shared PanelHeader (title, meta, action, "?" on one row). */}
            <PanelHeader help="mr.timeline" title="Timeline" meta={`${mr.timeline.length} events`}>
              <Button size="sm" variant="ghost" aria-expanded={showTimeline} onClick={() => setShowTimeline((v) => !v)}>
                {showTimeline ? "Hide" : "Show"}
              </Button>
            </PanelHeader>
            {showTimeline ? (
            <>
            <ol className="space-y-2 px-5 py-3">
              {mr.timeline.map((t, i) => (
                <li key={i} className="flex gap-3 text-[13px] leading-snug">
                  <span className="num w-[76px] shrink-0 font-mono text-[12px] text-muted-ink">{t.label}</span>
                  <span>{t.text}</span>
                </li>
              ))}
            </ol>
            <div className="border-t border-line-soft px-5 py-3">
              <div className="mb-1.5 text-[12px] font-semibold text-muted-ink">Assignment history</div>
              {mr.assignments.length ? (
                <ul className="space-y-1">
                  {mr.assignments.map((a, i) => (
                    <li key={i} className="flex items-center gap-2 text-[13px]">
                      <Avatar person={a.person} size={20} variant={a.removed_at ? "muted" : "default"} />
                      <span className={a.removed_at ? "text-muted-ink line-through" : ""}>{a.person.name}</span>
                      <span className="text-muted-ink">{a.reason_label}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-[13px] text-muted-ink">{mr.bots.repo_mode === "watching"
                  ? "GitLab controls assignment on this watched repository. Reviewers · " + (mr.reviewers.map(r => r.full_name).join(", ") || "none")
                  : "No recorded assignment changes."}</p>
              )}
            </div>
            </>
            ) : null}
          </Panel>
        </aside>
      </div>
    </div>
  );
}

function HintPanel({ mr }: { mr: Schemas["MRDetail"] }) {
  const hintParams = new URLSearchParams(useSearchParams().toString());
  hintParams.set("mr", mr.hint?.past_id ?? "");
  hintParams.delete("action");
  const me = useMe();
  const vote = useAction((useful: boolean) =>
    unwrap(api.POST("/api/mrs/{mr_id}/hint-feedback", { params: { path: { mr_id: mr.id } }, body: { useful } })),
  );
  if (!mr.hint) return null;
  return (
    <Panel>
      <PanelHeader help="mr.hint" title="From past decisions" />
      <div className="space-y-3 px-5 py-3">
        <p className="text-[13px] leading-relaxed">
          {mr.hint.text.split(mr.hint.ref).map((part, i, arr) => (
            <span key={i}>
              {part}
              {i < arr.length - 1 ? (
                <Link replace href={"?" + hintParams} scroll={false} className="font-semibold">
                  {mr.hint!.ref}
                </Link>
              ) : null}
            </span>
          ))}
        </p>
        {can(me, "mr.hint_feedback") ? (
          <div className="flex gap-2">
            <Button size="sm" variant={mr.hint.my_vote === true ? "default" : "outline"} onClick={() => vote.mutate(true)}>
              Useful
            </Button>
            <Button size="sm" variant={mr.hint.my_vote === false ? "default" : "outline"} onClick={() => vote.mutate(false)}>
              Not useful
            </Button>
          </div>
        ) : null}
      </div>
    </Panel>
  );
}

const PLAN_ACTION_TONE: Record<string, "green" | "blue" | "red" | "amber" | "grey"> = {
  add: "green", create: "green", update: "blue", replace: "amber", destroy: "red", delete: "red", import: "grey", forget: "grey",
};

/** MR drawer › Checks › Plan, expanded: one block per environment from the plan-summary note (EXISTING-BOTS §8). */
function PlanBlocks({ ps, source, undeclared }: { ps: Schemas["PlanSummaryView"]; source: string; undeclared: number }) {
  const [shown, setShown] = useState<Record<string, boolean>>({});
  const [opened, setOpened] = useState<Record<string, boolean>>({});
  return (
    <div className="flex flex-col gap-3">
      <p className={cn(ps.covers_head === false ? "font-semibold text-warn" : "text-muted-ink")}>
        {ps.covers_head === false ? `${ps.source_label}. ${source}.` : `${source}.`}
        {undeclared ? <span className="font-semibold text-bad"> {undeclared} undeclared.</span> : null}
      </p>
      {ps.envs.map((e) => {
        // Research 8 Dec: an environment with nothing risky (readable, no destroy, replace or churn) is one line;
        // its chips open on click. Risky and unreadable environments stay open.
        const n = (a: string) => e.counts.find((c) => c.action === a)?.count ?? 0;
        const calm = e.readable && !e.outside_churn && n("destroy") + n("replace") === 0;
        const open = !calm || !!opened[e.label];
        const brief = e.counts.filter((c) => c.count).map((c) => `${c.count} ${c.action}${c.count === 1 ? "" : "s"}`).join(", ") || "no changes";
        if (!open) {
          return (
            <button
              key={e.label}
              type="button"
              aria-expanded={false}
              onClick={() => setOpened({ ...opened, [e.label]: true })}
              className="flex min-h-9 items-center gap-2 rounded-md border border-line-soft px-3 text-left text-[13px] hover:bg-hover focus-visible:ring-2 focus-visible:ring-action focus-visible:outline-none"
            >
              <ChevronDown className="size-3.5 -rotate-90 text-muted-ink" aria-hidden />
              <span className="font-bold tracking-[0.02em] text-ink">{e.label}</span>
              <span className="text-muted-ink">· {brief}</span>
            </button>
          );
        }
        return (
        <section key={e.label} aria-label={`Plan for ${e.label}`} className="flex flex-col gap-2 rounded-md border border-line-soft px-3 py-2.5">
          <div className="flex items-center gap-2">
            {calm ? (
              <button type="button" aria-expanded onClick={() => setOpened({ ...opened, [e.label]: false })} className="inline-flex items-center gap-2 rounded text-left focus-visible:ring-2 focus-visible:ring-action focus-visible:outline-none">
                <ChevronDown className="size-3.5 text-muted-ink" aria-hidden />
                <span className="text-[13px] font-bold tracking-[0.02em] text-ink">{e.label}</span>
              </button>
            ) : (
              <span className="text-[13px] font-bold tracking-[0.02em] text-ink">{e.label}</span>
            )}
            {e.job_url ? <a href={e.job_url} target="_blank" rel="noreferrer" className="text-[12px] font-semibold">plan job</a> : null}
          </div>
          {!e.readable ? (
            <p className="font-semibold text-warn">Couldn&apos;t read the plan for {e.label}. Open the plan comment to see it.</p>
          ) : (
            <>
              {e.churn_warning ? (
                <p role="note" className="rounded-md bg-bad-soft px-2.5 py-1.5 text-[13px] font-semibold text-bad">{e.churn_warning}</p>
              ) : null}
              <ul aria-label="Counts" className="flex flex-wrap gap-1.5">
                {e.counts.map((c) => (
                  <li
                    key={c.action}
                    className={cn(
                      "num rounded-md px-1.5 py-0.5 text-[12px]",
                      c.count === 0 ? "bg-subtle text-faint-ink" : c.action === "destroy" || c.action === "replace" ? "bg-bad-soft font-semibold text-bad" : "bg-tint font-semibold text-pill-ink",
                    )}
                  >
                    {c.action} {c.count}
                  </li>
                ))}
              </ul>
              {e.rows.length ? (
                <table className="w-full text-[12px]">
                  <thead className="sr-only">
                    <tr><th>Action</th><th>Count</th><th>Resource</th></tr>
                  </thead>
                  <tbody>
                    {e.rows.map((r) => (
                      <tr key={`${r.action}-${r.resource}`} className="border-t border-line-soft first:border-0 align-top">
                        <td className="w-[1%] py-1 pr-2 whitespace-nowrap"><Tag tone={PLAN_ACTION_TONE[r.action] ?? "grey"}>{r.action}</Tag></td>
                        <td className="num w-[1%] py-1 pr-3 text-right">{r.count}</td>
                        <td className="py-1 font-mono break-all">{r.resource}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : null}
              {Object.keys(e.addresses).length ? (
                <>
                  {/* A link-style toggle with a chevron, like Timeline's Show (Research 8 Dec). */}
                  <button type="button" aria-expanded={!!shown[e.label]} onClick={() => setShown({ ...shown, [e.label]: !shown[e.label] })} className="inline-flex items-center gap-1 self-start rounded text-[12px] font-semibold text-action hover:underline focus-visible:ring-2 focus-visible:ring-action focus-visible:outline-none">
                    <ChevronDown className={cn("size-3.5 transition-transform", shown[e.label] ? "rotate-180" : "")} aria-hidden />
                    {shown[e.label] ? "Hide addresses" : ((k) => `Show ${k} address${k === 1 ? "" : "es"}`)(Object.values(e.addresses).reduce((a, l) => a + l.length, 0))}
                  </button>
                  {shown[e.label] ? (
                    <ul className="flex flex-col gap-0.5 font-mono text-[12px] break-all">
                      {Object.entries(e.addresses).flatMap(([action, list]) => list.map((a) => (
                        <li key={`${action}-${a}`}><span className="font-sans font-semibold text-muted-ink">{action}</span> {a}</li>
                      )))}
                    </ul>
                  ) : null}
                </>
              ) : null}
            </>
          )}
        </section>
        );
      })}
      <a href={ps.note_url} target="_blank" rel="noreferrer" className="md-hit self-start font-semibold">Open the plan comment</a>
    </div>
  );
}

type CheckLine = {
  key: string;
  label: string;
  value: string;
  tone: "good" | "warn" | "bad" | "off";
  detail?: React.ReactNode;
};

const CHECK_STATUS = {
  Failed: [CircleX, "text-bad"], Check: [CircleAlert, "text-warn"], Passed: [CircleCheck, "text-good"],
  Pending: [Clock, "text-muted-ink"], Unknown: [CircleHelp, "text-muted-ink"],
} as const;

function evidenceLabel(mr: Schemas["MRDetail"]) {
  const previous = mr.plan_summary?.covers_head === false;
  const unreadable = mr.plan_summary?.envs.filter(e => !e.readable).map(e => e.label === "PROD" ? "Production" : e.label);
  if (!mr.plan_exact || previous) {
    const risk = mr.changes.some(c => c.action === "delete" || c.action === "replace");
    return { warning: "Current plan unavailable" + (risk ? " · possible deletion in diff" : ""), source: "Estimated from diff" };
  }
  if (unreadable?.length) return { warning: unreadable.join(", ") + " plan unreadable", source: "Partial coverage · " + mr.plan_source };
  return { warning: null, source: "Latest plan · " + mr.plan_source };
}

function ChecksPanel({ mr }: { mr: Schemas["MRDetail"] }) {
  const [open, setOpen] = useState<string | null>(null);
  const [passOpen, setPassOpen] = useState(false);
  const b = mr.bots;
  const evidence = evidenceLabel(mr);
  const destroys = mr.changes.filter((c) => c.action === "delete" || c.action === "replace");
  const undeclared = destroys.filter((c) => c.declared === false);
  const missing = mr.checklist.filter((c) => !c.ok);
  const findings = mr.findings.filter((f) => !f.resolved && (f.severity === "high" || f.severity === "medium"));
  const ticked = b.cm_checklist?.filter((c) => c.ticked).length ?? 0;
  const lines: CheckLine[] = [
    // EXISTING-BOTS §8: with a plan-summary note the row names the worst environment; an undeclared destroy
    // (from any source) still makes it red.
    mr.plan_summary
      ? {
          key: "plan",
          label: "Plan",
          value: evidence.warning ?? mr.plan_summary.row_label,
          tone: evidence.warning ? "off" : undeclared.length ? "bad" : (mr.plan_summary.tone as CheckLine["tone"]),
          detail: mr.plan_summary.covers_head === false
            ? <details><summary className="cursor-pointer">Previous evidence · {mr.plan_summary.row_label}</summary>
                <PlanBlocks ps={mr.plan_summary} source={mr.plan_source_label ?? ""} undeclared={0} /></details>
            : <PlanBlocks ps={mr.plan_summary} source={mr.plan_source_label ?? ""} undeclared={undeclared.length} />,
        }
      : {
          key: "plan",
          label: "Plan",
          value: destroys.length
            ? `${destroys.length} destroy${destroys.length === 1 ? "" : "s"}${undeclared.length ? ", undeclared" : ""}${mr.plan_exact ? "" : " (estimated)"}`
            : mr.changes.length ? `${mr.changes.length} ${mr.changes.length === 1 ? "update" : "changes"}, no destroys` : "not found",
          tone: !mr.plan_exact ? "off" : undeclared.length ? "bad" : destroys.length ? "warn" : mr.changes.length ? "good" : "off",
          detail: <span>{mr.plan_source_label || mr.plan_note}.</span>,
        },
    {
      key: "review",
      label: "Code review",
      value: b.review_covers ? `${b.review_verdict?.replace(/^Verdict:\s*/, "").split(/[.:]/)[0] ?? "Reviewed"}${b.review_covers === "older" ? ", older commit" : ""}` : "not yet",
      tone: b.review_covers === "older" || findings.some((f) => f.severity === "high") ? "warn" : b.review_covers ? "good" : "off",
      detail: (
        <>
          {b.review_covers === "older" ? <p className="font-semibold text-warn">It hasn&apos;t reviewed the latest push.</p> : b.review_covers ? <p>Covers the latest commit.</p> : null}
          {b.review_verdict ? <blockquote className="border-l-2 border-line pl-2.5 text-muted-ink">{b.review_verdict}</blockquote> : null}
          <p className="num">
            {mr.bot_counts.high ?? 0} high, {mr.bot_counts.medium ?? 0} medium, {mr.bot_counts.low ?? 0} low · {mr.bot_open} open, {mr.bot_resolved} resolved
          </p>
          {findings.map((f, i) => (
            <a key={i} href={f.url} target="_blank" rel="noreferrer" className="block text-ink">
              <Tag tone={SEV_TONE[f.severity]}>{f.severity === "high" ? "High" : "Medium"}</Tag> {f.title}
            </a>
          ))}
          {b.review_link ? <a href={b.review_link} target="_blank" rel="noreferrer" className="md-hit font-semibold">Open the review</a> : null}
        </>
      ),
    },
    {
      key: "cm",
      label: "Change management",
      value: b.cm_score != null ? `CM ${b.cm_score}/5${b.cm_stale ? ", before the last push" : ""}` : b.cm_readable ? "no score" : "couldn't read",
      tone: !b.cm_readable ? "off" : b.cm_stale || (b.cm_score ?? 5) <= 3 ? "warn" : b.cm_score != null ? "good" : "off",
      detail: (
        <>
          {b.cm_checklist ? <p>{ticked} of {b.cm_checklist.length} ticked{b.cm_score_from === "note" ? " · score from the note (no label)" : ""}</p> : <p>Couldn&apos;t read the checklist.</p>}
          {b.cm_readable ? <p className="text-muted-ink">Tickets {b.cm_tickets.join(", ") || "unknown"} · risk {b.cm_risk}</p> : null}
          {b.cm_link ? <a href={b.cm_link} target="_blank" rel="noreferrer" className="md-hit font-semibold">Open the note</a> : null}
        </>
      ),
    },
    {
      key: "info",
      label: "Information",
      value: `${mr.checklist.length - missing.length} of ${mr.checklist.length}`,
      tone: missing.length ? "warn" : mr.checklist.length ? "good" : "off",
      detail: missing.length ? (
        <ul className="space-y-1">
          {missing.map((c) => (
            <li key={c.field}>
              <span className="font-semibold">{c.label}</span>
              {c.detail ? <span className="text-warn">: {c.detail}</span> : null}
            </li>
          ))}
        </ul>
      ) : (
        <p>Everything the template asks for is there.</p>
      ),
    },
    {
      key: "approvals",
      label: "Approvals",
      value: b.reset_by_push.length ? "Reset by a push" : b.approvals_met ? "Met" : "Awaiting approval",
      tone: b.reset_by_push.length || b.committed.length ? "warn" : b.approvals_met ? "good" : "off",
      detail: (
        <>
          <p>{b.approved_by.length ? `Approved by ${b.approved_by.join(", ")}.` : "No approvals yet."}</p>
          {b.reasons.filter((r) => !r.startsWith("Code review") && !r.startsWith("Change-management")).map((r) => (
            <p key={r} className="font-semibold text-warn">{r}</p>
          ))}
        </>
      ),
    },
    {
      key: "pipeline",
      label: "Pipeline",
      value: b.pipeline ? b.pipeline.charAt(0).toUpperCase() + b.pipeline.slice(1) : "Not reported",
      tone: b.pipeline === "passed" ? "good" : b.pipeline === "failed" ? "bad" : "off",
      detail: <p className="num">{b.size ? `Size ${b.size}: ${b.size_text}` : "No diff stats."} Effort {b.effort ?? "unknown"}.</p>,
    },
  ];
  // Readability pass: problems first (red, then amber), then one folded row for everything that passes.
  const rank = { bad: 0, warn: 1, off: 2, good: 3 } as const;
  const problems = lines.filter((l) => l.tone === "bad" || l.tone === "warn").sort((a, b) => rank[a.tone] - rank[b.tone]);
  const rest = lines.filter(l => l.tone === "good");
  const pending = lines.filter(l => l.tone === "off");
  const state = (l: CheckLine) => l.tone === "bad" ? "Failed" : l.tone === "warn" ? "Check"
    : l.tone === "good" ? "Passed" : l.key === "approvals" || l.key === "review" ||
      (l.key === "pipeline" && ["pending", "running", "created"].includes(b.pipeline ?? "")) ? "Pending" : "Unknown";
  const row = (l: CheckLine) => {
    const status = state(l);
    const [Icon, color] = CHECK_STATUS[status];
    return <li key={l.key}>
      <button
        type="button"
        aria-expanded={open === l.key}
        onClick={() => setOpen(open === l.key ? null : l.key)}
        className="grid min-h-11 w-full grid-cols-[16px_minmax(0,1fr)_16px] items-center gap-x-2.5 gap-y-0.5 px-4 py-2 text-left hover:bg-hover focus-visible:bg-hover @min-[500px]/detail:grid-cols-[16px_auto_minmax(0,1fr)_16px] sm:px-5"
      >
        <Icon aria-hidden className={cn("size-4", color)} />
        <span className="text-sm font-semibold text-ink"><span className="sr-only">{status} · </span>{l.label}</span>
        <span className={cn("num col-start-2 text-[13px] @min-[500px]/detail:col-start-3 @min-[500px]/detail:text-right", l.tone === "bad" || l.tone === "warn" ? color : "text-muted-ink")}>
          {l.value}
        </span>
        <ChevronDown aria-hidden className={cn("col-start-3 row-start-1 size-4 text-muted-ink transition-transform @min-[500px]/detail:col-start-4", open === l.key && "rotate-180")} />
      </button>
      {open === l.key && l.detail ? <div className="space-y-1.5 px-[42px] pb-3 text-[13px] leading-5 text-ink sm:px-[46px]">{l.detail}</div> : null}
    </li>;
  };
  return (
    <Panel className="@container/detail">
      <PanelHeader help="mr.checklist" title="Checks" />
      <ul className="py-1.5">
        {problems.map(row)}
        {pending.map(row)}
        {rest.length ? (
          <li>
            <button
              type="button"
              aria-expanded={passOpen}
              onClick={() => setPassOpen(!passOpen)}
              className="flex min-h-11 w-full items-center gap-2.5 px-4 text-left text-[13px] text-muted-ink hover:bg-hover focus-visible:bg-hover sm:px-5"
            >
              <CircleCheck aria-hidden className="size-4 shrink-0 text-good" />
              {rest.length} {rest.length === 1 ? "check" : "checks"} passed
              <ChevronDown className={cn("ml-auto size-4 transition-transform", passOpen && "rotate-180")} aria-hidden />
            </button>
            {passOpen ? <ul>{rest.map(row)}</ul> : null}
          </li>
        ) : null}
      </ul>
    </Panel>
  );
}
