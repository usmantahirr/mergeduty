"""Who is calling. Phase 0 (AUTH_MODE=dev): the dashboard's role switcher sends the role and person in headers.
Okta (OIDC) replaces this later; route code only uses `Caller` and `require`.
"""

from __future__ import annotations

from dataclasses import dataclass

from fastapi import Depends, Header, HTTPException

from .domain.roles import Role, can

ROLE_HEADER = "X-MergeDuty-Role"
USER_HEADER = "X-MergeDuty-User"

DEFAULT_PERSON = {"super_admin": "max", "admin": "hal", "manager": "max", "engineer": "dee", "team_lead": "kai",
                  "viewer": None}


@dataclass(frozen=True)
class Caller:
    role: Role
    person: str | None

    @property
    def actor(self) -> str:
        return self.person or self.role.value

    def can(self, permission: str) -> bool:
        return can(self.role, permission)


def caller(x_mergeduty_role: str | None = Header(default=None),
           x_mergeduty_user: str | None = Header(default=None)) -> Caller:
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
