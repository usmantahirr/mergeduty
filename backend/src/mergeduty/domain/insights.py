"""Insights rebuild (docs/INSIGHTS-REVIEW-2026-12-08.md): the numbers behind the tiles and charts. Pure: records,
the clock function and `now` are passed in.

Definitions (fixed in the review):
- First review = the first approval or request for information by a human who isn't the author (the service builds
  `first_review_at` that way; drive-by comments don't count).
- Open MRs with no review count at their current age ("plus N still waiting"), not dropped.
- Before/after splits on the launch date in the team's time zone; the "after" side is the selected period.
- Wording: "since launch", never "because of launch".
"""

from __future__ import annotations

import statistics
from collections import defaultdict
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

from .calendar import week_start
from .metrics import BusinessMinutes, MRRecord


def pct(values: Sequence[float], p: float) -> float | None:
    """Nearest-rank percentile (p in 0..1); None for no values."""
    v = sorted(values)
    if not v:
        return None
    k = max(0, min(len(v) - 1, round(p * (len(v) - 1))))
    return float(v[k])


def med(values: Sequence[float]) -> float | None:
    return float(statistics.median(values)) if values else None


def review_wait(r: MRRecord, bm: BusinessMinutes, now: datetime) -> tuple[int, bool] | None:
    """(minutes to the first review, still waiting). Open MRs without a review count at their current age."""
    if r.first_review_at is not None:
        return bm(r.ready_at, r.first_review_at), False
    if r.state == "opened":
        return bm(r.ready_at, now), True
    return None  # closed without a review: no wait to report


def ready_to_merged(r: MRRecord, bm: BusinessMinutes) -> int | None:
    return bm(r.ready_at, r.merged_at) if r.merged_at else None


def approved(r: MRRecord) -> bool:
    return r.first_decision == "approve" or r.final_at is not None


def approved_with_missing(r: MRRecord) -> bool:
    """Approved while fields were still missing: the first decision was an approval and the MR had gaps. (An MR
    approved after information was requested had its gaps filled in between.)"""
    return r.first_decision == "approve" and bool(r.missing)


@dataclass(frozen=True)
class Summary:
    n: int
    review_median: float | None
    review_p90: float | None
    still_waiting: int
    over_day_share: float | None  # waited (or is waiting) more than one working day
    merged_n: int
    rtm_median: float | None
    rtm_p90: float | None
    decided_n: int
    first_time_share: float | None  # first decision = approve
    approved_n: int
    approved_missing: int  # approved with fields missing
    busiest: str | None
    busiest_share: float | None
    complete_share: float | None  # MRs with nothing missing
    high_open_at_merge: int


def summary(records: Sequence[MRRecord], bm: BusinessMinutes, now: datetime, day_minutes: int) -> Summary:
    waits = [w for w in (review_wait(r, bm, now) for r in records) if w is not None]
    mins = [m for m, _ in waits]
    rtm = [t for t in (ready_to_merged(r, bm) for r in records) if t is not None]
    decided = [r for r in records if r.first_decision in ("approve", "request_info", "escalate")]
    appr = [r for r in records if approved(r)]
    reviewers = [r.first_reviewer for r in records if r.first_reviewer]
    busiest, share = None, None
    if reviewers:
        counts: dict[str, int] = defaultdict(int)
        for p in reviewers:
            counts[p] += 1
        busiest = max(counts, key=lambda p: counts[p])
        share = round(counts[busiest] / len(reviewers), 3)
    return Summary(
        n=len(records), review_median=med(mins), review_p90=pct(mins, 0.9),
        still_waiting=sum(1 for _, w in waits if w),
        over_day_share=round(sum(1 for m in mins if m > day_minutes) / len(mins), 3) if mins else None,
        merged_n=len(rtm), rtm_median=med(rtm), rtm_p90=pct(rtm, 0.9), decided_n=len(decided),
        first_time_share=round(sum(1 for r in decided if r.first_decision == "approve") / len(decided), 3)
        if decided else None,
        approved_n=len(appr), approved_missing=sum(1 for r in appr if approved_with_missing(r)), busiest=busiest,
        busiest_share=share,
        complete_share=round(sum(1 for r in records if not r.missing) / len(records), 3) if records else None,
        high_open_at_merge=sum(r.high_open_at_merge for r in records if r.merged_at))


@dataclass(frozen=True)
class WeekPoint:
    week: date
    n: int
    review_median: float | None
    review_p90: float | None
    still_waiting: int
    first_time_share: float | None
    rtm_median: float | None
    busiest_share: float | None
    complete_share: float | None
    over_day_share: float | None
    caught: int  # undeclared destroys caught before approval (information requested or escalated)
    approved_anyway: int  # undeclared destroys whose first decision was an approval
    mr_ids: tuple[str, ...]


