"""Sign-in phase 1 (PRD Decisions 8 Dec, SECURITY.md "Phase 1 accounts"): the rules for MergeDuty's own accounts.

Pure: the clock is passed in; hashing and secrets live in `auth/`. Invite-only, links single-use and valid 72 h,
lockout after 5 failed tries for 15 minutes, passwords of at least 12 characters that aren't common.
"""

from __future__ import annotations

import re
from collections.abc import Collection
from datetime import datetime, timedelta

LINK_VALID = timedelta(hours=72)
MAX_FAILURES = 5
LOCKOUT = timedelta(minutes=15)
MIN_LENGTH = 12


def link_expiry(now: datetime) -> datetime:
    return now + LINK_VALID


def link_problem(expires_at: datetime | None, used_at: datetime | None, now: datetime) -> str | None:
    """Why an invite, reset or setup link can't be used, in the person's words; None if it can."""
    if expires_at is None:
        return "This link isn't valid. Ask a manager for a new one."
    if used_at is not None:
        return "This link was already used. Ask a manager for a new one."
    if now >= expires_at:
        return "This link has expired (links last 72 hours). Ask a manager for a new one."
    return None


def is_locked(locked_until: datetime | None, now: datetime) -> bool:
    return locked_until is not None and now < locked_until


def after_failure(failures: int, now: datetime) -> tuple[int, datetime | None]:
    """A wrong password or code: the new failure count, and the lock end once it reaches 5 (then the count resets)."""
    failures += 1
    if failures >= MAX_FAILURES:
        return 0, now + LOCKOUT
    return failures, None


def password_problems(password: str, common: Collection[str], email: str = "", name: str = "") -> list[str]:
    """What's wrong with a new password; empty when it's fine."""
    out = []
    if len(password) < MIN_LENGTH:
        out.append(f"Use at least {MIN_LENGTH} characters.")
    low = password.lower()
    if low in common or low.rstrip("0123456789!") in common:
        out.append("That password is on the list of common passwords. Pick something less guessable.")
    parts = re.split(r"[^a-z]+", f"{email.split('@')[0]} {name}".lower())
    if any(len(part) >= 3 and part in low for part in parts):
        out.append("Don't use your name or email in the password.")
    return out


def can_sign_in(deactivated: bool, has_password: bool, locked_until: datetime | None, now: datetime) -> str | None:
    """Why this account can't sign in now (before the password is checked); None if it may try."""
    if deactivated:
        return "This account is deactivated. Ask a manager."
    if not has_password:
        return "This account isn't set up yet. Use the invite link a manager sent you."
    if is_locked(locked_until, now):
        return "Too many tries. Wait 15 minutes, or ask a manager to reset your password."
    return None
