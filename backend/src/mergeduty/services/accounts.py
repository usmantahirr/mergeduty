"""Sign-in phase 1: MergeDuty's own accounts (PRD Decisions 8 Dec; SECURITY.md "Phase 1 accounts").

Accounts, links and sessions live in their own small store (auth_state.json), not in the demo state, so a demo reset
or an Undo never signs anyone out or rolls back a password. People stay in the main state; an account points at a
person by id. The rules (expiry, lockout, password strength) are in domain/accounts.py; hashing in auth/secrets.py.
"""

from __future__ import annotations

import logging
import threading
from datetime import datetime, timedelta
from pathlib import Path

from pydantic import BaseModel, Field

from ..auth import secrets as sec
from ..domain import accounts as rules

log = logging.getLogger("mergeduty.auth")

SESSION_LIFETIME = timedelta(hours=12)


class Account(BaseModel):
    person: str
    email: str
    password_hash: str | None = None
    failures: int = 0
    locked_until: datetime | None = None
    deactivated: bool = False
    totp_secret: str | None = None
    totp_pending: str | None = None  # set during "Two-step sign-in" until the first code is confirmed
    recovery_hashes: list[str] = Field(default_factory=list)
    created_at: datetime | None = None
    last_sign_in: datetime | None = None


class Link(BaseModel):
    token_hash: str
    person: str
    kind: str  # invite | reset | setup
    expires_at: datetime
    used_at: datetime | None = None
    created_by: str = ""


class SessionRec(BaseModel):
    token_hash: str
    person: str
    csrf: str
    expires_at: datetime


class AuthState(BaseModel):
    accounts: dict[str, Account] = Field(default_factory=dict)  # person id -> account
    links: list[Link] = Field(default_factory=list)
    sessions: dict[str, SessionRec] = Field(default_factory=dict)  # token hash -> session


class AuthError(Exception):
    def __init__(self, message: str, status: int = 400, needs_code: bool = False) -> None:
        super().__init__(message)
        self.message, self.status, self.needs_code = message, status, needs_code


class AuthStore:
    def __init__(self, path: Path) -> None:
        self.path = path
        self.lock = threading.RLock()
        self.state = AuthState()
        if path.exists():
            try:
                self.state = AuthState.model_validate_json(path.read_text())
            except ValueError:
                log.warning("auth state unreadable; starting empty")

    def save(self) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.path.with_suffix(".tmp")
        tmp.write_text(self.state.model_dump_json())
        tmp.replace(self.path)


# ------------------------------------------------------------------ links (invite, reset, setup)

def create_link(st: AuthState, person: str, email: str, kind: str, by: str, now: datetime) -> str:
    """A new single-use link valid 72 h. Earlier unused links of the same kind for the person stop working."""
    for old in st.links:
        if old.person == person and old.kind == kind and old.used_at is None:
            old.used_at = now
    token = sec.new_token()
    st.links.append(Link(token_hash=sec.token_hash(token), person=person, kind=kind,
                         expires_at=rules.link_expiry(now), created_by=by))
    st.accounts.setdefault(person, Account(person=person, email=email, created_at=now))
    return token


def find_link(st: AuthState, token: str) -> Link | None:
    h = sec.token_hash(token)
    return next((x for x in st.links if x.token_hash == h), None)


def accept_link(st: AuthState, token: str, password: str, now: datetime, name: str = "",
                common: frozenset[str] | None = None) -> tuple[str, str]:
    """Set the password from an invite, reset or setup link. Returns (person id, link kind). Single use."""
    link = find_link(st, token)
    problem = rules.link_problem(link.expires_at if link else None, link.used_at if link else None, now)
    if problem or link is None:
        raise AuthError(problem or "This link isn't valid.", 400)
    acc = st.accounts.get(link.person)
    if acc is None or acc.deactivated:
        raise AuthError("This account is deactivated. Ask a manager.", 403)
    bad = rules.password_problems(password, common if common is not None else sec.common_passwords(),
                                  acc.email, name)
    if bad:
        raise AuthError(" ".join(bad), 400)
    acc.password_hash = sec.hash_password(password)
    acc.failures, acc.locked_until = 0, None
    link.used_at = now
    # A new password ends every other session of this person.
    st.sessions = {k: v for k, v in st.sessions.items() if v.person != link.person}
    return link.person, link.kind


# ------------------------------------------------------------------ sign in, sessions

def login(st: AuthState, email: str, password: str, code: str, now: datetime,
          person_active: bool = True) -> tuple[str, str, str]:
    """Check email, password and (when on) the two-step code. Returns (person, session token, csrf token)."""
    acc = next((a for a in st.accounts.values() if a.email.lower() == email.strip().lower()), None)
    if acc and rules.is_locked(acc.locked_until, now):
        raise AuthError("Too many tries. Wait 15 minutes, or ask a manager to reset your password.", 429)
    if not sec.verify_password(acc.password_hash if acc else None, password) or acc is None:
        if acc:
            acc.failures, acc.locked_until = rules.after_failure(acc.failures, now)
        raise AuthError("Wrong email or password.", 401)
    # Only someone who knows the password learns that the account is off.
    problem = rules.can_sign_in(acc.deactivated or not person_active, acc.password_hash is not None,
                                acc.locked_until, now)
    if problem:
        raise AuthError(problem, 403)
    if acc.totp_secret:
        if not code:
            raise AuthError("Enter the 6-digit code from your authenticator app.", 401, needs_code=True)
        if not (sec.verify_totp(acc.totp_secret, code, now.timestamp()) or _use_recovery(acc, code)):
            acc.failures, acc.locked_until = rules.after_failure(acc.failures, now)
            raise AuthError("That code didn't match. Try the newest one.", 401, needs_code=True)
    acc.failures, acc.locked_until, acc.last_sign_in = 0, None, now
    return (acc.person, *new_session(st, acc.person, now))


