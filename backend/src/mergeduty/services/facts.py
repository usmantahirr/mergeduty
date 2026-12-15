"""Derived facts per MR and rotation lookups, computed with the domain functions from state + sample data."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime, timedelta
from functools import cached_property
from zoneinfo import ZoneInfo

from ..config import bots_config, plan_summary_config
from ..domain import bots as dbots
from ..domain import calendar as cal
from ..domain import checklist, hints, owners, paths, plan_facts, rotation
from ..domain import plan_summary as dplan
from ..domain.render import SummaryInput
from .sample import Sample, mr_key
from .state import DayRecord, Event, MRState, State


@dataclass(frozen=True)
class MRFacts:
    areas: list[str]
    envs: list[str]
    plan: plan_facts.PlanFacts
    risks: list[plan_facts.RiskItem]
    check: checklist.CheckResult
    bot: checklist.BotReview
    ticket: dict[str, str] | None
    owners: list[str]
    features: hints.Features

    @property
    def max_risk(self) -> str | None:
        return plan_facts.max_risk(self.risks)

    @property
    def critical(self) -> bool:
        return self.max_risk == "Critical"


class Ctx:
    """One request's view of the world. Cheap to build; caches within the request."""

    def __init__(self, state: State, sample: Sample, cache: dict[str, MRFacts]) -> None:
        self.s = state
        self.sample = sample
        self._facts = cache
        self.tz = ZoneInfo(state.rotation.time_zone)
        self.preview = False
        self.details: list[str] = []  # extra lines an action wants to show in its preview
        self.holidays = set(sample.holidays)

    # ------------------------------------------------------------ time
    @property
    def now(self) -> datetime:
        return self.s.now.astimezone(self.tz)

    @property
    def today(self) -> date:
        return self.now.date()

    def is_workday(self, d: date) -> bool:
        return cal.is_workday(d, self.holidays, self.s.rotation.working_days)

    def next_workday(self, d: date) -> date:
        return cal.next_workday(d, self.holidays, self.s.rotation.working_days)

    def bm(self, a: datetime, b: datetime) -> int:
        return cal.business_minutes(a, b, self.holidays, self.tz, self.s.rotation.working_days)

    def notify_time(self, d: date) -> datetime:
        h, m = (int(x) for x in self.s.rotation.notify_at.split(":"))
        return datetime(d.year, d.month, d.day, h, m, tzinfo=self.tz)

    def in_working_hours(self, t: datetime) -> bool:
        t = t.astimezone(self.tz)
        return self.is_workday(t.date()) and self.notify_time(t.date()) <= t < datetime.combine(
            t.date(), cal.WORK_END, self.tz)

    # ------------------------------------------------------------ people and availability
    def active_pool(self) -> list[str]:
        return [p for p in self.s.pool if (pp := self.s.person(p)) and pp.active]

    def out_on(self, person: str, d: date) -> bool:
        return any(o.person == person and o.start <= d <= o.end for o in self.s.ooo)

    def ooo_on(self, d: date) -> list[str]:
        return [o.person for o in self.s.ooo if o.start <= d <= o.end]

    def available(self, person: str, d: date) -> bool:
        return person in self.active_pool() and self.is_workday(d) and not self.out_on(person, d)

    # ------------------------------------------------------------ rotation
    def day(self, d: date) -> DayRecord | None:
        """The plan for a working day: fixed record, pinned future day, or computed."""
        key = d.isoformat()
        if key in self.s.days:
            return self.s.days[key]
        if not self.is_workday(d):
            return None
        return self.future.get(d)

    @cached_property
    def future(self) -> dict[date, DayRecord]:
        """Working days after today, 120 days ahead, computed from today's secondary (ROT-10)."""
        start = max(date.fromisoformat(k) for k in self.s.days) if self.s.days else self.today - timedelta(days=1)
        cursor_rec = self.s.days.get(start.isoformat())
        cursor = (cursor_rec.resume if cursor_rec.local else cursor_rec.secondary) if cursor_rec else None
        dates = cal.workdays(start + timedelta(days=1), self.today + timedelta(days=120), self.holidays,
                             self.s.rotation.working_days)
        pinned = {date.fromisoformat(k): rotation.DayPlan(date.fromisoformat(k), v.master,
                                                          v.anchor if v.local else v.secondary, v.source,
                                                          True, v.reason)
                  for k, v in self.s.pins.items() if not v.local or v.anchor}
        res = rotation.compute_days(dates, self.active_pool(), cursor, self.available, pinned)
        out: dict[date, DayRecord] = {}
        for p in res.days:
            pin = self.s.pins.get(p.date.isoformat())
            if pin and pin.local:
                pin = pin.model_copy(update={"resume": p.secondary})
            out[p.date] = pin or DayRecord(date=p.date, master=p.master, secondary=p.secondary, source=p.source,
                                           pinned=p.pinned, reason=p.reason, skipped=list(p.skipped))
        return out

    def plan_for(self, d: date) -> rotation.DayPlan:
        rec = self.day(d)
        if rec is None:
            return rotation.DayPlan(d, None, None)
        return rotation.DayPlan(d, rec.master, rec.secondary, rec.source, rec.pinned, rec.reason)

    def today_record(self) -> DayRecord | None:
        return self.s.days.get(self.today.isoformat()) if self.is_workday(self.today) else None

    def pair_today(self) -> tuple[str | None, str | None]:
        rec = self.today_record()
        return (rec.master, rec.secondary) if rec else (None, None)

    def secondary_on(self, d: date) -> str | None:
        rec = self.day(d)
        return rec.secondary if rec else None

    # ------------------------------------------------------------ requesting teams
    def author_team(self, pid: str) -> tuple[str, str]:
        """(team, source): manual entry in People wins, then GitLab group membership, else Unassigned."""
        if pid in self.s.author_teams:
            return self.s.author_teams[pid], "manual"
        groups = self.s.gitlab_groups.get(pid, [])
        for tg in self.s.rotation.team_groups:
            if tg.group in groups:
                return tg.team, "GitLab group"
        p = self.s.person(pid)
        if p and pid in self.s.pool:
            return self.s.rotation.name, "rotation"
        return "Unassigned", "none"

    # ------------------------------------------------------------ MR facts
    def repo(self, repo_id: str):
        return next(r for r in self.s.repos if r.id == repo_id)

    def risk_rules(self) -> plan_facts.RiskRules:
        r = self.s.rotation.risk
        return plan_facts.RiskRules(tuple(r.protected_types), tuple(r.protected_addresses), tuple(r.stateful_types))

    def owner_rules(self, repo_id: str) -> list[owners.OwnerRule]:
        co = owners.parse_codeowners(self.sample.codeowners.get(repo_id, ""))
        portal = [owners.OwnerRule(p.pattern, tuple(p.owners), "portal", id=p.id, override=p.override)
                  for p in self.s.portal_owners if p.repo == repo_id]
        return owners.effective_rules(co, portal)

    def facts(self, mr: MRState) -> MRFacts:
        if mr.id in self._facts:
            return self._facts[mr.id]
        repo = self.repo(mr.repo)
        areas = paths.areas_for(mr.changed_paths, [paths.AreaRule(r.glob, r.area) for r in repo.area_rules])
        envs = paths.envs_for(mr.changed_paths, [paths.EnvRule(r.glob, r.env) for r in repo.env_rules])
        key = mr_key(mr.repo, mr.iid)
        declared = plan_facts.parse_declared(mr.description)
        # Source order (EXISTING-BOTS §8): the mergeduty-plan artifact, then the plan-summary note for the head
        # commit, then the diff ("estimated"). The sample marks pipelines whose plan job didn't produce an artifact.
        sig = self.sample.bots["signals"].get(key, {})
        pf = plan_facts.plan_facts(None if sig.get("plan_job_failed") else self.sample.plans.get(key), declared)
        ps = self.plan_summary(mr)
        if not pf.found and ps is not None and ps[1]:
            pf = plan_facts.summary_facts(dplan.changes(ps[0]), declared, ps[0].commit)
        if not pf.found and not repo.plan_job:
            est = self.sample.bots["signals"].get(key, {}).get("estimated_changes", [])
            pf = plan_facts.estimated_facts([(c["address"], c["type"], c["action"]) for c in est], declared,
                                            "no mergeduty-plan job in this repo yet")
        risks = plan_facts.rate_all(pf, envs, self.risk_rules())
        ticket = self.sample.tickets.get(mr.ticket) if mr.ticket else None
        chk = checklist.check(mr.description, self.s.rotation.required_fields, self.s.rotation.headings,
                              repo.ticket_key_pattern, ticket.get("body") if ticket else None)
        if "expected_destroys" in self.s.rotation.required_fields:
            chk = checklist.with_plan(chk, len(pf.undeclared))
        bot = checklist.parse_bot_notes(self.sample.review_bot_notes.get(key, []), repo.bot_usernames)
        own = owners.owners_for_paths(mr.changed_paths, self.owner_rules(mr.repo))
        feats = hints.features([c.type for c in pf.changes], areas, mr.changed_paths, [c.action for c in pf.changes],
                               mr.title)
        f = MRFacts(areas, envs, pf, risks, chk, bot, ticket, own, feats)
        self._facts[mr.id] = f
        return f

    @cached_property
    def past_mrs(self) -> list[hints.PastMR]:
        out = []
        for m in self.s.mrs.values():
            if m.state == "opened" or not m.decisions:
                continue
            first = m.decisions[0]
            final = m.decisions[-1].kind if len(m.decisions) > 1 else None
            f = self.facts(m)
            out.append(hints.PastMR(m.id, f"!{m.iid}", f.features, first.kind, final, first.note,
                                    first.at.isoformat(), hints.is_informative(first.kind, len(f.check.missing))))
        return out

    def hint(self, mr: MRState) -> hints.Hint | None:
        suppressed = frozenset(pid for pid in self._suppressed(mr))
        ready = mr.ready_at.isoformat()  # once, not per past MR (6,000 in the perf sample)
        past = [p for p in self.past_mrs if p.id != mr.id and p.decided_at < ready]
        return hints.best_hint(self.facts(mr).features, past, suppressed=suppressed)

    def _suppressed(self, mr: MRState) -> list[str]:
        # L-7: two "not useful" votes on this MR's hint stop it.
        votes = [v for v in mr.hint_feedback.values() if v is False]
        if len(votes) >= 2:
            h = hints.best_hint(self.facts(mr).features, [p for p in self.past_mrs if p.id != mr.id])
            return [h.past_id] if h else []
        return []

    def summary_input(self, mr: MRState) -> SummaryInput:
        f = self.facts(mr)
        t = f.ticket
        return SummaryInput(
            title=mr.title, areas=f.areas, envs=f.envs, plan_found=f.plan.found, plan_source=f.plan.source,
            plan_reason=f.plan.reason, review_verdict=self.bot_facts(mr).review_verdict if f.bot.found else None,
            counts=dict(f.plan.counts), destroyed=[c.address for c in f.plan.changes if c.action == "delete"],
            replaced=[c.address for c in f.plan.changes if c.action == "replace"],
            undeclared=[c.address for c in f.plan.undeclared], bot_found=f.bot.found, bot_parsed=f.bot.parsed,
            bot_counts=dict(f.bot.counts), bot_open=f.bot.open_count, bot_resolved=f.bot.resolved_count,
            ticket_key=mr.ticket, ticket_title=t["title"] if t else None, ticket_status=t["status"] if t else None,
            critical=[i.address for i in f.risks if i.level == "Critical"])

    # ------------------------------------------------------------ queue helpers
    def open_mrs(self) -> list[MRState]:
        return [m for m in self.s.mrs.values() if m.state == "opened"]

    def wait_minutes(self, mr: MRState) -> int:
        """Working minutes the MR has been open since it was ready (the queue's age column)."""
        return self.bm(mr.ready_at, self.now)

    def invalidate(self) -> None:
        """Call after changing days, pins, out-of-office, the pool or decisions."""
        for k in ("future", "past_mrs"):
            self.__dict__.pop(k, None)

    def refresh(self, mr: MRState) -> None:
        self._facts.pop(mr.id, None)
        self.invalidate()

    def evidence(self, mr: MRState) -> str:
        from hashlib import sha256
        f = self.facts(mr)
        data = (mr.bot.head_sha if mr.bot else "", mr.description, mr.ticket, f.ticket,
                f.plan.found, [(r.address, r.level) for r in f.risks], sorted(f.check.missing),
                sorted(c.address for c in f.plan.undeclared))
        return sha256(repr(data).encode()).hexdigest()

    def risk_key(self, mr: MRState) -> str:
        return f"risk:{mr.id}:{self.evidence(mr)}:{','.join(mr.reviewers)}"

    def followup(self, mr: MRState) -> str | None:
        if self.open_escalation(mr) and mr.escalation:
            return mr.escalation.owner
        if not self.taken_over(mr):
            return self.s.confirmations.get(self.risk_key(mr))
        return None

    def question(self, mr: MRState):
        last = next((d for d in reversed(mr.decisions) if d.kind == "request_info"), None)
        if not last or (mr.question_revision and mr.question_revision != self.evidence(mr)):
            return None
        if mr.bot and mr.bot.last_push and mr.bot.last_push > last.at:
            return None
        return last

    def first_review(self, mr: MRState):
        """Insights review (8 Dec): the first approval or request for information by a human who isn't the author.
        A drive-by comment doesn't count. Decisions made in MergeDuty count like the same action in GitLab."""
        bots = set(b for r in self.s.repos for b in r.bot_usernames)
        found = [e for e in mr.events if e.kind in ("approval", "changes_requested") and e.actor != mr.author
                 and e.actor not in bots and not any(d.kind == "approve" and d.source != "git"
                        and d.person == e.actor
                        and d.at == e.at and d.note == e.note for d in mr.decisions)]
        found += [Event(kind="approval" if d.kind == "approve" else "changes_requested", actor=d.person, at=d.at)
                  for d in mr.decisions if (d.kind == "request_info" or d.kind == "approve" and d.source == "git")
                  and d.person != mr.author]
        return min(found, key=lambda e: e.at) if found else None

    def reviewed_by(self, mr: MRState, person: str) -> bool:
        return any(e.actor == person and e.kind in ("comment", "approval", "changes_requested") for e in mr.events)

    # ------------------------------------------------------------ existing bots (EXISTING-BOTS.md)
    @cached_property
    def bots_cfg(self) -> dbots.BotsConfig:
        return bots_config()

    @cached_property
    def plan_cfg(self) -> dplan.PlanSummaryConfig:
        return plan_summary_config()

    def plan_summary(self, mr: MRState) -> tuple[dplan.PlanSummary, bool | None] | None:
        """The plan-summary bot's latest note and whether it planned the MR's head commit."""
        b = mr.bot
        if b is None or b.plan_summary is None:
            return None
        ps = b.plan_summary.to_domain()
        return ps, dplan.covers(ps.commit, b.head_sha)

    def env_order(self, mr: MRState) -> list[str]:
        """Settings › Areas and environments, in the order the rules list them."""
        return list(dict.fromkeys(r.env for r in self.repo(mr.repo).env_rules)) or list(
            dict.fromkeys(self.plan_cfg.environments.values()))

    def taken_over(self, mr: MRState) -> bool:
        return self.repo(mr.repo).mode == "taken_over"

    def reviewers(self, mr: MRState) -> list[str]:
        """The GitLab reviewers field: MergeDuty's assignee on taken-over repos, the older bot's picks otherwise."""
        if self.taken_over(mr):  # A-2: owner first, then the second reviewer
            if not mr.assignee:
                return []
            return [mr.assignee, *[r for r in mr.reviewers if r != mr.assignee][:1]]
        return list(mr.reviewers)

    def bot_facts(self, mr: MRState) -> dbots.BotFacts:
        b = mr.bot
        cfg = self.bots_cfg
        effort = dbots.review_effort(mr.labels, cfg.effort_label_scope)
        score = dbots.cm_score(mr.labels, cfg.cm_score_label)
        if b is None:
            return dbots.BotFacts(effort=effort, cm_score=score, cm_score_from="label" if score is not None else None)
        score_from = "label" if score is not None else ("note" if b.cm_score_note is not None else None)
        if score is None:
            score = b.cm_score_note  # addendum 267af06: the note's "Score: N/5" when the label is missing
        approvals = [dbots.Approval(a.person, a.at) for a in b.approvals]
        last_push = b.last_push
        approved = dbots.current_approvals(approvals, last_push)
        reset = dbots.approval_reset_by_push(approvals, last_push) if mr.state == "opened" else []
        committed = dbots.reviewers_who_committed([*self.reviewers(mr), *approved],
                                                  [c for c in b.committers if c != mr.author])
        stale = dbots.checked_before_push(b.cm_updated_at, last_push)
        covers = dbots.review_covers(b.review_sha, b.head_sha)
        repo = self.repo(mr.repo)
        two = repo.mode == "taken_over" and repo.two_systems_at is not None
        names = {p: self.s.name(p) for p in {*committed}}
        ps = self.plan_summary(mr)
        churn = dplan.churn_reason(ps[0].envs, self.plan_cfg.prod_like) if ps and ps[1] else None
        older = ps is not None and ps[1] is False
        return dbots.BotFacts(
            size=dbots.size(b.additions, b.deletions, cfg.size_limits),
            size_text=dbots.size_label(b.additions, b.deletions, b.files), approvals_given=len(approved),
            approvals_required=b.approvals_required, approved_by=tuple(approved), reset_by_push=tuple(reset),
            committed_reviewers=tuple(committed), effort=effort, cm_score=score, cm_score_from=score_from,
            cm_tickets=tuple(b.cm_tickets), cm_risk=b.cm_risk, cm_readable=b.cm_readable,
            cm_checklist=tuple(dbots.ChecklistLine(c.text, c.ticked) for c in b.cm_checklist)
            if b.cm_checklist is not None else None,
            cm_stale=stale, review_covers=covers, review_verdict=b.review_verdict, pipeline=b.pipeline,
            reasons=tuple(dbots.reasons(reset_by_push=reset, committed=committed, cm_stale=stale,
                                        review_covers=covers, two_systems=two, names=names, plan_churn=churn,
                                        plan_older=older)) if mr.state == "opened"
            else ())

    def open_escalation(self, mr: MRState) -> bool:
        return mr.escalation is not None and mr.escalation.state == "open"
