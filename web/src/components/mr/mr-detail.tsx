"use client";

import { ChevronDown, Clock, Maximize2, X } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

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
    <span title={title} className="num inline-flex items-center gap-1 rounded-md bg-subtle px-2 py-0.5 text-[12px] font-semibold text-muted-ink">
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
  if (q.isLoading) return <Loading rows={4} />;
  if (q.error || !q.data) return <ErrorState error={q.error} />;
  return <MrBody mr={q.data} inDrawer={inDrawer} />;
}

function MrBody({ mr, inDrawer }: { mr: Schemas["MRDetail"]; inDrawer?: boolean }) {
  const [showComment, setShowComment] = useState(false);
  const [allChanges, setAllChanges] = useState(false);
  const [showTimeline, setShowTimeline] = useState(false);
  const destroys = mr.changes.filter((c) => c.action === "delete" || c.action === "replace");
  const shown = allChanges ? mr.changes : destroys;
  return (
    <div className="flex flex-col gap-5">
      {/* MR drawer readability pass (8 Dec): title, one answer line, chips, one primary action. Nothing is said twice. */}
      <header className="flex flex-col gap-2.5">
        <div className="flex items-center gap-2">
          <span className="num t-meta font-mono" title={mr.repo_path}>
            {mr.ref} · {mr.repo}
          </span>
        </div>
        {/* Research 8 Dec: expand and close are one IconButton style, centred on the title's first line, 4 px apart. */}
        <div className="flex items-start gap-3">
          <h1 className={cn("t-page min-w-0 flex-1", inDrawer && "text-[20px] leading-7")}>{mr.title}</h1>
          {inDrawer ? (
            <div className="-mr-1 flex h-7 shrink-0 items-center gap-1">
              <IconLink icon={Maximize2} label="Open the full page" href={`/mr?id=${mr.id}`} />
              <SheetClose asChild>
                <IconButton icon={X} label="Close (Esc)" />
              </SheetClose>
            </div>
          ) : null}
        </div>
        <p className={cn("text-[14px] leading-5 font-semibold", ANSWER_TONE[mr.answer_tone] ?? "text-ink")}>{compactDuration(mr.answer)}</p>
        <div className="flex flex-wrap items-center gap-1.5">
          <Chip title={`${mr.author.full_name}, ${mr.author_team} team`}>
            {mr.author.name} ({mr.author_team})
          </Chip>
          {mr.reviewers.length ? (
            <span className="inline-flex -space-x-1.5" title={`Reviewers: ${mr.reviewers.map((r) => r.full_name).join(", ")}`}>
              {mr.reviewers.map((r) => (
                <Avatar key={r.id} person={r} size={24} />
              ))}
            </span>
          ) : (
            <Chip>no reviewer yet</Chip>
          )}
          <Chip title="Working hours since it was ready">
            <Clock className="size-3" aria-hidden /> {compactDuration(mr.age_label)}
          </Chip>
          {mr.ticket ? (
            <Chip title={mr.ticket.title}>
              {mr.ticket.key} · {mr.ticket.status}
            </Chip>
          ) : null}
        </div>
          {mr.escalation ? (
            <Panel className="px-5 py-3 text-[13px]">
              <span className={mr.escalation.state === "open" ? "font-semibold text-bad" : "font-semibold text-good"}>
                Escalation {mr.escalation.state}
              </span>{" "}
              · owner {mr.escalation.owner?.name ?? "the team channel"} · tagged {mr.escalation.tagged.map((p) => p.name).join(", ")}
              {mr.escalation.note ? <div className="mt-1 text-muted-ink">{mr.escalation.note}</div> : null}
            </Panel>
          ) : null}
        {mr.followup && mr.escalation?.state !== "open" &&
          <p className="text-sm text-muted-ink">{mr.followup.full_name} is following up with the GitLab reviewers.</p>}
        <MrActions mr={mr} />
      </header>

      <div className={cn("grid gap-5", !inDrawer && "xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]")}>
        <div className="flex min-w-0 flex-col gap-5">
          {inDrawer ? <ChecksPanel mr={mr} /> : null}
          <Panel>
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
          </Panel>

          {destroys.length ? (
          <Panel>
            <PanelHeader help="mr.plan"
              title={allChanges ? "Plan changes" : "Destroys and replacements"}
              meta={`${shown.length} of ${mr.changes.length}${mr.plan_source === "plan-summary bot" ? " · from the plan-summary bot" : mr.plan_exact ? "" : " · estimated"}`}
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
            ) : null}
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
  dots?: { given: number; required: number };
};

const CHECK_DOT: Record<CheckLine["tone"], string> = { good: "bg-good", warn: "bg-warn-strong", bad: "bg-bad", off: "bg-muted-ink/50" };

/**
 * Text audit (MR detail): one "Checks" card instead of Claude review, Bots and Minimum information. One line per
 * check with a dot; each line opens for its detail. Bot text stays a quote; nothing here blocks a merge.
 */
function ChecksPanel({ mr }: { mr: Schemas["MRDetail"] }) {
  const [open, setOpen] = useState<string | null>(null);
  const [passOpen, setPassOpen] = useState(false);
  const b = mr.bots;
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
          value: mr.plan_summary.row_label,
          tone: undeclared.length ? "bad" : (mr.plan_summary.tone as CheckLine["tone"]),
          detail: <PlanBlocks ps={mr.plan_summary} source={mr.plan_source_label ?? ""} undeclared={undeclared.length} />,
        }
      : {
          key: "plan",
          label: "Plan",
          value: destroys.length
            ? `${destroys.length} destroy${destroys.length === 1 ? "" : "s"}${undeclared.length ? ", undeclared" : ""}${mr.plan_exact ? "" : " (estimated)"}`
            : mr.changes.length ? `${mr.changes.length} ${mr.changes.length === 1 ? "update" : "changes"}, no destroys` : "not found",
          tone: undeclared.length ? "bad" : destroys.length ? "warn" : mr.changes.length ? "good" : "off",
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
      value: b.reset_by_push.length ? "reset by a push" : "",
      dots: { given: mr.approvals_given, required: mr.approvals_required },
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
  // Readability pass: problems first (red, then amber), then one folded row for everything that passes.
  const rank = { bad: 0, warn: 1, off: 2, good: 3 } as const;
  const problems = lines.filter((l) => l.tone === "bad" || l.tone === "warn").sort((a, b) => rank[a.tone] - rank[b.tone]);
  const rest = lines.filter((l) => !problems.includes(l));
  const row = (l: CheckLine) => (
    <li key={l.key}>
      <button
        type="button"
        aria-expanded={open === l.key}
        onClick={() => setOpen(open === l.key ? null : l.key)}
        className="flex min-h-10 w-full items-center gap-3 px-5 text-left hover:bg-hover focus-visible:bg-hover focus-visible:outline-none"
      >
        <span aria-hidden className={cn("size-2 shrink-0 rounded-full", CHECK_DOT[l.tone])} />
        <span className="text-[14px] font-semibold text-ink">{l.label}</span>
        <span className={cn("num ml-auto flex items-center gap-2 truncate text-[13px]", l.tone === "bad" ? "font-semibold text-bad" : l.tone === "warn" ? "font-semibold text-warn" : "text-muted-ink")}>
          {l.value}
          {l.dots ? (
            <span role="img" aria-label={`${l.dots.given} of ${l.dots.required} approvals`} className="inline-flex gap-1">
              {Array.from({ length: Math.max(l.dots.required, l.dots.given) }, (_, i) => (
                <span key={i} className={cn("size-2 rounded-full", i < l.dots!.given ? "bg-good" : "border border-muted-ink/50")} />
              ))}
            </span>
          ) : null}
        </span>
      </button>
      {open === l.key && l.detail ? <div className="space-y-1.5 px-5 pt-1 pb-3 pl-10 text-[13px] text-ink">{l.detail}</div> : null}
    </li>
  );
  return (
    <Panel>
      <PanelHeader help="mr.checklist" title="Checks" />
      <ul className="py-1.5">
        {problems.map(row)}
        {rest.length ? (
          <li>
            <button
              type="button"
              aria-expanded={passOpen}
              onClick={() => setPassOpen(!passOpen)}
              className="flex min-h-10 w-full items-center gap-3 px-5 text-left text-[13px] text-muted-ink hover:bg-hover focus-visible:bg-hover focus-visible:outline-none"
            >
              <span aria-hidden className="size-2 shrink-0 rounded-full bg-good" />
              {rest.length} {rest.length === 1 ? "check passes" : "checks pass"}
              <ChevronDown className={cn("ml-auto size-4 transition-transform", passOpen && "rotate-180")} aria-hidden />
            </button>
            {passOpen ? <ul>{rest.map(row)}</ul> : null}
          </li>
        ) : null}
      </ul>
    </Panel>
  );
}
