"""DW-1, DW-5. Join queue facts with availability and delivery state for Today."""
from __future__ import annotations

from collections import Counter
from datetime import timedelta

from .. import schemas as S
from . import ops
from .facts import Ctx
from .state import MRState


def relief(ctx: Ctx) -> tuple[str | None, list[MRState]]:
    primary, backup = ctx.pair_today()
    limit = ctx.s.rotation.secondary_max_open
    load = Counter(m.assignee for m in ctx.open_mrs())
    candidates = [p for p in ctx.active_pool() if p not in (primary, backup) and ctx.available(p, ctx.today)
                  and p not in ctx.s.calendar_unreadable and load[p] < limit]
    for person in sorted(candidates, key=lambda p: load[p]):
        moves = [m for m in ctx.open_mrs() if backup and m.assignee == backup and ctx.taken_over(m)
                 and person != m.author and not ctx.open_escalation(m) and not m.decisions
                 and not (m.bot and person in m.bot.committers) and not (m.bot and m.bot.approvals)
                 and not ctx.first_review(m) and not ctx.reviewed_by(m, backup)]
        if moves:
            return person, moves[:min(limit - load[person], max(1, load[backup] - limit + 1))]
    return None, []


def interventions(ctx: Ctx, rows: list[S.QueueItem]) -> tuple[list[S.Intervention], str]:
    from .views import pref

    issues = []
    s = ctx.s
    failed = sum(d.status == "dead" for d in s.deliveries)
    if failed:
        issues.append(S.Intervention(key="delivery", kind="delivery", title=f"{failed} failed deliveries",
                                     detail="Check the destination and retry failed messages.",
                                     href="/manage/connections"))
    for i in rows:
        mr = s.mrs[i.id]
        owner = i.owner_followup
        person = s.person(owner) if owner else None
        if i.escalated and (not person or not person.active or ctx.out_on(person.id, ctx.today)):
            issues.append(S.Intervention(key="escalation:" + i.id, kind="escalation", mr_id=i.id,
                                         title=f"{i.ref} needs escalation cover",
                                         detail="No available follow-up owner.",
                                         confirm="Take follow-up"))
        if i.repo_mode != "watching" or i.max_risk not in ("High", "Critical"):
            continue
        key = ctx.risk_key(mr)
        if person and person.active and not ctx.out_on(person.id, ctx.today):
            continue
        people = " and ".join(x.name.split()[0] for x in i.reviewers) or "none listed"
        risk = "Plan confirms a destructive change" if i.plan_exact else "Possible deletion · verify the current plan"
        evidence = "Latest plan" if i.plan_exact else "Diff estimate only"
        issues.append(S.Intervention(key=key, kind="risk", mr_id=i.id, title=f"{risk} · {i.ref}",
                                     detail=f"{evidence} · {i.env} · {i.resource} · GitLab reviewers: {people}.",
                                     risk=S.WatchedRisk(ref=i.ref, repo=i.repo, title=i.title, env=i.env,
                                                        resource=i.resource, plan_exact=i.plan_exact,
                                                        reviewers=i.reviewers),
                                     confirm="Take follow-up"))
    primary, backup = ctx.pair_today()
    if primary and backup and ops.open_count(ctx, primary) >= s.rotation.overflow_max_open and (
            ops.open_count(ctx, backup) >= s.rotation.secondary_max_open):
        person, moves = relief(ctx)
        detail = (f"Move {len(moves)} untouched requests from {s.name(backup)} to {s.name(person)}." if moves
                  else "No eligible relief available. Review today’s rotation.")
        issues.append(S.Intervention(key="capacity", kind="capacity", title="Both reviewers are at capacity",
                                     detail=detail, confirm="Assign relief" if moves else "", href="/rotation"))
    gaps = []
    checks: list[S.AvailabilityCheck] = []
    for d, pair in list(ops.plan_snapshot(ctx).items())[:5]:
        if not all(pair):
            gaps.append(ops.fmt_day(d))
        for index, p in enumerate(pair):
            role = "primary" if index == 0 else "backup"
            key = f"{d}/{role}/{p}"
            if key in s.declined_shifts:
                issues.append(S.Intervention(key=key, kind="coverage", title=f"Cover needed on {ops.fmt_day(d)}",
                                             detail=f"{s.name(p)} declined the shift. Choose a replacement.",
                                             href=f"/rotation?date={d}"))
            elif p in s.calendar_unreadable and key not in s.confirmations and (person_ref := pref(ctx, p)):
                checks.append(S.AvailabilityCheck(key=key, day=d, role=role, person=person_ref))
    if gaps:
        issues.append(S.Intervention(key="gaps", kind="coverage", title="Missing duty coverage",
                                     detail=", ".join(gaps), href="/rotation"))
    if checks:
        names = list(dict.fromkeys(c.person.name for c in checks))
        count = "1 shift needs" if len(checks) == 1 else f"{len(checks)} shifts need"
        issues.append(S.Intervention(key="calendar:" + ",".join(c.key for c in checks), kind="calendar",
                                     title=f"{count} an availability check",
                                     detail="Calendar access unavailable for " + ", ".join(names) + ".",
                                     checks=checks, confirm="Confirm shifts"))
    expiry = min((r.token_expires_on for r in s.repos if r.token_expires_on), default=None)
    note = ""
    if expiry and expiry <= ctx.today + timedelta(days=30):
        note = f"GitLab token expires {ops.fmt_day(expiry)}"
        if expiry <= ctx.today:
            issues.append(S.Intervention(key="token", kind="delivery", title="Renew the GitLab token",
                                         detail=f"Expiry date · {ops.fmt_day(expiry)}", href="/manage/connections"))
            note = ""
    return issues, note


