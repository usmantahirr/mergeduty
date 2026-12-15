"""Actions that change the demo state: assignment, the daily run, handover, overrides, decisions, people,
owners, settings and the demo clock. Each records audit rows, activity and fake chat/email messages.

Decisions are made by domain functions; this module loads, calls the domain and writes the results.
"""

from __future__ import annotations

from collections.abc import Iterable, Sequence
from datetime import date, datetime, timedelta

from ..domain import delivery, prefs, queue, render, rotation
from ..domain import owners as ownership
from ..domain.calendar import workdays
from ..domain.checklist import label as field_label
from . import notify
from . import templates as tpl
from .facts import Ctx
from .state import (
    Activity,
    Assignment,
    AuditRow,
    BotData,
    Button,
    DayRecord,
    Decision,
    Escalation,
    Event,
    Message,
    MRComment,
    MRState,
    OutOfOffice,
    Person,
    PortalOwnerRule,
    RepoSettings,
    SwapRequest,
)

MERGEDUTY = "mergeduty"


class ActionError(Exception):
    def __init__(self, status: int, message: str) -> None:
        super().__init__(message)
        self.status = status
        self.message = message


# ------------------------------------------------------------------ small helpers

def ref(mr: MRState) -> str:
    return f"!{mr.iid}"


def fmt_day(d: date) -> str:
    return f"{d.strftime('%a')} {d.day} {d.strftime('%b')}"


def send(ctx: Ctx, to: str, kind: str, lines: list[str], *, channel: str = "dm", buttons: list[Button] | None = None,
         mr_ids: list[str] | None = None, dedupe_key: str | None = None) -> Message | None:
    s = ctx.s
    ch = s.rotation.channels
    if (channel == "dm" and not ch.slack_dm) or (channel == "channel" and not ch.channel_post) or (
            channel == "email" and not ch.email):
        return None
    if dedupe_key and any(m.dedupe_key == dedupe_key for m in s.messages):
        return None
    via = delivery.route(s.rotation.slack_mode, channel)
    if channel == "dm" and via == "email":  # Slack off (N-15): the DM goes by email, as plain text
        channel, lines = "email", delivery.to_plain(lines, notify.names_by_chat_id(ctx))
        if not ch.email:
            return None
    same = next((m for m in s.messages if channel == "email" and m.channel == "email" and m.to == to
                 and m.kind == kind and m.at == ctx.now and m.mr_ids == (mr_ids or [])), None)
    if same is not None:  # a DM sent as email, then the email itself: one email, with the email wording
        same.lines = lines
        return None
    # Profile: a person's own switches; locked kinds (swaps, handovers, destroy alerts) always go out.
    if channel in ("dm", "email") and not prefs.allowed(s.prefs.get(to, {}), kind, channel):
        return None
    m = Message(id=s.next_id("msg"), at=ctx.now, channel=channel, to=to, kind=kind, lines=lines,  # type: ignore[arg-type]
                buttons=buttons or [], mr_ids=mr_ids or [], dedupe_key=dedupe_key, delivery=via)
    s.messages.append(m)
    notify.deliver(ctx, m)
    return m


def post_channel(ctx: Ctx, kind: str, text: str, mr_ids: list[str] | None = None) -> None:
    send(ctx, ctx.s.rotation.team_channel, kind, [text], channel="channel", mr_ids=mr_ids)


def activity(ctx: Ctx, kind: str, text: str, mr_id: str | None = None) -> None:
    ctx.s.activity.append(Activity(id=ctx.s.next_id("act"), at=ctx.now, kind=kind, text=text, mr_id=mr_id))


def audit(ctx: Ctx, actor: str, role: str, action: str, entity: str, entity_id: str, summary: str,
          before: dict[str, object] | None = None, after: dict[str, object] | None = None) -> AuditRow:
    row = AuditRow(id=ctx.s.next_id("aud"), at=ctx.now, actor=actor, role=role, action=action, entity=entity,
                   entity_id=entity_id, summary=summary, before=before, after=after)
    ctx.s.audit.append(row)
    return row


def get_mr(ctx: Ctx, mr_id: str) -> MRState:
    mr = ctx.s.mrs.get(mr_id)
    if mr is None:
        raise ActionError(404, f"MR {mr_id} not found")
    return mr


def require_person(ctx: Ctx, pid: str) -> Person:
    p = ctx.s.person(pid)
    if p is None:
        raise ActionError(404, f"Person {pid} not found")
    return p


def facts_line(ctx: Ctx, mr: MRState) -> str:
    f = ctx.facts(mr)
    n_destroy = len(f.plan.destroys)
    b = f.bot.counts
    findings = sum(b.values())
    sev = ""
    if b.get("high"):
        sev = f" ({b['high']} high)"
    elif b.get("medium"):
        sev = f" ({b['medium']} medium)"
    return (f"{', '.join(f.areas) or 'no area'} · {', '.join(f.envs) or 'no env'} · "
            f"{n_destroy} destroy{'s' if n_destroy != 1 else ''} · {findings} findings{sev}")


def mr_buttons(ctx: Ctx, mr: MRState) -> list[Button]:
    """Per-MR DM buttons. An undeclared destroy highlights Request information (E-5)."""
    undeclared = bool(ctx.facts(mr).plan.undeclared)
    return [Button(label="Open", action="open_mr", mr_id=mr.id, ref=ref(mr)),
            Button(label="Take", action="take", mr_id=mr.id, ref=ref(mr)),
            Button(label="Request info", action="request_info", mr_id=mr.id, ref=ref(mr),
                   style="primary" if undeclared else "default"),
            Button(label="Escalate", action="escalate", mr_id=mr.id, ref=ref(mr))]


# ------------------------------------------------------------ per-MR post (taken-over repos, MESSAGE-TEMPLATES §7)

def require_taken_over(ctx: Ctx, mr: MRState) -> None:
    """EXISTING-BOTS §2: on a watched repo the older bot picks reviewers; MergeDuty never sets them."""
    if not ctx.taken_over(mr):
        raise ActionError(400, f"{ref(mr)} is in a repo MergeDuty only watches: the older bot picks its reviewers. "
                               "Take over the repo in People and repos first.")


def mr_post(ctx: Ctx, mr: MRState) -> None:
    """One team-channel post per MR, edited in place as it changes. Taken-over repos only."""
    if not ctx.taken_over(mr):
        return
    lines = tpl.render_message(ctx, "mr_post", mr=mr)
    post = next((m for m in ctx.s.messages if m.id == mr.post_id), None) if mr.post_id else None
    if post is not None:
        # Only the Slack app edits a post in place; a webhook post stays as sent and updates come as new posts.
        if post.lines != lines and post.delivery in ("app", "dashboard"):
            post.lines = lines
            post.edited_at = ctx.now
        return
    m = send(ctx, ctx.s.rotation.team_channel, "mr_post", lines, channel="channel", mr_ids=[mr.id],
             buttons=tpl.buttons_for(ctx, tpl.effective(ctx, "mr_post"), mr))
    if m is not None:
        mr.post_id = m.id


def reviewers_text(ctx: Ctx, mr: MRState) -> str:
    rs = ctx.reviewers(mr)
    return ", ".join(f"{ctx.s.name(p)} (owner)" if i == 0 and len(rs) > 1 else ctx.s.name(p) for i, p in enumerate(rs))


def thread_update(ctx: Ctx, mr: MRState, update: dict[str, object]) -> None:
    """A reply in the MR post's thread (reviewer changed, last approval, reset by a push, merged)."""
    if not ctx.taken_over(mr) or not mr.post_id:
        return
    fields = {"reviewer_changed": False, "reviewer": None, "last_approval": False, "approver": None,
              "reset": False, "merged": False, "time_to_review": None, **update}
    lines = tpl.render_message(ctx, "mr_thread_update", {"update": fields}, mr=mr)
    threads = delivery.threads(ctx.s.rotation.slack_mode)
    m = send(ctx, ctx.s.rotation.team_channel, "mr_thread_update",
             lines if threads else delivery.as_new_post(lines, ref(mr)), channel="channel", mr_ids=[mr.id])
    if m is not None and threads:
        m.thread_of = mr.post_id
    mr_post(ctx, mr)


# ------------------------------------------------------------------ repo modes (EXISTING-BOTS §2)

def set_pref(ctx: Ctx, person: str, kind: str, channel: str, on: bool) -> str:
    k = next((x for x in prefs.KINDS if x.key == kind), None)
    if k is None or channel not in k.channels:
        raise ActionError(400, "That message can't be switched on this channel.")
    if k.locked:
        raise ActionError(400, f"{k.title} are always on: someone is waiting on them.")
    ctx.s.prefs.setdefault(person, {})[f"{kind}.{channel}"] = on
    where = {"dm": "Slack DM", "email": "Email"}[channel]
    return f"{k.title}: {where} {'on' if on else 'off'}."


def take_over_repo(ctx: Ctx, repo_id: str, actor: str, role: str) -> str:
    repo = ctx.repo(repo_id)
    if repo.mode == "taken_over":
        raise ActionError(400, f"MergeDuty already picks reviewers on {repo.project_path}.")
    repo.mode, repo.taken_over_at, repo.taken_over_by, repo.two_systems_at = "taken_over", ctx.now, actor, None
    channel = ctx.s.rotation.team_channel
    send(ctx, channel, "takeover_notice", tpl.render_message(ctx, "takeover_notice", {"takeover": {
        "repo": repo.project_path, "taken": True, "by": ctx.s.name(actor), "date": fmt_day(ctx.today)}}),
        channel="channel")
    audit(ctx, actor, role, "repos.take_over", "repo", repo.id, f"Took over reviewer picking on {repo.project_path}",
          {"mode": "watching"}, {"mode": "taken_over"})
    activity(ctx, "override", f"{ctx.s.name(actor)} took over reviewer picking on {repo.project_path}.")
    # The dialog body already says the older bot must be switched off; say it once (Interaction QA 8 Dec).
    return f"MergeDuty picks reviewers on {repo.project_path} from now on."


