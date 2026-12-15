"""Metrics (M-1..M-6, MI-1) and the numbers behind every Insights and Team overview chart.

Inputs are plain records built by the service layer; all time is passed in.
"""

from __future__ import annotations

import statistics
from collections import Counter, defaultdict
from collections.abc import Callable, Collection, Iterable, Sequence
from dataclasses import dataclass, field
from datetime import date, datetime
from zoneinfo import ZoneInfo

from .calendar import business_minutes, week_start
from .plan_facts import RISK_ORDER

BusinessMinutes = Callable[[datetime, datetime], int]


@dataclass(frozen=True)
class MRRecord:
    id: str
    ref: str
    repo: str
    title: str
    author: str
    author_team: str
    state: str  # opened | merged | closed
    ready_at: datetime
    assigned_at: datetime | None = None
    first_review_at: datetime | None = None
    first_reviewer: str | None = None
    first_decision: str | None = None  # approve | request_info | escalate
    first_decision_at: datetime | None = None
    first_decision_by: str | None = None
    final_at: datetime | None = None  # approval after information was requested
    merged_at: datetime | None = None
    missing: tuple[str, ...] = ()
    risk_levels: tuple[str, ...] = ()  # one per destroy or replace
    undeclared: int = 0
    escalated: bool = False
    findings: dict[str, int] = field(default_factory=dict)
    high_open_at_merge: int = 0  # review-bot High findings still unresolved when it merged


def median(values: Iterable[float]) -> float | None:
    v = list(values)
    return float(statistics.median(v)) if v else None


def make_clock(holidays: Collection[date], tz: ZoneInfo) -> BusinessMinutes:
    return lambda a, b: business_minutes(a, b, holidays, tz)


def ttfr(r: MRRecord, bm: BusinessMinutes) -> int | None:
    """M-1: ready to first human review, business minutes."""
    if r.first_review_at is None:
        return None
    return bm(r.ready_at, r.first_review_at)


# ------------------------------------------------------------------ weekly series (M-1..M-3, M-5)

@dataclass(frozen=True)
class WeekStat:
    week: date
    arrived: int
    reviewed: int
    median_ttfr: float | None  # minutes
    worst_ttfr: int | None
    resolved: int
    resolved_by_secondary: int
    missing_per_mr: float | None
    past_target: int | None
    within_target_share: float | None
    missing_by_field: dict[str, int]
    mr_ids: tuple[str, ...]
    resolved_ids: tuple[str, ...]
    backup_ids: tuple[str, ...]


def weekly(records: Sequence[MRRecord], weeks: Sequence[date], bm: BusinessMinutes,
           secondary_on: Callable[[date], str | None], tz: ZoneInfo, target_minutes: int | None,
           fields: Sequence[str]) -> list[WeekStat]:
    by_week: dict[date, list[MRRecord]] = defaultdict(list)
    resolved_by_week: dict[date, list[MRRecord]] = defaultdict(list)
    for r in records:
        by_week[week_start(r.ready_at.astimezone(tz).date())].append(r)
        if r.first_decision_at is not None:
            resolved_by_week[week_start(r.first_decision_at.astimezone(tz).date())].append(r)
    out: list[WeekStat] = []
    for w in weeks:
        rs = by_week.get(w, [])
        waits = [t for t in (ttfr(r, bm) for r in rs) if t is not None]
        resolved = resolved_by_week.get(w, [])
        by_sec = []
        for r in resolved:
            assert r.first_decision_at is not None
            if r.first_decision_by and r.first_decision_by == secondary_on(r.first_decision_at.astimezone(tz).date()):
                by_sec.append(r.id)
        past = within = None
        if target_minutes is not None and waits:
            past = sum(1 for t in waits if t > target_minutes)
            within = round(sum(1 for t in waits if t <= target_minutes) / len(waits), 3)
        counts = Counter(f for r in rs for f in r.missing)
        out.append(WeekStat(
            week=w, arrived=len(rs), reviewed=len(waits), median_ttfr=median(waits),
            worst_ttfr=max(waits) if waits else None, resolved=len(resolved), resolved_by_secondary=len(by_sec),
            resolved_ids=tuple(r.id for r in resolved), backup_ids=tuple(by_sec),
            missing_per_mr=round(sum(len(r.missing) for r in rs) / len(rs), 2) if rs else None,
            past_target=past, within_target_share=within,
            missing_by_field={f: counts.get(f, 0) for f in fields}, mr_ids=tuple(r.id for r in rs)))
    return out


