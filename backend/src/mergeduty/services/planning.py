"""DW-21. Validate the entire draft before recording shifts, moving work or issuing notices."""
from __future__ import annotations

from collections import Counter
from datetime import date, timedelta

from .. import schemas as S
from ..domain import render, rotation
from . import ops, views
from .facts import Ctx


def pairs(ctx: Ctx, edits: list[S.PlanEdit], before: dict[date, rotation.Pair]) -> dict[date, rotation.Pair]:
    result: dict[date, rotation.Pair] = {}
    for edit in edits:
        a, b = edit.day, edit.other
        if a not in before or (edit.kind != "set" and b not in before):
            raise ops.ActionError(400, "Choose working days within the next 120 days.")
        if a in result or (b and b in result) or a == b:
            raise ops.ActionError(400, "Each date can appear only once. Remove the earlier draft edit first.")
        if edit.kind == "set":
            if b or not edit.master or not edit.secondary or edit.master == edit.secondary:
                raise ops.ActionError(400, "Choose a different person for each role.")
            result[a] = (edit.master, edit.secondary)
        elif b:
            result[a], result[b] = rotation.exchange(edit.kind, before[a], before[b])
        else:
            raise ops.ActionError(400, "Choose the second date.")
        for d in (a, b):
            if not d:
                continue
            lead, backup = result[d]
            if lead and lead == backup:
                if edit.kind != "master":
                    raise ops.ActionError(400, f"{ctx.s.name(lead)} already covers {ops.fmt_day(d)}.")
                backup = rotation.next_available(ctx.active_pool(), lead, d, ctx.available, exclude=[lead])
                result[d] = lead, backup
            if not lead or not backup:
                raise ops.ActionError(400, f"Choose both reviewers for {ops.fmt_day(d)}.")
            for person in (lead, backup):
                if not ctx.available(person, d):
                    raise ops.ActionError(400, f"{ctx.s.name(person)} is unavailable on {ops.fmt_day(d)}.")
            if before[d] == result[d]:
                raise ops.ActionError(400, f"Assignments on {ops.fmt_day(d)} would be unchanged.")
    return result


def availability_keys(d: date, pair: rotation.Pair) -> list[tuple[str, str]]:
    return [(f"{d}/{role}/{pid}", pid) for role, pid in zip(("primary", "backup"), pair, strict=True) if pid]


def pending(ctx: Ctx) -> dict[str, S.AvailabilityCheck]:
    return {key: S.AvailabilityCheck(key=key, day=d, person=views.pref_req(ctx, pid),
                                    role="primary" if pid == pair[0] else "backup")
            for d, pair in ops.plan_snapshot(ctx, ctx.future).items()
            for key, pid in availability_keys(d, pair)
            if pid in ctx.s.calendar_unreadable and key not in ctx.s.confirmations}


def availability(ctx: Ctx, body: S.AvailabilityBody, actor: str, role: str, manager: bool) -> str:
    action = body.action
    if not manager and action == "request":
        raise ops.ActionError(403, "Only managers can request availability.")
    checks = pending(ctx)
    if len(set(body.keys)) != len(body.keys) or not set(body.keys) <= checks.keys():
        raise ops.ActionError(409, "These shifts have changed. Reopen the schedule.")
    requests = ctx.s.availability_requests
    for key in body.keys:
        check = checks[key]
        if key in ctx.s.declined_shifts and action == "confirm":
            raise ops.ActionError(409, "This reviewer declined. Ask again or choose a replacement.")
        if action == "request" and key in requests:
            raise ops.ActionError(409, "A reply is already pending.")
        if not (manager and action in ("confirm", "request")):
            if check.person.id != actor:
                raise ops.ActionError(403, "Only the assigned person can reply.")
            if key not in requests:
                raise ops.ActionError(409, "There is no longer a request for this shift.")
    for key in body.keys:
        check = checks[key]
        duty = "on duty" if check.role == "primary" else "backup"
        day = ops.fmt_day(check.day)
        ctx.details.append(f"{check.person.full_name} · {day} · {duty}")
        if key in ctx.s.declined_shifts:
            ctx.s.declined_shifts.remove(key)
        if action == "request":
            requests[key] = actor
            recipient = check.person.id
        else:
            recipient = requests.pop(key, None)
            if action == "confirm":
                ctx.s.confirmations[key] = actor
            else:
                ctx.s.declined_shifts.append(key)
        if recipient and (action == "request" or recipient != actor):
            ops.send(ctx, recipient, "availability", render.availability_dm(ctx.s.name(actor), day, duty, action))
    message = {"confirm": "Availability confirmed", "request": "Availability requested",
               "decline": "Marked as needing cover"}[action]
    ops.audit(ctx, actor, role, "rotation.availability." + action, "rotation", "availability",
              message, None, {"shifts": ctx.details})
    return message