def _use_recovery(acc: Account, code: str) -> bool:
    h = sec.token_hash(code.strip().lower())
    if h in acc.recovery_hashes:
        acc.recovery_hashes.remove(h)
        return True
    return False


def new_session(st: AuthState, person: str, now: datetime) -> tuple[str, str]:
    token, csrf = sec.new_token(), sec.new_token()
    st.sessions = {k: v for k, v in st.sessions.items() if v.expires_at > now}
    st.sessions[sec.token_hash(token)] = SessionRec(token_hash=sec.token_hash(token), person=person, csrf=csrf,
                                                    expires_at=now + SESSION_LIFETIME)
    return token, csrf


def session_for(st: AuthState, token: str | None, now: datetime) -> SessionRec | None:
    if not token:
        return None
    rec = st.sessions.get(sec.token_hash(token))
    if rec is None or rec.expires_at <= now:
        return None
    acc = st.accounts.get(rec.person)
    if acc is None or acc.deactivated:
        return None
    return rec


def logout(st: AuthState, token: str | None) -> None:
    if token:
        st.sessions.pop(sec.token_hash(token), None)


# ------------------------------------------------------------------ account changes (Profile, People)

def change_password(st: AuthState, person: str, current: str, new: str, name: str = "") -> None:
    acc = st.accounts.get(person)
    if acc is None or not sec.verify_password(acc.password_hash, current):
        raise AuthError("Your current password didn't match.", 400)
    bad = rules.password_problems(new, sec.common_passwords(), acc.email, name)
    if bad:
        raise AuthError(" ".join(bad), 400)
    acc.password_hash = sec.hash_password(new)


def totp_start(st: AuthState, person: str) -> tuple[str, str]:
    acc = _acc(st, person)
    acc.totp_pending = sec.new_totp_secret()
    return acc.totp_pending, sec.otpauth_uri(acc.totp_pending, acc.email)


def totp_confirm(st: AuthState, person: str, code: str, now: datetime) -> list[str]:
    """Turn two-step sign-in on after the first code matches; returns the 8 recovery codes (shown once)."""
    acc = _acc(st, person)
    if not acc.totp_pending or not sec.verify_totp(acc.totp_pending, code, now.timestamp()):
        raise AuthError("That code didn't match. Check the time on your phone and try the newest code.", 400)
    acc.totp_secret, acc.totp_pending = acc.totp_pending, None
    codes = sec.new_recovery_codes()
    acc.recovery_hashes = [sec.token_hash(c) for c in codes]
    return codes


def totp_disable(st: AuthState, person: str, password: str) -> None:
    acc = _acc(st, person)
    if not sec.verify_password(acc.password_hash, password):
        raise AuthError("Your password didn't match.", 400)
    acc.totp_secret, acc.totp_pending, acc.recovery_hashes = None, None, []


def set_deactivated(st: AuthState, person: str, email: str, off: bool, now: datetime) -> None:
    """Deactivate: no sign-in, every session ends; history stays (never hard-deleted)."""
    acc = st.accounts.setdefault(person, Account(person=person, email=email, created_at=now))
    acc.deactivated = off
    if off:
        st.sessions = {k: v for k, v in st.sessions.items() if v.person != person}


def status(st: AuthState, person: str, now: datetime) -> str:
    """For People: active | invited | invite_expired | deactivated | none."""
    acc = st.accounts.get(person)
    if acc is None:
        return "none"
    if acc.deactivated:
        return "deactivated"
    if acc.password_hash:
        return "active"
    pending = [x for x in st.links if x.person == person and x.kind == "invite" and x.used_at is None]
    return "invited" if any(x.expires_at > now for x in pending) else "invite_expired" if pending else "none"


def _acc(st: AuthState, person: str) -> Account:
    acc = st.accounts.get(person)
    if acc is None or acc.deactivated:
        raise AuthError("No account for you yet.", 404)
    return acc


# ------------------------------------------------------------------ bootstrap and demo

def bootstrap(st: AuthState, admins_with_password: int, email: str, person: str, now: datetime) -> str | None:
    """First start: with no admin who can sign in, `BOOTSTRAP_ADMIN_EMAIL` gets a one-time setup link (printed in the
    logs). Once an admin exists, nothing happens."""
    if not email or admins_with_password > 0:
        return None
    return create_link(st, person, email, "setup", "bootstrap", now)


def seed_demo(st: AuthState, people: list[tuple[str, str]], password: str, now: datetime) -> None:
    """AUTH_MODE=password in demo mode: every sample person gets the demo password (docs/DEMO.md), once."""
    hashed = None
    for pid, email in people:
        acc = st.accounts.get(pid)
        if acc is None or acc.password_hash is None:
            hashed = hashed or sec.hash_password(password)
            st.accounts[pid] = Account(person=pid, email=email, password_hash=hashed, created_at=now)
