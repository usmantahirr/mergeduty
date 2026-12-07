"""Roles and what each may do (PRD section 14, AC-4, AC-5). The API checks these on every route."""

from __future__ import annotations

from enum import StrEnum


class Role(StrEnum):
    super_admin = "super_admin"
    admin = "admin"
    manager = "manager"
    engineer = "engineer"
    team_lead = "team_lead"
    viewer = "viewer"


ALL = frozenset(Role)
STAFF = frozenset({Role.admin, Role.manager, Role.engineer})

# permission -> roles allowed (super admin is always allowed)
PERMISSIONS: dict[str, frozenset[Role]] = {
    # reading
    "read.today": ALL,
    "read.queue": ALL,
    "read.rotation": ALL,
    "read.mr": frozenset({Role.admin, Role.manager, Role.engineer, Role.team_lead, Role.viewer}),
    "read.insights": frozenset({Role.admin, Role.manager, Role.engineer, Role.team_lead}),
    "read.insights.people": frozenset({Role.admin, Role.manager, Role.engineer}),  # AC-5: never team leads
    "read.team_overview": frozenset({Role.admin, Role.manager}),
    "read.people": STAFF,
    "read.owners": STAFF,
    "read.settings": STAFF,
    "read.audit": frozenset({Role.admin, Role.manager}),
    "read.repos": frozenset({Role.admin, Role.manager}),
    "read.templates": frozenset({Role.admin, Role.manager}),
    "templates.edit": frozenset({Role.admin, Role.manager}),
    "read.my_duty": frozenset({Role.manager, Role.engineer}),
    # engineer actions
    "mr.take": frozenset({Role.manager, Role.engineer}),
    "mr.decide": frozenset({Role.manager, Role.engineer}),
    "mr.hint_feedback": frozenset({Role.manager, Role.engineer}),
    "rotation.handover": frozenset({Role.manager, Role.engineer}),  # engineers: their own day only
    "rotation.swap_request": frozenset({Role.manager, Role.engineer}),
    "rotation.mark_out_self": frozenset({Role.manager, Role.engineer}),
    "mr.reassign": frozenset({Role.manager, Role.engineer}),  # engineers: only MRs assigned to them
    # manager
    "rotation.reassign": frozenset({Role.manager}),
    "rotation.mark_out": frozenset({Role.manager}),
    "pool.edit": frozenset({Role.manager}),
    "settings.turnaround": frozenset({Role.manager, Role.admin}),
    "demo.control": frozenset({Role.manager, Role.admin}),
    # admin
    "people.edit": frozenset({Role.admin, Role.manager}),
    "owners.edit": frozenset({Role.admin, Role.manager}),
    "settings.edit": frozenset({Role.admin}),
    "repos.edit": frozenset({Role.admin}),
    "roles.edit": frozenset(),  # super admin only
}


def can(role: Role | str, permission: str) -> bool:
    r = Role(role)
    if r is Role.super_admin:
        return True
    return r in PERMISSIONS.get(permission, frozenset())


def permissions_for(role: Role | str) -> list[str]:
    return sorted(p for p in PERMISSIONS if can(role, p))