def hand_back_repo(ctx: Ctx, repo_id: str, actor: str, role: str) -> str:
    repo = ctx.repo(repo_id)
    if repo.mode != "taken_over":
        raise ActionError(400, f"{repo.project_path} is already watched.")
    since = repo.taken_over_at
    repo.mode, repo.taken_over_at, repo.taken_over_by, repo.two_systems_at = "watching", None, None, None
    channel = ctx.s.rotation.team_channel
    send(ctx, channel, "takeover_notice", tpl.render_message(ctx, "takeover_notice", {"takeover": {
        "repo": repo.project_path, "taken": False, "by": ctx.s.name(actor), "date": fmt_day(ctx.today)}}),
        channel="channel")
    audit(ctx, actor, role, "repos.hand_back", "repo", repo.id, f"Handed reviewer picking on {repo.project_path} back "
          "to the older bot", {"mode": "taken_over", "since": since.isoformat() if since else None},
          {"mode": "watching"})
    activity(ctx, "override", f"{ctx.s.name(actor)} handed {repo.project_path} back to the older bot.")
    return f"{repo.project_path} handed back. MergeDuty only watches it now."


def reviewers_changed(ctx: Ctx, mr: MRState, by: str, reviewers: list[str]) -> str:
    """GitLab reports a reviewer change. On a taken-over repo, a change by something other than a person right after
    MergeDuty set the reviewer raises the "two systems" guard (EXISTING-BOTS §2). Fed by the demo control for now."""
    from ..config import settings
    from ..domain.bots import two_systems

    repo = ctx.repo(mr.repo)
    live = next((a for a in reversed(mr.assignments) if a.removed_at is None), None)
    people = {p.id for p in ctx.s.people if p.role in ("engineer", "manager")}
    if repo.mode == "taken_over" and two_systems(live.at if live else None, ctx.now, by, people,
                                                  settings.two_systems_window_minutes):
        repo.two_systems_at = ctx.now
        activity(ctx, "warning", f"Two systems are assigning reviewers on {repo.project_path}: {by} changed "
                 f"{ref(mr)} right after MergeDuty set it.", mr.id)
        return f"Two systems are assigning reviewers on {repo.project_path}. See Connections."
    mr.reviewers = reviewers
    return "Reviewers updated."


# ------------------------------------------------------------------ assignment (A-1..A-7)

def open_count(ctx: Ctx, person: str) -> int:
    return sum(1 for m in ctx.open_mrs() if m.assignee == person)


def route(ctx: Ctx, mr: MRState) -> tuple[str | None, str, str | None]:
    """Who reviews a new MR (A-2, A-5, decided 8 Dec): the owner (today's master, or the secondary on overflow or
    when the author is master) and a second reviewer. Returns (owner, reason, second)."""
    master, secondary = ctx.pair_today()
    overflow = bool(secondary) and master is not None and open_count(ctx, master) >= ctx.s.rotation.overflow_max_open

    def next_person(exclude: Sequence[str]) -> str | None:
        return rotation.next_available(ctx.active_pool(), secondary or master, ctx.today, ctx.available,
                                       exclude=list(exclude))
    owner, second, reason = rotation.review_pair(master, secondary, mr.author, overflow, next_person)
    return owner, reason, second


def assign(ctx: Ctx, mr: MRState, person: str | None, reason: str, by: str | None = None,
           second: str | None = None) -> bool:
    """Set the owner (the assignee) and, on taken-over repos, the two GitLab reviewers: owner first (A-2).
    Without a new second reviewer, the earlier one stays (Take and Pass on change only the owner)."""
    if person is None or mr.assignee == person:
        return False
    keep = second or next((r for r in mr.reviewers if r not in (person, mr.assignee)), None) or (
        mr.assignee if mr.assignee and mr.assignee != person and mr.reviewers else None)
    mr.reviewers = [p for p in dict.fromkeys([person, keep]) if p]
    for a in mr.assignments:
        if a.removed_at is None:
            a.removed_at = ctx.now
    mr.assignments.append(Assignment(person=person, reason=reason, at=ctx.now, by=by))
    if ctx.s.repos and (label := ctx.repo(mr.repo).label) not in mr.labels:
        mr.labels.append(label)
    return True


def coach(ctx: Ctx, mr: MRState) -> None:
    """N-6: one DM to the author per missing set."""
    missing = ctx.facts(mr).check.missing
    if not missing:
        return
    key = ",".join(sorted(missing))
    if key in mr.coached:
        return
    mr.coached.append(key)
    send(ctx, mr.author, "coaching", tpl.render_message(ctx, "missing_info_author", mr=mr),
         mr_ids=[mr.id], dedupe_key=f"coach:{mr.id}:{key}")
    activity(ctx, "coaching", f"{ctx.s.name(mr.author)} told {ref(mr)} is missing "
             f"{', '.join(field_label(m).lower() for m in missing)} (DM).", mr.id)


def destroy_alert(ctx: Ctx, mr: MRState) -> None:
    """RK-4: Critical and High destroys alert at once: assignee and backup, team channel, label."""
    f = ctx.facts(mr)
    top = [r for r in f.risks if r.level in ("Critical", "High")]
    revision = repr((mr.bot.head_sha if mr.bot else "", f.plan.found,
                     sorted((r.address, r.level) for r in top)))
    if not top or mr.alert_revision == revision:
        return
    mr.alert_revision = revision
    mr.alerted = True
    if "destroy-review" not in mr.labels:
        mr.labels.append("destroy-review")
    item = top[0]
    t = tpl.effective(ctx, "critical_destroy_alert")
    lines = tpl.render_message(ctx, "critical_destroy_alert", mr=mr)
    primary, secondary = ctx.pair_today()
    if not primary:
        nxt = ctx.day(ctx.next_workday(ctx.today))
        if nxt:
            primary, secondary = nxt.master, nxt.secondary
    if "slack_dm" in t.channels:
        for p in dict.fromkeys(x for x in (mr.assignee or primary, secondary) if x and x != mr.author):
            send(ctx, p, "destroy_alert", lines, buttons=tpl.buttons_for(ctx, t, mr), mr_ids=[mr.id])
    if "slack_channel" in t.channels:
        send(ctx, ctx.s.rotation.team_channel, "destroy_alert", lines, channel="channel", mr_ids=[mr.id])
    activity(ctx, "destroy", f"{item.level} destroy flagged on {ref(mr)}: {item.address.split('.')[-2]}.", mr.id)


def process_new(ctx: Ctx, mrs: list[MRState]) -> None:
    """Assign newly ready MRs, DM the assignees (batched when more than 3, N-5), coach authors, alert destroys."""
    if not ctx.in_working_hours(ctx.now):
        for mr in mrs:
            activity(ctx, "queued", f"{ctx.s.name(mr.author)} opened {ref(mr)} after hours: queued for "
                     f"{fmt_day(ctx.next_workday(ctx.today) if ctx.now >= ctx.notify_time(ctx.today) else ctx.today)}.",
                     mr.id)
            destroy_alert(ctx, mr)
            if ctx.taken_over(mr):
                coach(ctx, mr)
        return
    per_person: dict[str, list[tuple[MRState, str]]] = {}
    for mr in mrs:
        if not ctx.taken_over(mr):
            # Watching: the older bot picks reviewers and posts; MergeDuty reads, alerts destroys, and queues it.
            activity(ctx, "watching", f"{ctx.s.name(mr.author)} opened {ref(mr)} in a watched repo; the older bot "
                     "picks its reviewers.", mr.id)
            destroy_alert(ctx, mr)
            continue
        person, reason, second = route(ctx, mr)
        if assign(ctx, mr, person, reason, second=second) and person:
            per_person.setdefault(person, []).append((mr, reason))
            why = {"rotation": "rotation", "overflow": "overflow: on-duty reviewer past the limit",
                   "author_is_master": "author is on duty today"}[reason]
            activity(ctx, "assigned", f"{ctx.s.name(mr.author)} opened {ref(mr)}, assigned to "
                     f"{ctx.s.name(person)} ({why}).", mr.id)
        coach(ctx, mr)
        destroy_alert(ctx, mr)
        mr_post(ctx, mr)
    for person, items in per_person.items():
        started = ctx.s.batch_started.get(person)
        if started and ctx.now - started < timedelta(minutes=10):
            previous = next((msg for msg in reversed(ctx.s.messages) if msg.to == person and msg.at == started
                             and msg.kind in ("new_mr", "new_mr_batch") and msg.delivery == "app"), None)
            if previous:
                ids = set(previous.mr_ids) | {m.id for m, _ in items}
                assigned = [m for m in ctx.open_mrs() if m.id in ids and m.assignee == person]
                previous.lines = render.new_mr_dm([(ref(m), m.title, facts_line(ctx, m)) for m in assigned])
                previous.kind, previous.edited_at = "new_mr_batch", ctx.now
                previous.mr_ids = [m.id for m in assigned]
                previous.buttons = [Button(label="Open queue", action="open_queue")]
            else:
                ctx.s.pending_arrivals.setdefault(person, []).extend(m.id for m, _ in items)
            continue
        flush_arrivals(ctx)
        ctx.s.batch_started[person] = ctx.now
        overflow = any(r == "overflow" for _, r in items)
        lines = render.new_mr_dm([(ref(m), m.title, facts_line(ctx, m)) for m, _ in items], overflow)
        if len(items) == 1:
            t = tpl.effective(ctx, "new_mr_dm")
            for m, _ in items:
                send(ctx, person, "new_mr",
                     tpl.render_message(ctx, "new_mr_dm", {"assignment": {"overflow": overflow}}, mr=m),
                     buttons=tpl.buttons_for(ctx, t, m), mr_ids=[m.id])
        else:
            send(ctx, person, "new_mr_batch", lines, buttons=[Button(label="Open queue", action="open_queue")],
                 mr_ids=[m.id for m, _ in items])


# ------------------------------------------------------------------ daily run (N-1, A-3, A-4)

def attention_items(ctx: Ctx) -> list[render.Attention]:
    out: list[render.Attention] = []
    for mr in sorted(ctx.open_mrs(), key=lambda m: m.ready_at):
        f = ctx.facts(mr)
        if f.plan.undeclared:
            out.append(render.Attention(ref(mr), f"undeclared destroy ({len(f.plan.undeclared)} resource), "
                                                 "request information"))
        elif ctx.open_escalation(mr):
            out.append(render.Attention(ref(mr), "escalated, still open"))
        elif f.max_risk in ("Critical", "High"):
            out.append(render.Attention(ref(mr), f"{f.max_risk.lower()} destroy, check what depends on it"))
        elif (reasons := ctx.bot_facts(mr).reasons):  # EXISTING-BOTS §6
            out.append(render.Attention(ref(mr), reasons[0][0].lower() + reasons[0][1:]))
    return out


