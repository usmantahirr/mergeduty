"""Build the demo state from sample-data/out: history up to Friday, then the 08:45 run on Monday 7 Dec."""

from __future__ import annotations

from datetime import date, datetime, timedelta
from typing import Any

from ..config import bots_config
from ..domain import bots as dbots
from ..domain.checklist import DEFAULT_HEADINGS
from ..domain.plan_facts import DEFAULT_PROTECTED_TYPES, DEFAULT_STATEFUL_TYPES
from . import ops
from .facts import Ctx
from .sample import Sample, mr_id
from .state import (
    ApprovalRecord,
    AreaRuleModel,
    Assignment,
    BotData,
    ChecklistItem,
    DayRecord,
    Decision,
    EnvRuleModel,
    Escalation,
    Event,
    MRState,
    OutOfOffice,
    Person,
    PortalOwnerRule,
    RepoSettings,
    RiskRulesModel,
    RotationSettings,
    State,
    TeamGroup,
)


def _dt(s: str) -> datetime:
    return datetime.fromisoformat(s)


def _bot_data(sig: dict[str, Any] | None) -> BotData | None:
    """Extract what we keep from GitLab and the bots' notes (EXISTING-BOTS §3, §5: fields only, no note bodies)."""
    if not sig:
        return None
    cfg = bots_config()
    cm = sig.get("cm_note") or {}
    rv = sig.get("review_note") or {}
    checklist = dbots.parse_checklist(cm.get("body", "")) if cm else None
    return BotData(
        additions=sig["additions"], deletions=sig["deletions"], files=sig["files"], head_sha=sig["head_sha"],
        pushes=[_dt(p) for p in sig["pushes"]], approvals_required=sig["approvals_required"],
        approvals=[ApprovalRecord(person=a["person"], at=_dt(a["at"])) for a in sig["approvals"]],
        committers=sig["committers"], pipeline=sig.get("pipeline"),
        cm_checklist=[ChecklistItem(text=c.text, ticked=c.ticked) for c in checklist] if checklist else None,
        cm_note_id=cm.get("id"), cm_updated_at=_dt(cm["updated_at"]) if cm.get("updated_at") else None,
        review_sha=dbots.review_sha(rv.get("body", ""), cfg.sha_marker) if rv else None,
        review_verdict=dbots.verdict_line(rv.get("body", ""), cfg.summary_marker) if rv else None,
        review_note_id=rv.get("id"))


def _mr(raw: dict[str, Any], sig: dict[str, Any] | None = None) -> MRState:
    decisions: list[Decision] = []
    d = raw.get("decision")
    if d:
        decisions.append(Decision(kind=d["kind"], person=d["person"], at=_dt(d["at"]), note=d.get("note", "")))
        if d.get("final") and d.get("final_at"):
            decisions.append(Decision(kind=d["final"], person=d["person"], at=_dt(d["final_at"]),
                                      note="Approved after the update."))
    events = [Event(kind="opened", actor=raw["author"], at=_dt(raw["created_at"]))]
    events += [Event(kind=e["kind"], actor=e["actor"], at=_dt(e["at"])) for e in raw.get("events", [])]
    merged = next((e.at for e in events if e.kind == "merged"), None)
    return MRState(
        id=mr_id(raw["repo"], raw["iid"]), repo=raw["repo"], iid=raw["iid"], title=raw["title"], author=raw["author"],
        state=raw["state"], created_at=_dt(raw["created_at"]), ready_at=_dt(raw["ready_at"]), merged_at=merged,
        description=raw["description"], changed_paths=raw["changed_paths"], ticket=raw.get("ticket"),
        scenario=raw.get("scenario", "normal"), web_url=raw["web_url"],
        assignments=[Assignment(person=a["person"], reason=a["reason"], at=_dt(a["at"]),
                                removed_at=merged) for a in raw.get("assignments", [])],
        events=events, decisions=decisions, coached=[",".join(sorted(raw.get("expected_missing", [])))]
        if raw["state"] != "opened" else [], reviewers=raw.get("reviewers", []), bot=_bot_data(sig),
        labels=list((sig or {}).get("labels", [])))


