"""Read models for the API: turn state + domain results into the response shapes in schemas.py."""

from __future__ import annotations

import re
from collections import Counter
from datetime import date, datetime, timedelta

from .. import schemas as S
from ..domain import delivery, metrics, queue, render, rotation
from ..domain import plan_summary as dplan
from ..domain.calendar import week_start
from ..domain.checklist import label as field_label
from ..domain.owners import owners_for, parse_codeowners
from ..domain.plan_facts import RISK_ORDER
from . import notify
from .facts import Ctx
from .ops import fmt_day, ref
from .state import MRState, Person

REASONS = {"rotation": "by rotation", "author_is_master": "author is on duty today", "overflow": "overflow",
           "manual": "by hand", "handover": "handover", "carry_over": "carried over from yesterday",
           "unassigned": "waiting for someone on duty"}


def initials(name: str) -> str:
    parts = name.split()
    return (parts[0][0] + (parts[1][0] if len(parts) > 1 and parts[1] != "Example" else "")).upper()


def pref(ctx: Ctx, pid: str | None) -> S.PersonRef | None:
    if not pid:
        return None
    p = ctx.s.person(pid)
    full = p.display_name if p else pid
    return S.PersonRef(id=pid, name=full.split()[0], full_name=full, initials=initials(full))


def pref_req(ctx: Ctx, pid: str) -> S.PersonRef:
    r = pref(ctx, pid)
    assert r is not None
    return r


def time_label(ctx: Ctx, t: datetime) -> str:
    t = t.astimezone(ctx.tz)
    if t.date() == ctx.today:
        return t.strftime("%H:%M")
    if (ctx.today - t.date()).days < 7:
        return t.strftime("%a %H:%M")
    return f"{t.day} {t.strftime('%b')}"


def team_of(ctx: Ctx, pid: str) -> str:
    return ctx.author_team(pid)[0]


def repo_path(ctx: Ctx, repo: str) -> str:
    return ctx.repo(repo).project_path


# ------------------------------------------------------------------ queue

def target_minutes(ctx: Ctx) -> int:
    return ctx.s.rotation.turnaround_target_minutes or ctx.s.rotation.long_wait_minutes


def queue_item(ctx: Ctx, mr: MRState) -> S.QueueItem:
    f = ctx.facts(mr)
    wait = ctx.wait_minutes(mr)
    h = ctx.hint(mr)
    decided = next((d.kind for d in reversed(mr.decisions) if d.kind == "escalate" or d.source == "git"), None)
    bf = ctx.bot_facts(mr)
    first = ctx.first_review(mr)
    flags = queue.flags_for(escalated=ctx.open_escalation(mr), undeclared=len(f.plan.undeclared),
                            max_risk=f.max_risk, missing_labels=[field_label(m) for m in f.check.missing],
                            hint_ref=h.ref if h else None, wait_minutes=wait, long_wait_minutes=target_minutes(ctx),
                            bot_reasons=bf.reasons, prod_like=prod_labels(ctx),
                            first_review_pending=first is None)
    if (bf.approvals_required and bf.approvals_given >= bf.approvals_required and not ctx.open_escalation(mr)
            and all(x.kind in ("ready", *queue.LONG, "similar") for x in flags)):
        # GitLab approvals are met (EXISTING-BOTS §3): nothing left to review.
        flags = [queue.Flag("approved", "Approvals met, merge in GitLab", "green")]
    question = ctx.question(mr)
    updated = (mr.state == "opened" and not question and bool(mr.decisions)
               and mr.decisions[-1].kind == "request_info")
    if question and not ctx.open_escalation(mr):
        decided = "request_info"
        flags = [queue.Flag("info_requested", "Waiting on author", "amber"),
                 *[x for x in flags if x.kind not in ("ready", "missing")]]
    a = next((x for x in reversed(mr.assignments) if x.removed_at is None), None)
    last_at, last = mr.ready_at, f"Opened by {ctx.s.name(mr.author)}"
    if a and a.at >= last_at:
        last_at, last = a.at, f"Assigned to {ctx.s.name(a.person)} ({REASONS.get(a.reason, a.reason)})"
    for d in mr.decisions:
        if d.at >= last_at:
            last_at = d.at
            last = {"approve": "Approval noted", "request_info": "Information requested",
                    "escalate": "Escalated"}.get(d.kind, d.kind) + f" by {ctx.s.name(d.person)}"
    esc = mr.escalation if ctx.open_escalation(mr) else None
    start, clock = ((esc.opened_at, "since escalation") if esc else
                    (question.at, "since request") if question else (mr.ready_at, "since ready"))
    just_ready = clock == "since ready" and ctx.bm(start, ctx.now) < 1
    risk = next((r for r in f.risks if not r.declared), f.risks[0] if f.risks else None)
    resource = risk.address if risk else ""
    row = _row(ctx, mr, flags, bf, decided, wait, f.areas, f.envs)
    kind = row["status"].kind
    reason = queue.reason(kind, row["status"].label, f.plan.found, resource, first is None, ctx.s.name(mr.author))
    if risk and f.plan.found and kind in ("undeclared_destroy", "destroy"):
        change = "replacement" if risk.action == "replace" else "deletion"
        reason = ("Undeclared " if not risk.declared else "") + change
        if kind == "undeclared_destroy":
            row["next_step"] = "Review plan"
        else:
            reason = reason.capitalize() + " · " + risk.type
    if esc and kind == "escalated" and f.areas:
        reason = f"Waiting for the {f.areas[0]} owners"
    if resource and not f.plan.found and not esc and not question:
        row["next_step"] = "Verify plan"
        row["status"].label = "Possible deletion · verify plan"
    return S.QueueItem(
        plan_exact=f.plan.found, resource=resource, web_url=mr.web_url, reason=reason,
        author_prompt=queue.author_prompt(resource, f.plan.found and bool(f.plan.undeclared),
                                          [field_label(m) for m in f.check.missing]),
        risk_summary=queue.risk_summary(risk.type, risk.action, ctx.s.name(mr.author))
        if risk and not risk.declared and f.plan.found else "",
        revision=mr.bot.head_sha if mr.bot else "", first_review_pending=first is None,
        updated_after_request=updated, owner_followup=ctx.followup(mr), followup=pref(ctx, ctx.followup(mr)),
        # Under a minute since ready reads "New", as before Dawn (not "0 m since ready").
        elapsed="New" if just_ready else render.duration(ctx.bm(start, ctx.now)),
        clock="" if just_ready else clock,
        coached=any(m.kind == "coaching" and mr.id in m.mr_ids for m in ctx.s.messages),
        id=mr.id, ref=ref(mr), repo=mr.repo, repo_path=repo_path(ctx, mr.repo), title=mr.title,
        author=pref_req(ctx, mr.author), author_team=team_of(ctx, mr.author), areas=f.areas, envs=f.envs,
        age_minutes=wait, age_label="New" if wait < 5 else render.duration(wait),
        age_pct=min(100, round(100 * wait / target_minutes(ctx))),
        assignee=pref(ctx, mr.assignee), assignment_reason=a.reason if a else None,
        flags=[S.Flag(kind=x.kind, label=x.label, tone=x.tone) for x in flags],
        flagged=queue.is_flagged(flags), escalated=ctx.open_escalation(mr),  # type: ignore[arg-type]
        max_risk=f.max_risk, missing_count=len(f.check.missing), decision=decided, last_action=last,
        last_action_at=last_at, repo_mode=ctx.repo(mr.repo).mode,
        **row,
        reviewers=[pref_req(ctx, p) for p in ctx.reviewers(mr)], size=bf.size, size_text=bf.size_text,
        approvals=f"{bf.approvals_given} / {bf.approvals_required or 1}",
        approvals_met=bool(bf.approvals_required) and bf.approvals_given >= bf.approvals_required,
        effort=bf.effort, cm_score=bf.cm_score, plan_label=plan_label(ctx, mr))


def prod_labels(ctx: Ctx) -> tuple[str, ...]:
    """Prod-like environments as Settings and the plan-summary note name them, lower case."""
    c = ctx.plan_cfg
    return tuple({*c.prod_like, *(k.lower() for k, v in c.environments.items() if v in c.prod_like)})


def plan_label(ctx: Ctx, mr: MRState) -> str:
    """The queue's plan column: the worst environment of the plan-summary note on the head commit."""
    ps = ctx.plan_summary(mr)
    if ps is None:
        return ""
    w = dplan.worst(ps[0].envs, ctx.plan_cfg.prod_like)
    if w is None:
        return ""
    return dplan.queue_label(w) if ps[1] is not False else f"{w.label} · older push"


_ACTION_ORDER = {"destroy": 0, "replace": 1, "update": 2, "add": 3, "create": 3, "import": 4, "forget": 5}


def plan_summary_view(ctx: Ctx, mr: MRState) -> S.PlanSummaryView | None:
    """MR drawer › Checks › Plan, expanded (EXISTING-BOTS §8)."""
    ps = ctx.plan_summary(mr)
    if ps is None or mr.bot is None or mr.bot.plan_summary is None:
        return None
    summary, covers = ps
    w = dplan.worst(summary.envs, ctx.plan_cfg.prod_like)
    label = dplan.row_label(w) if w else "no environments in the note"
    tone = "bad" if w and w.outside_churn else "warn" if w and (not w.readable or w.destroys) else "good"
    short = summary.commit[:7]
    if covers is False:
        label, tone = f"from an older push ({short}); {label}", "warn"
        src = f"The plan-summary bot's note is for commit {short}, not the latest push"
    else:
        src = f"From the plan-summary bot, commit {short}" if short else "From the plan-summary bot"
    envs = [S.PlanEnvView(
        env=e.env, label=e.label, readable=e.readable, job_url=e.job_url,
        counts=[S.PlanCount(action=k, count=e.counts.get(k, 0)) for k in dplan.COUNTS] if e.readable else [],
        churn_warning=e.churn_warning, outside_churn=e.outside_churn,
        rows=[S.PlanRowView(action=r.action, count=r.count, resource=r.resource)
              for r in sorted(e.rows, key=lambda r: _ACTION_ORDER.get(r.action, 9))],
        addresses={k: list(v) for k, v in sorted(e.addresses.items(), key=lambda kv: _ACTION_ORDER.get(kv[0], 9))})
        for e in dplan.ordered(summary.envs, ctx.env_order(mr))]
    return S.PlanSummaryView(row_label=label, tone=tone, covers_head=covers, commit=short, source_label=src,
                             note_url=f"{mr.web_url}#note_{mr.bot.plan_summary.note_id}", envs=envs)


