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


# ------------------------------------------------------------------ notes (addendum 267af06)

def _note(i: int, author: str, body: str, system: bool = False, minutes: int = 0) -> bots.Note:
    t = T0 + timedelta(minutes=minutes)
    return bots.Note(i, author, body, system, t, t)


def test_system_notes_are_events_not_bot_results() -> None:
    notes = [_note(1, "reviewer-bot", "requested review from @bo and @fay", system=True),
             _note(2, "kai", "added 2 commits", system=True, minutes=30),
             _note(3, "cm-bot", "Score: 3/5", minutes=40)]
    assert [n.id for n in bots.bot_notes(notes)] == [3]
    ev = bots.system_events(notes)
    assert [(e.kind, e.people) for e in ev] == [("review_requested", ("bo", "fay")), ("push", ())]


def test_latest_note_by_username_and_marker() -> None:
    notes = [_note(1, "cm-bot", "old", minutes=1), _note(2, "cm-bot", "new", minutes=5),
             _note(3, "review-bot", "<!-- review-bot:summary --> ok", minutes=9), _note(4, "review-bot", "inline")]
    latest = bots.latest_note(notes, ["cm-bot"])
    assert latest is not None and latest.body == "new"
    review = bots.latest_note(notes, ["review-bot"], CFG.summary_marker)
    assert review is not None and review.id == 3


def test_cm_note_score_tickets_and_risk_with_fallbacks() -> None:
    n = bots.read_cm_note("Change management\nScore: 3/5\nTickets: ABC-101, ABC-102\nRisk level: High\n- [x] Valid")
    assert (n.score, n.tickets, n.risk, n.readable) == (3, ("ABC-101", "ABC-102"), "high", True)
    bad = bots.read_cm_note("Change management run finished. Details are in the attached report.")
    assert (bad.score, bad.tickets, bad.risk, bad.checklist, bad.readable) == (None, (), "unknown", None, False)


def test_raw_bodies_expire_30_days_after_close() -> None:
    assert bots.body_expired(T0, T0 + timedelta(days=31))
    assert not bots.body_expired(T0, T0 + timedelta(days=29))
    assert not bots.body_expired(None, T0 + timedelta(days=99))


def test_reparse_reads_stored_bodies_and_retention_drops_old_ones() -> None:
    """Addendum 267af06: raw bodies are kept per bot per MR, re-parsed without GitLab, deleted 30 days after close."""
    from mergeduty.config import bots_config, settings
    from mergeduty.services.bots import purge_bodies, reparse_all
    from mergeduty.services.sample import load_sample
    from mergeduty.services.seed import seed

    state = seed(load_sample(str(settings.sample_dir)))
    mrs = list(state.mrs.values())
    open_mr = state.mrs["messaging-918"]
    assert open_mr.bot and set(open_mr.bot.raw) == {"change_management", "code_review"}
    assert all(r.parser_version == bots.PARSER_VERSION for r in open_mr.bot.raw.values())
    old = [m for m in mrs if m.merged_at and (state.now - m.merged_at).days > 30]
    assert old and all(m.bot and not m.bot.raw and m.bot.cm_note_id for m in old)  # fields stay, bodies gone
    open_mr.bot.cm_risk = "tampered"
    assert reparse_all(mrs, bots_config()) > 0 and open_mr.bot.cm_risk != "tampered"
    unreadable = state.mrs["observability-412"].bot
    assert unreadable and not unreadable.cm_readable and unreadable.cm_risk == "unknown"
    assert purge_bodies(mrs, state.now) == 0
