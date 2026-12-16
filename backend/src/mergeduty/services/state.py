"""The demo's mutable state: an in-memory copy of the sample data, saved to backend/demo_state.json.

The real backend replaces this module with the database; the shapes follow docs/DATA-MODEL.md.
"""

from __future__ import annotations

import copy
import threading
import time
from datetime import date, datetime
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, Field


class Person(BaseModel):
    id: str
    display_name: str
    email: str
    git_username: str
    chat_user_id: str = ""
    calendar_id: str = ""
    role: str = "engineer"  # engineer | manager | author (people from other teams, not signed in)
    team: str = ""
    active: bool = True
    admin: bool = False  # may add and remove managers; can be combined with role "manager"
    signed_in_at: date | None = None  # first Okta sign-in (AC-3); people from other teams never sign in


class Assignment(BaseModel):
    person: str
    reason: str  # rotation | author_is_master | overflow | manual | handover | carry_over
    at: datetime
    by: str | None = None
    removed_at: datetime | None = None


class Event(BaseModel):
    kind: str  # opened | bot_review | comment | approval | changes_requested | merged | closed
    actor: str
    at: datetime
    note: str = ""


class Decision(BaseModel):
    kind: str  # approve | request_info | escalate
    person: str
    at: datetime
    note: str = ""
    source: str = "git"  # git | chat | dashboard
    checked_dependents: bool = False


class Escalation(BaseModel):
    owner: str | None
    opened_by: str
    opened_at: datetime
    tagged: list[str] = Field(default_factory=list)
    state: Literal["open", "resolved"] = "open"
    note: str = ""
    resolved_at: datetime | None = None


class MRComment(BaseModel):
    at: datetime
    author: str
    body: str
    sticky: bool = False


class ApprovalRecord(BaseModel):
    person: str
    at: datetime


class ChecklistItem(BaseModel):
    text: str
    ticked: bool


class RawNote(BaseModel):
    """The latest raw body of one bot's note on one MR, kept so a changed parser can re-read it without calling
    GitLab (addendum 267af06). Deleted 30 days after the MR closes; never logged."""
    id: int
    author: str
    body: str
    updated_at: datetime
    parser_version: str = ""


class PlanRowModel(BaseModel):
    action: str
    count: int
    resource: str


class PlanEnvModel(BaseModel):
    env: str
    label: str
    readable: bool
    job_url: str = ""
    counts: dict[str, int] = Field(default_factory=dict)
    outside_churn: int = 0
    churn_warning: str = ""
    rows: list[PlanRowModel] = Field(default_factory=list)
    addresses: dict[str, list[str]] = Field(default_factory=dict)


class PlanSummaryModel(BaseModel):
    """The plan-summary bot's note, parsed (EXISTING-BOTS §8). Re-read from the raw body by `make reparse-bots`."""
    note_id: int
    updated_at: datetime
    commit: str = ""
    pipeline: str = ""
    source: str = "table"
    envs: list[PlanEnvModel] = Field(default_factory=list)

    def to_domain(self):  # noqa: ANN201 - domain.plan_summary.PlanSummary
        from ..domain import plan_summary as P

        return P.PlanSummary(self.commit, self.pipeline, tuple(
            P.EnvPlan(e.env, e.label, e.readable, e.job_url, dict(e.counts), e.outside_churn, e.churn_warning,
                      tuple(P.Row(r.action, r.count, r.resource) for r in e.rows),
                      {k: tuple(v) for k, v in e.addresses.items()}) for e in self.envs), self.source)


