"""API response and request shapes. This is the contract the real backend keeps (exported as OpenAPI)."""

from __future__ import annotations

from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, Field

from .services.state import AuditRow, RepoSettings, RotationSettings


class PersonRef(BaseModel):
    id: str
    name: str
    full_name: str
    initials: str


class Flag(BaseModel):
    kind: str
    label: str
    tone: str


class Me(BaseModel):
    rotation_name: str
    role: str
    person: PersonRef | None
    permissions: list[str]
    demo_mode: bool
    now: datetime
    roles: list[str]
    personas: dict[str, list[PersonRef]]


class VersionView(BaseModel):
    version: int
    now: datetime
    last_change: datetime


class PlanDate(BaseModel):
    day: date
    before: list[str]
    after: list[str]
    selected: bool
    pinned: bool
    checks: list[str]


class PlanLoad(BaseModel):
    person: PersonRef
    before: int
    after: int


class PlanWork(BaseModel):
    id: str
    ref: str
    title: str
    risk: str | None
    reason: str
    before: str
    after: str
    followup: str | None


class PlanImpact(BaseModel):
    dates: list[PlanDate]
    loads: list[PlanLoad]
    work: list[PlanWork]
    retained: list[PlanWork]
    people: list[str]
    channels: list[str]
    limit: int
    late: int
    cutoff: date


class ActionResult(BaseModel):
    plan: PlanImpact | None = None
    version: int | None = None
    ok: bool = True
    message: str
    undo_token: str | None = None
    notify: list[str] = Field(default_factory=list)
    details: list[str] = Field(default_factory=list)
    preview: bool = False


class Kpi(BaseModel):
    key: str
    label: str
    value: str
    numeric: float | None = None
    note: str = ""
    tone: str = "neutral"  # neutral | good | warn | bad


# ------------------------------------------------------------------ today and queue

class DutyPair(BaseModel):
    date: date
    master: PersonRef | None
    secondary: PersonRef | None
    source: str
    pinned: bool
    reason: str
    master_open: int = 0
    master_reviewed: int = 0


class QueueItem(BaseModel):
    plan_exact: bool
    resource: str
    author_prompt: str
    risk_summary: str
    coached: bool
    elapsed: str
    clock: str
    updated_after_request: bool
    owner_followup: str | None
    followup: PersonRef | None
    first_review_pending: bool
    reason: str
    revision: str
    web_url: str
    id: str
    ref: str
    repo: str
    repo_path: str
    title: str
    author: PersonRef
    author_team: str
    areas: list[str]
    envs: list[str]
    age_minutes: int
    age_label: str
    age_pct: int
    assignee: PersonRef | None
    assignment_reason: str | None
    flags: list[Flag]
    flagged: bool
    escalated: bool
    max_risk: str | None
    missing_count: int
    decision: str | None
    last_action: str
    last_action_at: datetime
    # EXISTING-BOTS: repo mode and the signals read from GitLab and the existing bots
    repo_mode: str  # watching | taken_over
    reviewers: list[PersonRef]  # GitLab reviewers field (the older bot's picks on watched repos)
    size: str | None
    size_text: str
    approvals: str  # "0 / 1"
    approvals_met: bool
    effort: str | None
    cm_score: int | None
    plan_label: str = ""  # the worst environment from the plan-summary bot: "PROD · 1 destroy" (EXISTING-BOTS §8)
    # Queue redesign (design round 8 Dec): the decisions are made in domain/queue.py
    group: str  # attention | review | merge
    status: Flag  # the single most important flag
    more: list[str]  # the other flags, for the "+N" tooltip
    review_in_gitlab: bool = False
    featured: bool = False  # personal priority on Today only
    next_step: str  # the verb on the row's button
    next_urgent: bool
    past_target: bool
    approvals_given: int
    approvals_required: int
    area: str
    env: str


class QueueTile(BaseModel):
    key: str  # attention | review | merge | oldest
    label: str
    value: str
    sub: str
    tone: str  # red | blue | green