def oldest(ctx: Ctx) -> tuple[MRState | None, str | None]:
    open_ = ctx.open_mrs()
    if not open_:
        return None, None
    o = min(open_, key=lambda m: m.ready_at)
    return o, render.duration(ctx.wait_minutes(o))


def morning_messages(ctx: Ctx, d: date) -> None:
    rec = ctx.s.days[d.isoformat()]
    master, secondary = rec.master, rec.secondary
    from ..domain import queue
    from .views import queue_item
    rows = [queue_item(ctx, mr) for mr in ctx.open_mrs()]
    for person, role in ((master, "master"), (secondary, "secondary")):
        if not person:
            continue
        t = tpl.effective(ctx, f"morning_dm_{role}")
        own, _, urgent, _ = queue.responsibilities(rows, person)
        active = queue.ranked([x for x in own + urgent if x.status.kind != "info_requested" and x.group != "merge"])
        oldest_active = max(active, key=lambda x: x.age_minutes, default=None)
        extra = {"queue": {"count": len(active),
                 "oldest": {"ref": oldest_active.ref, "wait": oldest_active.age_label,
                            "link": oldest_active.web_url} if oldest_active else None,
                 "attention": [{"ref": x.ref, "reason": x.reason, "link": x.web_url} for x in active[:3]]}}
        lines = tpl.render_message(ctx, t.id, extra)
        buttons = [b for b in tpl.buttons_for(ctx, t) if b.action != "handover" or secondary]
        if "slack_dm" in t.channels:
            send(ctx, person, f"morning_{role}", lines, buttons=buttons, dedupe_key=f"morning:{d}:{person}")
        if "email" in t.channels:
            send(ctx, person, f"morning_{role}", tpl.render_message(ctx, t.id, extra, mode="email"), channel="email",
                 dedupe_key=f"email:{d}:{person}")
    send(ctx, ctx.s.rotation.team_channel, "morning", tpl.render_message(ctx, "daily_channel_post"),
         channel="channel")
    who = " and ".join(ctx.s.name(p) for p in (master, secondary) if p) or "nobody (understaffed)"
    activity(ctx, "morning", f"Morning messages sent to {who}: Slack DM, channel and email.")


def daily_run(ctx: Ctx, d: date) -> None:
    key = f"daily:{ctx.s.rotation.id}:{d.isoformat()}"
    if key in ctx.s.daily_runs or not ctx.is_workday(d):
        return
    ctx.s.daily_runs.append(key)
    if d.isoformat() not in ctx.s.days:
        planned = ctx.day(d)
        rec = planned.model_copy() if planned else DayRecord(date=d, master=None, secondary=None)
        ctx.s.days[d.isoformat()] = rec
        ctx.s.pins.pop(d.isoformat(), None)
        ctx.invalidate()
    rec = ctx.s.days[d.isoformat()]
    for p in ctx.ooo_on(d):
        if p in ctx.active_pool():
            activity(ctx, "skipped", f"{ctx.s.name(p)} is out today (calendar), skipped.")
    master, secondary = rec.master, rec.secondary
    for absent in ctx.ooo_on(d):
        if any(m.assignee == absent or ctx.followup(m) == absent or absent in m.reviewers for m in ctx.open_mrs()):
            move_open_mrs(ctx, absent, master, "handover")
    fresh: list[MRState] = []
    for mr in sorted(ctx.open_mrs(), key=lambda m: m.ready_at):
        if not ctx.taken_over(mr):
            continue  # watching: the older bot picked the reviewers (EXISTING-BOTS §2)
        cur = mr.assignee
        if cur is None:
            fresh.append(mr)
        elif cur not in (master, secondary) and not ctx.reviewed_by(mr, cur) and master:
            # A-4: an untouched MR from yesterday moves to today's master.
            person, reason, second = route(ctx, mr)
            if assign(ctx, mr, person, "carry_over" if reason == "rotation" else reason, second=second):
                activity(ctx, "assigned", f"{ref(mr)} carried over from {ctx.s.name(cur)} to {ctx.s.name(person)}.",
                         mr.id)
    for mr in fresh:
        person, reason, second = route(ctx, mr)
        if assign(ctx, mr, person, reason, second=second):
            activity(ctx, "assigned", f"{ref(mr)} assigned to {ctx.s.name(person)} ({reason.replace('_', ' ')}).",
                     mr.id)
        coach(ctx, mr)
        destroy_alert(ctx, mr)
    morning_messages(ctx, d)
    from .bots import purge_bodies
    purge_bodies(list(ctx.s.mrs.values()), ctx.now)  # raw bot notes: 30 days after the MR closes


def flush_arrivals(ctx: Ctx) -> None:
    """N-5. Send the first poll immediately, then one summary per recipient for the next ten minutes."""
    for person, start in list(ctx.s.batch_started.items()):
        if ctx.now < start + timedelta(minutes=10):
            continue
        del ctx.s.batch_started[person]
        ids = ctx.s.pending_arrivals.pop(person, [])
        items = [m for m in ctx.open_mrs() if m.id in ids and m.assignee == person and not ctx.reviewed_by(m, person)]
        if items:
            lines = render.new_mr_dm([(ref(m), m.title, facts_line(ctx, m)) for m in items])
            send(ctx, person, "new_mr_batch", lines, buttons=[Button(label="Open queue", action="open_queue")],
                 mr_ids=[m.id for m in items])


def advance_clock(ctx: Ctx, to: datetime) -> int:
    """Move the simulated clock forward, running each 08:45 that passes. Returns runs done."""
    to = to.astimezone(ctx.tz)
    if to < ctx.now:
        raise ActionError(400, "The demo clock only moves forward. Use Reset to start over.")
    for due in sorted(set(start + timedelta(minutes=10) for start in ctx.s.batch_started.values())):
        if ctx.now <= due <= to:
            ctx.s.now = due
            flush_arrivals(ctx)
    runs = 0
    d = ctx.today
    while d <= to.date():
        digest_at = datetime.combine(d, datetime.min.time(), ctx.tz).replace(hour=8, minute=30)
        if d.weekday() == 0 and ctx.now <= digest_at <= to and ctx.s.rotation.monday_digest:
            from .workday import monday_digest
            ctx.s.now = digest_at
            monday_digest(ctx)
        t = ctx.notify_time(d)
        if ctx.is_workday(d) and ctx.now <= t <= to and f"daily:{ctx.s.rotation.id}:{d}" not in ctx.s.daily_runs:
            ctx.s.now = t
            daily_run(ctx, d)
            runs += 1
        d += timedelta(days=1)
    ctx.s.now = to
    notify.retry_due(ctx)  # webhook retries and rate-limited posts whose time has come (N-14)
    ctx.invalidate()
    return runs


# ------------------------------------------------------------------ rotation changes (ROT-5, ROT-6, ROT-9)

def _horizon(ctx: Ctx, days: int = 14) -> list[date]:
    return workdays(ctx.today, ctx.today + timedelta(days=days), ctx.holidays, ctx.s.rotation.working_days)


def plan_snapshot(ctx: Ctx, extra: Iterable[date] = ()) -> dict[date, tuple[str | None, str | None]]:
    out = {}
    for d in sorted(set(_horizon(ctx)).union(extra)):
        rec = ctx.day(d)
        out[d] = (rec.master, rec.secondary) if rec else (None, None)
    return out


def notify_plan_changes(ctx: Ctx, before: dict[date, tuple[str | None, str | None]], by: str,
                        skip: set[str] | None = None) -> list[str]:
    """DM everyone whose duty changed in the next two weeks. Returns who was told."""
    ctx.invalidate()
    after = plan_snapshot(ctx, before)
    distant = False
    changes: dict[str, list[str]] = {}
    for d, (m1, s1) in after.items():
        m0, s0 = before.get(d, (None, None))
        if (m0, s0) == (m1, s1):
            continue
        # A reply is valid for one uninterrupted assignment only.
        for role, old, new in (("primary", m0, m1), ("backup", s0, s1)):
            if old and old != new:
                key = f"{d}/{role}/{old}"
                ctx.s.confirmations.pop(key, None)
                ctx.s.availability_requests.pop(key, None)
                if key in ctx.s.declined_shifts:
                    ctx.s.declined_shifts.remove(key)
        rec = ctx.day(d)
        pin = " · pinned" if rec and rec.pinned else ""
        ctx.details.append(f"{fmt_day(d)}{pin}: {ctx.s.name(m0)} / {ctx.s.name(s0)} → "
                           f"{ctx.s.name(m1)} / {ctx.s.name(s1)}")
        for kind, pid in (("primary", m1), ("backup", s1)):
            if pid and pid in ctx.s.calendar_unreadable:
                status = "confirmed manually" if f"{d}/{kind}/{pid}" in ctx.s.confirmations else "unverified"
                ctx.details.append(f"{fmt_day(d)} · {ctx.s.name(pid)} calendar unreadable · {status}")
        if d > ctx.today + timedelta(days=14):
            distant = True
            continue
        for p, now_role in ((m1, "on duty"), (s1, "backup")):
            was = "on duty" if p == m0 else "backup" if p == s0 else None
            if p and was != now_role:
                changes.setdefault(p, []).append(f"{fmt_day(d)}: {now_role}")
        for p in (m0, s0):
            if p and p not in (m1, s1):
                changes.setdefault(p, []).append(f"{fmt_day(d)}: off duty")
    if distant:
        ctx.details.insert(0, "Duty notices cover the next 14 days only, through "
                           f"{fmt_day(ctx.today + timedelta(days=14))}. No later notices are scheduled.")
    for p, lines in changes.items():
        if skip and p in skip:
            continue
        send(ctx, p, "duty_change", render.duty_change_dm(by, lines))
    return [p for p in changes if not skip or p not in skip]