class BotData(BaseModel):
    """What MergeDuty read from GitLab and the existing bots (EXISTING-BOTS §3): the parsed fields, plus the latest
    raw body per bot (§5, with the 30-day retention)."""
    additions: int = 0
    deletions: int = 0
    files: int = 0
    head_sha: str = ""
    pushes: list[datetime] = Field(default_factory=list)
    approvals_required: int = 1
    approvals: list[ApprovalRecord] = Field(default_factory=list)
    committers: list[str] = Field(default_factory=list)
    pipeline: str | None = None
    cm_checklist: list[ChecklistItem] | None = None
    cm_note_id: int | None = None
    cm_updated_at: datetime | None = None
    cm_score_note: int | None = None  # the note's "Score: N/5", used when the label is missing
    cm_tickets: list[str] = Field(default_factory=list)
    cm_risk: str = "unknown"
    cm_readable: bool = True
    review_sha: str | None = None
    review_verdict: str | None = None
    review_note_id: int | None = None
    plan_summary: PlanSummaryModel | None = None
    raw: dict[str, RawNote] = Field(default_factory=dict)  # "change_management" | "code_review" | "plan_summary"
    closed_at: datetime | None = None

    @property
    def last_push(self) -> datetime | None:
        return max(self.pushes) if self.pushes else None


class MRState(BaseModel):
    id: str
    repo: str
    iid: int
    title: str
    author: str
    state: str  # opened | merged | closed
    created_at: datetime
    ready_at: datetime
    merged_at: datetime | None = None
    description: str
    changed_paths: list[str]
    ticket: str | None = None
    scenario: str = "normal"
    web_url: str
    assignments: list[Assignment] = Field(default_factory=list)
    events: list[Event] = Field(default_factory=list)
    decisions: list[Decision] = Field(default_factory=list)
    escalation: Escalation | None = None
    comments: list[MRComment] = Field(default_factory=list)
    labels: list[str] = Field(default_factory=list)
    hint_feedback: dict[str, bool] = Field(default_factory=dict)  # person -> useful
    coached: list[str] = Field(default_factory=list)  # missing-set keys already sent (N-6)
    alert_revision: str | None = None
    question_revision: str | None = None
    alerted: bool = False  # destroy alert sent (RK-4)
    injected: bool = False
    reviewers: list[str] = Field(default_factory=list)  # GitLab reviewers field, set by the older bot (watching)
    bot: BotData | None = None
    post_id: str | None = None  # the per-MR team-channel post (taken-over repos, MESSAGE-TEMPLATES §7)

    @property
    def assignee(self) -> str | None:
        live = [a for a in self.assignments if a.removed_at is None]
        return live[-1].person if live else None


class DayRecord(BaseModel):
    # DW-21. A local override changes the displayed pair without advancing the underlying rotation.
    local: bool = False
    anchor: str | None = None
    resume: str | None = None
    date: date
    master: str | None
    secondary: str | None
    source: str = "auto"
    pinned: bool = False
    reason: str = ""
    updated_by: str | None = None
    updated_at: datetime | None = None
    skipped: list[str] = Field(default_factory=list)  # due that day but passed over (out, or not around tomorrow)


class OutOfOffice(BaseModel):
    id: str
    person: str
    start: date
    end: date
    title: str = "Out of office"
    source: Literal["calendar", "manual"] = "calendar"


class Button(BaseModel):
    label: str
    action: str  # open_queue | handover | take | request_info | escalate | open_mr | accept_swap | decline_swap
    mr_id: str | None = None
    ref: str | None = None
    style: Literal["primary", "default", "danger"] = "default"


class Message(BaseModel):
    id: str
    at: datetime
    channel: Literal["dm", "channel", "email"]
    to: str  # person id, or the channel name
    kind: str
    lines: list[str]
    buttons: list[Button] = Field(default_factory=list)
    mr_ids: list[str] = Field(default_factory=list)
    done: list[str] = Field(default_factory=list)  # button actions already used
    dedupe_key: str | None = None
    thread_of: str | None = None  # a reply in the thread of this message id
    edited_at: datetime | None = None  # the per-MR post is edited in place
    # How it went out (domain/delivery.route): the Slack app, a Workflow Builder webhook, email, or the dashboard
    # only (Slack off). Webhook and email messages carry buttons as links.
    delivery: Literal["app", "webhook", "email", "dashboard"] = "app"


class Delivery(BaseModel):
    """One webhook POST and its retries (PRD N-14). Dead ones are listed on Connections."""
    id: str
    message_id: str
    target: Literal["channel", "dm"]
    to: str
    payload: dict[str, str]
    status: Literal["queued", "sent", "retrying", "dead"] = "queued"
    attempts: int = 0
    created_at: datetime
    last_at: datetime | None = None
    next_at: datetime | None = None
    error: str = ""