def weekly(records: Sequence[MRRecord], weeks: Sequence[date], bm: BusinessMinutes, now: datetime, tz: ZoneInfo,
           day_minutes: int) -> list[WeekPoint]:
    by_week: dict[date, list[MRRecord]] = defaultdict(list)
    for r in records:
        by_week[week_start(r.ready_at.astimezone(tz).date())].append(r)
    out = []
    for w in weeks:
        rs = by_week.get(w, [])
        s = summary(rs, bm, now, day_minutes)
        und = [r for r in rs if r.undeclared]
        out.append(WeekPoint(
            week=w, n=len(rs), review_median=s.review_median, review_p90=s.review_p90, still_waiting=s.still_waiting,
            first_time_share=s.first_time_share, rtm_median=s.rtm_median, busiest_share=s.busiest_share,
            complete_share=s.complete_share, over_day_share=s.over_day_share,
            caught=sum(1 for r in und if r.first_decision in ("request_info", "escalate")),
            approved_anyway=sum(1 for r in und if r.first_decision == "approve"),
            mr_ids=tuple(r.id for r in rs)))
    return out


# ------------------------------------------------------------------ where an MR's time goes

@dataclass(frozen=True)
class Segment:
    key: str
    label: str
    median: float | None  # minutes


@dataclass(frozen=True)
class SplitBar:
    key: str
    label: str
    n: int
    segments: tuple[Segment, ...]
    ids: tuple[str, ...]
    total: float | None


def time_split(records: Sequence[MRRecord], bm: BusinessMinutes) -> list[SplitBar]:
    """IN-3. Measure the complete journey and each stage independently for the same cohort."""
    ids: dict[str, list[str]] = defaultdict(list)
    first: dict[str, list[int]] = defaultdict(list)
    info: dict[str, list[int]] = defaultdict(list)
    n_first = n_info = 0
    for r in records:
        if not r.merged_at or not r.first_decision_at:
            continue
        if r.first_decision == "approve":
            n_first += 1
            ids["first"].append(r.id)
            first["total"].append(bm(r.ready_at, r.merged_at))
            first["review"].append(bm(r.ready_at, r.first_decision_at))
            first["merge"].append(bm(r.first_decision_at, r.merged_at))
        elif r.first_decision == "request_info" and r.final_at:
            n_info += 1
            ids["info"].append(r.id)
            info["total"].append(bm(r.ready_at, r.merged_at))
            info["review"].append(bm(r.ready_at, r.first_decision_at))
            info["rounds"].append(bm(r.first_decision_at, r.final_at))
            info["merge"].append(bm(r.final_at, r.merged_at))
    return [
        SplitBar("first_time", "Approved first time", n_first, (
            Segment("review", "Wait for review", med(first["review"])),
            Segment("merge", "Approval to merge", med(first["merge"]))), tuple(ids["first"]), med(first["total"])),
        SplitBar("info_requested", "Information requested", n_info, (
            Segment("review", "Wait for review", med(info["review"])),
            Segment("rounds", "Request to approval", med(info["rounds"])),
            Segment("merge", "Approval to merge", med(info["merge"]))), tuple(ids["info"]), med(info["total"])),
    ]


# ------------------------------------------------------------------ checklist and arrivals

def field_rates(before: Sequence[MRRecord], recent: Sequence[MRRecord],
                fields: Sequence[str]) -> list[tuple[str, float, float]]:
    """(field, share missing before, share missing recently), worst remaining gap first."""
    def share(rs: Sequence[MRRecord], f: str) -> float:
        return round(sum(1 for r in rs if f in r.missing) / len(rs), 3) if rs else 0.0
    rows = [(f, share(before, f), share(recent, f)) for f in fields]
    return sorted(rows, key=lambda x: (-x[2], -x[1]))


def heatmap_mean(records: Sequence[MRRecord], tz: ZoneInfo, weeks: Sequence[date],
                 hours: range = range(8, 18)) -> list[list[float]]:
    """A typical week: per weekday × hour, the mean count per week (Research 8 Dec: a median is 0 for most cells
    because the counts are small, so the grid came out almost empty)."""
    per_week: dict[date, list[list[int]]] = {w: [[0] * len(hours) for _ in range(5)] for w in weeks}
    for r in records:
        t = r.ready_at.astimezone(tz)
        w = week_start(t.date())
        if w in per_week and t.weekday() < 5 and t.hour in hours:
            per_week[w][t.weekday()][t.hour - hours.start] += 1
    grids = list(per_week.values())
    return [[round(statistics.fmean(g[d][h] for g in grids), 2) if grids else 0.0 for h in range(len(hours))]
            for d in range(5)]


def split_launch(records: Sequence[MRRecord], launch: date, tz: ZoneInfo, before_weeks: int = 8
                 ) -> tuple[list[MRRecord], list[MRRecord]]:
    """(the `before_weeks` weeks before launch, everything since launch), split in the team's time zone."""
    lo = launch - timedelta(days=7 * before_weeks)

    def day(r: MRRecord) -> date:
        return r.ready_at.astimezone(tz).date()

    return ([r for r in records if lo <= day(r) < launch], [r for r in records if day(r) >= launch])
