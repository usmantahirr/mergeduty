"""ROT-1..8, ROTATION.md edge cases."""

from datetime import date, timedelta

from hypothesis import given, settings
from hypothesis import strategies as st

from mergeduty.domain.calendar import business_minutes, is_workday, next_workday, workdays
from mergeduty.domain.rotation import DayPlan, compute_days, days_held, handover, replace_person

POOL = ["ada", "bo", "cy", "dee", "eli", "fay", "gus", "hal", "ivy"]
HOLIDAYS = {date(2026, 12, 25), date(2026, 12, 26)}


def everyone(_p: str, _d: date) -> bool:
    return True


def days(start: date, n: int) -> list[date]:
    return workdays(start, start + timedelta(days=n), HOLIDAYS)


def test_rot1_every_working_day_has_master_and_secondary_60_days() -> None:
    res = compute_days(days(date(2026, 12, 7), 60), POOL, "dee", everyone)
    assert all(p.master and p.secondary for p in res.days)


def test_rot2_secondary_leads_next_day() -> None:
    res = compute_days(days(date(2026, 12, 7), 30), POOL, "dee", everyone)
    for a, b in zip(res.days, res.days[1:], strict=False):
        assert a.secondary == b.master


def test_rot3_weekends_and_holidays_skipped() -> None:
    assert next_workday(date(2026, 12, 4), HOLIDAYS) == date(2026, 12, 7)  # Friday -> Monday
    assert next_workday(date(2026, 12, 24), HOLIDAYS) == date(2026, 12, 28)  # over Christmas
    assert not is_workday(date(2026, 12, 25), HOLIDAYS)


def test_rot4_out_master_is_skipped_and_owed() -> None:
    d = date(2026, 12, 7)
    res = compute_days([d], POOL, "dee", lambda p, _d: p != "dee")
    assert res.days[0].master == "eli" and res.days[0].secondary == "fay"
    assert res.owed["dee"] == 1


def test_rot5_handover_secondary_becomes_master() -> None:
    plan = DayPlan(date(2026, 12, 7), "dee", "eli")
    out = handover(plan, POOL, lambda p, _d: p != "gus")
    assert (out.master, out.secondary, out.source, out.pinned) == ("eli", "fay", "handover", True)


def test_handover_skips_out_people_for_new_secondary() -> None:
    plan = DayPlan(date(2026, 12, 8), "eli", "fay")
    out = handover(plan, POOL, lambda p, _d: p != "gus")
    assert out.secondary == "hal"


def test_rot7_pinned_day_kept_and_next_day_follows_it() -> None:
    ds = days(date(2026, 12, 7), 10)
    pinned = {ds[2]: DayPlan(ds[2], "cy", "bo", "override", True)}
    res = compute_days(ds, POOL, "dee", everyone, pinned)
    assert res.days[2].master == "cy" and res.days[2].source == "override"
    assert res.days[3].master == "bo"


def test_replace_secondary_keeps_master() -> None:
    plan = DayPlan(date(2026, 12, 7), "dee", "eli")
    out = replace_person(plan, "eli", POOL, lambda p, _d: p not in ("eli", "gus"), "out")
    assert out.master == "dee" and out.secondary == "fay"


def test_edge_pool_of_two_one_out_is_understaffed() -> None:
    res = compute_days([date(2026, 12, 7)], ["ada", "bo"], "ada", lambda p, _d: p == "bo")
    assert res.days[0].master == "bo" and res.days[0].secondary is None and res.days[0].understaffed


def test_edge_everyone_out_no_master() -> None:
    res = compute_days([date(2026, 12, 7)], POOL, "ada", lambda _p, _d: False)
    assert res.days[0].master is None


@settings(max_examples=60, deadline=None)
@given(out_person=st.sampled_from(POOL), out_start=st.integers(0, 15), cursor=st.sampled_from(POOL))
def test_rot8_fairness_four_weeks_one_person_out_three_days(out_person: str, out_start: int, cursor: str) -> None:
    ds = days(date(2027, 1, 4), 27)[:20]
    out_days = set(ds[out_start:out_start + 3])
    res = compute_days(ds, POOL, cursor, lambda p, d: not (p == out_person and d in out_days))
    held = days_held(res.days)
    counts = [held.get(p, {"master": 0})["master"] for p in POOL]
    assert max(counts) - min(counts) <= 1