def plan_source_label(ctx: Ctx, mr: MRState, f) -> str:  # noqa: ANN001 - MRFacts
    """Names where the plan facts came from (EXISTING-BOTS §8: artifact, then plan-summary note, then the diff)."""
    if f.plan.source == "plan artifact":
        return "From the mergeduty-plan job on the latest commit"
    if f.plan.source == "plan-summary bot":
        return f"From the plan-summary bot, commit {f.plan.commit[:7]}"
    if f.plan.source == "estimated":
        return f"Estimated from the diff: {f.plan.reason}" if f.plan.reason else "Estimated from the diff"
    return "No plan found for the latest commit"


def _row(ctx: Ctx, mr: MRState, flags: list, bf, decided: str | None, wait: int,  # noqa: ANN001
         areas: list[str], envs: list[str]) -> dict:
    """Queue redesign: group, status, the rest behind "+N", and the next step (decided in domain/queue.py)."""
    fl = [queue.Flag(x.kind, x.label, x.tone) for x in flags]
    approved = (bool(bf.approvals_required) and bf.approvals_given >= bf.approvals_required)
    group = queue.group_of(fl, approved)
    target = ctx.s.rotation.turnaround_target_minutes
    past = bool(target and wait >= target and ctx.first_review(mr) is None)
    step, urgent = queue.next_step(fl, group, past)
    real = [x for x in queue.ordered(fl) if x.kind not in ("ready", "approved")]
    if group == "merge":
        status = S.Flag(kind="approved", label="Approvals met", tone="green")
        more = [x.label for x in real if x.kind not in queue.LONG]
    elif group == "review":
        status = S.Flag(kind="new" if wait < 5 else "to_review", label="New" if wait < 5 else "To review", tone="blue")
        more = [x.label for x in real]
    else:
        status = S.Flag(kind=real[0].kind, label=real[0].label, tone=real[0].tone)  # type: ignore[arg-type]
        more = [x.label for x in real[1:]]
    return {"group": group, "status": status, "more": more, "next_step": step, "next_urgent": urgent,
            "past_target": past, "approvals_given": bf.approvals_given,
            "approvals_required": bf.approvals_required or 1,
            "area": areas[0] if areas else mr.repo, "env": "prod" if "prod" in envs else (envs[0] if envs else "")}


def _oldest_sub(rows: list[S.QueueItem]) -> str:
    if not rows:
        return "none waiting"
    label = max(rows, key=lambda i: i.age_minutes).age_label
    return "all just arrived" if label == "New" else f"oldest waiting {label}"


def queue_tiles(ctx: Ctx, items: list[S.QueueItem]) -> list[S.QueueTile]:
    att = [i for i in items if i.group == "attention"]
    rev = [i for i in items if i.group == "review"]
    mrg = [i for i in items if i.group == "merge"]
    prod = sum(1 for i in att if i.env == "prod")
    esc = sum(1 for i in att if i.escalated)
    att_sub = " · ".join(x for x in (f"{prod} in prod" if prod else "", f"{esc} escalated" if esc else "") if x)
    oldest = max((i for i in items if i.first_review_pending), key=lambda i: i.age_minutes, default=None)
    tgt = target_minutes(ctx)
    oldest_sub = "No outstanding first reviews"
    if oldest:
        label = "waiting over a working day" if oldest.age_minutes >= tgt else "since ready"
        if ctx.s.rotation.turnaround_target_minutes:
            label = f"{'past' if oldest.past_target else 'within'} the {render.duration(tgt)} target"
        oldest_sub = f"{oldest.ref} · {label}"
    return [
        S.QueueTile(key="attention", label="Needs attention", value=str(len(att)), sub=att_sub or "nothing risky",
                    tone="red" if att else "green"),
        S.QueueTile(key="review", label="To review", value=str(len(rev)),
                    sub=_oldest_sub(rev), 
                    tone="blue"),
        S.QueueTile(key="merge", label="Ready to merge", value=str(len(mrg)),
                    sub=(", ".join(i.ref for i in mrg[:3]) + ", approved") if mrg else "none yet", tone="green"),
        S.QueueTile(key="oldest", label="Oldest waiting", value=oldest.age_label if oldest else "none",
                    sub=oldest_sub,
                    tone="red" if oldest and oldest.past_target else "blue"),
    ]


def bots_block(ctx: Ctx, mr: MRState) -> S.BotsBlock:
    bf = ctx.bot_facts(mr)
    names = [ctx.s.name(p) for p in ctx.reviewers(mr)]
    if ctx.taken_over(mr):
        shown = [f"{n} (owner)" if i == 0 and len(names) > 1 else n for i, n in enumerate(names)]
        who = f"Reviewers set by MergeDuty: {', '.join(shown)}" if names else "MergeDuty sets reviewers at the next run"
    else:
        who = f"Reviewers picked by the older bot: {', '.join(names)}" if names else "The older bot hasn't picked yet"
    note = f"{mr.web_url}#note_"
    b = mr.bot
    return S.BotsBlock(
        repo_mode=ctx.repo(mr.repo).mode, reviewers_label=who, size=bf.size, size_text=bf.size_text,
        approvals=f"{bf.approvals_given} / {bf.approvals_required or 1}",
        approved_by=[ctx.s.name(p) for p in bf.approved_by],
        approvals_met=bool(bf.approvals_required) and bf.approvals_given >= bf.approvals_required,
        reset_by_push=[ctx.s.name(p) for p in bf.reset_by_push],
        committed=[ctx.s.name(p) for p in bf.committed_reviewers],
        effort=bf.effort, cm_score=bf.cm_score, cm_score_from=bf.cm_score_from, cm_tickets=list(bf.cm_tickets),
        cm_risk=bf.cm_risk, cm_readable=bf.cm_readable,
        cm_checklist=[S.CheckItemView(text=c.text, ticked=c.ticked) for c in bf.cm_checklist]
        if bf.cm_checklist is not None else None, cm_stale=bf.cm_stale,
        cm_link=f"{note}{b.cm_note_id}" if b and b.cm_note_id else None, review_covers=bf.review_covers,
        review_verdict=bf.review_verdict, review_link=f"{note}{b.review_note_id}" if b and b.review_note_id else None,
        pipeline=bf.pipeline, reasons=list(bf.reasons))


def queue_view(ctx: Ctx) -> S.QueueView:
    items = [queue_item(ctx, m) for m in ctx.open_mrs()]
    # Queue redesign: by group (attention, review, merge), oldest first inside each group.
    items.sort(key=lambda i: queue.sort_key(i.group, i.age_minutes))
    return S.QueueView(version=ctx.s.version, items=items[:queue.QUEUE_CAP], total=len(items),
                       target_minutes=target_minutes(ctx), tiles=queue_tiles(ctx, items))


# ------------------------------------------------------------------ today

def duty_pair(ctx: Ctx, d: date) -> S.DutyPair | None:
    rec = ctx.day(d)
    if rec is None:
        return None
    open_ = [m for m in ctx.open_mrs() if m.assignee == rec.master]
    return S.DutyPair(date=d, master=pref(ctx, rec.master), secondary=pref(ctx, rec.secondary), source=rec.source,
                      pinned=rec.pinned, reason=rec.reason, master_open=len(open_),
                      master_reviewed=sum(1 for m in open_ if rec.master and ctx.reviewed_by(m, rec.master)))


def records(ctx: Ctx, mrs: list[MRState]) -> list[metrics.MRRecord]:
    out = []
    for m in mrs:
        f = ctx.facts(m)
        fr = ctx.first_review(m)
        decisions = [d for d in m.decisions if d.kind != "approve" or d.source == "git"]
        first = decisions[0] if decisions else None
        final = next((d for d in decisions[1:] if d.kind == "approve"), None)
        assigned = m.assignments[0].at if m.assignments else None
        out.append(metrics.MRRecord(
            id=m.id, ref=ref(m), repo=m.repo, title=m.title, author=m.author, author_team=team_of(ctx, m.author),
            state=m.state, ready_at=m.ready_at, assigned_at=assigned, first_review_at=fr.at if fr else None,
            first_reviewer=fr.actor if fr else None, first_decision=first.kind if first else None,
            first_decision_at=first.at if first else None, first_decision_by=first.person if first else None,
            final_at=final.at if final else None, merged_at=m.merged_at, missing=tuple(f.check.missing),
            risk_levels=tuple(r.level for r in f.risks), undeclared=len(f.plan.undeclared),
            escalated=m.escalation is not None, findings=dict(f.bot.counts),
            high_open_at_merge=sum(1 for x in f.bot.findings if x.severity == "high" and not x.resolved)
            if m.merged_at else 0))
    return out