class BotsBlock(BaseModel):
    """The MR page's "Bots" block (EXISTING-BOTS §3): data first, bot prose only as a quote."""
    repo_mode: str
    reviewers_label: str  # "Reviewers picked by the older bot: Bo, Fay" or "Reviewer set by MergeDuty: Dee"
    size: str | None
    size_text: str
    approvals: str
    approved_by: list[str]
    approvals_met: bool
    reset_by_push: list[str]
    committed: list[str]
    effort: str | None
    cm_score: int | None
    cm_score_from: str | None  # label | note
    cm_tickets: list[str]
    cm_risk: str  # low | medium | high | critical | unknown (from the note, best-effort)
    cm_readable: bool
    cm_checklist: list[CheckItemView] | None
    cm_stale: bool
    cm_link: str | None
    review_covers: str | None
    review_verdict: str | None
    review_link: str | None
    pipeline: str | None
    reasons: list[str]


class CheckItemView(BaseModel):
    text: str
    ticked: bool


class EscalationItem(BaseModel):
    mr_id: str
    ref: str
    title: str
    owner: PersonRef | None
    opened_by: PersonRef | None
    age_label: str
    note: str


class ActivityItem(BaseModel):
    id: str
    at: datetime
    time_label: str
    kind: str
    text: str
    mr_id: str | None


class WatchedRisk(BaseModel):
    ref: str
    repo: str
    title: str
    env: str
    resource: str
    plan_exact: bool
    reviewers: list[PersonRef]


class AvailabilityCheck(BaseModel):
    key: str
    day: date
    role: Literal["primary", "backup"]
    person: PersonRef


class Intervention(BaseModel):
    risk: WatchedRisk | None = None
    checks: list[AvailabilityCheck] = Field(default_factory=list)
    key: str
    kind: str
    title: str
    detail: str
    href: str = ""
    mr_id: str = ""
    confirm: str = ""


class ConfirmIssue(BaseModel):
    # Older clients confirm every shift represented by the versioned intervention key.
    shift_keys: list[str] | None = None
    key: str
    version: int
    preview: bool = False


class TodayView(BaseModel):
    owned: list[str]
    supporting: list[str]
    urgent_support: list[str]
    author_tasks: list[str]
    author_waiting: list[str]
    ranked: list[QueueItem]
    week: list[DutyPair]
    issues: list[Intervention]
    maintenance: str
    in_pool: bool
    version: int
    now: datetime
    date_label: str
    time_label: str
    next_run_label: str
    rotation_name: str
    time_zone: str
    today: DutyPair | None
    tomorrow: DutyPair | None
    out_today: list[PersonRef]
    kpis: list[Kpi]
    escalations: list[EscalationItem]
    activity: list[ActivityItem]
    counts: dict[str, int]
    overflow_max_open: int
    turnaround_target_minutes: int | None
    answer: str  # text audit rule 1: one computed sentence that says what matters now


class QueueView(BaseModel):
    version: int
    items: list[QueueItem]  # at most 500 (domain.queue.QUEUE_CAP)
    total: int  # every open MR
    target_minutes: int
    tiles: list[QueueTile]


# ------------------------------------------------------------------ MR detail

class PlanCount(BaseModel):
    action: str  # add | update | replace | destroy | import | forget
    count: int


class PlanRowView(BaseModel):
    action: str
    count: int
    resource: str


class PlanEnvView(BaseModel):
    """One environment's block from the plan-summary note (EXISTING-BOTS §8)."""
    env: str
    label: str
    readable: bool
    job_url: str
    counts: list[PlanCount]  # all six, in the bot's order; zeros shown muted
    churn_warning: str
    outside_churn: int
    rows: list[PlanRowView]  # destroys and replaces on top
    addresses: dict[str, list[str]]


class PlanSummaryView(BaseModel):
    row_label: str  # the worst environment: "PROD: 1 destroy outside expected churn"
    tone: str  # bad | warn | good
    covers_head: bool | None
    commit: str
    source_label: str  # "From the plan-summary bot, commit a1b2c3d" or why it isn't used
    note_url: str
    envs: list[PlanEnvView]


class ChangeRow(BaseModel):
    address: str
    type: str
    action: str
    declared: bool | None
    risk: str | None
    why: str | None


class CheckRow(BaseModel):
    field: str
    label: str
    ok: bool
    where: str
    detail: str = ""


class FindingRow(BaseModel):
    severity: str
    title: str
    path: str
    line: int | None
    resolved: bool
    url: str