class AuditRow(BaseModel):
    id: str
    at: datetime
    actor: str
    role: str
    action: str
    entity: str
    entity_id: str
    summary: str
    before: dict[str, object] | None = None
    after: dict[str, object] | None = None


class Activity(BaseModel):
    id: str
    at: datetime
    kind: str
    text: str
    mr_id: str | None = None


class PortalOwnerRule(BaseModel):
    id: str
    repo: str
    pattern: str
    owners: list[str]
    override: bool = False
    updated_by: str = ""
    updated_at: datetime | None = None


class SwapRequest(BaseModel):
    id: str
    requester: str
    requester_date: date
    other: str
    other_date: date
    requester_role: str | None = None
    other_role: str | None = None
    state: Literal["pending", "accepted", "declined"] = "pending"
    at: datetime


class AreaRuleModel(BaseModel):
    glob: str
    area: str


class EnvRuleModel(BaseModel):
    glob: str
    env: str


class RepoSettings(BaseModel):
    id: str
    host: str
    project_path: str
    token_ref: str
    label: str = "merge-duty"
    rotation: str = "platform-infra"
    bot_usernames: list[str] = Field(default_factory=lambda: ["claude-review-bot"])
    area_rules: list[AreaRuleModel] = Field(default_factory=list)
    env_rules: list[EnvRuleModel] = Field(default_factory=list)
    ticket_key_pattern: str = r"[A-Z][A-Z0-9]+-\d+"
    shadow_mode: bool = False
    active: bool = True
    token_expires_on: date | None = None  # asked when the token is added; GitLab may not report it
    # EXISTING-BOTS §2: watching (default) reads the older bot's picks; taken_over sets reviewers itself.
    mode: Literal["watching", "taken_over"] = "watching"
    pilot: bool = False  # 1d70688: one repo watched for 2 weeks first, then taken over if the numbers look right
    plan_job: bool = True  # False until the repo owners add the mergeduty-plan CI job
    taken_over_at: datetime | None = None
    taken_over_by: str | None = None
    two_systems_at: datetime | None = None  # guard: someone else changed reviewers right after MergeDuty did


class RiskRulesModel(BaseModel):
    protected_types: list[str]
    protected_addresses: list[str] = Field(default_factory=list)
    stateful_types: list[str]


class TeamGroup(BaseModel):
    """A GitLab group whose members belong to a requesting team (decided 7 Dec)."""
    group: str
    team: str


class Channels(BaseModel):
    slack_dm: bool = True
    channel_post: bool = True
    email: bool = True


class RotationSettings(BaseModel):
    id: str
    name: str
    time_zone: str
    working_days: list[int]
    notify_at: str
    team_channel: str
    holiday_calendar: str
    launched_on: date
    overflow_max_open: int = 8
    secondary_max_open: int = Field(default=8, ge=1, le=500)
    timeline_max_people: int = 10  # Rotation opens as List above this many people in the pool (8 Dec)
    turnaround_target_minutes: int | None = None
    long_wait_minutes: int = 540  # amber "waiting long" while no target is set (one working day)
    channels: Channels = Field(default_factory=Channels)
    llm: Literal["off", "anthropic", "bedrock"] = "off"
    shadow_mode: bool = False
    required_fields: list[str]
    headings: dict[str, str]
    template_url: str = "https://gitlab.example.com/help/mr-template"
    risk: RiskRulesModel
    monday_digest: bool = True
    team_groups: list[TeamGroup] = Field(default_factory=list)
    tone_emoji: bool = False  # MESSAGE-TEMPLATES rule 2: emoji and exclamation marks are a per-team choice
    # PRD N-11: app (Slack app, Socket Mode), webhook (Workflow Builder webhooks) or off (email and dashboard).
    # Off in a fresh install; the demo seeds app.
    slack_mode: Literal["app", "webhook", "off"] = "off"


class TemplateVersion(BaseModel):
    body: str
    buttons: list[str]
    channels: list[str]
    author: str
    at: datetime
    note: str = ""


