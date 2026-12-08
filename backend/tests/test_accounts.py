"""Sign-in phase 1 (PRD Decisions 8 Dec; SECURITY.md "Phase 1 accounts")."""

from __future__ import annotations

from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from mergeduty.auth import secrets as sec
from mergeduty.config import Settings
from mergeduty.domain import accounts as rules
from mergeduty.main import create_app
from mergeduty.services import accounts as acc

NOW = datetime(2026, 12, 7, 9, 0, tzinfo=UTC)
GOOD = "plum-lantern-orbit-42"


def invited(st: acc.AuthState) -> str:
    return acc.create_link(st, "nia", "nia@example.com", "invite", "max", NOW)


def test_argon2id_hash_and_verify() -> None:
    h = sec.hash_password(GOOD)
    assert h.startswith("$argon2id$") and GOOD not in h
    assert sec.verify_password(h, GOOD) and not sec.verify_password(h, GOOD + "x")
    assert not sec.verify_password(None, GOOD)


def test_invite_is_single_use_and_expires_after_72_hours() -> None:
    st = acc.AuthState()
    token = invited(st)
    assert acc.find_link(st, token) and token not in str(st.model_dump())  # stored hashed only
    assert acc.accept_link(st, token, GOOD, NOW + timedelta(hours=71)) == ("nia", "invite")
    with pytest.raises(acc.AuthError, match="already used"):
        acc.accept_link(st, token, GOOD, NOW + timedelta(hours=71))
    late = invited(st)
    with pytest.raises(acc.AuthError, match="expired"):
        acc.accept_link(st, late, GOOD, NOW + timedelta(hours=72))
    # A resend replaces the earlier link.
    first, second = invited(st), invited(st)
    with pytest.raises(acc.AuthError):
        acc.accept_link(st, first, GOOD, NOW)
    assert acc.accept_link(st, second, GOOD, NOW)[0] == "nia"


def test_password_rules() -> None:
    common = sec.common_passwords()
    assert rules.password_problems("short", common)
    assert rules.password_problems("password1234", common)
    assert rules.password_problems("nia-is-very-secure", common, "nia.example@example.com", "Nia Example")
    assert rules.password_problems(GOOD, common) == []


def test_lockout_after_five_failures_for_fifteen_minutes() -> None:
    st = acc.AuthState()
    acc.accept_link(st, invited(st), GOOD, NOW)
    for _ in range(4):
        with pytest.raises(acc.AuthError, match="Wrong email or password"):
            acc.login(st, "nia@example.com", "wrong-password-1", "", NOW)
    with pytest.raises(acc.AuthError, match="Wrong email or password"):
        acc.login(st, "nia@example.com", "wrong-password-1", "", NOW)
    with pytest.raises(acc.AuthError, match="Too many tries") as e:
        acc.login(st, "nia@example.com", GOOD, "", NOW + timedelta(minutes=14))
    assert e.value.status == 429
    assert acc.login(st, "nia@example.com", GOOD, "", NOW + timedelta(minutes=15))[0] == "nia"


def test_totp_rfc6238_vector_and_two_step_sign_in() -> None:
    # RFC 6238 appendix B, SHA-1, T = 59 s: 94287082 (the last 6 digits).
    rfc_secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"
    assert sec.totp(rfc_secret, 59) == "287082"
    assert sec.verify_totp(rfc_secret, "287082", 59 + 30)  # one step of drift is fine
    st = acc.AuthState()
    acc.accept_link(st, invited(st), GOOD, NOW)
    secret, uri = acc.totp_start(st, "nia")
    assert uri.startswith("otpauth://totp/MergeDuty:nia%40example.com?secret=")
    codes = acc.totp_confirm(st, "nia", sec.totp(secret, NOW.timestamp()), NOW)
    assert len(codes) == 8
    with pytest.raises(acc.AuthError) as e:
        acc.login(st, "nia@example.com", GOOD, "", NOW)
    assert e.value.needs_code
    assert acc.login(st, "nia@example.com", GOOD, sec.totp(secret, NOW.timestamp()), NOW)[0] == "nia"
    assert acc.login(st, "nia@example.com", GOOD, codes[0], NOW)[0] == "nia"
    with pytest.raises(acc.AuthError):
        acc.login(st, "nia@example.com", GOOD, codes[0], NOW)  # recovery codes work once


def test_deactivated_person_cannot_sign_in_and_sessions_end() -> None:
    st = acc.AuthState()
    acc.accept_link(st, invited(st), GOOD, NOW)
    _, token, _ = acc.login(st, "nia@example.com", GOOD, "", NOW)
    assert acc.session_for(st, token, NOW)
    acc.set_deactivated(st, "nia", "nia@example.com", True, NOW)
    assert acc.session_for(st, token, NOW) is None
    with pytest.raises(acc.AuthError, match="deactivated"):
        acc.login(st, "nia@example.com", GOOD, "", NOW)
    with pytest.raises(acc.AuthError, match="Wrong email or password"):
        acc.login(st, "nia@example.com", "not-the-password", "", NOW)  # no hint without the password


def test_bootstrap_only_while_no_admin_can_sign_in() -> None:
    st = acc.AuthState()
    assert acc.bootstrap(st, 0, "", "ada", NOW) is None  # no email set
    token = acc.bootstrap(st, 0, "ada@example.com", "ada", NOW)
    assert token and acc.find_link(st, token).kind == "setup"  # type: ignore[union-attr]
    assert acc.bootstrap(st, 1, "ada@example.com", "ada", NOW) is None


# ------------------------------------------------------------------ the API in AUTH_MODE=password

@pytest.fixture()
def pw_client(tmp_path: Path) -> Iterator[TestClient]:
    app = create_app(Settings(state_file=tmp_path / "state.json", web_dir=tmp_path / "none",
                              auth_state_file=tmp_path / "auth.json", auth_mode="password", cookie_secure=False))
    with TestClient(app) as c:
        yield c
    create_app(Settings(state_file=tmp_path / "s2.json", web_dir=tmp_path / "none",
                        auth_state_file=tmp_path / "a2.json"))  # back to dev mode for the other tests


def test_password_mode_session_cookie_and_csrf(pw_client: TestClient) -> None:
    c = pw_client
    assert c.get("/api/me", headers={"X-MergeDuty-Role": "manager"}).status_code == 401  # headers don't count
    assert c.post("/api/auth/login", json={"email": "max@example.com", "password": "nope-nope-nope"}).status_code == 401
    r = c.post("/api/auth/login", json={"email": "max@example.com", "password": "rotation-demo-2026"})
    assert r.status_code == 200 and "httponly" in r.headers["set-cookie"].lower()
    assert c.get("/api/me").json()["person"]["id"] == "max"
    # A change without the CSRF header is refused; with it, it goes through.
    assert c.post("/api/people/nia/invite").status_code == 403
    r = c.post("/api/people/nia/invite", headers={"X-CSRF-Token": c.cookies["mergeduty_csrf"]})
    assert r.status_code == 200 and "/invite?token=" in r.json()["link"]
    audit = c.get("/api/audit").json()["rows"]
    assert any(a["action"] == "account.invite" for a in audit)