def confirm(ctx: Ctx, body: S.ConfirmIssue, actor: str, role: str) -> str:
    from .views import queue_item
    if ctx.s.version != body.version:
        raise ops.ActionError(409, "Today changed. Refresh and review the new proposal.")
    issues, _ = interventions(ctx, [queue_item(ctx, m) for m in ctx.open_mrs()])
    issue = next((i for i in issues if i.key == body.key and i.confirm), None)
    if not issue:
        raise ops.ActionError(409, "This action is no longer available.")
    if issue.kind != "calendar":
        if body.shift_keys is not None:
            raise ops.ActionError(422, "Shift selection applies only to availability checks.")
        ctx.details.append(issue.detail)
    if issue.kind == "capacity":
        person, moves = relief(ctx)
        if not person or not moves:
            raise ops.ActionError(409, "No eligible relief.")
        for m in moves:
            ctx.details.append(f"{ops.ref(m)} · {m.title} → {ctx.s.name(person)}")
            ops.assign(ctx, m, person, "manual", by=actor)
            ops.mr_post(ctx, m)
        ops.send(ctx, person, "new_mr_batch", [issue.detail, *ctx.details[1:]], mr_ids=[m.id for m in moves])
    elif issue.kind == "escalation":
        esc = ctx.s.mrs[issue.mr_id].escalation
        if not esc or ctx.out_on(actor, ctx.today):
            raise ops.ActionError(409, "An available owner is required.")
        esc.owner = actor
    elif issue.kind == "risk":
        if ctx.out_on(actor, ctx.today):
            raise ops.ActionError(409, "An available owner is required.")
        ctx.s.confirmations[body.key] = actor
        ctx.details.append(f"{ctx.s.name(actor)} owns follow-up. GitLab reviewers stay unchanged.")
    elif issue.kind == "calendar":
        available = {check.key for check in issue.checks}
        keys = body.shift_keys if body.shift_keys is not None else list(available)
        selected = set(keys)
        if not selected or len(selected) != len(keys) or not selected <= available:
            raise ops.ActionError(422, "Select one or more pending shifts, each only once.")
        for check in issue.checks:
            if check.key in selected:
                ctx.s.confirmations[check.key] = actor
                ctx.s.availability_requests.pop(check.key, None)
                if check.key in ctx.s.declined_shifts:
                    ctx.s.declined_shifts.remove(check.key)
                duty = "on duty" if check.role == "primary" else "backup"
                ctx.details.append(f"{check.person.full_name} · {ops.fmt_day(check.day)} ({duty})")
    message = issue.title
    if issue.kind == "calendar":
        message = "1 shift confirmed" if len(ctx.details) == 1 else f"{len(ctx.details)} shifts confirmed"
    elif issue.kind == "risk":
        message = f"{ctx.s.name(actor)} took follow-up on {ops.ref(ctx.s.mrs[issue.mr_id])}"
    ops.audit(ctx, actor, role, "today." + issue.kind, "today", issue.mr_id or issue.kind,
              message, None, {"details": ctx.details})
    return message if issue.kind in ("calendar", "risk") else f"{issue.confirm} · {ctx.s.name(actor)}"