def move_open_mrs(ctx: Ctx, old: str | None, new: str | None, reason: str) -> int:
    if not old or old == new:
        return 0
    moved = 0
    covered: dict[str, list[str]] = {}
    absent = ctx.out_on(old, ctx.today)
    candidates = list(dict.fromkeys([new, *ctx.pair_today(), *ctx.active_pool()]))
    for mr in ctx.open_mrs():
        eligible = [p for p in candidates if p and queue.eligible_reviewer(
            p, mr.author, old, ctx.available(p, ctx.today))]
        cover = eligible[0] if eligible else None
        if mr.escalation and ctx.open_escalation(mr) and mr.escalation.owner == old:
            mr.events.append(Event(kind="followup", actor=old, at=ctx.now,
                                   note=f"Escalation follow-up · {ctx.s.name(old)} → {ctx.s.name(cover)}"))
            mr.escalation.owner = cover
            ctx.details.append(f"{ref(mr)} follow-up → {ctx.s.name(cover)}")
            if cover:
                send(ctx, cover, "escalation", [f"You now own follow-up for {ref(mr)}.", mr.escalation.note],
                     mr_ids=[mr.id])
        if not ctx.taken_over(mr):
            continue
        if mr.assignee == old:
            if not absent and ctx.reviewed_by(mr, old):
                ctx.details.append(f"{ref(mr)} stays with {ctx.s.name(old)} · already started")
                continue
            if not cover:
                ctx.details.append(f"{ref(mr)} has no eligible cover")
                continue
            if assign(ctx, mr, cover, reason):
                mr.reviewers = eligible[:2]
                moved += 1
                if absent:
                    covered.setdefault(cover, []).append(mr.id)
                ctx.details.append(f"{ref(mr)} → {ctx.s.name(cover)}")
                mr_post(ctx, mr)
        elif mr.assignee and old in mr.reviewers and absent:
            mr.reviewers = [mr.assignee, *[p for p in eligible if p != mr.assignee][:1]]
            ctx.details.append(f"{ref(mr)} reviewers → {reviewers_text(ctx, mr)}")
            mr_post(ctx, mr)
    for person, ids in covered.items():
        refs = ", ".join(ref(ctx.s.mrs[i]) for i in ids)
        send(ctx, person, "handover", [f"You cover {ctx.s.name(old)} on {refs}."], mr_ids=ids)
    return moved


def set_day(ctx: Ctx, d: date, master: str | None, secondary: str | None, source: str, reason: str, by: str,
            *, recalculate: bool = False) -> None:
    if d < ctx.today:
        raise ActionError(400, "Past days can't change.")
    if not ctx.is_workday(d):
        raise ActionError(400, f"{fmt_day(d)} is not a working day.")
    if d > ctx.today + timedelta(days=120):
        raise ActionError(400, "Choose a date in the 120-day schedule.")
    for person in (master, secondary):
        if person and ctx.out_on(person, d):
            raise ActionError(400, f"{ctx.s.name(person)} is out on {fmt_day(d)}.")
    if master and master == secondary:
        secondary = rotation.next_available(ctx.active_pool(), master, d, ctx.available, exclude=[master])
    previous = ctx.s.pins.get(d.isoformat()) or ctx.s.days.get(d.isoformat())
    anchor = None
    if previous:
        anchor = previous.anchor if previous.local else previous.secondary or previous.master
    rec = DayRecord(date=d, master=master, secondary=secondary, source=source, pinned=True, reason=reason,
                    local=not recalculate, anchor=anchor, resume=anchor, updated_by=by, updated_at=ctx.now)
    if d == ctx.today and d.isoformat() in ctx.s.days:
        old = ctx.s.days[d.isoformat()]
        ctx.s.days[d.isoformat()] = rec
        move_open_mrs(ctx, old.master, master, "manual")
    else:
        ctx.s.pins[d.isoformat()] = rec
    ctx.invalidate()


def handover(ctx: Ctx, actor: str, role: str, out_today: bool = False) -> str:
    rec = ctx.today_record()
    if rec is None or rec.master is None:
        raise ActionError(400, "Nobody is on duty today.")
    if role == "engineer" and actor != rec.master:
        raise ActionError(403, "Only the person on duty today can hand over.")
    before = plan_snapshot(ctx)
    old = rec.master
    if out_today:
        ctx.s.ooo.append(OutOfOffice(id=ctx.s.next_id("ooo"), person=old, start=ctx.today, end=ctx.today,
                                     title="Out today (handed over)", source="manual"))
    plan = rotation.handover(ctx.plan_for(ctx.today), ctx.active_pool(),
                             lambda p, d: ctx.available(p, d) and p != old, reason=f"{ctx.s.name(old)} handed over")
    # ROT-5 / DW-21. Cover the rest of this day without advancing the automatic sequence twice.
    resume = rec.resume if rec.local else rec.secondary or rec.master
    new_rec = DayRecord(date=ctx.today, master=plan.master, secondary=plan.secondary, source="handover", pinned=True,
                        local=True, anchor=resume, resume=resume,
                        reason=plan.reason, updated_by=actor, updated_at=ctx.now)
    ctx.s.days[ctx.today.isoformat()] = new_rec
    ctx.details.append(f"{ctx.s.name(plan.master)} on duty · {ctx.s.name(plan.secondary)} backup")
    moved = move_open_mrs(ctx, old, plan.master, "handover")
    for p, lines in render.handover_dms(ctx.s.name(old), ctx.s.name(plan.master),
                                        ctx.s.name(plan.secondary) if plan.secondary else None, moved).items():
        pid = next((x for x in (old, plan.master, plan.secondary) if x and ctx.s.name(x) == p), None)
        if pid and pid == plan.master:
            t = tpl.effective(ctx, "handover_notice")
            lines = tpl.render_message(ctx, t.id, {"handover": {"from": ctx.s.name(old), "to": ctx.s.name(pid),
                                                                "moved": moved}})
            send(ctx, pid, "handover", lines, buttons=tpl.buttons_for(ctx, t))
        elif pid:
            send(ctx, pid, "handover", lines)
    post_channel(ctx, "handover", f"Handover: @{plan.master} is on duty for the rest of today"
                 f"{f', @{plan.secondary} is backup' if plan.secondary else ''}.")
    notify_plan_changes(ctx, before, ctx.s.name(actor), skip={old, *(p for p in (plan.master, plan.secondary) if p)})
    audit(ctx, actor, role, "rotation.handover", "day", ctx.today.isoformat(),
          f"{ctx.s.name(old)} handed today to {ctx.s.name(plan.master)}",
          {"master": old, "secondary": rec.secondary}, {"master": plan.master, "secondary": plan.secondary})
    activity(ctx, "handover", f"{ctx.s.name(old)} handed over: {ctx.s.name(plan.master)} is on duty, "
             f"{ctx.s.name(plan.secondary)} is backup. {moved} MRs moved.")
    return f"{ctx.s.name(plan.master)} is on duty now, {ctx.s.name(plan.secondary)} is backup."


def reassign_day(ctx: Ctx, d: date, master: str | None, secondary: str | None, actor: str, role: str) -> str:
    for p in (master, secondary):
        if p and p not in ctx.active_pool():
            raise ActionError(400, f"{p} is not in the pool.")
    old = ctx.day(d)
    before = plan_snapshot(ctx, [d])
    set_day(ctx, d, master, secondary, "override", f"Set by {ctx.s.name(actor)}", actor)
    new = ctx.day(d)
    told = notify_plan_changes(ctx, before, ctx.s.name(actor))
    audit(ctx, actor, role, "rotation.reassign", "day", d.isoformat(),
          f"{fmt_day(d)}: {ctx.s.name(new.master if new else None)} on duty, "
          f"{ctx.s.name(new.secondary if new else None)} backup",
          {"master": old.master if old else None, "secondary": old.secondary if old else None},
          {"master": new.master if new else None, "secondary": new.secondary if new else None})
    activity(ctx, "override", f"{ctx.s.name(actor)} set {fmt_day(d)}: {ctx.s.name(master)} on duty. "
             f"{len(told)} people told.")
    return f"{fmt_day(d)} saved and pinned. {len(told)} people notified."


def swap_days(ctx: Ctx, a: date, b: date, actor: str, role: str, source: str = "swap") -> str:
    ra, rb = ctx.day(a), ctx.day(b)
    if ra is None or rb is None:
        raise ActionError(400, "Both days must be working days.")
    if a == b or (ra.master, ra.secondary) == (rb.master, rb.secondary):
        raise ActionError(400, "Choose dates with different assignments.")
    before = plan_snapshot(ctx, ctx.future)
    pa, pb = (ra.master, ra.secondary), (rb.master, rb.secondary)
    set_day(ctx, a, pb[0], pb[1], source, f"Swapped with {fmt_day(b)}", actor)
    set_day(ctx, b, pa[0], pa[1], source, f"Swapped with {fmt_day(a)}", actor)
    told = notify_plan_changes(ctx, before, ctx.s.name(actor))
    audit(ctx, actor, role, "rotation.swap", "day", f"{a}/{b}", f"Swapped {fmt_day(a)} and {fmt_day(b)}",
          {a.isoformat(): list(pa), b.isoformat(): list(pb)}, {a.isoformat(): list(pb), b.isoformat(): list(pa)})
    activity(ctx, "override", f"{ctx.s.name(actor)} swapped {fmt_day(a)} and {fmt_day(b)}.")
    return f"Swapped {fmt_day(a)} and {fmt_day(b)}. {len(told)} people notified."