class HintView(BaseModel):
    past_id: str
    ref: str
    text: str
    score: float
    my_vote: bool | None


class OwnerRow(BaseModel):
    path: str
    pattern: str
    owners: list[PersonRef]
    source: str


class TimelineItem(BaseModel):
    at: datetime
    label: str
    kind: str
    text: str


class AssignmentView(BaseModel):
    person: PersonRef
    reason: str
    reason_label: str
    at: datetime
    removed_at: datetime | None


class DecisionView(BaseModel):
    kind: str
    person: PersonRef
    at: datetime
    note: str
    source: str
    checked_dependents: bool


class EscalationView(BaseModel):
    owner: PersonRef | None
    opened_by: PersonRef
    opened_at: datetime
    tagged: list[PersonRef]
    state: str
    note: str


class CommentView(BaseModel):
    at: datetime
    author: str
    body: str


class TicketView(BaseModel):
    key: str
    title: str
    status: str
    url: str


class PreviousChange(BaseModel):
    path: str
    author: PersonRef
    ref: str
    merged: date
    url: str


class MRDetail(BaseModel):
    previous_changes: list[PreviousChange]
    updated_after_request: bool
    followup: PersonRef | None
    id: str
    ref: str
    repo: str
    repo_path: str
    title: str
    author: PersonRef
    author_team: str
    state: str
    web_url: str
    ready_at: datetime
    age_label: str
    assignee: PersonRef | None
    assignment_reason: str | None
    flags: list[Flag]
    labels: list[str]
    top_line: str | None
    summary_lines: list[str]
    sticky_comment: str
    plan_source: str
    plan_exact: bool
    plan_note: str
    plan_source_label: str = ""  # names the source on the MR page (EXISTING-BOTS §8)
    plan_summary: PlanSummaryView | None = None
    counts: dict[str, int]
    changes: list[ChangeRow]
    checklist: list[CheckRow]
    findings: list[FindingRow]
    bot_counts: dict[str, int]
    bot_open: int
    bot_resolved: int
    bot_parsed: bool
    hint: HintView | None
    owners: list[OwnerRow]
    timeline: list[TimelineItem]
    latest_outcome: TimelineItem | None
    can_take: bool
    assignments: list[AssignmentView]
    decisions: list[DecisionView]
    escalation: EscalationView | None
    comments: list[CommentView]
    ticket: TicketView | None
    critical: bool
    suggest_request_info: bool
    description: str
    bots: BotsBlock
    pass_candidates: list[PersonRef]
    # MR drawer readability pass (8 Dec): one answer, one primary action, chips instead of summary lines.
    answer: str
    answer_tone: str  # red | amber | blue | green
    primary_action: str  # resolve | request | dependents | pass | gitlab
    primary_label: str
    group: str
    reviewers: list[PersonRef]
    areas: list[str]
    envs: list[str]
    what: str | None  # summary line 1 when it says more than the title
    approvals_given: int
    approvals_required: int
    escalate_to: EscalatePreview  # who an escalation would reach (the Escalate dialog's "What happens")


class MRSearchItem(BaseModel):
    id: str
    ref: str
    title: str
    repo: str
    state: str


# ------------------------------------------------------------------ rotation

class EscalatePreview(BaseModel):
    version: int
    channel: str
    owners: list[PersonRef]  # area owners from CODEOWNERS or the portal
    owner: PersonRef | None  # Follow-up owner for this viewer's action


class SkipNote(BaseModel):
    person: PersonRef
    why: str  # "out" | "not around tomorrow"


class RotationDay(BaseModel):
    checks: list[AvailabilityCheck] = Field(default_factory=list)
    recommendations: dict[str, str] = Field(default_factory=dict)
    pending: list[str] = Field(default_factory=list)
    declined: list[str] = Field(default_factory=list)
    editable: bool = False
    date: date
    is_today: bool
    is_past: bool
    is_workday: bool
    holiday: str | None
    master: PersonRef | None
    secondary: PersonRef | None
    source: str | None
    pinned: bool
    reason: str
    out: list[PersonRef]
    unverified: list[str]
    confirmed: list[str]
    understaffed: bool
    # Rotation redesign (8 Dec): why the day looks the way it does
    skipped: list[SkipNote]  # people passed over that day, and why
    clash: list[PersonRef]  # on duty while out of office
    pinned_by: str | None  # who set a pinned day