@given(st.lists(st.sampled_from(POOL), min_size=2, max_size=9, unique=True), st.integers(0, 30))
def test_recompute_is_deterministic(pool: list[str], n: int) -> None:
    ds = days(date(2026, 12, 7), n)
    assert compute_days(ds, pool, pool[0], everyone).days == compute_days(ds, pool, pool[0], everyone).days


def test_business_minutes_skip_nights_and_weekends() -> None:
    from datetime import datetime
    from zoneinfo import ZoneInfo

    tz = ZoneInfo("Europe/Amsterdam")
    fri = datetime(2026, 12, 4, 16, 50, tzinfo=tz)
    mon = datetime(2026, 12, 7, 9, 30, tzinfo=tz)
    assert business_minutes(fri, mon, HOLIDAYS, tz) == 70 + 30


# ------------------------------------------------------------------ A-2, A-5: two reviewers after take-over

def _next(order: list[str]):
    return lambda exclude: next((p for p in order if p not in exclude), None)


def test_a2_master_owns_secondary_reviews() -> None:
    from mergeduty.domain.rotation import review_pair
    assert review_pair("dee", "eli", "pia", False, _next(["fay", "gus"])) == ("dee", "eli", "rotation")


def test_a2_mr_by_the_master_gets_the_secondary_plus_the_next_person() -> None:
    from mergeduty.domain.rotation import review_pair
    assert review_pair("dee", "eli", "dee", False, _next(["eli", "fay", "gus"])) == ("eli", "fay", "author_is_master")


def test_a2_author_is_the_secondary() -> None:
    from mergeduty.domain.rotation import review_pair
    assert review_pair("dee", "eli", "eli", False, _next(["fay"])) == ("dee", "fay", "rotation")


def test_a5_overflow_moves_ownership_both_stay_reviewers() -> None:
    from mergeduty.domain.rotation import review_pair
    assert review_pair("dee", "eli", "pia", True, _next(["fay"])) == ("eli", "dee", "overflow")


# ------------------------------------------------------------------ queue redesign (design round 8 Dec)

def test_queue_flag_priority_group_and_next_step() -> None:
    from mergeduty.domain.queue import Flag, group_of, next_step, ordered

    flags = [Flag("missing", "Missing: x", "amber"), Flag("escalated", "Escalated", "red"),
             Flag("critical_destroy", "Critical destroy", "red"), Flag("similar", "Similar to !1", "blue")]
    assert [f.kind for f in ordered(flags)] == ["critical_destroy", "escalated", "missing", "similar"]
    assert group_of(flags, approved=False) == "attention"
    assert next_step(flags, "attention", False) == ("Check the destroy", True)
    assert group_of([Flag("similar", "Similar", "blue")], approved=True) == "merge"
    assert next_step([], "merge", True) == ("Merge in GitLab", False)
    assert group_of([Flag("long_wait", "Waiting long", "amber")], approved=False) == "review"
    assert next_step([Flag("long_wait", "", "amber")], "review", True) == ("Review now", True)
    assert next_step([Flag("approval_reset", "", "amber")], "attention", False) == ("Review again", False)


def test_rotation_page_default_view_by_team_size() -> None:
    """Rotation redesign, 8 Dec: Timeline up to `timeline_max_people` (10), List above it."""
    from mergeduty.domain import rotation as R
    assert R.default_view(10, 10) == "timeline"
    assert R.default_view(11, 10) == "list"
    assert R.default_view(4, 3) == "list"


def test_fair_band_floor_and_one_more() -> None:
    from mergeduty.domain import rotation as R
    assert R.fair_band(23, 9) == (2, 3)
    assert R.fair_band(18, 9) == (2, 2)
    assert R.fair_band(5, 0) == (0, 0)


def test_dw21_recommendation_and_exchange() -> None:
    from mergeduty.domain.rotation import exchange, recommend

    assert recommend(POOL, {"ada"}, {"bo"}, {"cy": 8, "dee": 7}, {"eli": 3}, 8) == "fay"
    assert recommend(["ada"], {"ada"}, set(), {}, {}, 8) is None
    assert exchange("secondary", ("dee", "eli"), ("fay", "gus")) == (("dee", "gus"), ("fay", "eli"))
