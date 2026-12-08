"""Reading existing bots as data (docs/EXISTING-BOTS.md §3 and §6)."""

from datetime import datetime, timedelta

from hypothesis import given
from hypothesis import strategies as st

from mergeduty.domain import bots

T0 = datetime.fromisoformat("2026-12-04T10:00:00+01:00")
CFG = bots.BotsConfig()


def test_size_buckets() -> None:
    assert [bots.size(a, 0) for a in (0, 49, 50, 249, 250, 999, 1000)] == ["S", "S", "M", "M", "L", "L", "XL"]
    assert bots.size_label(475, 177, 48) == "+475 / −177 · 48 files"
    assert bots.size_label(3, 0, 1) == "+3 / −0 · 1 file"


@given(st.integers(0, 5000), st.integers(0, 5000))
def test_size_grows_with_lines(a: int, d: int) -> None:
    order = "SMLX"
    assert order.index(bots.size(a, d)[0]) <= order.index(bots.size(a + 10, d)[0])


def test_cm_score_label_last_one_wins() -> None:
    assert bots.cm_score(["CM Score 2/5", "bug", "CM Score 4/5"], CFG.cm_score_label) == 4
    assert bots.cm_score(["no score"], CFG.cm_score_label) is None


def test_review_effort_scoped_label() -> None:
    assert bots.review_effort(["review-effort::Medium"], "review-effort") == "medium"
    assert bots.review_effort(["review-effort::huge"], "review-effort") is None
    assert bots.review_effort([], "review-effort") is None


def test_approval_reset_by_push() -> None:
    approvals = [bots.Approval("dee", T0)]
    push = T0 + timedelta(hours=2)
    assert bots.approval_reset_by_push(approvals, push) == ["dee"]
    assert bots.current_approvals(approvals, push) == []
    again = [*approvals, bots.Approval("dee", push + timedelta(minutes=5))]
    assert bots.approval_reset_by_push(again, push) == []
    assert bots.current_approvals(again, push) == ["dee"]
    assert bots.approval_reset_by_push(approvals, None) == []


def test_reviewer_who_committed() -> None:
    assert bots.reviewers_who_committed(["dee", "eli"], ["ora", "dee"]) == ["dee"]
    assert bots.reviewers_who_committed(["eli"], ["ora"]) == []


def test_cm_checklist_best_effort() -> None:
    body = "Change management score: 3/5\n\n- [x] Valid description\n- [ ] Approval rule met\n✅ Ticket keys"
    lines = bots.parse_checklist(body)
    assert lines is not None
    assert [(x.text, x.ticked) for x in lines] == [("Valid description", True), ("Approval rule met", False),
                                                   ("Ticket keys", True)]
    assert bots.parse_checklist("Thanks for the MR, all fine.") is None


def test_cm_checked_before_push() -> None:
    assert bots.checked_before_push(T0, T0 + timedelta(minutes=1))
    assert not bots.checked_before_push(T0 + timedelta(minutes=1), T0)
    assert not bots.checked_before_push(None, T0)


def test_code_review_sha_marker_against_head() -> None:
    body = "<!-- review-bot:summary -->\n**Verdict:** Looks good.\n<!-- review-bot:sha=abc123def456 -->"
    marker = bots.review_sha(body, CFG.sha_marker)
    assert marker == "abc123def456"
    assert bots.review_covers(marker, "abc123def456") == "latest"
    assert bots.review_covers(marker, "fff999") == "older"
    assert bots.review_covers(None, "fff999") is None
    assert bots.verdict_line(body, CFG.summary_marker) == "Verdict: Looks good."
    assert bots.verdict_line("no marker here", CFG.summary_marker) is None


def test_attention_reasons_in_order() -> None:
    r = bots.reasons(reset_by_push=["dee"], committed=["dee"], cm_stale=True, review_covers="older",
                     two_systems=True, names={"dee": "Dee"})
    assert r == ["Approval reset by a push, needs a new review",
                 "Dee has committed to this MR, so Dee's approval may not count",
                 "Change-management check ran before the latest push", "Code review is for an older commit",
                 "Two systems are assigning reviewers"]
    assert bots.reasons(reset_by_push=[], committed=[], cm_stale=False, review_covers="latest",
                        two_systems=False) == []


def test_two_systems_guard() -> None:
    people = {"dee", "max"}
    assert bots.two_systems(T0, T0 + timedelta(minutes=1), "reviewer-bot", people)
    assert not bots.two_systems(T0, T0 + timedelta(minutes=5), "reviewer-bot", people)
    assert not bots.two_systems(T0, T0 + timedelta(minutes=1), "dee", people)
    assert not bots.two_systems(None, T0, "reviewer-bot", people)