class FairRow(BaseModel):
    open_mrs: int = 0
    person: PersonRef
    master: int
    secondary: int
    out_days: int


class RotationView(BaseModel):
    limit: int
    until: date
    version: int
    start: date
    end: date
    today: date
    days: list[RotationDay]
    fairness: list[FairRow]
    fair_share: str
    pool: list[PersonRef]
    time_zone: str
    notify_at: str
    rotation_name: str
    calendar_unreadable: list[str]  # person ids whose calendar can't be read
    size_view: str  # timeline | list: the default for this pool size (domain.rotation.default_view)
    timeline_max_people: int
    range_fair: list[int]  # [lo, hi] merge-master days per person over the requested range


# ------------------------------------------------------------------ insights and team overview

class WeekRow(BaseModel):
    week: date
    label: str
    arrived: int
    median_hours: float | None
    worst_hours: float | None
    resolved: int
    resolved_by_secondary: int
    missing_per_mr: float | None
    past_target: int | None
    within_share: float | None
    after_launch: bool
    spike: bool
    missing_by_field: dict[str, int]
    mr_ids: list[str]


class FieldRate(BaseModel):
    field: str
    label: str
    before: float  # share of MRs missing it before launch
    recent: float  # share of MRs missing it in the last 4 weeks


class StageRow(BaseModel):
    key: str
    label: str
    median_hours: float | None
    count: int


class Heatmap(BaseModel):
    days: list[str]
    hours: list[int]
    grid: list[list[float]]  # a typical week: the median count per weekday × hour over the period's weeks
    peak: str
    slots: list[int]  # weekday arrivals per 15-minute slot of the day (96), for "goes out before N%"
    notify_share: int | None  # percent of arrivals at or after the notify time
    busiest: str  # "Friday 16:00"
    notify_at: str  # "08:45"
    weeks: int  # weeks the period covers; weekday rows show from 4
    period_label: str


class LoadRow(BaseModel):
    person: PersonRef
    first_reviews: int
    decisions: int
    days_master: int
    days_backup: int
    backup_reviews: int
    on_duty_reviews: int
    open_now: int
    reviews: list[ReviewEvidence]
    out_days: int
    weeks_above: int
    assignments: list[ReviewEvidence]
    weeks_outside: int = 0
    needs_attention: bool = False  # above weekly reference in 2+ weeks


class LoadView(BaseModel):
    rows: list[LoadRow]
    average: float
    band_low: float
    band_high: float
    answer: str


class TargetView(BaseModel):
    target_minutes: int | None
    share: float | None
    within: int
    total: int
    answer: str


class ChartAnswer(BaseModel):
    question: str
    answer: str
    use_it: str


class PeriodSummary(BaseModel):
    start: date
    end: date
    count: int
    pending: int
    median: float | None
    p90: float | None
    completed_median: float | None
    completed_p90: float | None
    samples: int
    merged: int
    merge_median: float | None


class ReviewEvidence(BaseModel):
    supporting: list[str]
    finished_on: date | None
    wait_minutes: int | None
    merge_minutes: int | None
    mine: bool
    authored: bool
    team: str
    missing: list[str]
    risk: str | None
    undeclared: bool
    first: str | None
    state: str
    mode: str
    followup: str | None
    id: str
    title: str
    repo: str
    ref: str
    duration: str | None
    waiting: bool
    reviewer: str | None


class OpenWork(BaseModel):
    mode: str
    waiting: bool
    id: str
    title: str
    repo: str
    ref: str
    responsible: str
    elapsed: str


class Resolution(BaseModel):
    actor: str | None
    followup: str | None
    state: str
    id: str
    title: str
    repo: str
    ref: str
    day: date
    decision: str
    by_backup: bool


class TrendWeek(BaseModel):
    finished: list[ReviewEvidence]
    resolved: list[Resolution]
    open_ids: list[str]
    reviews: list[ReviewEvidence]
    week: date
    label: str
    median_hours: float | None
    p90_hours: float | None
    count: int
    still_waiting: int
    after_launch: bool
    mr_ids: list[str]


class SplitSegmentView(BaseModel):
    key: str
    label: str
    hours: float | None