def build_state(sample: Sample) -> State:
    r = sample.rotation
    base = sample.repos[0]
    rotation = RotationSettings(
        id=r["id"], name=r["name"], time_zone=r["time_zone"], working_days=r["working_days"], notify_at=r["notify_at"],
        team_channel=r["team_channel"], holiday_calendar=r["holiday_calendar"],
        launched_on=date.fromisoformat(r["launched_on"]), overflow_max_open=r["overflow"]["max_open"],
        turnaround_target_minutes=r["turnaround_target_minutes"], required_fields=base["required_fields"],
        headings=base.get("headings") or DEFAULT_HEADINGS,
        risk=RiskRulesModel(protected_types=DEFAULT_PROTECTED_TYPES, stateful_types=DEFAULT_STATEFUL_TYPES))
    repos = [RepoSettings(
        id=x["id"], host=x["host"], project_path=x["project_path"], token_ref=x["token_ref"], label=x["label"],
        rotation=x["rotation"], bot_usernames=x["review_bot"]["usernames"],
        area_rules=[AreaRuleModel(**a) for a in x["area_rules"]], env_rules=[EnvRuleModel(**e) for e in x["env_rules"]],
        ticket_key_pattern=x["ticket_key_pattern"],
        token_expires_on=date(2026, 12, 18) if x["id"] == "network" else date(2027, 9, 1))
        for x in [*sample.repos, *sample.bots["repos"]]]
    for repo in repos:  # EXISTING-BOTS §2: watching unless the sample says the repo was taken over
        m = sample.bots["modes"].get(repo.id, {})
        if m.get("mode") == "taken_over":
            repo.mode = "taken_over"
            repo.taken_over_at = _dt(m["since"])
            repo.taken_over_by = m.get("by")
    people = [Person(**{k: v for k, v in p.items() if k in Person.model_fields}) for p in sample.people]
    for p in people:  # BOOTSTRAP_ADMIN_EMAIL in the real app: the first admin is also a manager
        if p.role == "manager":
            p.admin = True
        if p.role in ("engineer", "manager"):
            p.signed_in_at = date(2026, 11, 2)
    # AC-3: someone who signed in through Okta but isn't in a rotation yet.
    people.append(Person(id="nia", display_name="Nia Example", email="nia@example.com", git_username="nia",
                         chat_user_id="UDEMONIA000", calendar_id="nia@example.com", role="engineer",
                         team=r["id"], signed_in_at=date(2026, 12, 7)))
    demo_day = sample.demo_now.date()
    days = {p["date"]: DayRecord(date=date.fromisoformat(p["date"]), master=p["master"], secondary=p["secondary"],
                                 source=p["source"], pinned=p["pinned"]) for p in sample.day_plans}
    ooo = [OutOfOffice(id=f"cal-{i}", person=o["person"], start=date.fromisoformat(o["from"]),
                       end=date.fromisoformat(o["to"]), title=o["title"], source="calendar")
           for i, o in enumerate(sample.out_of_office, start=1)]
    signals = sample.bots["signals"]
    mrs = {m.id: m for m in (_mr(raw, signals.get(f"{raw['repo']}!{raw['iid']}"))
                             for raw in [*sample.merge_requests, *sample.bots["merge_requests"]])}
    authors = [p for p in sample.people if p["role"] == "author"]
    teams = sorted({p["team"] for p in authors})
    rotation.team_groups = [TeamGroup(group=f"teams/{t}", team=t.capitalize()) for t in teams]
    state = State(now=sample.demo_now, rotation=rotation, repos=repos, people=people, pool=list(r["pool"]),
                  days=days, ooo=ooo, mrs=mrs,
                  daily_runs=[f"daily:{r['id']}:{d}" for d in days if date.fromisoformat(d) < demo_day],
                  gitlab_groups={p["id"]: [f"teams/{p['team']}"] for p in authors if p["id"] != "wes"})
    # One author outside any mapped GitLab group, placed by hand in People (shows the manual source).
    state.author_teams = {"wes": "Payments"}
    state.calendar_unreadable = ["hal", "ivy"]
    # Portal owner rules: one override of a CODEOWNERS line and one addition (P-4 demo).
    t0 = sample.demo_now - timedelta(days=10)
    state.portal_owners = [
        PortalOwnerRule(id="own-1", repo="messaging", pattern="modules/queues/**", owners=["cy"], override=True,
                        updated_by="max", updated_at=t0),
        PortalOwnerRule(id="own-2", repo="network", pattern="modules/dns/**", owners=["ivy", "hal"], override=False,
                        updated_by="hal", updated_at=t0),
    ]
    return state


def seed(sample: Sample) -> State:
    state = build_state(sample)
    ctx = Ctx(state, sample, {})
    # The escalated sample MR: the escalation record (owner = that day's secondary, E-4).
    for mr in state.mrs.values():
        if mr.state == "opened" and mr.decisions and mr.decisions[-1].kind == "escalate":
            dec = mr.decisions[-1]
            f = ctx.facts(mr)
            mr.escalation = Escalation(owner=ctx.secondary_on(dec.at.astimezone(ctx.tz).date()), opened_by=dec.person,
                                       opened_at=dec.at, tagged=[mr.author, *f.owners], note=dec.note)
            first = min((a for a in state.days.values() if a.date >= mr.ready_at.date()), key=lambda a: a.date)
            mr.assignments.append(Assignment(person=first.master or dec.person, reason="rotation", at=mr.ready_at))
    ops.audit(ctx, "system", "system", "demo.seed", "demo", "seed", "Demo data loaded from sample-data/out")
    ops.advance_clock(ctx, sample.demo_now + timedelta(minutes=12))
    return state