def today_view(ctx: Ctx, viewer: str | None = None, manager: bool = False) -> S.TodayView:
    now = ctx.now
    open_ = ctx.open_mrs()
    q = [queue_item(ctx, m) for m in open_]
    oldest = max((i for i in q if i.first_review_pending), key=lambda i: i.age_minutes, default=None)
    flagged = sum(1 for i in q if i.flagged)
    escalated = sum(1 for i in q if i.escalated)
    past_target = None
    if ctx.s.rotation.turnaround_target_minutes:
        past_target = sum(1 for i in q if i.age_minutes >= ctx.s.rotation.turnaround_target_minutes and
                          ctx.first_review(ctx.s.mrs[i.id]) is None)
    kpis = [
        S.Kpi(key="open", label="Open MRs", value=str(len(q)), numeric=len(q),
              note=f"{flagged} flagged · {escalated} escalated"),
        S.Kpi(key="oldest", label="Oldest waiting", value=oldest.age_label if oldest else "none",
              numeric=oldest.age_minutes if oldest else 0,
              note=f"{oldest.ref}{', escalated' if oldest.escalated else ''}" if oldest else "queue is empty",
              tone="bad" if oldest and oldest.escalated
              else ("warn" if oldest and oldest.age_pct >= 100 else "neutral")),
    ]
    # Audit 7 Dec: no trend number on Today. Engineers see what is theirs; past target only once a target exists.
    if viewer and viewer in ctx.s.pool:
        mine = sum(1 for i in q if i.assignee and i.assignee.id == viewer)
        kpis.append(S.Kpi(key="mine", label="Assigned to you", value=str(mine), numeric=mine,
                          note="open MRs with you as reviewer"))
    if past_target is not None:
        kpis.append(S.Kpi(key="past_target", label="Waiting past target", value=str(past_target), numeric=past_target,
                          note=f"target {render.duration(ctx.s.rotation.turnaround_target_minutes or 0)}",
                          tone="bad" if past_target else "good"))
    esc = []
    for m in open_:
        if ctx.open_escalation(m) and m.escalation:
            esc.append(S.EscalationItem(mr_id=m.id, ref=ref(m), title=m.title, owner=pref(ctx, m.escalation.owner),
                                        opened_by=pref(ctx, m.escalation.opened_by),
                                        age_label=render.duration(ctx.bm(m.escalation.opened_at, now)),
                                        note=m.escalation.note))
    acts = sorted((a for a in ctx.s.activity if a.kind != "skipped"), key=lambda a: a.at, reverse=True)[:30]
    tomorrow_d = ctx.next_workday(ctx.today)
    nxt_run = ctx.notify_time(ctx.today) if now < ctx.notify_time(ctx.today) and ctx.is_workday(ctx.today) \
        else ctx.notify_time(tomorrow_d)
    run_label = f"next run {nxt_run.strftime('%H:%M')} " + (
        "today" if nxt_run.date() == ctx.today else ("tomorrow" if (nxt_run.date() - ctx.today).days == 1
                                                     else fmt_day(nxt_run.date())))
    out = [p for p in ctx.ooo_on(ctx.today) if p in ctx.s.pool]
    from .workday import interventions
    owned, supporting, urgent, author_tasks = queue.responsibilities(q, viewer)
    active = queue.ranked([x for x in owned + urgent if x.status.kind != "info_requested" and x.group != "merge"])
    answer = f"Start with {active[0].ref} · {active[0].reason}" if active else "No reviews need you right now."
    if author_tasks:
        answer = f"Update {author_tasks[0].ref} · {author_tasks[0].reason}"
    issues, maintenance = interventions(ctx, q) if manager else ([], "")
    if manager:
        answer = issues[0].title if issues else "No intervention needed."
    days = []
    day = ctx.today if ctx.is_workday(ctx.today) else tomorrow_d
    for _ in range(5):
        if pair := duty_pair(ctx, day):
            days.append(pair)
        day = ctx.next_workday(day)
    # Preserve the complete personal view even if the team has more than QUEUE_CAP open requests.
    waiting = [i for i in q if i.author.id == viewer and i.updated_after_request and i not in author_tasks]
    personal_ids = {i.id for i in owned + supporting + author_tasks + waiting}
    ranked = [i for pos, i in enumerate(queue.ranked(q)) if pos < queue.QUEUE_CAP or i.id in personal_ids]
    available = {pid for pid in ctx.active_pool() if ctx.available(pid, ctx.today)}
    reviewing = {i.id for i in owned + supporting}
    priority = {i.id for i in owned + urgent}
    for item in ranked:
        item.featured = (item.id in priority and item.plan_exact and bool(item.risk_summary)
                         and item.status.kind == "undeclared_destroy")
        needs_pass = queue.primary_action(item.status.kind, item.group)[0] == "pass"
        owner = item.assignee.id if item.assignee else None
        if item.escalated:
            mine = bool(viewer and viewer == item.owner_followup)
            item.next_step, item.next_urgent = ("Follow up", True) if mine else ("View request", False)
        elif item.id not in reviewing or item.group == "merge" or (
                needs_pass and (not queue.can_pass(item.repo_mode == "taken_over", owner, viewer, manager)
                                or not available.difference({owner, item.author.id}))):
            item.next_step, item.next_urgent = "View request", False
        elif item.group == "review":
            item.next_step, item.review_in_gitlab = "Review in GitLab", True
    return S.TodayView(
        owned=[i.id for i in owned], supporting=[i.id for i in supporting], urgent_support=[i.id for i in urgent],
        author_tasks=[i.id for i in author_tasks], author_waiting=[i.id for i in waiting], ranked=ranked,
        issues=issues, maintenance=maintenance, week=days, in_pool=viewer in ctx.active_pool(),
        answer=answer, version=ctx.s.version, now=now,
        date_label=f"{now.strftime('%A')} {now.day} {now.strftime('%B')}",
        time_label=f"{now.strftime('%H:%M')} {ctx.s.rotation.time_zone.split('/')[-1]}", next_run_label=run_label,
        rotation_name=ctx.s.rotation.name, time_zone=ctx.s.rotation.time_zone,
        today=duty_pair(ctx, ctx.today) if ctx.is_workday(ctx.today) else None,
        tomorrow=duty_pair(ctx, tomorrow_d), out_today=[pref_req(ctx, p) for p in out], kpis=kpis, escalations=esc,
        activity=[S.ActivityItem(id=a.id, at=a.at, time_label=time_label(ctx, a.at), kind=a.kind, text=a.text,
                                 mr_id=a.mr_id) for a in acts],
        counts={"all": len(q), "flagged": flagged, "mine": len(owned)},
        overflow_max_open=ctx.s.rotation.overflow_max_open,
        turnaround_target_minutes=ctx.s.rotation.turnaround_target_minutes)


# ------------------------------------------------------------------ MR detail

def previous_changes(ctx: Ctx, mr: MRState) -> list[S.PreviousChange]:
    """PX-3. Use only visible MR history in the same project. Never infer authorship from an owner rule."""
    paths = set(mr.changed_paths)
    if not paths or mr.state != "opened":
        return []
    latest: dict[str, MRState] = {}
    for prior in ctx.s.mrs.values():
        if (prior.repo != mr.repo or prior.state != "merged" or not prior.merged_at
                or prior.merged_at > ctx.now or prior.id == mr.id):
            continue
        for path in paths.intersection(prior.changed_paths):
            old = latest.get(path)
            if not old or not old.merged_at or (prior.merged_at, prior.iid) > (old.merged_at, old.iid):
                latest[path] = prior
    seen = {mr.author}
    changes = []
    for path in mr.changed_paths:
        prev = latest.get(path)
        if not prev or not prev.merged_at or prev.author in seen or not ctx.s.person(prev.author):
            continue
        seen.add(prev.author)
        changes.append(S.PreviousChange(path=path, author=pref_req(ctx, prev.author), ref=ref(prev),
                                        merged=prev.merged_at.astimezone(ctx.tz).date(), url=prev.web_url))
    return changes


def mr_detail(ctx: Ctx, mr: MRState, viewer: str | None, manager: bool = False) -> S.MRDetail:
    f = ctx.facts(mr)
    qi = queue_item(ctx, mr)
    si = ctx.summary_input(mr)
    risks = {r.address: r for r in f.risks}
    changes = [S.ChangeRow(address=c.address, type=c.type, action=c.action,
                           declared=c.declared if c.action in ("delete", "replace") else None,
                           risk=risks[c.address].level if c.address in risks else None,
                           why=risks[c.address].rule if c.address in risks else None) for c in f.plan.changes]
    changes.sort(key=lambda c: (c.risk is None, -RISK_ORDER.index(c.risk) if c.risk else 0))
    h = ctx.hint(mr)
    master = ctx.pair_today()[0]
    sticky = render.sticky_comment(si, [(i.label, i.ok) for i in f.check.items],
                                   [(c.address, c.action) for c in f.plan.changes], h.text if h else None,
                                   master, ctx.now.strftime("%H:%M"))
    rules = ctx.owner_rules(mr.repo)
    owner_rows: list[S.OwnerRow] = []
    seen: set[str] = set()
    for p in mr.changed_paths:
        m = owners_for(p, rules)
        if m.rule and m.rule.pattern not in seen and not (m.rule.pattern == "**" and len(mr.changed_paths) > 1):
            seen.add(m.rule.pattern)
            owner_rows.append(S.OwnerRow(path=p, pattern=m.rule.pattern, owners=[pref_req(ctx, o) for o in m.owners],
                                         source=m.rule.source))
    # Timeline: opened, bot review, assignments, decisions, comments, merged.
    tl: list[S.TimelineItem] = []
    latest_outcome = None

    def add(t: datetime, kind: str, text: str) -> None:
        tl.append(S.TimelineItem(at=t, label=time_label(ctx, t), kind=kind, text=text))

    add(mr.ready_at, "opened", f"{ctx.s.name(mr.author)} opened the MR (not a draft).")
    bot_notes = ctx.sample.review_bot_notes.get(f"{mr.repo}!{mr.iid}", [])
    if bot_notes:
        add(datetime.fromisoformat(bot_notes[0]["created_at"]), "bot",
            f"Claude review bot commented: {len(f.bot.findings)} findings.")
    if not ctx.in_working_hours(mr.ready_at) and mr.assignments:
        add(mr.ready_at + timedelta(minutes=1), "queued", "Arrived outside working hours: queued for the next run.")
    for a in mr.assignments:
        add(a.at, "assigned", f"Assigned to {ctx.s.name(a.person)} ({REASONS.get(a.reason, a.reason)}).")
    for e in mr.events:
        if e.kind == "author_update":
            add(e.at, "comment", e.note)
        if e.kind in ("dependency_check", "resolution"):
            label = "Dependency check" if e.kind == "dependency_check" else "Escalation resolved"
            add(e.at, "decision", f"{label} · {ctx.s.name(e.actor)} · {e.note}")
            if latest_outcome is None or latest_outcome.at <= e.at:
                latest_outcome = tl[-1]
        if e.kind in ("comment", "changes_requested") and not any(d.at == e.at for d in mr.decisions):
            add(e.at, "comment", f"{ctx.s.name(e.actor)} commented.")
    for d in mr.decisions:
        add(d.at, "decision", {"approve": "approved", "request_info": "requested information",
                               "escalate": "escalated"}[d.kind].join([f"{ctx.s.name(d.person)} ", ""])
            + (f": {d.note}" if d.note else "") + (f" ({d.source})" if d.source != "git" else ""))
    for event in mr.events:
        if event.kind == "followup":
            add(event.at, "decision", event.note)
    for c in mr.comments:
        add(c.at, "comment", "MergeDuty posted a comment to the author.")
    for msg in ctx.s.messages:
        if mr.id in msg.mr_ids and msg.kind == "coaching":
            add(msg.at, "coaching", f"{ctx.s.name(mr.author)} got a DM listing what's missing.")
    if mr.merged_at:
        add(mr.merged_at, "merged", "Merged in GitLab.")
    tl.sort(key=lambda x: x.at)
    t = f.ticket
    return S.MRDetail(
        previous_changes=previous_changes(ctx, mr), updated_after_request=qi.updated_after_request,
        followup=qi.followup,
        id=mr.id, ref=ref(mr), repo=mr.repo, repo_path=repo_path(ctx, mr.repo), title=mr.title,
        author=pref_req(ctx, mr.author), author_team=team_of(ctx, mr.author), state=mr.state, web_url=mr.web_url,
        ready_at=mr.ready_at, age_label=qi.age_label, assignee=qi.assignee, assignment_reason=qi.assignment_reason,
        flags=qi.flags, labels=mr.labels, top_line=render.top_line(si), summary_lines=render.summary_lines(si),
        sticky_comment=sticky, plan_source=f.plan.source, plan_exact=f.plan.found,
        plan_note=("from the mergeduty-plan job on the MR's latest commit" if f.plan.source == "plan artifact" else
                   f"from the plan-summary bot's note for commit {f.plan.commit[:7]}") if f.plan.found
        else f"estimated: {f.plan.reason or 'no mergeduty-plan job on this MR'}, read from the diff and the review bot",
        plan_source_label=plan_source_label(ctx, mr, f), plan_summary=plan_summary_view(ctx, mr),
        counts=dict(f.plan.counts), changes=changes,
        checklist=[S.CheckRow(field=i.field, label=i.label, ok=i.ok, where=i.where, detail=i.detail)
                   for i in f.check.items],
        findings=[S.FindingRow(severity=x.severity, title=x.title, path=x.path, line=x.line, resolved=x.resolved,
                               url=f"{mr.web_url}#note_{x.note_id}") for x in f.bot.findings],
        bot_counts=dict(f.bot.counts), bot_open=f.bot.open_count, bot_resolved=f.bot.resolved_count,
        bot_parsed=f.bot.parsed,
        hint=S.HintView(past_id=h.past_id, ref=h.ref, text=h.text, score=h.score,
                        my_vote=mr.hint_feedback.get(viewer) if viewer else None) if h else None,
        owners=owner_rows, timeline=tl, latest_outcome=latest_outcome,
        can_take=bool(viewer and mr.state == "opened" and ctx.taken_over(mr) and queue.eligible_reviewer(
            viewer, mr.author, mr.assignee, ctx.available(viewer, ctx.today))),
        assignments=[S.AssignmentView(person=pref_req(ctx, a.person), reason=a.reason,
                                      reason_label=REASONS.get(a.reason, a.reason), at=a.at, removed_at=a.removed_at)
                     for a in mr.assignments],
        decisions=[S.DecisionView(kind=d.kind, person=pref_req(ctx, d.person), at=d.at, note=d.note, source=d.source,
                                  checked_dependents=d.checked_dependents) for d in mr.decisions],
        escalation=S.EscalationView(owner=pref(ctx, mr.escalation.owner),
                                    opened_by=pref_req(ctx, mr.escalation.opened_by),
                                    opened_at=mr.escalation.opened_at,
                                    tagged=[pref_req(ctx, p) for p in mr.escalation.tagged], state=mr.escalation.state,
                                    note=mr.escalation.note) if mr.escalation else None,
        comments=[S.CommentView(at=c.at, author=c.author, body=c.body) for c in mr.comments],
        ticket=S.TicketView(key=t["key"], title=t["title"], status=t["status"], url=t["url"]) if t else None,
        critical=f.critical, suggest_request_info=bool(f.plan.found and f.plan.undeclared and not ctx.question(mr)),
        description=mr.description,
        bots=bots_block(ctx, mr), **_drawer(ctx, mr, qi, si, viewer, manager))


