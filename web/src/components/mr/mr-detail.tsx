"use client";

import Link from "next/link";
import { useState } from "react";

import { Avatar, ErrorState, Loading, Panel, PanelHeader, RiskChip, Tag } from "@/components/md/bits";
import { InlineMd } from "@/components/md/inline-md";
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
        <span className="num t-meta font-mono" title={mr.repo_path}>
          {mr.ref} · {mr.repo}
        </span>
        <h1 className={cn("t-page", inDrawer && "text-[20px] leading-7")}>{mr.title}</h1>
        {/* Text audit: one line of facts; the reasons and the repo path are on hover. */}
        <p className="num t-helper">
          <span title={`${mr.author.full_name}, ${mr.author_team} team`}>{mr.author.name} ({mr.author_team})</span>
          {" · "}
          <span title={mr.bots.reviewers_label}>{mr.bots.reviewers_label.split(": ")[1] ?? "not assigned yet"}</span>
          {" · "}
          <span title="Working hours since it was ready">waiting {compactDuration(mr.age_label)}</span>
          {mr.ticket ? <span title={`${mr.ticket.title}, ${mr.ticket.status}`}> · {mr.ticket.key}</span> : null}
        </p>
        {mr.top_line ? (
          // Text audit (MR detail): the red headline is the one answer, shown once, at the top.
          <div className="rounded-md bg-bad-soft px-3.5 py-2.5 text-[14px] leading-relaxed text-bad">
            <InlineMd text={mr.top_line} />
          </div>
        ) : null}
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
              meta={`${shown.length} of ${mr.changes.length}${mr.plan_exact ? "" : " · estimated"}`}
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
                      <th className="px-5 py-2 pl-2 font-semibold">Declared</th>
                    </tr>
                  </thead>
                  <tbody>
                    {shown.map((c) => (
                      <tr key={c.address} className="border-t border-line-soft align-top">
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
                        <td className="px-5 py-2.5 pl-2">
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
            ) : mr.changes.length ? (
              <p className="px-5 py-5 text-[13px] text-muted-ink">Nothing is destroyed or replaced. {mr.changes.length} creates and updates.</p>
            ) : (
              <p className="px-5 py-6 text-[13px] text-muted-ink">Plan not found: no mergeduty-plan job and no bot notes on destroys.</p>
            )}
          </Panel>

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
          <ChecksPanel mr={mr} />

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

type CheckLine = { key: string; label: string; value: string; tone: "good" | "warn" | "bad" | "off"; detail?: React.ReactNode };

const CHECK_DOT: Record<CheckLine["tone"], string> = { good: "bg-good", warn: "bg-warn-strong", bad: "bg-bad", off: "bg-muted-ink/50" };

/**
 * Text audit (MR detail): one "Checks" card instead of Claude review, Bots and Minimum information. One line per
 * check with a dot; each line opens for its detail. Bot text stays a quote; nothing here blocks a merge.
 */
function ChecksPanel({ mr }: { mr: Schemas["MRDetail"] }) {
  const [open, setOpen] = useState<string | null>(null);
  const b = mr.bots;
  const destroys = mr.changes.filter((c) => c.action === "delete" || c.action === "replace");
  const undeclared = destroys.filter((c) => c.declared === false);
  const missing = mr.checklist.filter((c) => !c.ok);
  const findings = mr.findings.filter((f) => !f.resolved && (f.severity === "high" || f.severity === "medium"));
  const ticked = b.cm_checklist?.filter((c) => c.ticked).length ?? 0;
  const lines: CheckLine[] = [
    {
      key: "plan",
      label: "Plan",
      value: destroys.length
        ? `${destroys.length} destroy${destroys.length === 1 ? "" : "s"}${undeclared.length ? ", undeclared" : ""}${mr.plan_exact ? "" : " (estimated)"}`
        : mr.changes.length ? "no destroys" : "not found",
      tone: undeclared.length ? "bad" : destroys.length ? "warn" : mr.changes.length ? "good" : "off",
      detail: <span>{mr.plan_note}.</span>,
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
      tone: !b.cm_readable || b.cm_stale || (b.cm_score ?? 5) <= 3 ? "warn" : b.cm_score != null ? "good" : "off",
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
      tone: missing.length ? "warn" : "good",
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
      value: `${b.approvals}${b.reset_by_push.length ? ", reset by a push" : ""}`,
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
      value: b.pipeline ?? "none",
      tone: b.pipeline === "passed" ? "good" : b.pipeline === "failed" ? "bad" : b.pipeline ? "warn" : "off",
      detail: <p className="num">{b.size ? `Size ${b.size}: ${b.size_text}` : "No diff stats."} Effort {b.effort ?? "unknown"}.</p>,
    },
  ];
  return (
    <Panel>
      <PanelHeader help="mr.checklist" title="Checks" />
      <ul className="py-1.5">
        {lines.map((l) => (
          <li key={l.key}>
            <button
              type="button"
              aria-expanded={open === l.key}
              onClick={() => setOpen(open === l.key ? null : l.key)}
              className="flex min-h-10 w-full items-center gap-3 px-5 text-left hover:bg-hover focus-visible:bg-hover focus-visible:outline-none"
            >
              <span aria-hidden className={cn("size-2 shrink-0 rounded-full", CHECK_DOT[l.tone])} />
              <span className="text-[14px] font-semibold text-ink">{l.label}</span>
              <span className={cn("num ml-auto truncate text-[13px]", l.tone === "bad" ? "text-bad" : l.tone === "warn" ? "text-warn" : "text-muted-ink")}>{l.value}</span>
            </button>
            {open === l.key && l.detail ? <div className="space-y-1.5 px-5 pt-1 pb-3 pl-10 text-[13px] text-ink">{l.detail}</div> : null}
          </li>
        ))}
      </ul>
    </Panel>
  );
}
