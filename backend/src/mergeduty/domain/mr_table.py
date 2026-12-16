"""All MRs (/mrs, queue round 8 Dec): filter, sort and page the MR table. Pure: rows come in as plain values.

The `priority` sort is the queue's own order (queue.sort_key), so Today and /mrs list MRs identically.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass, field
from datetime import date, datetime

from . import queue


@dataclass(frozen=True)
class Row:
    id: str
    ref: str
    iid: int
    title: str
    repo: str
    author: str
    team: str
    reviewers: tuple[str, ...]
    envs: tuple[str, ...]
    size: str | None
    cm: int | None
    effort: str | None
    approvals_given: int
    approvals_required: int
    opened_at: datetime
    ready_at: datetime
    waited_minutes: int | None  # working minutes to the first review; None if not reviewed yet
    state: str  # opened | merged | closed
    outcome: str
    flags: tuple[str, ...]
    group: str | None  # attention | review | merge for open MRs; None otherwise
    age_minutes: int
    destroys: int
    plan: str = ""  # the plan-summary bot's worst environment, e.g. "PROD · 1 destroy"


@dataclass(frozen=True)
class Filters:
    q: str = ""
    repos: frozenset[str] = field(default_factory=frozenset)
    teams: frozenset[str] = field(default_factory=frozenset)
    envs: frozenset[str] = field(default_factory=frozenset)
    flags: frozenset[str] = field(default_factory=frozenset)
    states: frozenset[str] = field(default_factory=frozenset)
    reviewers: frozenset[str] = field(default_factory=frozenset)
    groups: frozenset[str] = field(default_factory=frozenset)
    destroys: bool = False
    opened_from: date | None = None
    opened_to: date | None = None
    ready_from: date | None = None
    ready_to: date | None = None
    waited_min: int | None = None  # minutes
    waited_max: int | None = None


def matches(r: Row, f: Filters) -> bool:
    q = f.q.strip().lower().lstrip("!")
    if q and q not in str(r.iid) and q not in r.title.lower() and q not in r.repo.lower():
        return False
    checks = (
        (f.repos, {r.repo}), (f.teams, {r.team}), (f.envs, set(r.envs)), (f.flags, set(r.flags)),
        (f.states, {r.state}), (f.reviewers, set(r.reviewers)), (f.groups, {r.group} if r.group else set()),
    )
    if any(want and not (want & have) for want, have in checks):
        return False
    if f.destroys and not r.destroys:
        return False
    d = r.opened_at.date()
    if (f.opened_from and d < f.opened_from) or (f.opened_to and d > f.opened_to):
        return False
    ready = r.ready_at.date()
    if (f.ready_from and ready < f.ready_from) or (f.ready_to and ready > f.ready_to):
        return False
    if f.waited_min is not None and (r.waited_minutes is None or r.waited_minutes < f.waited_min):
        return False
    return not (f.waited_max is not None and (r.waited_minutes is None or r.waited_minutes > f.waited_max))


SORTABLE = ("priority", "ref", "title", "repo", "author", "team", "env", "size", "cm", "effort", "approvals",
            "opened", "ready", "waited", "state", "outcome")
_SIZE = {"XS": 0, "S": 1, "M": 2, "L": 3, "XL": 4}
_EFFORT = {"low": 0, "medium": 1, "high": 2}


def _key(r: Row, name: str) -> tuple:
    """A sort key that puts empty values last whatever the direction is handled by the caller."""
    if name == "priority":
        # Open MRs in queue order (group, then oldest first), then closed and merged, newest first.
        if r.group:
            return (0, *queue.sort_key(r.group, r.age_minutes))
        return (1, -r.opened_at.timestamp())
    v: object = {
        "ref": (r.repo, r.iid), "title": r.title.lower(), "repo": r.repo, "author": r.author.lower(),
        "team": r.team.lower(), "env": ("prod" not in r.envs, ",".join(r.envs)),
        "size": _SIZE.get(r.size or ""), "cm": r.cm, "effort": _EFFORT.get(r.effort or ""),
        "approvals": (r.approvals_given >= r.approvals_required, r.approvals_given), "opened": r.opened_at,
        "ready": r.ready_at,
        "waited": r.waited_minutes, "state": r.state, "outcome": r.outcome.lower(),
    }[name]
    return (v is None, v if v is not None else 0)


def sort_rows(rows: Sequence[Row], keys: Sequence[tuple[str, bool]]) -> list[Row]:
    """Stable multi-key sort: `keys` is [(column, descending)], first key most significant. Empty values go last."""
    out = list(rows)
    for name, desc in reversed(list(keys) or [("priority", False)]):
        if name not in SORTABLE:
            continue
        empty = [r for r in out if _key(r, name)[0] is True]
        full = [r for r in out if _key(r, name)[0] is not True]
        full.sort(key=lambda r, n=name: _key(r, n), reverse=desc)
        out = full + empty
    return out


def parse_sort(spec: str) -> list[tuple[str, bool]]:
    """"-opened,ref" -> [("opened", True), ("ref", False)]. Unknown columns are dropped."""
    keys = []
    for part in (p.strip() for p in spec.split(",") if p.strip()):
        desc = part.startswith("-")
        name = part.lstrip("-+")
        if name in SORTABLE:
            keys.append((name, desc))
    return keys or [("priority", False)]


def page(rows: Sequence[Row], number: int, per: int) -> tuple[list[Row], int, int]:
    """(rows on the page, total, the page number actually used). Pages count from 1; per is 25, 50 or 100."""
    per = per if per in (25, 50, 100) else 50
    total = len(rows)
    last = max(1, -(-total // per))
    number = min(max(1, number), last)
    return list(rows[(number - 1) * per: number * per]), total, number