def mark_out(ctx: Ctx, person: str, start: date, end: date, actor: str, role: str, title: str = "") -> str:
    require_person(ctx, person)
    if role == "engineer" and person != actor:
        raise ActionError(403, "Engineers can only mark themselves out.")
    if end < start:
        raise ActionError(400, "The end date is before the start date.")
    before = plan_snapshot(ctx, ctx.future)
    ctx.s.ooo.append(OutOfOffice(id=ctx.s.next_id("ooo"), person=person, start=start, end=end,
                                 title=title or "Out of office (set in MergeDuty)", source="manual"))
    ctx.invalidate()
    rec = ctx.today_record()
    if rec and start <= ctx.today <= end and person in (rec.master, rec.secondary):
        plan = rotation.replace_person(ctx.plan_for(ctx.today), person, ctx.active_pool(), ctx.available,
                                       f"{ctx.s.name(person)} out")
        ctx.s.days[ctx.today.isoformat()] = DayRecord(date=ctx.today, master=plan.master, secondary=plan.secondary,
                                                      source=plan.source, pinned=True, reason=plan.reason,
                                                      updated_by=actor, updated_at=ctx.now)
    if start <= ctx.today <= end:
        move_open_mrs(ctx, person, ctx.pair_today()[0], "handover")
    for k, pin in list(ctx.s.pins.items()):
        d = date.fromisoformat(k)
        if start <= d <= end and person in (pin.master, pin.secondary):
            p = rotation.replace_person(rotation.DayPlan(d, pin.master, pin.secondary, pin.source, True), person,
                                        ctx.active_pool(), ctx.available, f"{ctx.s.name(person)} out")
            ctx.s.pins[k] = pin.model_copy(update={"master": p.master, "secondary": p.secondary})
    span = fmt_day(start) if start == end else f"{fmt_day(start)} to {fmt_day(end)}"
    if actor != person:
        send(ctx, person, "out", render.out_dm(ctx.s.name(person), fmt_day(start), fmt_day(end), ctx.s.name(actor)))
    told = notify_plan_changes(ctx, before, ctx.s.name(actor), skip={person})
    manager = next((p.id for p in ctx.s.people if p.role == "manager"), None)
    if role == "engineer" and manager:
        send(ctx, manager, "self_change", [f"{ctx.s.name(person)} marked themselves out {span}."])
    audit(ctx, actor, role, "people.mark_out", "person", person, f"{ctx.s.name(person)} out {span}",
          None, {"start": start.isoformat(), "end": end.isoformat()})
    activity(ctx, "out", f"{ctx.s.name(person)} marked out {span} by {ctx.s.name(actor)}.")
    return f"{ctx.s.name(person)} is out {span}. {len(told)} people notified."


def _exchange(ctx: Ctx, requester: str, a: date, other: str, b: date,
              offered: SwapRequest | None = None) -> tuple[str, str]:
    """Run on a disposable schedule when proposing, on the current schedule when accepting."""
    if a == b or a < ctx.today or b < ctx.today or requester == other:
        raise ActionError(400, "Choose two different people and distinct, non-past dates.")
    before = plan_snapshot(ctx, ctx.future)

    def replace(d: date, person: str, into: str, expected: str | None) -> tuple[str, str | None, str | None]:
        rec = ctx.day(d)
        if not rec or person not in (rec.master, rec.secondary):
            raise ActionError(409, f"{ctx.s.name(person)} no longer holds a shift on {fmt_day(d)}.")
        slot = "on duty" if rec.master == person else "backup"
        if expected and expected != slot:
            raise ActionError(409, "The offered role changed. Request a new swap.")
        if not ctx.available(into, d):
            raise ActionError(400, f"{ctx.s.name(into)} is unavailable on {fmt_day(d)}.")
        if rec.master == into:
            raise ActionError(400, f"{ctx.s.name(into)} is already on duty on {fmt_day(d)}.")
        return slot, into if rec.master == person else rec.master, into if rec.secondary == person else rec.secondary

    left, ma, sa = replace(a, requester, other, offered.requester_role if offered else None)
    right, mb, sb = replace(b, other, requester, offered.other_role if offered else None)
    ctx.details.append(f"{ctx.s.name(requester)} · {fmt_day(a)} ({left}) ↔ "
                       f"{ctx.s.name(other)} · {fmt_day(b)} ({right})")
    for day, master, backup in ((a, ma, sa), (b, mb, sb)):
        set_day(ctx, day, master, backup, "swap", f"Swap accepted by {ctx.s.name(other)}", other)
    notify_plan_changes(ctx, before, ctx.s.name(other))
    return left, right


def request_swap(ctx: Ctx, requester: str, my_date: date, other: str, other_date: date) -> str:
    shifts = {(requester, my_date), (other, other_date)}
    if any(s.state == "pending" and {(s.requester, s.requester_date), (s.other, s.other_date)} == shifts
           for s in ctx.s.swaps):
        raise ActionError(409, "This swap is already pending.")
    proposed = Ctx(ctx.s.model_copy(deep=True), ctx.sample, {})
    proposed.preview = True
    left, right = _exchange(proposed, requester, my_date, other, other_date)
    ctx.details.extend(proposed.details)
    req = SwapRequest(id=ctx.s.next_id("swap"), requester=requester, requester_date=my_date, other=other,
                      other_date=other_date, at=ctx.now, requester_role=left, other_role=right)
    ctx.s.swaps.append(req)
    t = tpl.effective(ctx, "swap_request")
    lines = tpl.render_message(ctx, t.id, {"swap": {"requester": ctx.s.name(requester),
                                                   "their_day": f"{fmt_day(my_date)} ({left})",
                                                   "your_day": f"{fmt_day(other_date)} ({right})"}})
    buttons = tpl.buttons_for(ctx, t, swap_id=req.id)
    for b in buttons:
        if b.action.startswith("accept_swap"):
            b.style = "primary"
    send(ctx, other, "swap_request", lines, buttons=buttons)
    audit(ctx, requester, "engineer", "rotation.swap_request", "swap", req.id,
          f"{ctx.s.name(requester)} asked {ctx.s.name(other)} to swap {fmt_day(my_date)} for {fmt_day(other_date)}")
    return f"Swap request sent to {ctx.s.name(other)}."


def answer_swap(ctx: Ctx, swap_id: str, person: str, accept: bool) -> str:
    req = next((r for r in ctx.s.swaps if r.id == swap_id), None)
    if req is None or req.state != "pending":
        raise ActionError(404, "This swap request is no longer open.")
    if person != req.other:
        raise ActionError(403, "Only the person asked can answer.")
    if not accept:
        req.state = "declined"
        send(ctx, req.requester, "swap_answer", [f"{ctx.s.name(person)} declined the swap."])
        audit(ctx, person, "engineer", "rotation.swap_declined", "swap", req.id, "Swap declined")
        return "Declined."
    a, b = req.requester_date, req.other_date
    _exchange(ctx, req.requester, a, person, b, req)
    req.state = "accepted"
    send(ctx, req.requester, "swap_answer", [f"{ctx.s.name(person)} accepted: you swapped {fmt_day(a)} and "
                                             f"{fmt_day(b)}."])
    audit(ctx, person, "engineer", "rotation.swap_accepted", "swap", req.id,
          f"{ctx.s.name(req.requester)} and {ctx.s.name(person)} swapped {fmt_day(a)} and {fmt_day(b)}")
    activity(ctx, "override", f"{ctx.s.name(req.requester)} and {ctx.s.name(person)} swapped duty days.")
    return "Swap accepted. Both days are pinned."


# ------------------------------------------------------------------ MR actions (A-7, E-1..E-5, RK-5, L-7)

def take(ctx: Ctx, mr_id: str, actor: str, source: str = "dashboard") -> str:
    mr = get_mr(ctx, mr_id)
    if mr.state != "opened":
        raise ActionError(400, "This MR is closed.")
    require_taken_over(ctx, mr)
    if actor == mr.author:
        raise ActionError(400, "Authors cannot review their own work.")
    if mr.assignee != actor and not queue.eligible_reviewer(actor, mr.author, mr.assignee,
                                                          ctx.available(actor, ctx.today)):
        raise ActionError(400, "Only available reviewers in the rotation can take an MR.")
    if not assign(ctx, mr, actor, "manual", by=actor):
        return f"{ref(mr)} is already yours."
    activity(ctx, "assigned", f"{ctx.s.name(actor)} took {ref(mr)} ({source}).", mr.id)
    thread_update(ctx, mr, {"reviewer_changed": True, "reviewer": reviewers_text(ctx, mr)})
    return f"{ref(mr)} is yours. Reviewer set in GitLab."


def pass_mr(ctx: Ctx, mr_id: str, to: str, actor: str, role: str) -> str:
    mr = get_mr(ctx, mr_id)
    if mr.state != "opened":
        raise ActionError(400, "This MR is closed.")
    require_person(ctx, to)
    require_taken_over(ctx, mr)
    if role == "engineer" and mr.assignee != actor:
        raise ActionError(403, "You can only pass on MRs assigned to you.")
    if not queue.eligible_reviewer(to, mr.author, mr.assignee, ctx.available(to, ctx.today)):
        raise ActionError(400, "Choose an available reviewer other than the author.")
    prev = mr.assignee
    if not assign(ctx, mr, to, "manual", by=actor):
        return f"{ref(mr)} is already with {ctx.s.name(to)}."
    send(ctx, to, "new_mr", render.new_mr_dm([(ref(mr), mr.title, facts_line(ctx, mr))]) +
         [f"Passed on by {ctx.s.name(actor)}."], buttons=mr_buttons(ctx, mr), mr_ids=[mr.id])
    audit(ctx, actor, role, "mr.reassign", "mr", mr.id, f"{ref(mr)} from {ctx.s.name(prev)} to {ctx.s.name(to)}",
          {"assignee": prev}, {"assignee": to})
    activity(ctx, "assigned", f"{ctx.s.name(actor)} passed {ref(mr)} to {ctx.s.name(to)}.", mr.id)
    thread_update(ctx, mr, {"reviewer_changed": True, "reviewer": reviewers_text(ctx, mr)})
    return f"{ref(mr)} passed to {ctx.s.name(to)}."


def _decision(ctx: Ctx, mr: MRState, kind: str, actor: str, note: str, source: str, checked: bool = False) -> None:
    first_human = ctx.first_review(mr) is None
    mr.decisions.append(Decision(kind=kind, person=actor, at=ctx.now, note=note, source=source,
                                 checked_dependents=checked))
    mr.events.append(Event(kind="approval" if kind == "approve" else "comment", actor=actor, at=ctx.now, note=note))
    if first_human and mr.assignee is None and ctx.taken_over(mr):
        assign(ctx, mr, actor, "manual", by=actor)
    ctx.invalidate()