def _drawer(ctx: Ctx, mr: MRState, qi: S.QueueItem, si: render.SummaryInput,
            viewer: str | None, manager: bool) -> dict:
    """MR drawer readability pass: answer line, primary action, chips (decided in domain/queue.py)."""
    top = qi.status.kind if qi.group == "attention" else None
    age = (render.duration(ctx.bm(mr.escalation.opened_at, ctx.now)) if top == "escalated" and mr.escalation
           else qi.age_label)
    answer, tone = queue.drawer_answer(top, qi.group, age, qi.status.tone)
    action, label = queue.primary_action(top, qi.group)
    if top == "escalated" and viewer != qi.owner_followup:
        follow = qi.followup.name if qi.followup else "The team"
        answer, label = f"{follow} is following up · escalated {age} ago", "View in GitLab"
    if top == "info_requested":
        answer = f"Waiting on {ctx.s.name(mr.author)} · asked {qi.elapsed} ago"
    elif qi.resource and not qi.plan_exact and not qi.escalated:
        answer, tone = "Possible deletion · verify the current plan before deciding", "red"
        action, label = "gitlab", "Verify plan in GitLab"
    candidates = []
    if mr.state == "opened" and queue.can_pass(qi.repo_mode == "taken_over", mr.assignee, viewer, manager):
        candidates = [pref_req(ctx, p) for p in ctx.active_pool()
                      if queue.eligible_reviewer(p, mr.author, mr.assignee, ctx.available(p, ctx.today))]
    if (viewer is None or viewer == mr.author or mr.state != "opened"
            or (action == "pass" and not candidates)):
        answer = qi.reason if mr.state == "opened" else mr.state.capitalize()
        action, label = "gitlab", "View in GitLab"
    line1 = render.summary_lines(si)[0].rstrip(".")
    return {"answer": answer, "answer_tone": tone, "primary_action": action, "primary_label": label,
            "pass_candidates": candidates,
            "group": qi.group, "reviewers": qi.reviewers, "areas": list(si.areas), "envs": list(si.envs),
            "what": None if line1.strip().lower() == mr.title.strip().rstrip(".").lower() else line1 + ".",
            "approvals_given": qi.approvals_given, "approvals_required": qi.approvals_required,
            "escalate_to": S.EscalatePreview(
                version=ctx.s.version, channel=ctx.s.rotation.team_channel,
                owners=[pref_req(ctx, p) for p in dict.fromkeys(ctx.facts(mr).owners) if p != mr.author],
                owner=pref(ctx, queue.escalation_owner(ctx.pair_today(), viewer)))}


# ------------------------------------------------------------------ rotation

def rotation_view(ctx: Ctx, start: date | None, end: date | None) -> S.RotationView:
    explicit_range = start is not None and end is not None
    start = start or ctx.today - timedelta(days=90)
    end = end or ctx.today + timedelta(days=30)
    days: list[S.RotationDay] = []
    d = start
    while d <= end:
        work = ctx.is_workday(d)
        rec = ctx.day(d) if work else None
        out = [p for p in ctx.ooo_on(d) if p in ctx.s.pool]
        skipped = [S.SkipNote(person=pref_req(ctx, p), why="out" if p in out else "not around tomorrow")
                   for p in (rec.skipped if rec else []) if p in ctx.s.pool]
        clash = [pref_req(ctx, p) for p in ((rec.master, rec.secondary) if rec else ()) if p and p in out]
        pinned_by = ctx.s.name(rec.updated_by) if rec and rec.updated_by else None
        confirmed, unverified, pending, declined = [], [], [], []
        checks = []
        if rec:
            for role, pid in (("primary", rec.master), ("backup", rec.secondary)):
                if pid and pid in ctx.s.calendar_unreadable:
                    key = f"{d}/{role}/{pid}"
                    target = confirmed if key in ctx.s.confirmations else unverified
                    target.append(pid)
                    if key not in ctx.s.confirmations and d >= ctx.today:
                        checks.append(S.AvailabilityCheck(key=key, day=d, person=pref_req(ctx, pid),
                                                          role="primary" if role == "primary" else "backup"))
                    if key in ctx.s.availability_requests:
                        pending.append(pid)
                    if key in ctx.s.declined_shifts:
                        declined.append(pid)
        days.append(S.RotationDay(
            confirmed=confirmed, unverified=unverified, pending=pending, declined=declined, checks=checks,
            editable=work and ctx.today <= d <= ctx.today + timedelta(days=120),
            date=d, is_today=d == ctx.today, is_past=d < ctx.today, is_workday=work,
            holiday=ctx.sample.holidays.get(d), master=pref(ctx, rec.master) if rec else None,
            secondary=pref(ctx, rec.secondary) if rec else None, source=rec.source if rec else None,
            pinned=bool(rec and rec.pinned and rec.source != "auto") or bool(rec and d.isoformat() in ctx.s.pins),
            reason=rec.reason if rec else "", out=[pref_req(ctx, p) for p in out],
            understaffed=bool(work and (not rec or rec.master is None or rec.secondary is None)),
            skipped=skipped, clash=clash, pinned_by=pinned_by))
        d += timedelta(days=1)
    recorded = [x for x in days if x.is_workday and not (x.is_past and x.source is None)]
    horizon = [x for x in recorded if explicit_range or ctx.today <= x.date]
    m = Counter(x.master.id for x in horizon if x.master)
    s = Counter(x.secondary.id for x in horizon if x.secondary)
    outs = Counter(p.id for x in horizon for p in x.out)
    pool = ctx.active_pool()
    load = Counter(mr.assignee for mr in ctx.open_mrs() if mr.assignee)
    limit = ctx.s.rotation.overflow_max_open
    for row in days:
        if not row.editable:
            continue
        unavailable = {p.id for p in row.out} | {p.id for p in (row.master, row.secondary) if p}
        unknown = set(ctx.s.calendar_unreadable)
        for key, counts in (("master", m), ("secondary", s)):
            cap = limit if key == "master" else ctx.s.rotation.secondary_max_open
            candidate = rotation.recommend(pool, unavailable, unknown, load, counts, cap)
            if candidate:
                row.recommendations[key] = candidate
    fair = [S.FairRow(person=pref_req(ctx, p), master=m.get(p, 0), secondary=s.get(p, 0),
                      out_days=outs.get(p, 0), open_mrs=load[p])
            for p in pool]
    lo = len(horizon) // max(1, len(pool))
    return S.RotationView(limit=limit, until=ctx.today + timedelta(days=120), version=ctx.s.version,
                          start=start, end=end, today=ctx.today, days=days, fairness=fair,
                          fair_share=f"{lo} to {lo + 1}" if len(horizon) % max(1, len(pool)) else str(lo),
                          pool=[pref_req(ctx, p) for p in pool], time_zone=ctx.s.rotation.time_zone,
                          notify_at=ctx.s.rotation.notify_at, rotation_name=ctx.s.rotation.name,
                          calendar_unreadable=[p for p in ctx.s.calendar_unreadable if p in pool],
                          size_view=rotation.default_view(len(pool), ctx.s.rotation.timeline_max_people),
                          timeline_max_people=ctx.s.rotation.timeline_max_people,
                          range_fair=list(rotation.fair_band(len(recorded), len(pool))))


