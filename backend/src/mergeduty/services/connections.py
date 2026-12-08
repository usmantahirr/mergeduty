"""Connections screen (CX-1) for the demo: the fake integrations report from sample data and demo state into the
pure checks in domain/connections.py. The real integrations will fill the same inputs."""

from __future__ import annotations

import statistics
from dataclasses import dataclass
from datetime import datetime

from .. import schemas as S
from ..domain import connections as dc
from ..domain.checklist import parse_bot_notes
from . import notify
from .facts import Ctx
from .ops import ActionError, send


def _hhmm(t: datetime) -> str:
    return t.strftime("%H:%M")


@dataclass
class Stats:
    reviewed: int
    last_n: int
    median: float | None
    parsed: int
    unknown: list[str]
    unreadable: list[str]
    poll: datetime
    sync: datetime


def systems(ctx: Ctx) -> tuple[list[dc.Health], Stats]:
    now = ctx.now
    poll = now.replace(minute=now.minute - now.minute % 2, second=0)
    open_ = ctx.open_mrs()
    from ..config import settings
    from ..domain.gitlab_poll import token_scope_needed

    taken = [r for r in ctx.s.repos if r.mode == "taken_over"]
    watched_open = sum(1 for m in open_ if not ctx.taken_over(m))
    gl = dc.gitlab(len(ctx.s.repos), len(ctx.s.repos), len(open_) - watched_open, len(open_) - watched_open,
                   min((r.token_expires_on for r in ctx.s.repos if r.token_expires_on), default=None), ctx.today,
                   f"checked {_hhmm(poll)} · 180 ms", credential=settings.gitlab_credential,
                   scope=token_scope_needed(bool(taken)), host=settings.gitlab_url.split("//")[-1].replace(
                       "gitlab.com", "GitLab.com"), taken_over=len(taken), webhooks=settings.gitlab_webhooks)
    guard = dc.reviewer_picking(len(taken), len(ctx.s.repos) - len(taken),
                                [r.project_path for r in taken if r.two_systems_at], f"checked {_hhmm(poll)}")
    # Review bot: the last 20 MRs, how many it reviewed, how fast, and whether its comments parsed.
    last = sorted(ctx.s.mrs.values(), key=lambda m: m.ready_at)[-20:]
    reviewed, parsed, waits, unknown = 0, 0, [], []
    last_review = None
    for m in last:
        notes = [n for n in ctx.sample.review_bot_notes.get(f"{m.repo}!{m.iid}", [])
                 if datetime.fromisoformat(str(n["created_at"])) <= ctx.now]
        if not notes:
            continue
        reviewed += 1
        r = parse_bot_notes(notes, ctx.repo(m.repo).bot_usernames)
        if r.parsed:
            parsed += 1
        else:
            unknown.append(f"!{m.iid}")
        at = datetime.fromisoformat(str(notes[0]["created_at"]))
        waits.append(ctx.bm(m.ready_at, at))
        last_review = max(last_review or at, at)
    bot = dc.review_bot(reviewed, len(last), statistics.median(waits) if waits else None, parsed, unknown,
                        f"last review {_hhmm(last_review.astimezone(ctx.tz))}" if last_review else "no reviews yet")
    signed_in = [p for p in ctx.s.people if p.role in ("engineer", "manager")]
    mode = ctx.s.rotation.slack_mode
    if mode == "webhook":
        hooks = notify.webhook_views(ctx)
        sl = dc.slack_webhook([(h.label, bool(h.masked), h.last_delivery, h.failures_24h) for h in hooks],
                              sum(1 for d in ctx.s.deliveries if d.status == "dead"), "webhooks")
    elif mode == "off":
        sl = dc.slack_off()
    else:
        sl = dc.slack(True, True, ctx.s.rotation.team_channel, sum(1 for p in signed_in if p.chat_user_id),
                      len(signed_in), "connected · Socket Mode")
    emails = [m for m in ctx.s.messages if m.channel == "email" and m.at.astimezone(ctx.tz).date() == ctx.today]
    em = dc.email(len(emails), 0, f"last sent {_hhmm(emails[-1].at.astimezone(ctx.tz))}" if emails else "none today")
    pool = [p for p in ctx.s.pool if ctx.s.person(p)]
    unreadable = [ctx.s.name(p) for p in pool if p in ctx.s.calendar_unreadable]
    sync = now.replace(minute=0 if now.minute < 30 else 30, second=0)
    cal = dc.calendar(len(pool) - len(unreadable), len(pool), unreadable, f"synced {_hhmm(sync)}")
    linked = [m for m in open_ if m.ticket]
    ji = dc.jira(sum(1 for m in linked if m.ticket in ctx.sample.tickets), len(linked), f"checked {_hhmm(poll)}")
    ll = dc.llm(ctx.s.rotation.llm, 0, "templates only" if ctx.s.rotation.llm == "off" else f"checked {_hhmm(poll)}")
    ok = dc.okta("", "last sign-in 08:31")
    stats = Stats(reviewed, len(last), statistics.median(waits) if waits else None, parsed, unknown, unreadable,
                  poll, sync)
    from datetime import timedelta

    from ..domain.bots import PARSER_VERSION
    week = ctx.now - timedelta(days=7)
    with_bot = [m for m in ctx.s.mrs.values() if m.bot]
    last20 = sorted(with_bot, key=lambda m: m.ready_at)[-20:]
    facts = [ctx.bot_facts(m) for m in last20]
    seen = max((m.bot.cm_updated_at for m in with_bot if m.bot and m.bot.cm_updated_at and m.bot.cm_updated_at
                <= ctx.now), default=None)
    cm_week = [m for m in with_bot if m.bot and m.bot.cm_updated_at and week <= m.bot.cm_updated_at <= ctx.now]
    notes = dc.change_management(
        _hhmm(seen.astimezone(ctx.tz)) if seen and seen.date() == ctx.now.date() else
        (f"{seen.astimezone(ctx.tz).strftime('%a %H:%M')}" if seen else None),
        sum(1 for f in facts if f.cm_score is not None), sum(1 for f in facts if f.cm_score_from == "note"),
        len(last20), sum(1 for m in cm_week if m.bot and not m.bot.cm_readable), len(cm_week),
        sum(1 for m in with_bot if m.bot and m.bot.raw), f"parser v{PARSER_VERSION}")
    from ..domain.plan_summary import PARSER_VERSION as PLAN_VERSION
    with_plan = [m for m in with_bot if m.bot and m.bot.plan_summary]
    plan_week = [m for m in with_plan if m.bot and m.bot.plan_summary and week <= m.bot.plan_summary.updated_at
                 <= ctx.now]
    last_plan = max((m.bot.plan_summary.updated_at for m in with_plan if m.bot and m.bot.plan_summary
                     and m.bot.plan_summary.updated_at <= ctx.now), default=None)
    open_plan = [m for m in with_plan if m.state == "opened"]
    plan = dc.plan_summary_bot(
        _hhmm(last_plan.astimezone(ctx.tz)) if last_plan and last_plan.date() == ctx.now.date() else
        (last_plan.astimezone(ctx.tz).strftime("%a %H:%M") if last_plan else None),
        len(open_plan), sum(len(m.bot.plan_summary.envs) for m in plan_week if m.bot and m.bot.plan_summary),
        sum(1 for m in plan_week if m.bot and m.bot.plan_summary for e in m.bot.plan_summary.envs if not e.readable),
        sum(1 for m in open_plan if (p := ctx.plan_summary(m)) and p[1] is False), f"parser v{PLAN_VERSION}")
    return [gl, guard, bot, notes, plan, sl, em, cal, ji, ll, ok], stats