def request_info(ctx: Ctx, mr_id: str, actor: str, role: str, note: str = "", source: str = "dashboard") -> str:
    mr = get_mr(ctx, mr_id)
    f = ctx.facts(mr)
    missing = [field_label(m) for m in f.check.missing]
    undeclared = [c.address for c in f.plan.undeclared] if f.plan.found else []
    if undeclared:
        missing = [label for label in missing if label != field_label("expected_destroys")]
    if mr.author == actor:
        raise ActionError(400, "Authors cannot request information from themselves.")
    if ctx.question(mr):
        return f"Already waiting for {ctx.s.name(mr.author)} on {ref(mr)}. No reminder sent."
    mr.question_revision = ctx.evidence(mr)
    body = render.request_info_comment(mr.author, missing, undeclared, note or None)
    ctx.details.append(body)
    mr.comments.append(MRComment(at=ctx.now, author=MERGEDUTY, body=body))
    _decision(ctx, mr, "request_info", actor, note or "Information requested.", source)
    mr_post(ctx, mr)
    items = missing + [f"confirm the destroy of {a.split('.')[-2]}.{a.split('.')[-1]}" for a in undeclared]
    send(ctx, mr.author, "info_requested",
         [f"{ctx.s.name(actor)} asked for more on {ref(mr)} \"{mr.title}\":"] +
         [f"  {i}" for i in (items or [note or "see the comment on the MR"])] +
         [f"Template: {ctx.s.rotation.template_url}"], mr_ids=[mr.id])
    audit(ctx, actor, role, "mr.request_info", "mr", mr.id, f"Information requested on {ref(mr)}", None,
          {"note": note, "source": source})
    activity(ctx, "decision", f"{ctx.s.name(actor)} requested information on {ref(mr)}; "
             f"{ctx.s.name(mr.author)} was told.", mr.id)
    return f"Comment posted on {ref(mr)} and {ctx.s.name(mr.author)} was told."


def escalate(ctx: Ctx, mr_id: str, actor: str, role: str, note: str = "", source: str = "dashboard") -> str:
    mr = get_mr(ctx, mr_id)
    if ctx.open_escalation(mr):
        raise ActionError(400, f"{ref(mr)} is already escalated.")
    f = ctx.facts(mr)
    owner = queue.escalation_owner(ctx.pair_today(), actor)
    tagged = list(dict.fromkeys([mr.author, *f.owners]))
    mr.escalation = Escalation(owner=owner, opened_by=actor, opened_at=ctx.now, tagged=tagged,
                               note=note)
    _decision(ctx, mr, "escalate", actor, note or "Escalated to the area owners.", source)
    mr_post(ctx, mr)
    tags = " ".join(f"@{p}" for p in tagged)
    send(ctx, ctx.s.rotation.team_channel, "escalation",
         tpl.render_message(ctx, "escalation_post", {"escalation": {"owner": ctx.s.name(owner) if owner else None,
                                                                     "tagged": tags, "note": note or None}}, mr=mr),
         channel="channel", mr_ids=[mr.id])
    for p in dict.fromkeys([*f.owners, owner]):
        if p and p != actor:
            send(ctx, p, "escalation", [f"{ctx.s.name(actor)} escalated {ref(mr)} \"{mr.title}\" and tagged you."],
                 buttons=[Button(label="Open", action="open_mr", mr_id=mr.id, ref=ref(mr))], mr_ids=[mr.id])
    audit(ctx, actor, role, "mr.escalate", "mr", mr.id, f"Escalated {ref(mr)}", None,
          {"owner": owner, "tagged": tagged})
    activity(ctx, "escalation", f"{ctx.s.name(actor)} escalated {ref(mr)} to "
             f"{', '.join(ctx.s.name(o) for o in f.owners) or 'the team channel'}.", mr.id)
    follow = ctx.s.name(owner) if owner else "Team channel"
    mr.events.append(Event(kind="followup", actor=actor, at=ctx.now, note=f"Escalation follow-up · {follow}"))
    return f"{ref(mr)} escalated · Follow-up by {follow}"


def approve(ctx: Ctx, mr_id: str, actor: str, role: str, note: str = "", checked: bool = False,
            source: str = "dashboard") -> str:
    """Records the decision note only; the real approval happens in GitLab (E-1, A-8)."""
    mr = get_mr(ctx, mr_id)
    if ctx.facts(mr).critical and not checked:
        raise ActionError(422, "This change carries Critical risk. Tick \"I checked what depends on this\" first.")
    msg = note.strip() or "Dependencies checked."
    mr.events.append(Event(kind="dependency_check", actor=actor, at=ctx.now, note=msg))
    audit(ctx, actor, role, "mr.dependency_check", "mr", mr.id, f"Dependency note on {ref(mr)}", None,
          {"note": msg, "checked_dependents": checked, "source": source, "revision": ctx.evidence(mr)})
    activity(ctx, "decision", f"{ctx.s.name(actor)} recorded a dependency check on {ref(mr)}.", mr.id)
    return f"Check recorded on {ref(mr)}. GitLab approvals are unchanged."


def resolve_escalation(ctx: Ctx, mr_id: str, actor: str, role: str, outcome: str) -> str:
    mr = get_mr(ctx, mr_id)
    if not mr.escalation or mr.escalation.state != "open":
        raise ActionError(400, "No open escalation.")
    if not outcome.strip():
        raise ActionError(422, "Describe how the escalation was resolved.")
    mr.events.append(Event(kind="resolution", actor=actor, at=ctx.now, note=outcome.strip()))
    mr.escalation.state = "resolved"
    mr.escalation.resolved_at = ctx.now
    mr_post(ctx, mr)
    audit(ctx, actor, role, "mr.resolve_escalation", "mr", mr.id, f"Escalation on {ref(mr)} resolved",
          None, {"outcome": outcome})
    activity(ctx, "escalation", f"{ctx.s.name(actor)} resolved the escalation on {ref(mr)}.", mr.id)
    return "Escalation resolved."


def hint_feedback(ctx: Ctx, mr_id: str, actor: str, useful: bool) -> str:
    mr = get_mr(ctx, mr_id)
    mr.hint_feedback[actor] = useful
    return "Thanks. Hints learn from this." if useful else "Noted. Two \"not useful\" votes hide this hint."


# ------------------------------------------------------------------ people and pool (P-1..P-6)

def keep_next_days(ctx: Ctx, reason: str, n: int = 3) -> None:
    """ROTATION edge case 4: the next n working days after today stay as they are (pinned)."""
    for d in _horizon(ctx)[1:n + 1]:
        rec = ctx.day(d)
        if rec and d.isoformat() not in ctx.s.pins:
            ctx.s.pins[d.isoformat()] = rec.model_copy(update={"pinned": True, "reason": reason})
    ctx.invalidate()


def reorder_pool(ctx: Ctx, order: list[str], actor: str, role: str) -> str:
    """The pool order is the order people take duty in; each day's secondary leads the next day."""
    if sorted(order) != sorted(ctx.s.pool):
        raise ActionError(400, "The new order must list the same people.")
    before = plan_snapshot(ctx)
    old = list(ctx.s.pool)
    keep_next_days(ctx, "Kept when the pool order changed")
    ctx.s.pool = order
    ctx.invalidate()
    told = notify_plan_changes(ctx, before, ctx.s.name(actor))
    audit(ctx, actor, role, "pool.reorder", "rotation", ctx.s.rotation.id, "Pool order changed",
          {"pool": old}, {"pool": order})
    return f"Pool order saved. The next 3 working days stay fixed. {len(told)} people notified."


def set_active(ctx: Ctx, person: str, active: bool, actor: str, role: str) -> str:
    p = require_person(ctx, person)
    before = plan_snapshot(ctx)
    old = p.active
    if not active:
        lead, backup = ctx.pair_today()
        duty = "on duty" if person == lead else "backup" if person == backup else "off duty"
        count = sum(m.assignee == person for m in ctx.open_mrs())
        ctx.details.append(f"{p.display_name} stays {duty} today and keeps {count} open MRs. "
                           "Pinned shifts stay assigned.")
    p.active = active
    told = notify_plan_changes(ctx, before, ctx.s.name(actor))
    audit(ctx, actor, role, "people.active", "person", person,
          f"{ctx.s.name(person)} {'active' if active else 'paused'} in the pool", {"active": old}, {"active": active})
    return f"{ctx.s.name(person)} {'is back in' if active else 'is paused in'} the rotation. {len(told)} notified."


def add_person(ctx: Ctx, email: str, display_name: str, role_for: str, position: int | None, actor: str,
               role: str) -> str:
    email = email.strip().lower()
    if "@" not in email:
        raise ActionError(400, "Enter an email address.")
    pid = email.split("@")[0].replace(".", "-")
    if ctx.s.person(pid):
        raise ActionError(400, f"{email} is already here.")
    # Fake identity lookup: GitLab, Slack and calendar are matched from the email.
    person = Person(id=pid, display_name=display_name or pid.capitalize(), email=email, git_username=pid,
                    chat_user_id=f"UDEMO{pid.upper():0<6}"[:11], calendar_id=email, role=role_for,
                    team=ctx.s.rotation.id)
    ctx.s.people.append(person)
    first_day = None
    if role_for in ("engineer", "manager") and position is not None:
        keep_next_days(ctx, f"Kept when {person.display_name} joined")
        pos = max(0, min(position, len(ctx.s.pool)))
        before = plan_snapshot(ctx)
        ctx.s.pool.insert(pos, pid)
        notify_plan_changes(ctx, before, ctx.s.name(actor), skip={pid})
        first_day = next((fmt_day(d) for d in sorted(ctx.future) if ctx.future[d].master == pid), None)
    send(ctx, pid, "welcome", render.welcome_dm(person.display_name.split()[0], ctx.s.rotation.name, first_day))
    audit(ctx, actor, role, "people.add", "person", pid, f"Added {person.display_name} ({role_for})", None,
          person.model_dump())
    activity(ctx, "people", f"{ctx.s.name(actor)} added {person.display_name} to the team.")
    return f"{person.display_name} added. GitLab, Slack and calendar found from {email}."


def edit_person(ctx: Ctx, person: str, changes: dict[str, object], actor: str, role: str) -> str:
    p = require_person(ctx, person)
    allowed = {"display_name", "git_username", "chat_user_id", "calendar_id"}
    if role == "manager":
        allowed |= {"email", "team"}
    bad = set(changes) - allowed
    if bad:
        raise ActionError(403, f"You can't change: {', '.join(sorted(bad))}.")
    if "git_username" in changes and not str(changes["git_username"] or "").strip():
        raise ActionError(400, "A GitLab username is required.")
    before = {k: getattr(p, k) for k in changes}
    for k, v in changes.items():
        setattr(p, k, v)
    audit(ctx, actor, role, "people.edit", "person", person, f"Edited {p.display_name}", before, changes)
    return f"{p.display_name} saved."