# ------------------------------------------------------------------ where the time goes

STAGES = [
    ("opened_to_assigned", "Opened to assigned"),
    ("assigned_to_review", "Assigned to first review"),
    ("waiting_on_author", "Information requested to author fixed"),
    ("review_to_merge", "First review to merged"),
]


@dataclass(frozen=True)
class StageStat:
    key: str
    label: str
    median: float | None
    count: int


def stages(records: Sequence[MRRecord], bm: BusinessMinutes) -> list[StageStat]:
    vals: dict[str, list[int]] = defaultdict(list)
    for r in records:
        if r.assigned_at:
            vals["opened_to_assigned"].append(bm(r.ready_at, r.assigned_at))
            if r.first_review_at:
                vals["assigned_to_review"].append(bm(r.assigned_at, r.first_review_at))
        if r.first_decision == "request_info" and r.first_decision_at and r.final_at:
            vals["waiting_on_author"].append(bm(r.first_decision_at, r.final_at))
        if r.first_review_at and r.merged_at:
            vals["review_to_merge"].append(bm(r.first_review_at, r.merged_at))
    return [StageStat(k, label, median(vals[k]), len(vals[k])) for k, label in STAGES]


# ------------------------------------------------------------------ arrivals heatmap

def heatmap(records: Sequence[MRRecord], tz: ZoneInfo, hours: range = range(8, 18)) -> list[list[int]]:
    """Rows Monday..Friday, columns per hour."""
    grid = [[0 for _ in hours] for _ in range(5)]
    for r in records:
        t = r.ready_at.astimezone(tz)
        if t.weekday() < 5 and t.hour in hours:
            grid[t.weekday()][t.hour - hours.start] += 1
    return grid


SLOT_MINUTES = 15