class SplitBarView(BaseModel):
    ids: list[str]
    key: str
    label: str
    n: int
    segments: list[SplitSegmentView]
    total_hours: float | None


class InsightsView(BaseModel):
    period: str
    repo: str
    clock: str
    unit: str  # "working hours" | "clock hours"
    period_label: str
    launch: date
    current: PeriodSummary
    previous: PeriodSummary | None
    launch_comparison: list[PeriodSummary]
    zone: str
    trend: list[TrendWeek]
    # Current open work for the selected repository, independent of the historical period.
    open_work: dict[str, list[OpenWork]]
    target_hours: float | None
    split: list[SplitBarView]
    heatmap: Heatmap
    load: LoadView | None
    repos: list[dict[str, str]]


class WatchRow(BaseModel):
    source: str
    repo: str
    exact: bool
    responsible: str
    protected: bool
    mr_id: str
    ref: str
    title: str
    team: str
    state: str
    address: str
    action: str
    env: str
    risk: str
    why: str
    bot_finding_path: str | None = None
    declared: bool
    outcome: str
    open: bool


class TeamRow(BaseModel):
    reviews: list[ReviewEvidence]
    team: str
    mrs: int
    with_destroys: int
    undeclared: int
    missing_per_mr: float
    median_wait_hours: float | None
    escalated: int
    approved_first: int
    info_requested: int
    mr_ids: list[str]


class RiskWeek(BaseModel):
    week: date
    label: str
    critical: int
    high: int
    medium: int
    low: int
    undeclared: int


class TeamOverview(BaseModel):
    period: str
    period_label: str
    tiles: list[Kpi]
    watch: list[WatchRow]
    teams: list[TeamRow]
    live_watch: list[WatchRow]
    risk_weeks: list[RiskWeek]
    load: LoadView
    findings: dict[str, int]
    bot_reviewed: int


# ------------------------------------------------------------------ people, repos, owners

class PersonFull(BaseModel):
    admin: bool = False
    signed_in_at: date | None = None
    id: str
    display_name: str
    email: str
    git_username: str
    chat_user_id: str
    calendar_id: str
    role: str
    team: str
    active: bool
    initials: str


class OOOView(BaseModel):
    id: str
    person: PersonRef
    start: date
    end: date
    title: str
    source: str
    current: bool


class PoolRow(BaseModel):
    person: PersonFull
    position: int | None
    problems: list[str]
    status: str  # master | secondary | out | available | paused
    status_label: str
    open_mrs: int
    days_master_30: int
    next_duty: date | None


class ManagersView(BaseModel):
    managers: list[PersonRef]
    candidates: list[PersonRef]
    admins: list[PersonRef]


class AuthorRow(BaseModel):
    person: PersonRef
    team: str
    source: str  # GitLab group | manual | none
    detail: str


class AuthorsView(BaseModel):
    authors: list[AuthorRow]
    teams: list[str]
    team_groups: list[dict[str, str]]


class TeamBody(BaseModel):
    team: str | None


class PeopleView(BaseModel):
    available_reviewers: list[PersonRef]
    master: PersonRef | None
    secondary: PersonRef | None
    version: int
    pool: list[PoolRow]
    waiting: list[PoolRow]  # signed in, not in the rotation yet
    managers: list[PersonRef]
    admins: list[PersonRef]
    others: list[PersonFull]
    out_of_office: list[OOOView]


class RepoRow(BaseModel):
    settings: RepoSettings
    status: str
    status_label: str
    codeowners_rules: int
    open_mrs: int
    mode: str  # watching | taken_over
    mode_line: str  # "Reviewers: picked by the older bot" / "Reviewers: picked by MergeDuty since 9 Dec"
    two_systems: bool
    suggest_switch_off: bool
    pilot: bool
    plan_job: bool  # taken over 2+ weeks with no "two systems" warnings (EXISTING-BOTS §7)


class ReposView(BaseModel):
    repos: list[RepoRow]
    taken_over: str  # "Repos taken over: 2 of 5"


class RepoTest(BaseModel):
    ok: bool
    message: str
    codeowners_rules: int
    recent_mrs: int
    preview: list[str]