def add_to_pool(ctx: Ctx, person: str, position: int | None, actor: str, role: str) -> str:
    """A signed-in engineer joins the rotation at a place in the order; the next 3 days stay (ROTATION 4)."""
    p = require_person(ctx, person)
    if person in ctx.s.pool:
        raise ActionError(400, f"{p.display_name} is already in the rotation.")
    before = plan_snapshot(ctx)
    keep_next_days(ctx, f"Kept when {p.display_name} joined")
    pos = len(ctx.s.pool) if position is None else max(0, min(position, len(ctx.s.pool)))
    ctx.s.pool.insert(pos, person)
    ctx.invalidate()
    notify_plan_changes(ctx, before, ctx.s.name(actor), skip={person})
    first_day = next((fmt_day(d) for d in sorted(ctx.future) if ctx.future[d].master == person), None)
    send(ctx, person, "welcome", render.welcome_dm(p.display_name.split()[0], ctx.s.rotation.name, first_day))
    audit(ctx, actor, role, "pool.add", "person", person, f"{p.display_name} joined the rotation at place {pos + 1}",
          None, {"position": pos + 1})
    activity(ctx, "people", f"{ctx.s.name(actor)} added {p.display_name} to the rotation.")
    return f"{p.display_name} is in the rotation{f'; first duty {first_day}' if first_day else ''}."


def set_manager(ctx: Ctx, person: str, on: bool, actor: str, role: str) -> str:
    p = require_person(ctx, person)
    if p.role == "author":
        raise ActionError(400, f"{p.display_name} is from another team and can't be a manager.")
    if not on and p.role == "manager" and sum(1 for x in ctx.s.people if x.role == "manager") == 1:
        raise ActionError(400, "Keep at least one manager: add another before removing this one.")
    before = p.role
    p.role = "manager" if on else "engineer"
    send(ctx, person, "role", [f"{ctx.s.name(actor)} made you a manager of {ctx.s.rotation.name} in MergeDuty."
                               if on else f"{ctx.s.name(actor)} removed your manager rights in MergeDuty."])
    audit(ctx, actor, role, "people.manager", "person", person,
          f"{p.display_name} {'is now a manager' if on else 'is no longer a manager'}", {"role": before},
          {"role": p.role})
    return f"{p.display_name} {'is now a manager' if on else 'is an engineer again'}."


def remove_from_pool(ctx: Ctx, person: str, actor: str, role: str) -> str:
    """P-6: history stays; future days are recomputed from tomorrow."""
    if person not in ctx.s.pool:
        raise ActionError(400, "Not in the pool.")
    before = plan_snapshot(ctx, [date.fromisoformat(k) for k in ctx.s.pins])
    assigned = sum(m.assignee == person for m in ctx.open_mrs())
    if person in ctx.pair_today() or assigned:
        held = "on duty" if person == ctx.pair_today()[0] else "backup" if person == ctx.pair_today()[1] else "off duty"
        ctx.details.append(f"{ctx.s.name(person)} remains {held} today with {assigned} open MRs. "
                           "Arrange coverage before removal.")
    old = list(ctx.s.pool)
    ctx.s.pool.remove(person)
    for k, pin in list(ctx.s.pins.items()):
        if person in (pin.master, pin.secondary):
            d = date.fromisoformat(k)
            p = rotation.replace_person(rotation.DayPlan(d, pin.master, pin.secondary, pin.source, True), person,
                                        ctx.active_pool(), ctx.available, f"{ctx.s.name(person)} left the pool")
            ctx.s.pins[k] = pin.model_copy(update={"master": p.master, "secondary": p.secondary})
    told = notify_plan_changes(ctx, before, ctx.s.name(actor))
    audit(ctx, actor, role, "pool.remove", "person", person, f"{ctx.s.name(person)} left the pool",
          {"pool": old}, {"pool": ctx.s.pool})
    return f"{ctx.s.name(person)} removed from the pool. History kept. {len(told)} notified."


def duty_days_left_this_month(ctx: Ctx, person: str) -> list[date]:
    return sorted(d for d, r in ctx.future.items()
                  if d.month == ctx.today.month and d.year == ctx.today.year and person in (r.master, r.secondary))


def leave_on_deactivate(ctx: Ctx, person: str, actor: str, role: str) -> str:
    """Research 8 Dec: deactivating someone also takes them out of the pool; their duty days move to the next people
    and those people are told. Reactivating does not put them back (the manager turns "In the rotation" on)."""
    name = ctx.s.name(person).split()[0]
    if person not in ctx.s.pool:
        return f"{name} can't sign in after this. Their history stays."
    days = duty_days_left_this_month(ctx, person)
    remove_from_pool(ctx, person, actor, role)
    if not days:
        return f"{name} has no duty days left this month and leaves the rotation."
    n = len(days)
    return (f"{name} has {n} duty day{'s' if n != 1 else ''} left this month; "
            "they move to the next people in the rotation.")


def reassign_person_mrs(ctx: Ctx, person: str, to: str | None, actor: str, role: str) -> str:
    target = to or ctx.pair_today()[0]
    if not target or person == target or not ctx.available(target, ctx.today):
        raise ActionError(400, "Choose a different, available reviewer in the rotation.")
    assigned = [m for m in ctx.open_mrs() if m.assignee == person]
    moved = []
    for m in assigned:
        if not ctx.taken_over(m) or not queue.eligible_reviewer(target, m.author, m.assignee,
                                                                ctx.available(target, ctx.today)):
            why = "GitLab controls assignment" if not ctx.taken_over(m) else "reviewer is author"
            ctx.details.append(f"{ref(m)} skipped · {why}")
        elif assign(ctx, m, target, "manual", by=actor):
            moved.append(m)
            ctx.details.append(f"{ref(m)} → {ctx.s.name(target)} · {m.title}")
    if not moved:
        raise ActionError(400, "No eligible MRs to move to this reviewer.")
    left = len(assigned) - len(moved)
    ctx.details.insert(0, f"{len(moved)} eligible · {left} skipped · {left} remaining with {ctx.s.name(person)}")
    if moved:
        send(ctx, target, "new_mr_batch",
             render.new_mr_dm([(ref(m), m.title, facts_line(ctx, m)) for m in moved]) +
             [f"Moved from {ctx.s.name(person)} by {ctx.s.name(actor)}."],
             buttons=[Button(label="Open queue", action="open_queue")], mr_ids=[m.id for m in moved])
    audit(ctx, actor, role, "mr.reassign_all", "person", person,
          f"{len(moved)} open MRs moved from {ctx.s.name(person)} to {ctx.s.name(target)}")
    return f"{len(moved)} MRs moved to {ctx.s.name(target)}."


def set_author_team(ctx: Ctx, person: str, team: str | None, actor: str, role: str) -> str:
    """Manual team for an author; overrides GitLab group membership. None clears it."""
    require_person(ctx, person)
    before = ctx.author_team(person)
    if team:
        ctx.s.author_teams[person] = team.strip()
    else:
        ctx.s.author_teams.pop(person, None)
    after = ctx.author_team(person)
    audit(ctx, actor, role, "people.team", "person", person, f"{ctx.s.name(person)}: team {after[0]} ({after[1]})",
          {"team": before[0], "source": before[1]}, {"team": after[0], "source": after[1]})
    return f"{ctx.s.name(person)} is in {after[0]} ({after[1]})."


# ------------------------------------------------------------------ owners, repos, settings

def _owner_impact(ctx: Ctx, repo: str, previous: list[ownership.OwnerRule]) -> None:
    paths = sorted({p for m in ctx.s.mrs.values() if m.repo == repo for p in m.changed_paths})
    current = ctx.owner_rules(repo)
    for path in paths:
        old = ownership.owners_for(path, previous).owners
        new = ownership.owners_for(path, current).owners
        if old != new:
            left = ", ".join(ctx.s.name(p) for p in old) or "Unowned"
            right = ", ".join(ctx.s.name(p) for p in new) or "Unowned"
            ctx.details.append(f"Path · {path} · {left} → {right}")
    ctx.details.insert(0, f"{len(ctx.details)} of {len(paths)} sample paths change owners")


def save_owner_rule(ctx: Ctx, repo: str, pattern: str, owners: list[str], override: bool, rule_id: str | None,
                    actor: str, role: str) -> str:
    if not pattern.strip() or not owners:
        raise ActionError(400, "A pattern and at least one owner are needed.")
    ctx.repo(repo)
    previous = ctx.owner_rules(repo)
    pattern = pattern.strip().lstrip("/")
    if rule_id:
        r = next((x for x in ctx.s.portal_owners if x.id == rule_id and x.repo == repo), None)
        if r is None:
            raise ActionError(404, "Rule not found.")
        before = r.model_dump(mode="json")
        r.pattern, r.owners, r.override, r.updated_by, r.updated_at = pattern, owners, override, actor, ctx.now
        audit(ctx, actor, role, "owners.edit", "owner_rule", r.id, f"{pattern} → {', '.join(owners)}", before,
              r.model_dump(mode="json"))
        _owner_impact(ctx, repo, previous)
        return "Rule saved."
    r = PortalOwnerRule(id=ctx.s.next_id("own"), repo=repo, pattern=pattern.strip().lstrip("/"), owners=owners,
                        override=override, updated_by=actor, updated_at=ctx.now)
    ctx.s.portal_owners.append(r)
    _owner_impact(ctx, repo, previous)
    audit(ctx, actor, role, "owners.add", "owner_rule", r.id, f"{repo}: {r.pattern} → {', '.join(owners)}", None,
          r.model_dump(mode="json"))
    return "Rule added. CODEOWNERS in GitLab is not changed."


def delete_owner_rule(ctx: Ctx, rule_id: str, actor: str, role: str) -> str:
    r = next((x for x in ctx.s.portal_owners if x.id == rule_id), None)
    if r is None:
        raise ActionError(404, "Rule not found.")
    previous = ctx.owner_rules(r.repo)
    ctx.s.portal_owners.remove(r)
    _owner_impact(ctx, r.repo, previous)
    audit(ctx, actor, role, "owners.delete", "owner_rule", r.id, f"Removed {r.pattern}", r.model_dump(mode="json"))
    return "Rule removed."


