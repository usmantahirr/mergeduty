"""Who is calling. Route code only uses `Caller`, `caller` and `require`; how the person is found depends on AUTH_MODE:

- dev: the dashboard's role switcher sends the role and person in headers (demo only).
- password (phase 1): a server-side session cookie set at sign-in (HttpOnly, SameSite=Lax, Secure), plus a CSRF
  token sent back in a header on every change. See auth/provider.py; phase 2 adds Okta OIDC behind the same interface.
"""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass

from fastapi import Depends, Header, HTTPException, Request

from ..domain.roles import Role, can

ROLE_HEADER = "X-MergeDuty-Role"
USER_HEADER = "X-MergeDuty-User"
CSRF_HEADER = "X-CSRF-Token"
SESSION_COOKIE = "mergeduty_session"
CSRF_COOKIE = "mergeduty_csrf"

DEFAULT_PERSON = {"admin": "max", "manager": "max", "engineer": "dee"}
SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}


@dataclass(frozen=True)
class Caller:
    role: Role
    person: str | None

    @property
    def actor(self) -> str:
        return self.person or self.role.value

    def can(self, permission: str) -> bool:
        return can(self.role, permission)


@dataclass
class _Wiring:
    """Set by main.create_app, so this module doesn't import the services (no import cycle)."""
    mode: str = "dev"
    session: Callable[[str | None], tuple[str, str] | None] = lambda _t: None  # token -> (person, csrf)
    role_of: Callable[[str], Role | None] = lambda _p: None


wiring = _Wiring()


def caller(request: Request, x_mergeduty_role: str | None = Header(default=None),
           x_mergeduty_user: str | None = Header(default=None)) -> Caller:
    if wiring.mode == "password":
        found = wiring.session(request.cookies.get(SESSION_COOKIE))
        if not found:
            raise HTTPException(401, "Sign in first.")
        person, csrf = found
        if request.method not in SAFE_METHODS and request.headers.get(CSRF_HEADER) != csrf:
            raise HTTPException(403, "The page is out of date. Reload it and try again.")
        role = wiring.role_of(person)
        if role is None:
            raise HTTPException(403, "Your account has no role yet. Ask a manager.")
        return Caller(role, person)
    if not x_mergeduty_role:
        raise HTTPException(401, "Sign in first.")
    try:
        role = Role(x_mergeduty_role)
    except ValueError as e:
        raise HTTPException(401, f"Unknown role {x_mergeduty_role}.") from e
    person = x_mergeduty_user or DEFAULT_PERSON.get(role.value)
    return Caller(role, person or None)


def require(permission: str):  # noqa: ANN201
    def dep(c: Caller = Depends(caller)) -> Caller:
        if not c.can(permission):
            raise HTTPException(403, f"Your role ({c.role.value.replace('_', ' ')}) can't do this.")
        return c

    return dep
