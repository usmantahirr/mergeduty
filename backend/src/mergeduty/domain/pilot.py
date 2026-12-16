"""Read-only staffing comparison (A-2, ROT-1..4). No time, network or state dependencies."""
from __future__ import annotations

from dataclasses import dataclass
from datetime import date, timedelta

from .rotation import DayPlan, compute_days, next_available, review_pair


@dataclass(frozen=True)
class Roster:
    project: int
    pool: tuple[str, ...]
    starts: date
    timezone: str
    holidays: frozenset[date]
    away: dict[str, set[date]]


@dataclass(frozen=True)
class Request:
    iid: int
    author: str
    reviewers: tuple[str, ...]
    draft: bool


@dataclass(frozen=True)
class Comparison:
    iid: int
    actual: tuple[str, ...]
    suggested: tuple[str, ...]

    @property
    def matches(self) -> bool:
        return len(self.suggested) == 2 and set(self.suggested) == set(self.actual)


@dataclass(frozen=True)
class Snapshot:
    day: DayPlan
    drafts: int
    rows: list[Comparison]

    @property
    def unassigned(self) -> int:
        return sum(not row.actual for row in self.rows)


def compare(roster: Roster, today: date, requests: list[Request]) -> Snapshot:
    """Compare the current reviewer set to today's base rotation if every ready MR arrived now."""
    gap = (today - roster.starts).days
    if gap > 3660:
        raise ValueError("Choose a rotation start date within the past ten years.")
    if gap < -366:
        raise ValueError("Choose a rotation start date within the next year.")
    # A rotation that hasn't started yet compares against its first duty day (security review 16 Dec).
    today = max(today, roster.starts)
    dates: list[date] = []
    cursor = roster.starts
    # Include the following workday to let ROT-2 choose a backup who can lead tomorrow.
    while len(dates) < 2 or dates[-2] < today:
        if cursor.weekday() < 5 and cursor not in roster.holidays:
            dates.append(cursor)
        cursor += timedelta(days=1)

    def available(person: str, day: date) -> bool:
        return day not in roster.away.get(person, set())

    day = compute_days(dates, roster.pool, None, available).days[-2]
    rows: list[Comparison] = []
    for mr in requests:
        if mr.draft:
            continue
        lead, backup, _ = review_pair(
            day.master, day.secondary, mr.author, False,
            lambda skip: next_available(roster.pool, day.secondary, day.date, available, skip),
        )
        rows.append(Comparison(mr.iid, mr.reviewers, tuple(p for p in (lead, backup) if p)))
    return Snapshot(day, len(requests) - len(rows), rows)