def test_repo(project_path: str, token_ref: str) -> tuple[bool, str]:
    """Fake GitLab connection check (R-1). A real check reads the project with the token."""
    if not token_ref.strip() or "bad" in token_ref.lower() or "/" not in project_path.strip("/"):
        return False, "Cannot read project: check the path and the token secret."
    return True, "Project readable. CODEOWNERS found. Last 20 MRs read."


def add_repo(ctx: Ctx, repo: RepoSettings, actor: str, role: str) -> str:
    ok, msg = test_repo(repo.project_path, repo.token_ref)
    if not ok:
        raise ActionError(400, msg)
    if any(r.id == repo.id for r in ctx.s.repos):
        raise ActionError(400, "A repository with this id exists.")
    base = ctx.s.repos[0] if ctx.s.repos else None
    if base and not repo.area_rules:
        repo.area_rules, repo.env_rules = list(base.area_rules), list(base.env_rules)
    ctx.s.repos.append(repo)
    audit(ctx, actor, role, "repos.add", "repo", repo.id, f"Added {repo.project_path}"
          f"{' in shadow mode' if repo.shadow_mode else ''}", None, repo.model_dump(mode="json"))
    return f"{repo.project_path} added{' in shadow mode: no comments or DMs yet' if repo.shadow_mode else ''}."


def update_repo(ctx: Ctx, repo_id: str, changes: dict[str, object], actor: str, role: str) -> str:
    repo = ctx.repo(repo_id)
    before = {k: _jsonable(getattr(repo, k)) for k in changes}
    data = repo.model_dump()
    data.update(changes)
    new = type(repo).model_validate(data)
    ctx.s.repos = [new if r.id == repo_id else r for r in ctx.s.repos]
    audit(ctx, actor, role, "repos.edit", "repo", repo_id, f"{repo.project_path}: {', '.join(changes)} changed",
          before, {k: _jsonable(getattr(new, k)) for k in changes})
    return f"{repo.project_path} saved. Areas and environments are recomputed for every MR."


def update_settings(ctx: Ctx, changes: dict[str, object], actor: str, role: str) -> str:
    rot = ctx.s.rotation
    if "name" in changes:
        name = changes["name"]
        if not isinstance(name, str) or not name.isprintable() or not 1 <= len(name.strip()) <= 60:
            raise ActionError(422, "Use a rotation name of 1 to 60 characters on one line.")
        changes = {**changes, "name": name.strip()}
    before = {k: getattr(rot, k) for k in changes if hasattr(rot, k)}
    data = rot.model_dump()
    data.update(changes)
    try:
        ctx.s.rotation = type(rot).model_validate(data)
    except ValueError as exc:
        raise ActionError(422, "Invalid rotation settings. Check the capacity and working hours.") from exc
    audit(ctx, actor, role, "settings.edit", "rotation", rot.id, f"Settings changed: {', '.join(changes)}",
          {k: _jsonable(v) for k, v in before.items()}, {k: _jsonable(v) for k, v in changes.items()})
    return "Settings saved."


def _jsonable(v: object) -> object:
    if isinstance(v, list):
        return [_jsonable(x) for x in v]
    return v.model_dump(mode="json") if hasattr(v, "model_dump") else v  # type: ignore[union-attr]


# ------------------------------------------------------------------ demo injection

def author_update(ctx: Ctx, mr_id: str, actor: str) -> str:
    """Demo an inbound description change. Never write the source repository."""
    from ..domain.plan_facts import parse_declared
    mr = get_mr(ctx, mr_id)
    question = ctx.question(mr)
    plan = ctx.facts(mr).plan
    if not question or not plan.found or not plan.undeclared or mr.state != "opened":
        raise ActionError(409, "No outstanding request about an undeclared plan change.")
    addresses = parse_declared(mr.description) + [c.address for c in plan.undeclared]
    mr.description += "\n## Expected destroys or replacements\n" + "\n".join(addresses)
    ctx.refresh(mr)
    text = f"{ctx.s.name(mr.author)} updated {ref(mr)} · declared {', '.join(addresses)}. Review the plan again."
    mr.events.append(Event(kind="author_update", actor=mr.author, at=ctx.now, note=text))
    send(ctx, mr.assignee or question.person, "author_update", [text], mr_ids=[mr.id],
         buttons=[Button(label="Open", action="open_mr", mr_id=mr.id)], dedupe_key=f"update:{mr.id}:{ctx.evidence(mr)}")
    mr_post(ctx, mr)
    audit(ctx, actor, "manager", "demo.author_update", "mr", mr.id, text)
    return text


def inject(ctx: Ctx, scenario: str, count: int) -> str:
    pool = [m for m in ctx.sample.inject_scenarios if m["scenario"] == scenario]
    used = {m.id for m in ctx.s.mrs.values() if m.injected}
    pool = [m for m in pool if f"{m['repo']}-{m['iid']}" not in used]
    if not pool:
        raise ActionError(400, f"No more '{scenario}' MRs to inject. Reset to reuse them.")
    added: list[MRState] = []
    for raw in pool[:count]:
        mr = MRState(id=f"{raw['repo']}-{raw['iid']}", repo=raw["repo"], iid=raw["iid"], title=raw["title"],
                     author=raw["author"], state="opened", created_at=ctx.now, ready_at=ctx.now,
                     description=raw["description"], changed_paths=raw["changed_paths"], ticket=raw["ticket"],
                     scenario=raw["scenario"], web_url=raw["web_url"], injected=True,
                     events=[Event(kind="opened", actor=raw["author"], at=ctx.now)],
                     labels=["review-effort::medium"],
                     bot=BotData(additions=40 * len(raw["changed_paths"]), deletions=8,
                                 files=len(raw["changed_paths"]), head_sha=f"{raw['iid']:x}0f", pushes=[ctx.now],
                                 committers=[raw["author"]], pipeline="running"))
        if scenario == "author-is-master":
            master = ctx.pair_today()[0]
            if master:
                mr.author = master
        ctx.s.mrs[mr.id] = mr
        added.append(mr)
    process_new(ctx, added)
    return f"{len(added)} MR{'s' if len(added) != 1 else ''} opened: {', '.join(ref(m) for m in added)}."


def flood(ctx: Ctx, count: int = 45) -> str:
    """Demo (queue round, 8 Dec): reopen `count` merged MRs, spread over repos, so the queue holds 40+ with a real
    mix of flags, envs, sizes and repos. Each keeps its plan and bot data; it is reviewed again from scratch.
    Demo reset undoes it."""
    merged = sorted((m for m in ctx.s.mrs.values() if m.state == "merged" and not m.injected),
                    key=lambda m: (m.repo, m.iid))
    if len(merged) < count:
        raise ActionError(400, "Not enough merged MRs to flood the queue. Reset the demo first.")
    step = len(merged) / count
    picked = [merged[int(i * step)] for i in range(count)]
    prev = ctx.today - timedelta(days=1)
    while not ctx.is_workday(prev):
        prev -= timedelta(days=1)
    last_day = ctx.notify_time(prev)
    for i, mr in enumerate(picked):
        mr.state, mr.merged_at, mr.injected = "opened", None, True
        # Spread over the last working day, so waits range from minutes to a full day of working hours.
        mr.ready_at = last_day + timedelta(minutes=11 * i)
        mr.assignments, mr.decisions, mr.escalation, mr.comments = [], [], None, []
        # DW-5. A new review cycle cannot inherit a merged revision’s approval or alert receipt.
        mr.alert_revision = mr.question_revision = None
        mr.alerted = False
        if mr.bot:
            mr.bot.approvals = []
            mr.bot.closed_at = None
        mr.events = [Event(kind="opened", actor=mr.author, at=mr.ready_at)]
    ctx.invalidate()
    process_new(ctx, picked)
    return f"Flooded the queue: {count} MRs reopened. Reset the demo to undo."


def move_duty(ctx: Ctx, a: date, b: date, role: str, actor: str, actor_role: str) -> str:
    """Rotation timeline drag: the on-duty person (or backup) of day `a` takes that role on day `b`, and `b`'s holder
    takes it on `a`. Both days are pinned; the people affected are told (ROT-5)."""
    if role not in ("master", "secondary"):
        raise ActionError(400, "Pick the on-duty person or the backup.")
    ra, rb = ctx.day(a), ctx.day(b)
    if ra is None or rb is None:
        raise ActionError(400, "Both days must be working days.")
    if a == b:
        raise ActionError(400, "Drop it on another day.")
    pa, pb = getattr(ra, role), getattr(rb, role)
    other = "secondary" if role == "master" else "master"
    if pa == pb:
        raise ActionError(400, "That role already has the same assignment on both dates.")
    if pb and pb == getattr(ra, other) and role == "secondary":
        raise ActionError(400, f"{ctx.s.name(pb)} is already on duty on {fmt_day(a)}.")
    if pa and pa == getattr(rb, other):
        raise ActionError(400, f"{ctx.s.name(pa)} is already on {fmt_day(b)}.")
    before = plan_snapshot(ctx, ctx.future)
    label = "on duty" if role == "master" else "backup"
    slot = "on-duty day" if role == "master" else "backup day"
    new_a = (pb, ra.secondary) if role == "master" else (ra.master, pb)
    new_b = (pa, rb.secondary) if role == "master" else (rb.master, pa)
    set_day(ctx, a, new_a[0], new_a[1], "swap", f"{slot.capitalize()} moved to {fmt_day(b)}", actor)
    set_day(ctx, b, new_b[0], new_b[1], "swap", f"{slot.capitalize()} moved from {fmt_day(a)}", actor)
    told = notify_plan_changes(ctx, before, ctx.s.name(actor))
    audit(ctx, actor, actor_role, "rotation.move", "day", f"{a}/{b}",
          f"{ctx.s.name(pa)}'s {slot} moved from {fmt_day(a)} to {fmt_day(b)}",
          {a.isoformat(): pa, b.isoformat(): pb}, {a.isoformat(): pb, b.isoformat(): pa})
    activity(ctx, "override", f"{ctx.s.name(actor)} moved {ctx.s.name(pa)}'s {slot} to {fmt_day(b)}.")
    return f"{ctx.s.name(pa)} is {label} on {fmt_day(b)} instead. {len(told)} people notified."