class OwnerRuleRow(BaseModel):
    id: str
    pattern: str
    owners: list[PersonRef]
    source: str
    override: bool
    overridden: bool
    line: int | None
    updated_by: str | None
    updated_at: datetime | None


class OwnersView(BaseModel):
    repo: str
    repos: list[dict[str, str]]
    rules: list[OwnerRuleRow]
    codeowners_text: str


class OwnerTest(BaseModel):
    path: str
    owners: list[PersonRef]
    rule: OwnerRuleRow | None
    also_matched: list[OwnerRuleRow]


class WebhookUrlView(BaseModel):
    """A saved Workflow Builder webhook URL, masked (PRD N-12). The full URL never leaves the server."""
    key: str  # channel | dm
    label: str
    masked: str  # "" when none is saved
    last_delivery: str = ""
    failures_24h: int = 0


class SettingsView(BaseModel):
    rotation: RotationSettings
    repos: list[RepoSettings]
    slack_webhooks: list[WebhookUrlView] = []


class SlackModeBody(BaseModel):
    mode: Literal["app", "webhook", "off"]


class WebhookUrlBody(BaseModel):
    url: str


class RulePreviewRow(BaseModel):
    ref: str
    title: str
    paths: list[str]
    areas: list[str]
    envs: list[str]


class AuditView(BaseModel):
    names: dict[str, str]
    rows: list[AuditRow]
    actors: list[str]
    actions: list[str]


class SwapView(BaseModel):
    id: str
    requester: PersonRef
    requester_date: date
    other: PersonRef
    other_date: date
    requester_role: str | None = None
    other_role: str | None = None
    state: str


class MyDuty(BaseModel):
    availability: list[AvailabilityCheck] = Field(default_factory=list)
    person: PersonRef | None
    in_pool: bool = True
    next_days: list[RotationDay]
    open_assigned: list[QueueItem]
    reviews_this_month: int
    decisions_this_month: int
    days_this_month: int
    swaps: list[SwapView]
    linked: dict[str, str]


# ------------------------------------------------------------------ fake Slack and demo

class SlackButton(BaseModel):
    label: str
    action: str
    style: str
    mr_id: str | None
    done: bool
    url: str | None = None  # webhook and email: the button is a link that opens the confirm (N-13)


class SlackMessage(BaseModel):
    id: str
    at: datetime
    time_label: str
    day_label: str
    channel: str
    to: str
    kind: str
    lines: list[str]
    buttons: list[SlackButton]
    thread_of: str | None = None  # a reply in the thread of this message (per-MR post, MESSAGE-TEMPLATES §7)
    edited: bool = False
    delivery: str = "app"  # app | webhook | email | dashboard (N-11)


class SlackPerson(BaseModel):
    person: PersonRef
    count: int
    group: str


class SlackView(BaseModel):
    version: int
    people: list[SlackPerson]
    channel_name: str
    dms: list[SlackMessage]
    channel: list[SlackMessage]
    emails: list[SlackMessage]
    mode: str = "app"


class Scenario(BaseModel):
    key: str
    label: str
    remaining: int


class DemoView(BaseModel):
    version: int
    now: datetime
    now_label: str
    scenarios: list[Scenario]
    pool: list[PersonRef]


# ------------------------------------------------------------------ requests

class PreviewBody(BaseModel):
    preview: bool = False
    version: int | None = None


class NoteBody(PreviewBody):
    note: str = ""


class ApproveBody(PreviewBody):
    note: str = ""
    checked_dependents: bool = False


class PassBody(PreviewBody):
    to: str


class HintVote(BaseModel):
    useful: bool


class PlanEdit(BaseModel):
    kind: Literal["swap", "master", "secondary", "set"]
    day: date
    other: date | None = None
    master: str | None = None
    secondary: str | None = None


class PlanBody(PreviewBody):
    edits: list[PlanEdit] = Field(min_length=1, max_length=121)
    recalculate: bool = False


class AvailabilityBody(PreviewBody):
    keys: list[str] = Field(min_length=1, max_length=242)
    action: Literal["request", "confirm", "decline"]


class ReassignBody(PreviewBody):
    date: date
    master: str | None
    secondary: str | None


class MoveDutyBody(PreviewBody):
    """Drag an M or S badge along a person's row: that role moves from one day to the other (the other day's holder
    takes the first day)."""
    from_date: date
    to_date: date
    role: str  # master | secondary


