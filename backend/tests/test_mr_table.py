"""All MRs (/mrs, queue round 8 Dec): filters, multi-key sort, the shared priority order and paging."""

from __future__ import annotations

from datetime import UTC, date, datetime, timedelta

from mergeduty.domain import mr_table as T

T0 = datetime(2026, 12, 1, 9, 0, tzinfo=UTC)


def row(iid: int, **kw: object) -> T.Row:
    base: dict[str, object] = dict(
        id=f"r-{iid}", ref=f"!{iid}", iid=iid, title=f"MR {iid}", repo="infra", author="Ada", team="Payments",
        reviewers=("Dee",), envs=("dev",), size="M", cm=4, effort="medium", approvals_given=0, approvals_required=1,
        opened_at=T0 + timedelta(days=iid % 7), ready_at=T0 + timedelta(days=iid % 7),
        waited_minutes=60 * iid, state="merged", outcome="Merged",
        flags=(), group=None, age_minutes=0, destroys=0)
    base.update(kw)
    return T.Row(**base)  # type: ignore[arg-type]


def test_filters_combine_and_empty_values_never_match_a_range() -> None:
    rows = [row(1, envs=("prod",), destroys=1), row(2, envs=("dev",)), row(3, envs=("prod",), waited_minutes=None)]
    f = T.Filters(envs=frozenset({"prod"}))
    assert [r.iid for r in rows if T.matches(r, f)] == [1, 3]
    assert [r.iid for r in rows if T.matches(r, T.Filters(destroys=True))] == [1]
    assert [r.iid for r in rows if T.matches(r, T.Filters(envs=frozenset({"prod"}), waited_min=30))] == [1]
    assert [r.iid for r in rows if T.matches(r, T.Filters(q="!2"))] == [2]
    assert [r.iid for r in rows if T.matches(r, T.Filters(opened_from=date(2026, 12, 3)))] == [2, 3]


def test_priority_sort_matches_the_queue_then_closed_newest_first() -> None:
    rows = [row(1, state="opened", group="review", age_minutes=50), row(2, state="opened", group="attention",
            age_minutes=10), row(3, state="opened", group="attention", age_minutes=300), row(4), row(5)]
    assert [r.iid for r in T.sort_rows(rows, T.parse_sort("priority"))] == [3, 2, 1, 5, 4]


def test_multi_key_sort_and_empty_values_last() -> None:
    rows = [row(1, team="B", size="L"), row(2, team="A", size=None), row(3, team="A", size="S"), row(4, team="B")]
    assert [r.iid for r in T.sort_rows(rows, T.parse_sort("team,-size"))] == [3, 2, 1, 4]
    assert [r.iid for r in T.sort_rows(rows, T.parse_sort("size"))][-1] == 2
    assert T.parse_sort("-opened,bogus,ref") == [("opened", True), ("ref", False)]


def test_pages_report_the_true_total_and_clamp() -> None:
    rows = [row(i) for i in range(1, 121)]
    items, total, n = T.page(rows, 3, 50)
    assert (len(items), total, n) == (20, 120, 3)
    assert T.page(rows, 9, 50)[2] == 3 and T.page(rows, 1, 7)[0][0].iid == 1 and len(T.page(rows, 1, 7)[0]) == 50


def test_dw13_ready_week_excludes_older_drafts_until_ready() -> None:
    draft = row(1, opened_at=T0, ready_at=T0 + timedelta(days=7))
    week = date(2026, 12, 7)
    assert T.matches(draft, T.Filters(opened_to=week))
    assert not T.matches(draft, T.Filters(ready_to=week))
    assert T.matches(draft, T.Filters(ready_from=week, ready_to=date(2026, 12, 8)))
    assert not T.matches(draft, T.Filters(opened_from=week))