class State(BaseModel):
    availability_requests: dict[str, str] = Field(default_factory=dict)
    declined_shifts: list[str] = Field(default_factory=list)
    confirmations: dict[str, str] = Field(default_factory=dict)
    pending_arrivals: dict[str, list[str]] = Field(default_factory=dict)
    batch_started: dict[str, datetime] = Field(default_factory=dict)
    version: int = 0
    seq: int = 0
    now: datetime
    rotation: RotationSettings
    repos: list[RepoSettings]
    people: list[Person]
    pool: list[str]
    days: dict[str, DayRecord]  # fixed records: past days and today
    pins: dict[str, DayRecord] = Field(default_factory=dict)  # future pinned days
    ooo: list[OutOfOffice]
    mrs: dict[str, MRState]
    messages: list[Message] = Field(default_factory=list)
    audit: list[AuditRow] = Field(default_factory=list)
    activity: list[Activity] = Field(default_factory=list)
    portal_owners: list[PortalOwnerRule] = Field(default_factory=list)
    swaps: list[SwapRequest] = Field(default_factory=list)
    author_teams: dict[str, str] = Field(default_factory=dict)  # manual author -> team, overrides GitLab groups
    gitlab_groups: dict[str, list[str]] = Field(default_factory=dict)  # fake GitLab: person -> group paths
    calendar_unreadable: list[str] = Field(default_factory=list)  # fake Google Calendar: 404 for these people
    template_versions: dict[str, list[TemplateVersion]] = Field(default_factory=dict)  # dashboard edits
    daily_runs: list[str] = Field(default_factory=list)  # run keys, e.g. daily:platform-infra:2026-12-07
    saved_views: dict[str, list[dict[str, str]]] = Field(default_factory=dict)  # person -> [{name, query}] (/mrs)
    deliveries: list[Delivery] = Field(default_factory=list)  # webhook mode (N-14)
    # Workflow Builder webhook URLs by key ("channel", "dm"). Secrets: never returned, only masked (N-12).
    webhook_urls: dict[str, str] = Field(default_factory=dict)
    prefs: dict[str, dict[str, bool]] = Field(default_factory=dict)  # person -> "morning.email" -> on (Profile)

    def next_id(self, prefix: str) -> str:
        self.seq += 1
        return f"{prefix}{self.seq}"

    def person(self, pid: str | None) -> Person | None:
        return next((p for p in self.people if p.id == pid), None)

    def name(self, pid: str | None) -> str:
        p = self.person(pid)
        return p.display_name.split()[0] if p else (pid or "nobody")


class Store:
    """Holds the state, saves it after each change, keeps short-lived snapshots for Undo."""

    def __init__(self, path: Path, factory: callable[[], State]) -> None:  # type: ignore[valid-type]
        self.path = path
        self.factory = factory
        self.lock = threading.RLock()
        self.snapshots: dict[str, tuple[float, State]] = {}
        self.state = self._load()

    def _load(self) -> State:
        if self.path.exists():
            try:
                return State.model_validate_json(self.path.read_text())
            except ValueError:
                pass
        s = self.factory()
        self._write(s)
        return s

    def _write(self, s: State) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.path.with_suffix(".tmp")
        tmp.write_text(s.model_dump_json())
        tmp.replace(self.path)

    def save(self) -> None:
        self.state.version += 1
        self._write(self.state)

    def reset(self) -> None:
        with self.lock:
            version = self.state.version
            self.state = self.factory()
            self.state.version = version
            self.snapshots.clear()
            self.save()

    def snapshot(self, key: str) -> None:
        now = time.monotonic()
        self.snapshots = {k: v for k, v in self.snapshots.items() if now - v[0] < 120}
        self.snapshots[key] = (now, copy.deepcopy(self.state))

    def restore(self, key: str, max_age: float) -> bool:
        snap = self.snapshots.pop(key, None)
        if snap is None or time.monotonic() - snap[0] > max_age:
            return False
        version = self.state.version
        self.state = snap[1]
        self.state.version = version
        return True