class Snapshot:
    def __init__(self, ctx: Ctx):
        self.days = ops.plan_snapshot(ctx, ctx.future)
        self.work = {m.id: (m.assignee, ctx.followup(m)) for m in ctx.open_mrs()}
        self.messages = len(ctx.s.messages)

    def impact(self, ctx: Ctx, selected: set[date]) -> S.PlanImpact:
        cutoff = ctx.today + timedelta(days=14)
        dates = []
        participants = set()
        for d, new in ops.plan_snapshot(ctx, self.days).items():
            old = self.days.get(d, (None, None))
            if old == new:
                continue
            rec = ctx.day(d)
            checks = [ctx.s.name(p) for key, p in availability_keys(d, new)
                      if p in ctx.s.calendar_unreadable and key not in ctx.s.confirmations]
            dates.append(S.PlanDate(day=d, before=list(map(ctx.s.name, old)), after=list(map(ctx.s.name, new)),
                                    pinned=bool(rec and rec.pinned), selected=d in selected, checks=checks))
            if d == ctx.today:
                participants.update(p for p in (*old, *new) if p)
        work, retained = [], []
        previous = self.days.get(ctx.today, (None, None))[0]
        changed_primary = previous and previous != ctx.pair_today()[0]
        for m in ctx.open_mrs():
            owner, follow = self.work[m.id]
            new_follow = ctx.followup(m)
            stays = bool(changed_primary and owner == previous == m.assignee)
            if owner == m.assignee and follow == new_follow and not stays:
                continue
            participants.update(p for p in (owner, m.assignee) if p)
            item = views.queue_item(ctx, m)
            row = S.PlanWork(id=m.id, ref=item.ref, title=m.title, risk=item.max_risk, reason=item.reason,
                             before=ctx.s.name(owner), after=ctx.s.name(m.assignee),
                             followup=ctx.s.name(new_follow) if new_follow != follow else None)
            if stays:
                retained.append(row)
            if owner != m.assignee or follow != new_follow:
                work.append(row)
        original = Counter(person for person, _ in self.work.values())
        loads = [S.PlanLoad(person=views.pref_req(ctx, pid), before=original[pid], after=ops.open_count(ctx, pid))
                 for pid in sorted(participants)]
        messages = [m for m in ctx.s.messages[self.messages:] if m.delivery != "dashboard"]
        people = list(dict.fromkeys(ctx.s.name(m.to) + (" (email)" if m.channel == "email" else "")
                                    for m in messages if m.channel != "channel"))
        channels = list(dict.fromkeys(m.to for m in messages if m.channel == "channel"))
        return S.PlanImpact(dates=dates, work=work, retained=retained, loads=loads, people=people, channels=channels,
                            limit=ctx.s.rotation.overflow_max_open, late=sum(d.day > cutoff for d in dates),
                            cutoff=cutoff)


def publish(ctx: Ctx, body: S.PlanBody, actor: str, role: str) -> str:
    before = ops.plan_snapshot(ctx, ctx.future)
    chosen = pairs(ctx, body.edits, before)
    for d, (lead, backup) in sorted(chosen.items()):
        ops.set_day(ctx, d, lead, backup, "override", f"Scheduled by {ctx.s.name(actor)}", actor,
                    recalculate=body.recalculate)
    ops.notify_plan_changes(ctx, before, ctx.s.name(actor))
    after = ops.plan_snapshot(ctx, before)
    changed = [d for d in before if before[d] != after[d]]
    if not body.recalculate and set(changed) != set(chosen):
        raise ops.ActionError(409, "The rotation would change outside your selection. Refresh the schedule.")
    msg = "1 duty day updated" if len(changed) == 1 else f"{len(changed)} duty days updated"
    ops.audit(ctx, actor, role, "rotation.publish", "rotation", "schedule", msg,
              {str(d): list(before[d]) for d in changed}, {str(d): list(after[d]) for d in changed})
    ops.activity(ctx, "override", f"{ctx.s.name(actor)} · {msg}")
    return msg
