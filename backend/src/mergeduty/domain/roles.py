"""Roles and what each may do (PRD section 14, decided 8 Dec). Three roles, stored in MergeDuty, not in Okta:

- engineer: sees the work read-only and acts on their own work.
- manager: full rights to everything in MergeDuty.
- admin: only adds and removes managers. One person can be admin and manager.

The API checks these on every route (AC-4); the dashboard only hides what the API refuses.
"""

from __future__ import annotations

from enum import StrEnum


class Role(StrEnum):
    engineer = "engineer"
    manager = "manager"
    admin = "admin"


E, M, A = Role.engineer, Role.manager, Role.admin
EM = frozenset({E, M})
ONLY_M = frozenset({M})

# permission -> roles allowed
PERMISSIONS: dict[str, frozenset[Role]] = {
    # reading
    "read.today": frozenset({E, M, A}),
    "read.queue": frozenset({E, M, A}),  # admins see Today
    "read.rotation": EM,
    "read.mr": frozenset({E, M, A}),
    "read.insights": EM,
    "read.insights.people": ONLY_M,  # AC-5: per-person numbers for the person (My duty) and managers only
    "read.team_overview": ONLY_M,
    "read.people": EM,
    "read.owners": EM,
    "read.settings": EM,
    "read.repos": EM,
    "read.audit": ONLY_M,
    "read.templates": ONLY_M,
    "read.connections": ONLY_M,
    "read.my_duty": EM,
    "read.managers": frozenset({A, M}),
    # an engineer's own work
    "mr.take": EM,
    "mr.decide": EM,
    "mr.hint_feedback": EM,
    "mr.reassign": EM,  # engineers: only MRs assigned to them
    "rotation.handover": EM,  # engineers: their own day only
    "rotation.swap_request": EM,
    "rotation.mark_out_self": EM,
    "people.edit_self": EM,
    # manager: everything else
    "rotation.reassign": ONLY_M,
    "rotation.mark_out": ONLY_M,
    "pool.edit": ONLY_M,
    "people.edit": ONLY_M,
    "owners.edit": ONLY_M,
    "settings.edit": ONLY_M,
    "settings.turnaround": ONLY_M,
    "repos.edit": ONLY_M,
    "templates.edit": ONLY_M,
    "demo.control": ONLY_M,
    # admin: managers only
    "managers.edit": frozenset({A}),
}


def can(role: Role | str, permission: str) -> bool:
    return Role(role) in PERMISSIONS.get(permission, frozenset())


def permissions_for(role: Role | str) -> list[str]:
    return sorted(p for p in PERMISSIONS if can(role, p))