class SwapBody(PreviewBody):
    a: date
    b: date


class MarkOutBody(PreviewBody):
    person: str
    start: date
    end: date
    title: str = ""


class SwapRequestBody(PreviewBody):
    my_date: date
    other: str
    other_date: date


class PoolOrderBody(PreviewBody):
    order: list[str]


class ActiveBody(PreviewBody):
    active: bool


class AddToPoolBody(PreviewBody):
    position: int | None = None


class AddPersonBody(PreviewBody):
    email: str
    display_name: str = ""
    role: str = "engineer"
    position: int | None = None


class EditPersonBody(BaseModel):
    display_name: str | None = None
    email: str | None = None
    git_username: str | None = None
    chat_user_id: str | None = None
    calendar_id: str | None = None
    team: str | None = None
    role: str | None = None


class MoveMRsBody(PreviewBody):
    to: str | None = None


class OwnerRuleBody(PreviewBody):
    repo: str
    pattern: str
    owners: list[str]
    override: bool = False


class RepoBody(BaseModel):
    id: str
    project_path: str
    host: str = "gitlab.example.com"
    token_ref: str
    token_expires_on: date | None = None
    bot_username: str = "claude-review-bot"
    shadow_mode: bool = True


class RepoRulesBody(BaseModel):
    area_rules: list[dict[str, str]]
    env_rules: list[dict[str, str]]
    bot_usernames: list[str] | None = None
    shadow_mode: bool | None = None


class RepoTestBody(BaseModel):
    project_path: str
    token_ref: str


class RulesPreviewBody(BaseModel):
    repo: str
    area_rules: list[dict[str, str]]
    env_rules: list[dict[str, str]]


class TargetBody(BaseModel):
    minutes: int | None


class ClockBody(BaseModel):
    action: str = "set"  # set | next_morning | plus_hour | end_of_day | play_week
    to: datetime | None = None


class InjectBody(BaseModel):
    scenario: str
    count: int = 1


class SlackActionBody(PreviewBody):
    message_id: str
    action: str
    person: str


# ------------------------------------------------------------------ message templates

class TemplateSummary(BaseModel):
    id: str
    title: str
    group: str
    when: str
    channels: list[str]
    locked: bool
    edited: bool


class FieldInfo(BaseModel):
    name: str
    label: str  # readable name for the plain editor, e.g. "Oldest MR wait"
    source: str
    nullable: bool
    example: str
    value: str | None = None  # today's value, from the demo data
    note: str
    group: str
    kind: str  # text | person | number | duration | mr | link | list (render.fields.field_kind)


class ActionInfo(BaseModel):
    id: str
    label: str
    who: str


class CheckView(BaseModel):
    key: str
    label: str
    ok: bool
    detail: str


class VersionInfo(BaseModel):
    n: int
    author: str
    at: datetime
    note: str
    body: str


class TemplateDetail(BaseModel):
    id: str
    title: str
    group: str
    trigger: str
    audience: str
    channels: list[str]
    required_fields: list[str]
    locked: bool
    max_lines: int | None
    buttons: list[str]
    body: str
    default_body: str
    edited: bool
    versions: list[VersionInfo]
    fields: list[FieldInfo]
    actions: list[ActionInfo]
    checks: list[CheckView]
    ok: bool
    preview_slack: list[str]
    preview_email: list[str]
    preview_buttons: list[str]
    slack_mode: str = "app"  # the preview follows Settings › Messages and modes (N-11)
    mode_note: str = ""
    # Templates redesign (8 Dec)
    when: str
    when_note: str
    who: str
    meta: str  # "Default text · never edited" or "Edited by Max on 2 Dec · version 3"
    allowed_channels: list[str]
    parts: list[TemplatePart]
    loop_labels: dict[str, str]  # loop item fields shown inside "One line per MR" parts, e.g. item.ref -> MR
    scenarios: list[TemplateScenario]
    subject: str
    recipient: str  # whose view the preview shows: "Dee", "Pia", "#platform-infra"
    channel_name: str  # the team channel, e.g. "#platform-infra"
    channel_members: int
    lines_used: int
    chars_used: int