def monday_digest(ctx: Ctx) -> None:
    """MI-2. Two complete Monday–Sunday cohorts, independent of the daily duty message."""
    from ..config import settings
    from ..domain import insights, metrics, render
    from ..domain.checklist import label
    from . import templates as tpl
    from .views import records

    def cohort(offset: int) -> list[metrics.MRRecord]:
        end = ctx.today - timedelta(days=offset)
        return records(ctx, [m for m in ctx.s.mrs.values()
                             if end - timedelta(days=7) <= m.ready_at.astimezone(ctx.tz).date() < end])

    def available(offset: int) -> dict[str, int]:
        return {p: sum(ctx.available(p, ctx.today - timedelta(days=offset + d)) for d in range(1, 8))
                for p in ctx.active_pool()}

    def hours(value: float | None) -> str:
        return render.hours(value) if value is not None else "—"

    week, prior = cohort(0), cohort(7)
    a, b = [insights.summary(rows, ctx.bm, ctx.now, ctx.s.rotation.long_wait_minutes) for rows in (week, prior)]
    sustained = metrics.overloaded(week, available(0)) & metrics.overloaded(prior, available(7))
    missing = Counter((r.author_team, field) for r in week for field in r.missing)
    repeat = next(((team, field, n) for (team, field), n in missing.most_common() if n > 1), None)
    target = ctx.s.rotation.turnaround_target_minutes
    overdue = [m for m in ctx.open_mrs() if target and ctx.wait_minutes(m) >= target and not ctx.first_review(m)]
    fields = {"digest": {"median_wait": hours(a.review_median), "breaches": str(len(overdue)) if target else None,
                         "destroys": sum(len(r.risk_levels) for r in week),
                         "undeclared": sum(r.undeclared for r in week)}}
    start, end = ctx.today - timedelta(days=7), ctx.today - timedelta(days=1)
    base = settings.public_url.rstrip("/")
    extra = [
        f"First review p90 {hours(a.review_p90)} · {a.still_waiting} still waiting · {a.n} MRs. "
        f"Prior week median {hours(b.review_median)} · p90 {hours(b.review_p90)} · {b.n} MRs.",
        f"Ready to merged · median {hours(a.rtm_median)} · p90 {hours(a.rtm_p90)} · {a.merged_n} merged.",
    ]
    if repeat:
        team, field, n = repeat
        extra.append(f"{team} · {label(field)} missing on {n} requests.")
    if sustained:
        extra.append(f"Above available-day share both weeks · {len(sustained)} reviewers. {base}/insights?tab=team")
    extra.append(f"Review the week · {base}/mrs?ready_from={start}&ready_to={end}")
    t = tpl.effective(ctx, "monday_digest")
    for p in ctx.s.people:
        if p.role != "manager" or not p.active:
            continue
        for channel, mode in (("slack_dm", "slack"), ("email", "email")):
            if channel in t.channels:
                ops.send(ctx, p.id, t.id, tpl.render_message(ctx, t.id, fields, mode=mode) + extra,
                         channel="dm" if mode == "slack" else "email",
                         dedupe_key=f"digest:{ctx.today}:{channel}:{p.id}")