def connections_view(ctx: Ctx) -> S.ConnectionsView:
    items, st = systems(ctx)
    open_high = sum(1 for m in ctx.open_mrs() for f in ctx.facts(m).bot.findings if f.severity == "high"
                    and not f.resolved)
    daily_key = f"daily:{ctx.s.rotation.id}:{ctx.today}"
    sent_today = [m for m in ctx.s.messages if m.at.astimezone(ctx.tz).date() == ctx.today
                  and m.kind.startswith("morning")]
    jobs = [
        S.JobView(name=f"{ctx.s.rotation.notify_at} daily run", ok=daily_key in ctx.s.daily_runs,
                  last=f"ran {ctx.s.rotation.notify_at}" if daily_key in ctx.s.daily_runs else "not yet today",
                  note=f"{sum(1 for m in sent_today if m.channel == 'dm')} DMs, "
                       f"{sum(1 for m in sent_today if m.channel == 'channel')} channel post, "
                       f"{sum(1 for m in sent_today if m.channel == 'email')} emails sent"),
        S.JobView(name="GitLab check, every 2 min", ok=True, last=f"ran {_hhmm(st.poll)}",
                  note="0 errors today; only MRs updated since the last check are fetched"),
        S.JobView(name="Calendar sync, every 30 min", ok=not st.unreadable, last=f"ran {_hhmm(st.sync)}",
                  note=f"{len(st.unreadable)} calendars can't be read" if st.unreadable else "all readable"),
        S.JobView(name="Nightly backup", ok=True, last="ran 02:00", note="to storage; restore tested 1 Dec"),
    ]
    syncs = max(1, (ctx.now.hour * 60 + ctx.now.minute) // 30)
    errors = [S.ErrorView(time=_hhmm(st.sync), system="Calendar", count=syncs,
                          message=f"can't read {p.lower()}@example.com (404)") for p in st.unreadable]
    errors += [S.ErrorView(time="", system="Review bot", message=f"unknown layout on {r}, counted as comments", count=1)
               for r in st.unknown]
    med = st.median
    return S.ConnectionsView(
        banner=dc.banner(items),
        systems=[S.HealthView(key=h.key, name=h.name, role=h.role, status=h.status, when=h.when, action=h.action,
                              lines=[S.HealthLine(text=ln.text, ok=ln.ok) for ln in h.lines]) for h in items],
        bot=[S.Kpi(key="reviewed", label="MRs reviewed by the bot", value=f"{st.reviewed} / {st.last_n}",
                   tone="good" if st.reviewed == st.last_n else "warn"),
             S.Kpi(key="median", label="Median time to bot review (working)",
                   value=f"{round(med)} min" if med is not None else "n/a"),
             S.Kpi(key="parsed", label="Reviews parsed into severities", value=f"{st.parsed} / {st.reviewed}",
                   tone="good" if not st.unknown else "warn"),
             S.Kpi(key="open_high", label="High findings still open on open MRs", value=str(open_high),
                   tone="good" if not open_high else "warn")],
        jobs=jobs, errors=errors, slack=notify.delivery_view(ctx))


def test(ctx: Ctx, key: str, actor: str) -> str:
    items, _ = systems(ctx)
    h = next((x for x in items if x.key == key), None)
    if h is None:
        raise ActionError(404, "No such connection.")
    if key == "slack" and ctx.s.rotation.slack_mode == "off":
        raise ActionError(400, "Slack is off. Turn it on in Settings › Messages and modes.")
    if key in ("slack", "email"):
        m = send(ctx, actor, "connection_test", ["Test from Connections: MergeDuty can reach you."],
                 channel="dm" if key == "slack" else "email")
        d = next((x for x in ctx.s.deliveries if m and x.message_id == m.id), None)
        if d is not None and d.status != "sent":
            return f"Test DM failed: {d.error}. See Failed deliveries."
        return f"Test {'DM' if key == 'slack' else 'email'} sent to you. See Chat (demo)."
    return f"{h.name}: {h.lines[0].text}." if h.status != "warn" else f"{h.name} needs attention: {h.problems[-1]}."