class TemplatePart(BaseModel):
    id: str
    kind: str  # always | if | fixed (line breaks only, not shown)
    tag: str
    head: str
    text: str
    mid: str
    else_text: str | None
    tail: str
    repeat: bool
    locked: bool


class TemplateScenarioLine(BaseModel):
    part: str | None
    text: str


class TemplateScenario(BaseModel):
    label: str
    slack: list[TemplateScenarioLine]
    email: list[TemplateScenarioLine]
    hidden: str | None
    chars: int


class TemplateEdit(BaseModel):
    body: str
    buttons: list[str]
    channels: list[str]
    note: str = ""


# ------------------------------------------------------------------ connections

class HealthLine(BaseModel):
    text: str
    ok: bool


class HealthView(BaseModel):
    key: str
    name: str
    role: str
    status: str
    when: str
    action: str
    lines: list[HealthLine]


class JobView(BaseModel):
    name: str
    last: str
    note: str
    ok: bool


class ErrorView(BaseModel):
    time: str
    system: str
    message: str
    count: int


class DeadLetterView(BaseModel):
    id: str
    time: str
    target: str  # "Team channel" or a person's name
    preview: str  # the first line of the message
    error: str
    attempts: int


class SlackDeliveryView(BaseModel):
    mode: str
    webhooks: list[WebhookUrlView]
    dead_letters: list[DeadLetterView]
    retrying: int


class ConnectionsView(BaseModel):
    banner: list[str]
    systems: list[HealthView]
    bot: list[Kpi]
    jobs: list[JobView]
    errors: list[ErrorView]
    slack: SlackDeliveryView | None = None


# ------------------------------------------------------------------ first-run setup (SU-1)

class SetupStep(BaseModel):
    title: str
    note: str
    done: bool
    href: str
    action: str


class SetupView(BaseModel):
    steps: list[SetupStep]
    done: int
    total: int


TemplateDetail.model_rebuild()

LoadRow.model_rebuild()
QueueItem.model_rebuild()
BotsBlock.model_rebuild()
MRDetail.model_rebuild()


# ------------------------------------------------------------------ profile (design round 8 Dec)

class ProfileDay(BaseModel):
    date_label: str
    role: str  # On duty | Backup
    note: str
    today: bool


class ProfileAccount(BaseModel):
    system: str
    value: str
    status: str  # ok | warn | off
    action: str | None = None


class ProfileChannel(BaseModel):
    channel: str  # dm | email
    label: str
    on: bool


class ProfileNotification(BaseModel):
    key: str
    title: str
    sub: str
    locked: bool
    channels: list[ProfileChannel]


class ProfileView(BaseModel):
    id: str
    name: str
    initials: str
    email: str
    roles: list[str]
    in_pool: bool
    days: list[ProfileDay]
    ooo_line: str
    accounts: list[ProfileAccount]
    notifications: list[ProfileNotification]
    stats: list[Kpi]
    time_zone: str


class PrefBody(BaseModel):
    kind: str
    channel: str
    on: bool


# ------------------------------------------------------------------ All MRs (/mrs, queue round 8 Dec)

class MRTableRow(BaseModel):
    id: str
    ref: str
    title: str
    repo: str
    author: str
    team: str
    reviewers: list[str]
    envs: list[str]
    size: str | None
    cm: int | None
    effort: str | None
    approvals_given: int
    approvals_required: int
    opened_at: datetime
    ready_at: datetime
    waited_minutes: int | None
    state: str
    outcome: str
    flags: list[str]
    group: str | None
    destroys: int
    plan_label: str = ""


class FacetOption(BaseModel):
    value: str
    label: str


class MRFacets(BaseModel):
    repos: list[str]
    teams: list[str]
    envs: list[str]
    flags: list[FacetOption]
    states: list[str]
    reviewers: list[str]


class SavedView(BaseModel):
    name: str
    query: str  # the URL query string, e.g. "state=open&env=prod&sort=-opened"


class MRTable(BaseModel):
    items: list[MRTableRow]
    total: int  # rows matching the filters (all pages)
    all_count: int  # every MR, before filters
    page: int
    per_page: int
    sort: str
    facets: MRFacets
    views: list[SavedView]


class SaveViewBody(BaseModel):
    name: str
    query: str
