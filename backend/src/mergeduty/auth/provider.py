"""One sign-in interface (PRD Decisions 8 Dec): routes call a provider, never a specific method.

Phase 1 ships `PasswordProvider` (MergeDuty's own accounts). Phase 2 adds `OidcProvider` for Okta, matched to people
by email, and can then turn passwords off. Both end the same way: a server-side session for a person.
"""

from __future__ import annotations

from datetime import datetime
from typing import Protocol

from ..services import accounts as acc


class AuthProvider(Protocol):
    name: str

    def sign_in(self, st: acc.AuthState, email: str, secret: str, code: str, now: datetime,
                person_active: bool) -> tuple[str, str, str]:
        """Returns (person id, session token, csrf token) or raises accounts.AuthError."""
        ...


class PasswordProvider:
    name = "password"

    def sign_in(self, st: acc.AuthState, email: str, secret: str, code: str, now: datetime,
                person_active: bool) -> tuple[str, str, str]:
        return acc.login(st, email, secret, code, now, person_active)


class OidcProvider:
    """Phase 2 (after the pilot): Okta OIDC with Authlib. Redirect to Okta, take the callback, match the email to a
    person, then `accounts.new_session`. Not built yet; ARCHITECTURE.md "Okta (phase 2)" has the setup."""

    name = "okta"

    def sign_in(self, st: acc.AuthState, email: str, secret: str, code: str, now: datetime,
                person_active: bool) -> tuple[str, str, str]:
        raise acc.AuthError("Okta sign-in is phase 2 and isn't set up.", 501)
