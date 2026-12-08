"use client";

import Link from "next/link";
import { useState } from "react";

import { Avatar, ErrorState, Loading, Panel, PanelHeader, RiskChip, Tag } from "@/components/md/bits";
import { InlineMd } from "@/components/md/inline-md";
import { Button } from "@/components/ui/button";
import { can, useMe } from "@/components/shell/providers";
import { api, type Schemas, unwrap, useAction, useApiQuery } from "@/lib/api";
import { cn } from "@/lib/utils";
import { MrActions } from "./mr-actions";

const ACTION_TONE: Record<string, "green" | "blue" | "red" | "amber"> = {
  create: "green",
  update: "blue",
  delete: "red",
  replace: "amber",
};
const SEV_TONE: Record<string, "red" | "amber" | "grey"> = { high: "red", medium: "amber", low: "grey", unknown: "grey" };

export function useMr(id: string | null) {
  return useApiQuery(["mr", id], () => unwrap(api.GET("/api/mrs/{mr_id}", { params: { path: { mr_id: id ?? "" } } })), {
    enabled: !!id,
  });
}

export function MrDetailView({ id, inDrawer }: { id: string; inDrawer?: boolean }) {
  const q = useMr(id);
  if (q.isLoading) return <Loading rows={4} />;
  if (q.error || !q.data) return <ErrorState error={q.error} />;
  return <MrBody mr={q.data} inDrawer={inDrawer} />;
}

