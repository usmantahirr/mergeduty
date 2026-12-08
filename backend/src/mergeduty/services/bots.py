"""Reading the existing bots' notes into BotData (EXISTING-BOTS §3, addendum 267af06).

Seeding (and later the GitLab poll) picks the latest note per bot and keeps its raw body; `apply_parsers` turns the
stored bodies into fields. `make reparse-bots` calls it again after a parser changes, with no GitLab calls.
Bodies are never logged.
"""

from __future__ import annotations

import re
from collections.abc import Sequence
from datetime import datetime

from ..domain import bots as dbots
from ..domain import plan_summary as dplan
from .state import BotData, ChecklistItem, MRState, PlanEnvModel, PlanRowModel, PlanSummaryModel, RawNote


def note_from(raw: dict) -> dbots.Note:  # type: ignore[type-arg]
    return dbots.Note(id=raw["id"], author=raw["author"], body=raw["body"], system=bool(raw.get("system")),
                      created_at=datetime.fromisoformat(raw["created_at"]),
                      updated_at=datetime.fromisoformat(raw.get("updated_at") or raw["created_at"]))


def keep_latest(bot: BotData, notes: Sequence[dbots.Note], cfg: dbots.BotsConfig,
                pcfg: dplan.PlanSummaryConfig | None = None) -> None:
    """Store the newest note of each bot (raw body) and read events from the system notes."""
    cm = dbots.latest_note(notes, cfg.change_management)
    review = dbots.latest_note(notes, cfg.code_review, cfg.summary_marker)
    plan = dbots.latest_note(notes, pcfg.usernames, re.escape(pcfg.heading)) if pcfg else None
    for key, n in (("change_management", cm), ("code_review", review), ("plan_summary", plan)):
        if n is not None:
            bot.raw[key] = RawNote(id=n.id, author=n.author, body=n.body, updated_at=n.updated_at)
    pushes = [e.at for e in dbots.system_events(notes) if e.kind == "push"]
    if pushes:
        bot.pushes = sorted(pushes)


def apply_parsers(bot: BotData, cfg: dbots.BotsConfig, ticket_pattern: str = r"[A-Z][A-Z0-9]+-\d+",
                  pcfg: dplan.PlanSummaryConfig | None = None) -> bool:
    """(Re)read the stored raw bodies into fields. Returns True if anything was read."""
    did = False
    if pcfg is not None and (pn := bot.raw.get("plan_summary")) is not None:
        ps = dplan.parse(pn.body, pcfg)
        bot.plan_summary = None if ps is None else PlanSummaryModel(
            note_id=pn.id, updated_at=pn.updated_at, commit=ps.commit, pipeline=ps.pipeline, source=ps.source,
            envs=[PlanEnvModel(env=e.env, label=e.label, readable=e.readable, job_url=e.job_url,
                               counts=dict(e.counts), outside_churn=e.outside_churn, churn_warning=e.churn_warning,
                               rows=[PlanRowModel(action=r.action, count=r.count, resource=r.resource)
                                     for r in e.rows],
                               addresses={k: list(v) for k, v in e.addresses.items()}) for e in ps.envs])
        pn.parser_version = dplan.PARSER_VERSION
        did = True
    if (cm := bot.raw.get("change_management")) is not None:
        r = dbots.read_cm_note(cm.body, ticket_pattern)
        bot.cm_note_id, bot.cm_updated_at = cm.id, cm.updated_at
        bot.cm_score_note, bot.cm_tickets, bot.cm_risk, bot.cm_readable = r.score, list(r.tickets), r.risk, r.readable
        bot.cm_checklist = [ChecklistItem(text=c.text, ticked=c.ticked) for c in r.checklist] if r.checklist else None
        cm.parser_version = dbots.PARSER_VERSION
        did = True
    if (rv := bot.raw.get("code_review")) is not None:
        bot.review_note_id = rv.id
        bot.review_sha = dbots.review_sha(rv.body, cfg.sha_marker)
        bot.review_verdict = dbots.verdict_line(rv.body, cfg.summary_marker)
        rv.parser_version = dbots.PARSER_VERSION
        did = True
    return did


def purge_bodies(mrs: Sequence[MRState], now: datetime) -> int:
    """Retention: drop raw bodies 30 days after the MR closes; the parsed fields stay."""
    n = 0
    for mr in mrs:
        b = mr.bot
        closed = mr.merged_at or (b.closed_at if b else None)
        if b and b.raw and dbots.body_expired(closed, now):
            b.raw = {}
            n += 1
    return n


def reparse_all(mrs: Sequence[MRState], cfg: dbots.BotsConfig, pcfg: dplan.PlanSummaryConfig | None = None) -> int:
    return sum(1 for mr in mrs if mr.bot and apply_parsers(mr.bot, cfg, pcfg=pcfg))
