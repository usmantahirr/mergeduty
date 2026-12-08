"""GitLab.com polling decisions (DEPLOYMENT.md, GitLab: polling only, ETag, 429 back-off, Premium fallback)."""

from datetime import datetime, timedelta

from mergeduty.domain import gitlab_poll as gp

T = datetime.fromisoformat("2026-12-07T09:00:00+01:00")


def test_updated_after_overlaps_the_last_poll() -> None:
    assert gp.updated_after(T, T - timedelta(days=30)) == T - timedelta(minutes=1)
    assert gp.updated_after(None, T - timedelta(days=30)) == T - timedelta(days=30)


def test_429_honours_retry_after() -> None:
    assert gp.backoff_seconds(429, "120", 1) == 120
    assert gp.backoff_seconds(429, None, 3) == 240
    assert gp.backoff_seconds(429, "99999", 1) == 900
    assert gp.backoff_seconds(503, None, 2) == 60
    assert gp.backoff_seconds(200, None, 1) is None


def test_etag_cache_reuses_body_on_304() -> None:
    c = gp.EtagCache()
    assert c.headers("/mrs") == {}
    assert c.answer("/mrs", 200, 'W/"a"', [1]) == [1]
    assert c.headers("/mrs") == {"If-None-Match": 'W/"a"'}
    assert c.answer("/mrs", 304, None, None) == [1]


def test_premium_approvals_with_fallback() -> None:
    assert gp.approvals_endpoint(None) == "approval_state"
    assert gp.approvals_endpoint(True) == "approval_state"
    assert gp.approvals_endpoint(False) == "approvals"


def test_scope_follows_take_over() -> None:
    assert gp.token_scope_needed(False) == "read_api"
    assert gp.token_scope_needed(True) == "api"