def arrival_slots(records: Sequence[MRRecord], tz: ZoneInfo) -> list[int]:
    """Weekday arrivals per 15-minute slot of the day (96 slots), in the team's time zone. Lets the page say what
    share arrives after any notify time without asking the server again (Settings, while the time is edited)."""
    slots = [0] * (24 * 60 // SLOT_MINUTES)
    for r in records:
        t = r.ready_at.astimezone(tz)
        if t.weekday() < 5:
            slots[(t.hour * 60 + t.minute) // SLOT_MINUTES] += 1
    return slots


def share_after(slots: Sequence[int], hhmm: str) -> int | None:
    """Percent of weekday arrivals at or after a time of day ("08:45"), i.e. the morning message goes out before
    them. None when nothing arrived."""
    total = sum(slots)
    if not total:
        return None
    h, m = (int(x) for x in hhmm.split(":"))
    first = (h * 60 + m + SLOT_MINUTES - 1) // SLOT_MINUTES  # a slot counts only if it starts at or after the time
    return round(100 * sum(slots[first:]) / total)


# ------------------------------------------------------------------ load per engineer (M-4)

@dataclass(frozen=True)
class LoadStat:
    person: str
    first_reviews: int
    decisions: int


def load(records: Sequence[MRRecord], pool: Sequence[str]) -> list[LoadStat]:
    reviews = Counter(r.first_reviewer for r in records if r.first_reviewer)
    decisions = Counter(r.first_decision_by for r in records if r.first_decision_by)
    return sorted((LoadStat(p, reviews.get(p, 0), decisions.get(p, 0)) for p in pool),
                  key=lambda s: -s.first_reviews)


def band(avg: float) -> tuple[float, float]:
    """Fair share: within 25% of the average, and never narrower than plus or minus 2 reviews."""
    width = max(2.0, 0.25 * avg)
    return max(0.0, avg - width), avg + width


def fair_band(stats: Sequence[LoadStat]) -> tuple[float, float, float]:
    """Pool average and its fair-share band."""
    if not stats:
        return 0.0, 0.0, 0.0
    avg = sum(s.first_reviews for s in stats) / len(stats)
    lo, hi = band(avg)
    return round(avg, 1), round(lo, 1), round(hi, 1)


def weeks_outside(records: Sequence[MRRecord], pool: Sequence[str], weeks: Sequence[date],
                  tz: ZoneInfo, *, above_only: bool = False) -> dict[str, int]:
    """How many weeks each person's first reviews sat outside that week's fair-share band (B5: orange only
    after two or more)."""
    out = dict.fromkeys(pool, 0)
    by_week: dict[date, Counter[str]] = defaultdict(Counter)
    for r in records:
        if r.first_reviewer and r.first_review_at:
            by_week[week_start(r.first_review_at.astimezone(tz).date())][r.first_reviewer] += 1
    for w in weeks:
        c = by_week.get(w)
        if not c:
            continue
        avg = sum(c.get(p, 0) for p in pool) / max(1, len(pool))
        lo, hi = (round(round(edge, 1)) for edge in band(avg))
        for p in pool:
            if c.get(p, 0) > hi or (not above_only and c.get(p, 0) < lo):
                out[p] += 1
    return out


def busiest_share(records: Sequence[MRRecord]) -> tuple[str | None, float]:
    c = Counter(r.first_reviewer for r in records if r.first_reviewer)
    total = sum(c.values())
    if not total:
        return None, 0.0
    who, n = c.most_common(1)[0]
    return who, round(n / total, 3)


# ------------------------------------------------------------------ requesting teams (MI-1)

@dataclass(frozen=True)
class TeamStat:
    team: str
    mrs: int
    with_destroys: int
    undeclared: int
    missing_per_mr: float
    median_wait: float | None
    escalated: int
    approved_first: int
    info_requested: int
    mr_ids: tuple[str, ...]


def teams(records: Sequence[MRRecord], bm: BusinessMinutes) -> list[TeamStat]:
    groups: dict[str, list[MRRecord]] = defaultdict(list)
    for r in records:
        groups[r.author_team].append(r)
    out = []
    for team, rs in groups.items():
        waits = [t for t in (ttfr(r, bm) for r in rs) if t is not None]
        out.append(TeamStat(
            team=team, mrs=len(rs), with_destroys=sum(1 for r in rs if r.risk_levels),
            undeclared=sum(1 for r in rs if r.undeclared),
            missing_per_mr=round(sum(len(r.missing) for r in rs) / len(rs), 2),
            median_wait=median(waits), escalated=sum(1 for r in rs if r.first_decision == "escalate"),
            approved_first=sum(1 for r in rs if r.first_decision == "approve"),
            info_requested=sum(1 for r in rs if r.first_decision == "request_info"),
            mr_ids=tuple(r.id for r in rs)))
    return sorted(out, key=lambda t: -t.mrs)


# ------------------------------------------------------------------ risk per week (RK)

def risk_by_week(records: Sequence[MRRecord], weeks: Sequence[date], tz: ZoneInfo) -> list[dict[str, int | str]]:
    """Per week: MRs with a destroy, split by their highest risk, and how many were undeclared."""
    out: list[dict[str, int | str]] = []
    by_week: dict[date, list[MRRecord]] = defaultdict(list)
    for r in records:
        by_week[week_start(r.ready_at.astimezone(tz).date())].append(r)
    for w in weeks:
        row: dict[str, int | str] = {"week": w.isoformat(), **dict.fromkeys(RISK_ORDER, 0), "undeclared": 0}
        for r in by_week.get(w, []):
            if not r.risk_levels:
                continue
            top = max(r.risk_levels, key=RISK_ORDER.index)
            row[top] = int(row[top]) + 1
            if r.undeclared:
                row["undeclared"] = int(row["undeclared"]) + 1
        out.append(row)
    return out


def findings_totals(records: Sequence[MRRecord]) -> dict[str, int]:
    c: Counter[str] = Counter()
    for r in records:
        c.update(r.findings)
    return {k: c.get(k, 0) for k in ("high", "medium", "low")}


def most_missed(records: Sequence[MRRecord], n: int = 4) -> list[tuple[str, int]]:
    return Counter(f for r in records for f in r.missing).most_common(n)


def overloaded(records: Sequence[MRRecord], days: dict[str, int]) -> set[str]:
    """MI-2. Compare first reviews against available days, preserving the existing fair-band tolerance."""
    reviewed = Counter(r.first_reviewer for r in records if r.first_reviewer in days)
    per_day = sum(reviewed.values()) / max(1, sum(days.values()))
    return {p for p, n in days.items() if n and reviewed[p] > band(n * per_day)[1]}
