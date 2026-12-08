"""Profile: per-user message switches; locked kinds ignore them (design round 8 Dec)."""

from mergeduty.domain import prefs


def test_switches_default_on_except_digest_dm() -> None:
    assert prefs.allowed({}, "morning_master", "email")
    assert prefs.allowed({}, "monday_digest", "email")
    assert not prefs.allowed({}, "monday_digest", "dm")


def test_a_switched_off_channel_is_not_sent() -> None:
    p = {"morning.email": False, "new_mr.dm": False}
    assert not prefs.allowed(p, "morning_secondary", "email")
    assert prefs.allowed(p, "morning_secondary", "dm")
    assert not prefs.allowed(p, "new_mr_batch", "dm")


def test_locked_kinds_ignore_stored_values() -> None:
    p = {"swaps.dm": False, "destroy.dm": False}
    assert prefs.allowed(p, "swap_request", "dm")
    assert prefs.allowed(p, "destroy_alert", "dm")
    assert prefs.allowed(p, "something_new", "dm")
