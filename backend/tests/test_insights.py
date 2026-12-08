"""Insights rebuild (docs/INSIGHTS-REVIEW-2026-12-08.md): metric definitions."""

from __future__ import annotations

from datetime import UTC, date, datetime, timedelta
from zoneinfo import ZoneInfo

from mergeduty.domain import insights as I
from mergeduty.domain.metrics import MRRecord

T0 = datetime(2026, 11, 2, 9, 0, tzinfo=UTC)
TZ = ZoneInfo("Europe/Amsterdam")


def clock(a: datetime, b: datetime) -> int:
    return int((b - a).total_seconds() // 60)


def rec(i: int, **kw: object) -> MRRecord:
    base: dict[str, object] = dict(id=f"m{i}", ref=f"!{i}", repo="r", title="t", author="ada", author_team="x",
                                   state="merged", ready_at=T0 + timedelta(days=i))
    base.update(kw)
    return MRRecord(**base)  # type: ignore[arg-type]


def test_open_unreviewed_mrs_count_at_their_current_age() -> None:
    now = T0 + timedelta(hours=10)
    rs = [rec(0, first_review_at=T0 + timedelta(hours=1)), rec(1, state="opened", ready_at=T0)]
    s = I.summary(rs, clock, now, 540)
    assert s.still_waiting == 1 and s.review_median == (60 + 600) / 2
    assert I.review_wait(rec(2, state="closed"), clock, now) is None  # closed without a review: no wait


def test_first_time_rate_ready_to_merged_and_approved_with_missing() -> None:
    rs = [
        rec(0, first_decision="approve", first_decision_at=T0 + timedelta(hours=1), merged_at=T0 + timedelta(hours=3),
            missing=("rollback_plan",)),
        rec(1, first_decision="request_info", first_decision_at=T0 + timedelta(days=1, hours=1),
            final_at=T0 + timedelta(days=1, hours=5), merged_at=T0 + timedelta(days=1, hours=6), missing=("areas",)),
    ]
    s = I.summary(rs, clock, T0, 540)
    assert s.first_time_share == 0.5 and s.approved_missing == 1  # the second had its gaps filled before approval
    assert s.rtm_median == (180 + 360) / 2
    bars = {b.key: b for b in I.time_split(rs, clock)}
    assert [g.median for g in bars["first_time"].segments] == [60, 120]
    assert [g.median for g in bars["info_requested"].segments] == [60, 240, 60]


def test_before_after_split_uses_the_team_time_zone() -> None:
    launch = date(2026, 11, 9)
    late_sunday = rec(0, ready_at=datetime(2026, 11, 8, 23, 30, tzinfo=UTC))  # Monday 00:30 in Amsterdam
    before, after = I.split_launch([late_sunday], launch, TZ)
    assert before == [] and after == [late_sunday]


def test_heatmap_is_the_mean_per_week_not_a_sum() -> None:
    monday9 = datetime(2026, 11, 2, 9, 10, tzinfo=TZ)
    weeks = [date(2026, 11, 2), date(2026, 11, 9), date(2026, 11, 16)]
    rs = [rec(i, ready_at=monday9) for i in range(9)] + [rec(20, ready_at=monday9 + timedelta(days=7))]
    grid = I.heatmap_mean(rs, TZ, weeks)
    assert grid[0][1] == round(10 / 3, 2)  # weeks had 9, 1 and 0 MRs at Monday 09:00: mean 3.33 a week, not the sum
    assert grid[0][2] == 0.0


def test_undeclared_destroys_caught_or_approved_anyway() -> None:
    rs = [rec(0, undeclared=1, first_decision="request_info"), rec(1, undeclared=1, first_decision="escalate"),
          rec(2, undeclared=1, first_decision="approve"), rec(3, first_decision="approve")]
    w = I.weekly(rs, [date(2026, 11, 2)], clock, T0, TZ, 540)[0]
    assert (w.caught, w.approved_anyway) == (2, 1)