function MrBody({ mr, inDrawer }: { mr: Schemas["MRDetail"]; inDrawer?: boolean }) {
  const [showComment, setShowComment] = useState(false);
  const [allChanges, setAllChanges] = useState(false);
  const [showTimeline, setShowTimeline] = useState(false);
  const done = mr.checklist.filter((c) => c.ok).length;
  const missing = mr.checklist.filter((c) => !c.ok);
  const destroys = mr.changes.filter((c) => c.action === "delete" || c.action === "replace");
  const shown = allChanges ? mr.changes : destroys;
  const openFindings = mr.findings.filter((f) => !f.resolved && (f.severity === "high" || f.severity === "medium"));
  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="num font-mono text-[13px] text-muted-ink">
            {mr.ref} · {mr.repo_path}
          </span>
          <Tag>Waiting {mr.age_label} (working hours)</Tag>
        </div>
        <h1 className={cn("font-bold tracking-[-0.01em] text-ink", inDrawer ? "text-[20px]" : "text-[24px]")}>{mr.title}</h1>
        <p className="num text-[13px] text-muted-ink">
          Opened by {mr.author.full_name} ({mr.author_team} team)
          {mr.assignee ? ` · assigned to ${mr.assignee.name} ${mr.assignment_reason ? `(${mr.assignments.at(-1)?.reason_label})` : ""}` : " · not assigned yet"}
          {mr.ticket ? ` · ticket ${mr.ticket.key} ${mr.ticket.status}` : " · no ticket linked"}
        </p>
        <MrActions mr={mr} />
        {inDrawer ? (
          <Link href={`/mr?id=${mr.id}`} className="text-[13px] font-semibold">
            Open the full page
          </Link>
        ) : null}
      </header>

      <div className={cn("grid gap-5", !inDrawer && "xl:grid-cols-[minmax(0,1fr)_340px]")}>
        <div className="flex min-w-0 flex-col gap-5">
          <Panel>
            <PanelHeader help="mr.summary" title="Approver summary">
              <Button variant="ghost" size="sm" onClick={() => setShowComment((v) => !v)}>
                {showComment ? "Show summary" : "Show the MR comment"}
              </Button>
            </PanelHeader>
            <div className="px-4 py-4 sm:px-5">
              {showComment ? (
                <pre className="max-h-[420px] overflow-auto rounded-md bg-subtle p-3 font-mono text-[12px] leading-relaxed whitespace-pre-wrap text-ink">
                  {mr.sticky_comment}
                </pre>
              ) : (
                <>
                  {mr.top_line ? (
                    <div className="mb-3 rounded-md bg-bad-soft px-3.5 py-2.5 text-[14px] leading-relaxed text-bad">
                      <InlineMd text={mr.top_line} />
                    </div>
                  ) : null}
                  <ol className="num list-decimal space-y-1.5 pl-5 text-[14px] leading-relaxed text-ink marker:text-muted-ink">
                    {mr.summary_lines.map((l, i) => (
                      <li key={i}>
                        <InlineMd text={l} />
                      </li>
                    ))}
                  </ol>
                </>
              )}
            </div>
          </Panel>

          <Panel>
            <PanelHeader help="mr.plan"
              title={allChanges ? "Plan changes" : "Destroys and replacements"}
              meta={`${shown.length} of ${mr.changes.length} · ${mr.plan_exact ? "from the plan" : "estimated"}`}
            >
              {mr.changes.length > destroys.length ? (
                <Button variant="ghost" size="sm" onClick={() => setAllChanges((v) => !v)}>
                  {allChanges ? "Show destroys only" : `Show all ${mr.changes.length} changes`}
                </Button>
              ) : null}
            </PanelHeader>
            {shown.length ? (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[560px] text-[13px]">
                  <thead>
                    <tr className="text-left text-[12px] text-muted-ink">
                      <th className="px-5 py-2 font-semibold">Resource</th>
                      <th className="px-2 py-2 font-semibold">Action</th>
                      <th className="px-2 py-2 font-semibold">Risk</th>
                      <th className="px-5 py-2 pl-2 font-semibold">Declared in MR</th>
                    </tr>
                  </thead>
                  <tbody>
                    {shown.map((c) => (
                      <tr key={c.address} className="border-t border-line-soft align-top">
                        <td className="px-5 py-2.5 font-mono text-[12px] break-all">
                          {c.address}
                          {c.why ? <div className="mt-1 font-sans text-[12px] text-muted-ink">{c.why}</div> : null}
                        </td>
                        <td className="px-2 py-2.5">
                          <Tag tone={ACTION_TONE[c.action] ?? "grey"}>{c.action === "delete" ? "destroy" : c.action}</Tag>
                        </td>
                        <td className="px-2 py-2.5">{c.risk ? <RiskChip level={c.risk} /> : <span className="text-muted-ink">-</span>}</td>
                        <td className="px-5 py-2.5 pl-2">
                          {c.declared === null ? (
                            <span className="text-muted-ink">n/a</span>
                          ) : c.declared ? (
                            <span className="text-good">Yes</span>
                          ) : (
                            <span className="font-semibold text-bad">Not declared</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : mr.changes.length ? (
              <p className="px-5 py-5 text-[13px] text-muted-ink">Nothing is destroyed or replaced. {mr.changes.length} creates and updates.</p>
            ) : (
              <p className="px-5 py-6 text-[13px] text-muted-ink">Plan not found: no mergeduty-plan job and no bot notes on destroys.</p>
            )}
          </Panel>

          {openFindings.length || mr.bots.review_covers || mr.bots.review_verdict ? (
          <Panel>
            <PanelHeader help="mr.bot" title="Claude review" meta={`· ${mr.bot_open} open, ${mr.bot_resolved} resolved`} />
            <div className="px-5 py-3 text-[13px]">
              {/* Interaction QA: one card for the code-review bot, freshness first (EXISTING-BOTS §3). */}
              <p className="mb-1.5">
                {mr.bots.review_covers === "latest" ? (
                  "Covers the latest commit."
                ) : mr.bots.review_covers === "older" ? (
                  <strong className="font-semibold text-warn">Is for an older commit: it hasn&apos;t reviewed the latest push.</strong>
                ) : (
                  <span className="text-muted-ink">No review of this MR yet.</span>
                )}
                {mr.bots.review_link ? (
                  <>
                    {" "}
                    <a href={mr.bots.review_link} target="_blank" rel="noreferrer" className="md-hit font-semibold">
                      Open the review
                    </a>
                  </>
                ) : null}
              </p>
              {mr.bots.review_verdict ? (
                <blockquote className="mb-2 border-l-2 border-line pl-2.5 text-[13px] text-muted-ink">{mr.bots.review_verdict}</blockquote>
              ) : null}
              <p className="num text-muted-ink">
                {mr.bot_parsed
                  ? `${mr.bot_counts.high ?? 0} high, ${mr.bot_counts.medium ?? 0} medium, ${mr.bot_counts.low ?? 0} low. Full review in GitLab.`
                  : `${mr.findings.length} comments, severity unknown. Full review in GitLab.`}
              </p>
              {openFindings.length > 0 && (
                <ul className="mt-2 space-y-1.5">
                  {openFindings.map((f, i) => (
                    <li key={i} className="flex items-start gap-2.5">
                      <Tag tone={SEV_TONE[f.severity]}>{f.severity === "high" ? "High" : "Medium"}</Tag>
                      <a href={f.url} target="_blank" rel="noreferrer" className="min-w-0 flex-1 text-ink">
                        {f.title} <span className="num font-mono text-[12px] text-muted-ink">{f.path}{f.line ? `:${f.line}` : ""}</span>
                      </a>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </Panel>
          ) : null}

          {mr.comments.length ? (
            <Panel>
              <PanelHeader help="mr.comments" title="Comments MergeDuty posted" />
              {mr.comments.map((c, i) => (
                <pre key={i} className="border-t border-line-soft px-5 py-3 font-sans text-[13px] leading-relaxed whitespace-pre-wrap first:border-0">
                  {c.body.replace(/<\/?sub>/g, "")}
                </pre>
              ))}
            </Panel>
          ) : null}
        </div>

        <aside className="flex min-w-0 flex-col gap-5">
          <BotsPanel b={mr.bots} />
          <Panel>
            <PanelHeader help="mr.checklist" title="Minimum information" meta={`· ${done} of ${mr.checklist.length} present`} />
            <div className="px-5 py-3">
              {missing.length ? (
                <>
                  <ul className="space-y-1.5">
                    {missing.map((c) => (
                      <li key={c.field} className="flex items-center gap-2.5 text-[13px]">
                        <span aria-hidden className="inline-flex size-5 items-center justify-center rounded-md bg-warn-soft text-[12px] font-bold text-warn">!</span>
                        <span>
                          <span className="font-semibold">{c.detail ? c.label : `Missing: ${c.label.toLowerCase()}`}</span>
                          {c.detail ? <span className="text-warn">: {c.detail}</span> : null}
                        </span>
                      </li>
                    ))}
                  </ul>
                  <p className="mt-2 text-[12px] text-muted-ink">Warns only, never blocks the merge.{" "}
                    {mr.bots.repo_mode === "watching"
                      ? "MergeDuty doesn't message authors on repos it only watches."
                      : `${mr.author.name} got a DM listing what's missing.`}</p>
                </>
              ) : (
                <p className="text-[13px] text-good">Everything the template asks for is there.</p>
              )}
              {mr.checklist.some((c) => c.where === "ticket") ? (
                <p className="mt-1 text-[12px] text-muted-ink">
                  Found in the ticket: {mr.checklist.filter((c) => c.where === "ticket").map((c) => c.label.toLowerCase()).join(", ")}.
                </p>
              ) : null}
            </div>
          </Panel>

          <HintPanel mr={mr} />

          {mr.escalation ? (
            <Panel className="px-5 py-3 text-[13px]">
              <span className={mr.escalation.state === "open" ? "font-semibold text-bad" : "font-semibold text-good"}>
                Escalation {mr.escalation.state}
              </span>{" "}
              · owner {mr.escalation.owner?.name ?? "the team channel"} · tagged {mr.escalation.tagged.map((p) => p.name).join(", ")}
              {mr.escalation.note ? <div className="mt-1 text-muted-ink">{mr.escalation.note}</div> : null}
            </Panel>
          ) : null}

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
                <p className="text-[13px] text-muted-ink">Not assigned yet: it waits for the next 08:45 run.</p>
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
                <Link href={`?mr=${mr.hint!.past_id}`} scroll={false} className="font-semibold">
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

/** EXISTING-BOTS §3: data from GitLab and the existing bots. Their prose appears only as a quote, never a gate. */
function BotsPanel({ b }: { b: Schemas["BotsBlock"] }) {
  const row = "grid grid-cols-[112px_minmax(0,1fr)] gap-3 py-1.5";
  return (
    <Panel>
      <PanelHeader help="mr.bots" title="Bots" meta={b.repo_mode === "watching" ? "watching" : "taken over"} />
      <div className="px-5 py-3 text-[13px]">
        {b.reasons.length ? (
          <ul className="mb-2 space-y-1">
            {b.reasons.map((r) => (
              <li key={r} className="font-semibold text-warn">
                {r}
              </li>
            ))}
          </ul>
        ) : null}
        <p className="mb-1.5">{b.reviewers_label}</p>
        <dl className="divide-y divide-line-soft">
          <div className={row}>
            <dt className="text-muted-ink">Size</dt>
            <dd className="num">
              {b.size ? <strong className="font-semibold">{b.size}</strong> : "unknown"} {b.size_text ? `· ${b.size_text}` : ""}
            </dd>
          </div>
          <div className={row}>
            <dt className="text-muted-ink">Approvals</dt>
            <dd className="num">
              <span className={cn(b.approvals_met && "font-semibold text-good")}>{b.approvals}</span>
              {b.approved_by.length ? ` · ${b.approved_by.join(", ")}` : ""}
              {b.reset_by_push.length ? <span className="text-warn"> · {b.reset_by_push.join(", ")} reset by a push</span> : null}
            </dd>
          </div>
          <div className={row}>
            <dt className="text-muted-ink">Review effort</dt>
            <dd>{b.effort ?? "no label"}</dd>
          </div>
          <div className={row}>
            <dt className="text-muted-ink">Change mgmt</dt>
            <dd>
              <span className="num">
                {b.cm_score != null ? `CM ${b.cm_score}/5` : "no score"}
                {b.cm_score_from === "note" ? <span className="text-muted-ink"> (from the note; the label is missing)</span> : null}
              </span>
              {b.cm_stale ? <span className="text-warn"> · checked before the latest push</span> : null}
              {b.cm_readable ? (
                <span className="block text-[12px] text-muted-ink">
                  Tickets {b.cm_tickets.length ? b.cm_tickets.join(", ") : "unknown"} · risk {b.cm_risk}
                </span>
              ) : (
                <span className="block text-[12px] font-semibold text-warn">Couldn&apos;t read the change-management note.</span>
              )}
              {b.cm_checklist ? (
                <ul className="mt-1 space-y-0.5 text-[12px]">
                  {b.cm_checklist.map((c) => (
                    <li key={c.text} className={cn(c.ticked ? "text-ink" : "text-muted-ink")}>
                      <span aria-hidden className="mr-1.5 inline-block w-3 text-center">{c.ticked ? "✓" : "–"}</span>
                      <span className="sr-only">{c.ticked ? "Ticked: " : "Not ticked: "}</span>
                      {c.text}
                    </li>
                  ))}
                </ul>
              ) : (
                <span className="block text-[12px] text-muted-ink">Couldn&apos;t read the checklist.</span>
              )}
              {b.cm_link ? (
                <a href={b.cm_link} target="_blank" rel="noreferrer" className="md-hit text-[12px] font-semibold">
                  Open the note
                </a>
              ) : null}
            </dd>
          </div>
          <div className={row}>
            <dt className="text-muted-ink">Pipeline</dt>
            <dd>{b.pipeline ?? "none"}</dd>
          </div>
        </dl>
      </div>
    </Panel>
  );
}