# ------------------------------------------------------------------ insights (Research chart brief)

def _weeks(ctx: Ctx, period: str) -> list[date]:
    last = week_start(ctx.today) - timedelta(days=7)
    n = {"12w": 12, "4w": 4, "1w": 1}.get(period, 12)
    return [last - timedelta(days=7 * i) for i in range(n - 1, -1, -1)]


def _h(minutes: float | None) -> float | None:
    return round(minutes / 60, 1) if minutes is not None else None


def _wlabel(d: date) -> str:
    return f"{d.day} {d.strftime('%b')}"


def load_view(ctx: Ctx, recs: list[metrics.MRRecord], start: date, end: date,
              bm: metrics.BusinessMinutes) -> S.LoadView:
    # Capacity is work done during staffed days, irrespective of when the MR arrived.
    pool = ctx.s.pool
    reviewed = [r for r in recs if r.first_review_at and start <= r.first_review_at.astimezone(ctx.tz).date() <= end]
    decisions = Counter(r.first_decision_by for r in recs if r.first_decision_at
                        and start <= r.first_decision_at.astimezone(ctx.tz).date() <= end)
    opened = Counter(ctx.s.mrs[r.id].assignee for r in recs if r.state == "opened")
    stats = metrics.load(reviewed, pool)
    avg, lo_f, hi_f = metrics.fair_band(stats)
    # Load redesign (8 Dec): the band edges are whole reviews; "outside" means outside today's band.
    lo, hi = float(round(lo_f)), float(round(hi_f))
    days = [ctx.day(d) for d in (start + timedelta(days=i) for i in range((end - start).days + 1)) if ctx.is_workday(d)]
    dm = Counter(r.master for r in days if r and r.master)
    od = Counter(p for i in range((end - start).days + 1) for p in ctx.ooo_on(start + timedelta(days=i))
                 if ctx.is_workday(start + timedelta(days=i)))
    weeks = [week_start(start) + timedelta(days=7 * i) for i in range(((end - week_start(start)).days // 7) + 1)]
    db = Counter(r.secondary for r in days if r and r.secondary)
    outside = metrics.weeks_outside(reviewed, pool, weeks, ctx.tz)
    high = metrics.weeks_outside(reviewed, pool, weeks, ctx.tz, above_only=True)
    rows = []
    for x in stats:
        person_reviews = [r for r in reviewed if r.first_reviewer == x.person]
        shifts = [ctx.day(r.first_review_at.astimezone(ctx.tz).date()) for r in person_reviews if r.first_review_at]
        rows.append(S.LoadRow(
            person=pref_req(ctx, x.person), first_reviews=x.first_reviews, decisions=decisions[x.person],
            days_master=dm[x.person], days_backup=db[x.person], out_days=od[x.person], open_now=opened[x.person],
            on_duty_reviews=sum(1 for d in shifts if d and d.master == x.person),
            backup_reviews=sum(1 for d in shifts if d and d.secondary == x.person),
            reviews=[_review_evidence(ctx, r, bm) for r in person_reviews],
            assignments=[_review_evidence(ctx, r, bm) for r in recs
                         if r.state == "opened" and ctx.s.mrs[r.id].assignee == x.person],
            weeks_above=high[x.person], weeks_outside=outside[x.person], needs_attention=high[x.person] >= 2))
    above = sum(r.first_reviews > hi for r in rows)
    below = sum(r.first_reviews < lo for r in rows)
    if not any(r.first_reviews for r in rows):
        answer = "No first reviews recorded for this rotation."
    else:
        answer = f"{above} above and {below} below the reference range of {lo:g}–{hi:g} first reviews."
    return S.LoadView(rows=rows, average=avg, band_low=lo, band_high=hi, answer=answer)


def _finish_day(ctx: Ctx, r: metrics.MRRecord) -> date | None:
    if r.state not in ("merged", "closed"):
        return None
    finished = r.merged_at or next((e.at for e in reversed(ctx.s.mrs[r.id].events) if e.kind == "closed"), None)
    return finished.astimezone(ctx.tz).date() if finished else None


def _review_evidence(ctx: Ctx, r: metrics.MRRecord, bm: metrics.BusinessMinutes,
                     viewer: str | None = None) -> S.ReviewEvidence:
    from ..domain import insights as I

    mid = r.id
    wait = I.review_wait(r, bm, ctx.now)
    m = ctx.s.mrs[mid]
    assigned = ctx.reviewers(m) if wait and wait[1] else []
    reviewers = [r.first_reviewer] if r.first_reviewer else ([m.assignee] if assigned and m.assignee else assigned)
    supporting = [ctx.s.name(k) for k in assigned if k not in reviewers]
    follow = ctx.followup(m) if m.state == "opened" else None
    return S.ReviewEvidence(id=mid, title=r.title, ref=r.ref, repo=r.repo, team=r.author_team,
                            finished_on=_finish_day(ctx, r), supporting=supporting,
                            wait_minutes=wait[0] if wait else None, merge_minutes=I.ready_to_merged(r, bm),
                            missing=[field_label(f) for f in r.missing], first=r.first_decision,
                            risk=max(r.risk_levels, key=RISK_ORDER.index, default=None), undeclared=r.undeclared > 0,
                            state=r.state, mode=ctx.repo(m.repo).mode, followup=ctx.s.name(follow) if follow else None,
                            authored=viewer == r.author, mine=bool(viewer and viewer != r.author and
                                (viewer == follow or viewer in assigned)),
                            duration=render.hours(wait[0]) if wait else None, waiting=bool(wait and wait[1]),
                            reviewer=", ".join(ctx.s.name(p) for p in reviewers) or None)


def insights_view(ctx: Ctx, period: str, repo: str, clock: str, people: bool,
                  viewer: str | None = None) -> S.InsightsView:
    """IN-1. Compare complete local weeks. Keep the 12-week context separate from the selected cohort."""
    from ..domain import insights as I

    weeks = _weeks(ctx, period)
    start, end = weeks[0], weeks[-1] + timedelta(days=6)
    launch = ctx.s.rotation.launched_on
    tz, now = ctx.tz, ctx.now
    all_mrs = [m for m in ctx.s.mrs.values() if repo in ("all", m.repo)]
    recs = records(ctx, all_mrs)
    working = clock != "wall"
    bm = ctx.bm if working else (lambda a, b: int((b - a).total_seconds() // 60))
    day = ctx.s.rotation.long_wait_minutes if working else 24 * 60
    unit = "working hours" if working else "clock hours"

    def local(r: metrics.MRRecord) -> date:
        return r.ready_at.astimezone(tz).date()

    in_period = [r for r in recs if start <= local(r) <= end]

    def summary(rows: list[metrics.MRRecord], first: date, last: date) -> S.PeriodSummary:
        stats = I.summary(rows, bm, now, day)
        complete = [bm(r.ready_at, r.first_review_at) for r in rows if r.first_review_at]
        return S.PeriodSummary(start=first, end=last, count=len(rows), pending=stats.still_waiting,
                               samples=len(complete), median=_h(stats.review_median), p90=_h(stats.review_p90),
                               completed_median=_h(I.med(complete)), completed_p90=_h(I.pct(complete, .9)),
                               merged=stats.merged_n, merge_median=_h(stats.rtm_median))

    baseline = start - timedelta(weeks=len(weeks))
    earliest = min((m.ready_at.astimezone(tz).date() for m in ctx.s.mrs.values()), default=ctx.today)
    current = summary(in_period, start, end)
    previous = None
    if baseline >= week_start(earliest):
        previous = summary([r for r in recs if baseline <= local(r) < start], baseline, start - timedelta(days=1))
    comparison = []
    width = min(8, ((end - launch).days + 1) // 7, (launch - week_start(earliest)).days // 7)
    if width > 0:
        span = timedelta(weeks=width)
        for first in (launch - span, launch):
            comparison.append(summary([r for r in recs if first <= local(r) < first + span],
                                      first, first + span - timedelta(days=1)))

    w12 = _weeks(ctx, "12w")
    wk12 = I.weekly(recs, w12, bm, now, tz, day)
    tgt = ctx.s.rotation.turnaround_target_minutes if working else None
    by_id = {r.id: r for r in recs}

    flow = metrics.weekly(recs, w12, bm, ctx.secondary_on, tz, tgt, ctx.s.rotation.required_fields)

    def resolution(mid: str, week: metrics.WeekStat) -> S.Resolution:
        r = by_id[mid]
        assert r.first_decision_at and r.first_decision
        follow = ctx.followup(ctx.s.mrs[mid]) if r.state == "opened" else None
        return S.Resolution(id=mid, ref=r.ref, title=r.title, repo=r.repo,
                            actor=ctx.s.name(r.first_decision_by) if r.first_decision_by else None, state=r.state,
                            followup=ctx.s.name(follow) if follow else None,
                            day=r.first_decision_at.astimezone(tz).date(), by_backup=mid in week.backup_ids,
                            decision=r.first_decision)

    open_work: dict[str, list[S.OpenWork]] = {"author": [], "review": [], "escalation": [], "merge": []}
    for mr in ctx.open_mrs():
        if mr.id not in by_id:
            continue
        category, since, event = "review", mr.ready_at, "ready"
        responsible = ctx.s.name(mr.assignee) if mr.assignee else (
            ", ".join(ctx.s.name(person) for person in ctx.reviewers(mr)) or "Unassigned")
        if mr.escalation and ctx.open_escalation(mr):
            category, since, event = "escalation", mr.escalation.opened_at, "escalation"
            responsible = ctx.s.name(mr.escalation.owner) if mr.escalation.owner else "Team channel"
        elif question := ctx.question(mr):
            category, since, event = "author", question.at, "request"
            responsible = ctx.s.name(mr.author)
        elif queue_item(ctx, mr).group == "merge":
            category, responsible = "merge", "GitLab approvals met"
        open_work[category].append(S.OpenWork(id=mr.id, ref=ref(mr), title=mr.title, repo=mr.repo,
                                              mode=ctx.repo(mr.repo).mode,
                                              waiting=by_id[mr.id].first_review_at is None, responsible=responsible,
                                              elapsed=f"{render.duration(bm(since, now))} since {event}"))

    finished: dict[date, list[S.ReviewEvidence]] = {}
    evidence = {r.id: _review_evidence(ctx, r, bm, viewer) for r in recs if w12[0] <= local(r) <= end}
    for r in recs:
        closed = _finish_day(ctx, r)
        if closed and w12[0] <= closed <= end:
            key = week_start(closed)
            finished.setdefault(key, []).append(evidence.get(r.id) or _review_evidence(ctx, r, bm, viewer))

    trend = [S.TrendWeek(finished=finished.get(w.week, []),
                         resolved=[resolution(mid, week) for mid in week.resolved_ids],
                         open_ids=[mid for mid in w.mr_ids if by_id[mid].state == "opened"],
                         week=w.week, label=_wlabel(w.week), median_hours=_h(w.review_median),
                         p90_hours=_h(w.review_p90), count=w.n, still_waiting=w.still_waiting,
                         after_launch=w.week >= launch, mr_ids=list(w.mr_ids),
                         reviews=[evidence[mid] for mid in w.mr_ids])
             for w, week in zip(wk12, flow, strict=True)]
    split = [S.SplitBarView(key=x.key, label=x.label, n=x.n,
                            segments=[S.SplitSegmentView(key=g.key, label=g.label, hours=_h(g.median))
                                      for g in x.segments],
                            total_hours=_h(x.total), ids=list(x.ids))
             for x in I.time_split(in_period, bm)]
    # Arrivals: a typical week (mean per cell over the period's weeks); the slots stay sums for "N% arrive after".
    hours = list(range(8, 18))
    grid = I.heatmap_mean(in_period, tz, weeks)
    sums = metrics.heatmap(in_period, tz)
    cells = [(v, d, hh) for d, row in enumerate(sums) for hh, v in enumerate(row)]
    _pv, peak_d, peak_h = max(cells) if in_period else (0, 0, 0)
    dnames = ["Mon", "Tue", "Wed", "Thu", "Fri"]
    full_days = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"]
    busiest = f"{full_days[peak_d]} {hours[peak_h]:02d}:00" if in_period else ""
    slots = metrics.arrival_slots(in_period, tz)
    notify_share = metrics.share_after(slots, ctx.s.rotation.notify_at)
    period_name = {"12w": "last 12 weeks", "4w": "last 4 weeks", "1w": "last week"}.get(period, "this period")
    return S.InsightsView(
        period=period, repo=repo, clock=clock, unit=unit, zone=str(tz),
        period_label=f"{_wlabel(start)} to {_wlabel(end)} · "
                     f"{f'{len(ctx.s.repos)} repos' if repo == 'all' else repo_path(ctx, repo)}",
        launch=launch, launch_comparison=comparison, current=current, previous=previous,
        trend=trend, open_work=open_work, target_hours=tgt / 60 if tgt else None, split=split,
        heatmap=S.Heatmap(days=dnames, hours=hours, grid=grid, peak=busiest, slots=slots, notify_share=notify_share,
                          busiest=busiest, notify_at=ctx.s.rotation.notify_at, weeks=len(weeks),
                          period_label=period_name),
        load=load_view(ctx, recs, start, end, bm) if people else None,
        repos=[{"id": r.id, "path": r.project_path} for r in ctx.s.repos])


def outcome(ctx: Ctx, mr: MRState) -> str:
    if mr.state == "opened":
        if ctx.open_escalation(mr):
            return "Escalated, waiting on the owners"
        if ctx.question(mr):
            return f"Waiting on {ctx.s.name(mr.author)} (information requested)"
        if not ctx.taken_over(mr):
            return "GitLab reviewers · " + (", ".join(ctx.s.name(p) for p in mr.reviewers) or "none listed")
        return f"Open, with {ctx.s.name(mr.assignee)}"
    return "Merged" if mr.state == "merged" else "Closed"


def _same_file(address: str, finding_path: str, changed: list[str]) -> bool:
    """True only when the finding's file is the one the plan resource comes from. The plan JSON does not carry
    file names, so this needs the resource name to appear in that file's path; otherwise we make no claim."""
    name = address.split(".")[-1].split("_")[0]
    return bool(name) and finding_path in changed and name in finding_path


def team_overview(ctx: Ctx, period: str, repo: str = "all", clock: str = "working") -> S.TeamOverview:
    weeks = _weeks(ctx, {"week": "1w", "month": "4w"}.get(period, period))
    start, end = weeks[0], weeks[-1] + timedelta(days=6)
    if period == "launch":
        start = ctx.s.rotation.launched_on
        weeks = [week_start(start) + timedelta(weeks=i) for i in range((end - week_start(start)).days // 7 + 1)]
    label = f"{_wlabel(start)} to {_wlabel(end)}"
    all_mrs = [m for m in ctx.s.mrs.values() if repo in ("all", m.repo)]
    all_records = records(ctx, all_mrs)
    recs = [r for r in all_records if start <= r.ready_at.astimezone(ctx.tz).date() <= end]
    selected = {r.id for r in recs}
    live: list[S.WatchRow] = []
    watch: list[S.WatchRow] = []
    for m in all_mrs:
        if m.id not in selected and m.state != "opened":
            continue
        f = ctx.facts(m)
        for r in f.risks:
            # RK-6: the matched rule, plus the review bot's own finding only when it is on the file that holds
            # this resource (module.<area>.<type>.<name> lives in lobs/<area>/<env>/ or modules/<module>/).
            bot = next((b for b in f.bot.findings if _same_file(r.address, b.path, m.changed_paths)), None)
            lead = m.author if ctx.question(m) and not ctx.open_escalation(m) else ctx.followup(m) or m.assignee
            responsible = ctx.s.name(lead) if lead else ", ".join(ctx.s.name(k) for k in ctx.reviewers(m))
            row = S.WatchRow(
                repo=m.repo, source=f.plan.source, exact=f.plan.found,
                protected=r.level == "Critical" or r.rule.startswith("Protected"),
                responsible=responsible or "Unassigned",
                mr_id=m.id, ref=ref(m), title=m.title, team=team_of(ctx, m.author), state=m.state,
                address=r.address, action="replace" if r.action == "replace" else "destroy", env=r.env, risk=r.level,
                why=r.rule + (f". Claude review: {bot.title}." if bot else ""),
                bot_finding_path=bot.path if bot else None,
                declared=r.declared, outcome=outcome(ctx, m), open=m.state == "opened")
            if row.open:
                live.append(row)
            if m.id in selected:
                watch.append(row)
    live.sort(key=lambda w: (-RISK_ORDER.index(w.risk), w.ref))
    watch.sort(key=lambda w: (not w.open, -RISK_ORDER.index(w.risk), w.ref))
    undeclared = [r for r in recs if r.undeclared]
    protected = [w for w in watch if w.protected]
    open_d = live
    # Audit 7 Dec: three tiles; "MRs that destroy something" is dropped.
    tiles = [
        S.Kpi(key="undeclared", label="Destroys not declared", value=str(len(undeclared)), numeric=len(undeclared),
              note="MRs with undeclared changes", tone="bad" if undeclared else "neutral"),
        S.Kpi(key="protected", label="Protected infrastructure hit", value=str(len(protected)),
              numeric=len(protected), note=", ".join(sorted({w.address.split('.')[-2] for w in protected}))[:80]
              or "none", tone="bad" if protected else "good"),
        S.Kpi(key="open", label="Open now with a destroy", value=str(len({w.mr_id for w in open_d})),
              numeric=len({w.mr_id for w in open_d}),
              note="; ".join(f"{w.ref} {w.address.split('.')[-2]}{', undeclared' if not w.declared else ''}"
                             for w in open_d[:2]) or "none", tone="bad" if open_d else "good"),
    ]
    bm = ctx.bm if clock != "wall" else (lambda a, b: int((b - a).total_seconds() // 60))
    teams = metrics.teams(recs, bm)
    by_id = {r.id: r for r in recs}
    rows = [S.TeamRow(team=t.team, mrs=t.mrs, with_destroys=t.with_destroys, undeclared=t.undeclared,
                      missing_per_mr=t.missing_per_mr, median_wait_hours=_h(t.median_wait), escalated=t.escalated,
                      approved_first=t.approved_first, info_requested=t.info_requested, mr_ids=list(t.mr_ids),
                      reviews=[_review_evidence(ctx, by_id[mid], bm) for mid in t.mr_ids])
            for t in teams]
    rw = metrics.risk_by_week(recs, weeks, ctx.tz)
    risk_weeks = [S.RiskWeek(week=date.fromisoformat(str(x["week"])), label=_wlabel(date.fromisoformat(str(x["week"]))),
                             critical=int(x["Critical"]), high=int(x["High"]), medium=int(x["Medium"]),
                             low=int(x["Low"]), undeclared=int(x["undeclared"])) for x in rw]
    return S.TeamOverview(period=period, period_label=label, tiles=tiles, watch=watch, live_watch=live, teams=rows,
                          risk_weeks=risk_weeks, load=load_view(ctx, all_records, start, end, bm),
                          findings=metrics.findings_totals(recs), bot_reviewed=sum(1 for r in recs if r.findings))


# ------------------------------------------------------------------ people, repos, owners, audit

def person_full(p: Person) -> S.PersonFull:
    return S.PersonFull(**p.model_dump(include=set(S.PersonFull.model_fields) - {"initials"}),
                        initials=initials(p.display_name))


def people_view(ctx: Ctx) -> S.PeopleView:
    master, secondary = ctx.pair_today()
    horizon = [ctx.day(d) for d in sorted(ctx.future)[:22]]
    rows = []
    for i, pid in enumerate(ctx.s.pool):
        p = ctx.s.person(pid)
        if p is None:
            continue
        if not p.active:
            st, lab = "paused", "Paused"
        elif pid == master:
            st, lab = "master", "On duty today"
        elif pid == secondary:
            st, lab = "secondary", "Backup today"
        elif ctx.out_on(pid, ctx.today):
            st, lab = "out", "Out today"
        else:
            st, lab = "available", "Available"
            soon = [o for o in ctx.s.ooo
                    if o.person == pid and ctx.today < o.start <= ctx.today + timedelta(days=30)]
            nxt_out = min(soon, key=lambda o: o.start, default=None)
            if nxt_out:
                st, lab = "planned_out", (f"Out {fmt_day(nxt_out.start)}" if nxt_out.start == nxt_out.end
                                          else f"Out {fmt_day(nxt_out.start)} to {fmt_day(nxt_out.end)}")
        # Audit 7 Dec: only problems, never a row of ticks. The calendar API can't tell "not shared" from
        # "doesn't exist", so we say we can't read it.
        problems = []
        if pid in ctx.s.calendar_unreadable:
            problems.append("Calendar can't be read")
        if not p.chat_user_id:
            problems.append("Slack user not found")
        if not p.git_username:
            problems.append("No GitLab username")
        nxt = next((r.date for r in horizon if r and r.master == pid), None)
        rows.append(S.PoolRow(person=person_full(p), position=i + 1, problems=problems, status=st, status_label=lab,
                              open_mrs=sum(1 for m in ctx.open_mrs() if m.assignee == pid),
                              days_master_30=sum(1 for r in horizon if r and r.master == pid), next_duty=nxt))
    others = [person_full(p) for p in ctx.s.people if p.id not in ctx.s.pool]
    waiting = [S.PoolRow(person=person_full(p), position=None, problems=[], status="not_in_rotation",
                         status_label=f"Not in the rotation · signed in {fmt_day(p.signed_in_at)}"
                         if p.signed_in_at else "Not in the rotation",
                         open_mrs=0, days_master_30=0, next_duty=None)
               for p in ctx.s.people if p.role == "engineer" and p.id not in ctx.s.pool]
    ooo = sorted((o for o in ctx.s.ooo if o.end >= ctx.today - timedelta(days=30)), key=lambda o: o.start)
    return S.PeopleView(
        master=pref(ctx, ctx.pair_today()[0]), secondary=pref(ctx, ctx.pair_today()[1]),
        available_reviewers=[pref_req(ctx, p) for p in ctx.active_pool() if ctx.available(p, ctx.today)],
        version=ctx.s.version, pool=rows, waiting=waiting, others=others,
        managers=[pref_req(ctx, p.id) for p in ctx.s.people if p.role == "manager"],
        admins=[pref_req(ctx, p.id) for p in ctx.s.people if p.admin], out_of_office=[
        S.OOOView(id=o.id, person=pref_req(ctx, o.person), start=o.start, end=o.end, title=o.title, source=o.source,
                  current=o.start <= ctx.today <= o.end) for o in ooo])


def authors_view(ctx: Ctx) -> S.AuthorsView:
    rows = []
    for p in ctx.s.people:
        if p.role != "author":
            continue
        team, source = ctx.author_team(p.id)
        groups = ctx.s.gitlab_groups.get(p.id, [])
        detail = {"manual": "Set in People", "GitLab group": f"GitLab group {groups[0]}" if groups else "GitLab group",
                  "none": "Not in a mapped GitLab group"}.get(source, source)
        rows.append(S.AuthorRow(person=pref_req(ctx, p.id), team=team, source=source, detail=detail))
    rows.sort(key=lambda r: (r.team == "Unassigned", r.team, r.person.name))
    teams = sorted({tg.team for tg in ctx.s.rotation.team_groups} | set(ctx.s.author_teams.values()))
    return S.AuthorsView(authors=rows, teams=teams,
                         team_groups=[tg.model_dump() for tg in ctx.s.rotation.team_groups])


def managers_view(ctx: Ctx) -> S.ManagersView:
    managers = [pref_req(ctx, p.id) for p in ctx.s.people if p.role == "manager"]
    candidates = [pref_req(ctx, p.id) for p in ctx.s.people if p.role == "engineer"]
    return S.ManagersView(managers=managers, candidates=candidates,
                          admins=[pref_req(ctx, p.id) for p in ctx.s.people if p.admin])


def repos_view(ctx: Ctx) -> S.ReposView:
    rows = []
    for r in ctx.s.repos:
        n = len(parse_codeowners(ctx.sample.codeowners.get(r.id, "")))
        st, lab = ("shadow", "Shadow mode: computing, not posting") if r.shadow_mode else ("ok", "Connected")
        if r.mode == "taken_over" and r.taken_over_at:
            d = r.taken_over_at.astimezone(ctx.tz)
            line = f"Reviewers: picked by MergeDuty since {d.day} {d.strftime('%b')}"
        else:
            line = "Reviewers: picked by the older bot"
        long_enough = r.taken_over_at is not None and (ctx.now - r.taken_over_at).days >= 14
        rows.append(S.RepoRow(settings=r, status=st, status_label=lab, codeowners_rules=n,
                              open_mrs=sum(1 for m in ctx.open_mrs() if m.repo == r.id), mode=r.mode, mode_line=line,
                              two_systems=r.two_systems_at is not None,
                              suggest_switch_off=r.mode == "taken_over" and long_enough and r.two_systems_at is None,
                              pilot=r.pilot, plan_job=r.plan_job))
    taken = sum(1 for r in ctx.s.repos if r.mode == "taken_over")
    return S.ReposView(repos=rows, taken_over=f"Repos taken over: {taken} of {len(ctx.s.repos)}")


def owner_row(ctx: Ctx, r, overridden: bool = False) -> S.OwnerRuleRow:  # noqa: ANN001
    po = next((p for p in ctx.s.portal_owners if p.id == r.id), None)
    return S.OwnerRuleRow(id=r.id, pattern=r.pattern, owners=[pref_req(ctx, o) for o in r.owners], source=r.source,
                          override=r.override, overridden=overridden, line=r.line,
                          updated_by=ctx.s.name(po.updated_by) if po else None,
                          updated_at=po.updated_at if po else None)


def owners_view(ctx: Ctx, repo: str) -> S.OwnersView:
    co = parse_codeowners(ctx.sample.codeowners.get(repo, ""))
    portal_over = {p.pattern for p in ctx.s.portal_owners if p.repo == repo and p.override}
    rows = [owner_row(ctx, r, r.pattern in portal_over) for r in co]
    rows += [owner_row(ctx, r) for r in ctx.owner_rules(repo) if r.source == "portal"]
    return S.OwnersView(repo=repo, repos=[{"id": r.id, "path": r.project_path} for r in ctx.s.repos], rules=rows,
                        codeowners_text=ctx.sample.codeowners.get(repo, ""))


def owner_test(ctx: Ctx, repo: str, path: str) -> S.OwnerTest:
    m = owners_for(path.strip().lstrip("/"), ctx.owner_rules(repo))
    return S.OwnerTest(path=path, owners=[pref_req(ctx, o) for o in m.owners],
                       rule=owner_row(ctx, m.rule) if m.rule else None,
                       also_matched=[owner_row(ctx, r) for r in m.also_matched])


def audit_view(ctx: Ctx, actor: str | None, action: str | None, q: str | None) -> S.AuditView:
    rows = sorted(ctx.s.audit, key=lambda r: r.at, reverse=True)
    actors = sorted({r.actor for r in rows})
    actions = sorted({r.action for r in rows})
    if actor:
        rows = [r for r in rows if r.actor == actor]
    if action:
        rows = [r for r in rows if r.action == action]
    if q:
        rows = [r for r in rows if q.lower() in (r.summary + r.entity_id).lower()]
    return S.AuditView(rows=rows[:300], actors=actors, actions=actions,
                       names={p.id: p.display_name for p in ctx.s.people})


def my_duty(ctx: Ctx, pid: str | None) -> S.MyDuty:
    if not pid or not ctx.s.person(pid):
        return S.MyDuty(person=None, next_days=[], open_assigned=[], reviews_this_month=0, decisions_this_month=0,
                        days_this_month=0, swaps=[], linked={})
    rv = rotation_view(ctx, ctx.today, ctx.today + timedelta(days=45))
    mine = [d for d in rv.days if (d.master and d.master.id == pid) or (d.secondary and d.secondary.id == pid)]
    month = ctx.today.replace(day=1)
    recent = [m for m in ctx.s.mrs.values() if m.ready_at.astimezone(ctx.tz).date() >= month - timedelta(days=30)]
    reviews = sum(1 for m in recent if (fr := ctx.first_review(m)) and fr.actor == pid and fr.at.date() >= month)
    decisions = sum(1 for m in recent for d in m.decisions if d.person == pid and d.at.date() >= month)
    held = sum(1 for k, r in ctx.s.days.items() if r.master == pid and date.fromisoformat(k) >= month)
    p = ctx.s.person(pid)
    assert p
    from .planning import pending
    requests = [item for key, item in pending(ctx).items()
                if key in ctx.s.availability_requests and item.person.id == pid]
    return S.MyDuty(
        availability=requests, person=pref(ctx, pid), in_pool=pid in ctx.s.pool, next_days=mine[:8],
        open_assigned=[queue_item(ctx, m) for m in ctx.open_mrs() if m.assignee == pid],
        reviews_this_month=reviews, decisions_this_month=decisions, days_this_month=held,
        swaps=[S.SwapView(id=s.id, requester=pref_req(ctx, s.requester), requester_date=s.requester_date,
                          other=pref_req(ctx, s.other), other_date=s.other_date, state=s.state,
                          requester_role=s.requester_role, other_role=s.other_role)
               for s in ctx.s.swaps if pid in (s.requester, s.other)],
        linked={"GitLab": f"@{p.git_username}", "Slack": p.chat_user_id or "not linked",
                "Calendar": p.calendar_id or "not linked", "Sign-in": p.email})


# ------------------------------------------------------------------ profile (design round 8 Dec)

def profile_view(ctx: Ctx, pid: str) -> S.ProfileView:
    import statistics

    from ..domain import prefs as dprefs

    p = ctx.s.person(pid)
    if p is None:
        raise ValueError(pid)
    is_manager = p.role == "manager"
    in_pool = pid in ctx.s.pool
    roles = (["Manager"] if is_manager else ["Engineer"]) + (["Admin"] if p.admin else [])
    if in_pool:
        roles.append(f"{ctx.s.rotation.name} · in the pool")
    rv = rotation_view(ctx, ctx.today, ctx.today + timedelta(days=45))
    days: list[S.ProfileDay] = []
    for d in rv.days:
        role = "On duty" if d.master and d.master.id == pid else (
            "Backup" if d.secondary and d.secondary.id == pid else None)
        if not role:
            continue
        today = d.date == ctx.today
        n = sum(1 for m in ctx.open_mrs() if m.assignee == pid) if today and role == "On duty" else 0
        label = f"{'Today, ' if today else ''}{fmt_day(d.date)}"
        days.append(S.ProfileDay(date_label=label, role=role, note=f"{n} MRs assigned" if n else "", today=today))
        if len(days) == 3:
            break
    horizon = ctx.today + timedelta(days=30)
    soon = [o for o in ctx.s.ooo if o.person == pid and o.end >= ctx.today and o.start <= horizon]
    ooo = (f"Out of office {fmt_day(soon[0].start)} to {fmt_day(soon[0].end)}, from your calendar." if soon else
           "Time off also comes from your calendar's out-of-office events. None in the next 30 days.")
    unreadable = pid in ctx.s.calendar_unreadable
    accounts = [
        # Phase 1 (PRD Decisions 8 Dec): MergeDuty's own account; Okta is phase 2.
        S.ProfileAccount(system="Sign-in", value="MergeDuty account · last signed in today at 08:31", status="ok"),
        S.ProfileAccount(system="Slack", value="Off · your messages come by email", status="off")
        if ctx.s.rotation.slack_mode == "off" else
        S.ProfileAccount(system="Slack", value=f"@{p.display_name.split()[0].lower()} · DMs reach you"
                         if p.chat_user_id else "Not found in Slack. A manager fixes it in People",
                         status="ok" if p.chat_user_id else "warn",
                         action="Send me a test DM" if p.chat_user_id else None),
        S.ProfileAccount(system="GitLab", value=f"{p.git_username} · matched by email" if in_pool or not is_manager
                         else "Not matched · not needed for managers",
                         status="ok" if in_pool or not is_manager else "off"),
        S.ProfileAccount(system="Calendar", value=("Can't read your calendar. Share it with the MergeDuty account"
                                                   if unreadable else "Out-of-office read at 08:30") if in_pool
                         else "Not read · you're not in a rotation",
                         status=("warn" if unreadable else "ok") if in_pool else "off"),
    ]
    mine = ctx.s.prefs.get(pid, {})
    labels = {"dm": "Slack DM", "email": "Email"}
    shown = delivery.profile_channels(ctx.s.rotation.slack_mode)  # N-16: only channels that exist in this mode
    notifications = [
        S.ProfileNotification(key=k.key, title=k.title, sub=k.sub, locked=k.locked,
                              channels=[S.ProfileChannel(channel=c, label=labels[c], on=dprefs.is_on(mine, k, c))
                                        for c in k.channels if c in shown])
        for k in dprefs.KINDS
        if (not k.managers_only or is_manager) and (not k.channels or any(c in shown for c in k.channels))]
    stats: list[S.Kpi] = []
    if in_pool:
        since = ctx.now - timedelta(days=30)
        firsts = [(m, fr) for m in ctx.s.mrs.values() if (fr := ctx.first_review(m)) and fr.actor == pid
                  and fr.at >= since]
        waits = [ctx.bm(m.ready_at, fr.at) for m, fr in firsts]
        held = sum(1 for k, r in ctx.s.days.items() if pid in (r.master, r.secondary)
                   and since.date() <= date.fromisoformat(k) <= ctx.today)
        stats = [S.Kpi(key="reviews", label="MRs reviewed", value=str(len(firsts))),
                 S.Kpi(key="median", label="median to first review, working hours",
                       value=f"{statistics.median(waits) / 60:.1f} h" if waits else "none"),
                 S.Kpi(key="days", label="duty days", value=str(held))]
    return S.ProfileView(id=pid, name=p.display_name, initials=initials(p.display_name), email=p.email, roles=roles,
                         in_pool=in_pool, days=days, ooo_line=ooo, accounts=accounts, notifications=notifications,
                         stats=stats, time_zone=ctx.s.rotation.time_zone)


# ------------------------------------------------------------------ fake Slack

def _mentions(ctx: Ctx, lines: list[str]) -> list[str]:
    """The fake chat shows Slack mentions the way Slack does: <@U123> becomes @Name."""
    ids = {p.chat_user_id: p.display_name.split()[0] for p in ctx.s.people if p.chat_user_id}
    out = [re.sub(r"<@(\w+)>", lambda m: f"@{ids.get(m.group(1), m.group(1))}", ln) for ln in lines]
    return [re.sub(r"<(https?://[^|>]+)\|([^>]+)>", r"\2", ln) for ln in out]  # Slack links show their text


def slack_message(ctx: Ctx, m) -> S.SlackMessage:  # noqa: ANN001
    at = m.at.astimezone(ctx.tz)
    return S.SlackMessage(
        id=m.id, at=m.at, time_label=at.strftime("%H:%M"),
        day_label="Today" if at.date() == ctx.today else f"{at.strftime('%A')} {at.day} {at.strftime('%B')}",
        channel=m.channel, to=m.to, kind=m.kind, lines=_mentions(ctx, m.lines), thread_of=m.thread_of,
        edited=m.edited_at is not None, delivery=m.delivery,
        buttons=[S.SlackButton(label=b.label, action=b.action, style=b.style, mr_id=b.mr_id,
                               done=f"{b.action}:{b.mr_id}" in m.done or b.action in m.done,
                               url=url if m.delivery in ("webhook", "email") else None)
                 for b, (_, url) in zip(m.buttons, notify.links(ctx, m.buttons), strict=True)])


def slack_view(ctx: Ctx, person: str) -> S.SlackView:
    counts = Counter(m.to for m in ctx.s.messages if m.channel == "dm")
    ordered = [p for p in ctx.s.pool] + [p.id for p in ctx.s.people if p.role == "manager"] + \
              [p.id for p in ctx.s.people if p.id not in ctx.s.pool and p.role != "manager"]
    people = [S.SlackPerson(person=pref_req(ctx, p), count=counts.get(p, 0),
                            group="Pool" if p in ctx.s.pool else ("Manager" if (pp := ctx.s.person(p)) and
                                                                  pp.role == "manager" else "Authors"))
              for p in dict.fromkeys(ordered) if ctx.s.person(p)]
    msgs = sorted(ctx.s.messages, key=lambda m: m.at)
    return S.SlackView(
        version=ctx.s.version, people=people, channel_name=ctx.s.rotation.team_channel,
        dms=[slack_message(ctx, m) for m in msgs if m.channel == "dm" and m.to == person],
        channel=[slack_message(ctx, m) for m in msgs if m.channel == "channel"],
        emails=[slack_message(ctx, m) for m in msgs if m.channel == "email" and m.to == person],
        mode=ctx.s.rotation.slack_mode)


def demo_view(ctx: Ctx) -> S.DemoView:
    used = {m.id for m in ctx.s.mrs.values() if m.injected}
    labels = {"complete": "Complete MR", "missing-rollback": "Missing information", "undeclared-destroy":
              "Undeclared destroy", "author-is-master": "Author is on duty today",
              "similar-to-past": "Similar to a past MR", "burst": "Burst (several at once)"}
    sc = []
    for key, lab in labels.items():
        n = sum(1 for m in ctx.sample.inject_scenarios
                if m["scenario"] == key and f"{m['repo']}-{m['iid']}" not in used)
        sc.append(S.Scenario(key=key, label=lab, remaining=n))
    now = ctx.now
    return S.DemoView(version=ctx.s.version, now=now,
                      now_label=f"{now.strftime('%a')} {now.day} {now.strftime('%b')} {now.strftime('%H:%M')}",
                      scenarios=sc, pool=[pref_req(ctx, p) for p in ctx.active_pool()])


def search(ctx: Ctx, q: str) -> list[S.MRSearchItem]:
    q = q.strip().lower().lstrip("!")
    out = []
    for m in sorted(ctx.s.mrs.values(), key=lambda m: (m.state != "opened", -m.ready_at.timestamp())):
        if not q or q in str(m.iid) or q in m.title.lower():
            out.append(S.MRSearchItem(id=m.id, ref=ref(m), title=m.title, repo=m.repo, state=m.state))
        if len(out) >= 20:
            break
    return out


def personas(ctx: Ctx) -> dict[str, list[S.PersonRef]]:
    """Who the dev sign-in can act as, per role."""
    pool = [pref_req(ctx, p) for p in ctx.s.pool]
    managers = [pref_req(ctx, p.id) for p in ctx.s.people if p.role == "manager"]
    admins = [pref_req(ctx, p.id) for p in ctx.s.people if p.admin]
    others = [pref_req(ctx, p.id) for p in ctx.s.people
              if p.role == "engineer" and p.id not in ctx.s.pool]  # signed in, not in a rotation (e.g. Nia)
    return {"manager": managers, "engineer": pool + others, "admin": admins}


def setup_view(ctx: Ctx) -> S.SetupView:
    """SU-1: the first-run checklist, each step judged from the current state (nothing is ticked by hand)."""
    from . import connections as conn

    systems, _ = conn.systems(ctx)
    by = {h.key: h for h in systems}
    managers = [p for p in ctx.s.people if p.role == "manager"]
    signed_in = [p for p in ctx.s.people if p.role in ("engineer", "manager") and p.signed_in_at]
    pool = ctx.active_pool()
    rot = ctx.s.rotation
    readable = len(set(pool) - set(ctx.s.calendar_unreadable))
    live = not rot.shadow_mode and rot.launched_on <= ctx.today
    steps = [
        S.SetupStep(title="Review GitLab access", done=by["gitlab"].lines[0].ok, href="/manage/connections",
                    action="Check GitLab", note=by["gitlab"].lines[0].text),
        S.SetupStep(title="Choose Slack delivery", done=by["slack"].status != "off", href="/manage/delivery",
                    action="Review delivery", note=f"Slack mode · {rot.slack_mode}"),
        S.SetupStep(title="Check Jira and calendar access", done=by["jira"].status == "ok" and readable == len(pool),
                    href="/manage/connections",
                    action="Check calendars",
                    note=f"{readable} of {len(pool)} calendars readable"),
        S.SetupStep(title="Add repositories (projects)", done=bool(ctx.s.repos), href="/manage/repositories",
                    action="Add a repository",
                    note=f"{len(ctx.s.repos)} repositories configured"),
        S.SetupStep(title="Add managers", done=bool(managers), href="/manage/managers", action="Add managers",
                    note="Managers can invite engineers from People and pool."),
        S.SetupStep(title="Add engineers to the rotation and set the order", done=len(pool) >= 2, href="/manage/people",
                    action="Review order",
                    note=f"{len(signed_in)} signed in · {len(pool)} in the rotation · {rot.notify_at} {rot.time_zone}"),
        S.SetupStep(title="Review the shadow period", done=live, href="/manage/delivery",
                    action="Review shadow mode",
                    note="Shadow mode enabled" if rot.shadow_mode else f"Configured start · {rot.launched_on}"),
    ]
    return S.SetupView(steps=steps, done=sum(1 for s in steps if s.done), total=len(steps))
