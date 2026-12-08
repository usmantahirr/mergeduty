"""Slack delivery modes (PRD N-11..N-16): routing, payload shape, links, backoff, rate limit, plain text."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

from mergeduty.domain import delivery as D

NOW = datetime(2026, 12, 7, 9, 0, tzinfo=UTC)


def test_routes_per_mode() -> None:  # N-11
    assert [D.route("app", c) for c in ("dm", "channel", "email")] == ["app", "app", "email"]
    assert [D.route("webhook", c) for c in ("dm", "channel", "email")] == ["webhook", "webhook", "email"]
    assert [D.route("off", c) for c in ("dm", "channel", "email")] == ["email", "dashboard", "email"]


def test_profile_shows_only_channels_that_exist() -> None:  # N-16
    assert D.profile_channels("app") == ("dm", "email")
    assert D.profile_channels("webhook") == ("dm", "email")
    assert D.profile_channels("off") == ("email",)


def test_webhook_payload_has_text_user_link_only() -> None:  # N-12
    text = D.webhook_text(["*!624* needs a reviewer"], [("Take", "https://md.example.com/mr?id=infra-624&action=take")])
    p = D.webhook_payload(text, "UDEMODEE000", "https://md.example.com/mr?id=infra-624")
    assert set(p) == {"text", "user", "link"}
    assert p["text"] == "*!624* needs a reviewer\n<https://md.example.com/mr?id=infra-624&action=take|Take>"
    assert D.webhook_payload("x", None, "l")["user"] == ""


def test_buttons_become_links_that_name_the_action() -> None:  # N-13
    base = "https://md.example.com/"
    assert D.action_link(base, "take", "infra-624") == "https://md.example.com/mr?id=infra-624&action=take"
    assert D.action_link(base, "open_mr", "infra-624") == "https://md.example.com/mr?id=infra-624"
    assert D.action_link(base, "open_queue") == "https://md.example.com/"
    assert D.action_link(base, "handover") == "https://md.example.com/my-duty?action=handover"
    assert D.action_link(base, "accept_swap", ref="swap-1") == \
        "https://md.example.com/my-duty?action=accept_swap&ref=swap-1"


def test_thread_updates_become_new_posts_in_webhook_mode() -> None:  # N-12
    assert not D.threads("webhook") and D.threads("app")
    assert D.as_new_post(["Reviewer changed to Bo."], "!624") == ["Update on !624: Reviewer changed to Bo."]


def test_backoff_doubles_and_caps() -> None:  # N-14
    assert [D.backoff_seconds(n) for n in (1, 2, 3, 4)] == [30, 60, 120, 240]
    assert D.backoff_seconds(20) == D.BACKOFF_MAX_SECONDS


def test_after_attempt_retries_then_dead_letters() -> None:  # N-14
    a = D.after_attempt(1, False, NOW)
    assert a.status == "retrying" and a.next_at == NOW + timedelta(seconds=30)
    assert D.after_attempt(D.MAX_ATTEMPTS, False, NOW).status == "dead"
    assert D.after_attempt(1, False, NOW, retryable=False).status == "dead"
    assert D.after_attempt(3, True, NOW).status == "sent"
    assert D.retryable(503) and D.retryable(429) and D.retryable(None) and not D.retryable(404)


def test_rate_limit_per_minute() -> None:  # N-14
    sent = [NOW - timedelta(seconds=s) for s in range(3)]
    assert not D.rate_ok(sent, NOW, per_minute=3)
    assert D.rate_ok(sent, NOW, per_minute=4)
    assert D.next_free_slot(sent, NOW, per_minute=3) == NOW - timedelta(seconds=2) + timedelta(minutes=1)
    assert D.rate_ok([NOW - timedelta(minutes=2)] * 50, NOW, per_minute=3)


def test_off_mode_text_is_plain() -> None:  # N-15
    lines = ["*Merge master today* <@UDEMODEE000>", "Open <https://md.example.com/mr?id=x|!624> now"]
    assert D.to_plain(lines, {"UDEMODEE000": "Dee"}) == ["Merge master today Dee",
                                                         "Open !624 (https://md.example.com/mr?id=x) now"]


def test_webhook_urls_are_masked_and_checked() -> None:  # N-12
    url = "https://hooks.slack.com/triggers/T000/123/abcdWXYZ"
    assert D.mask(url) == "hooks.slack.com/…WXYZ"
    assert D.valid_webhook_url(url)
    assert not D.valid_webhook_url("https://example.com/hook")
