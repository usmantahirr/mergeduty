"""Rotation: who is on duty and who is backup on each working day (ROT-1..10, ROTATION.md).
In code, `master` is the person on duty and `secondary` is the backup.

Pure functions. The caller passes the pool, the starting cursor, an availability check and pinned days.
"""

from __future__ import annotations

from collections.abc import Callable, Sequence
from dataclasses import dataclass, field, replace
from datetime import date

Available = Callable[[str, date], bool]


@dataclass(frozen=True)
class DayPlan:
    date: date
    master: str | None
    secondary: str | None
    source: str = "auto"  # auto | override | handover | swap
    pinned: bool = False
    reason: str = ""
    skipped: tuple[str, ...] = ()  # people due that day but out (they become owed)

    @property
    def understaffed(self) -> bool:
        return self.master is None or self.secondary is None


@dataclass
class RotationResult:
    days: list[DayPlan]
    next_cursor: str | None
    owed: dict[str, int] = field(default_factory=dict)


def rotate(pool: Sequence[str], cursor: str | None) -> list[str]:
    """The pool reordered so `cursor` is first. An unknown cursor starts at the top."""
    if not pool:
        return []
    i = pool.index(cursor) if cursor in pool else 0
    return list(pool[i:]) + list(pool[:i])


def plan_day(d: date, next_day: date | None, pool: Sequence[str], cursor: str | None, available: Available,
             owed: dict[str, int]) -> tuple[DayPlan, str | None]:
    """Plan one unpinned working day. Returns the plan and the cursor for the next day.

    Owed people (skipped earlier while out) move to the front. The secondary is preferably someone who is
    also available on the next working day, so they can lead it (ROT-2).
    """
    order = rotate(pool, cursor)
    candidates = [p for p in order if available(p, d)]
    owed_first = sorted((p for p in candidates if owed.get(p, 0) > 0), key=lambda p: -owed[p])
    candidates = owed_first + [p for p in candidates if p not in owed_first]
    if not candidates:
        return DayPlan(d, None, None, skipped=tuple(order)), cursor
    master = candidates[0]
    rest = candidates[1:]
    secondary = None
    if rest:
        tomorrow_ok = [p for p in rest if next_day is None or available(p, next_day)]
        secondary = tomorrow_ok[0] if tomorrow_ok else rest[0]
    # Everyone the turn passed over (out today, or not around to lead tomorrow) is owed a day (ROT-8).
    stop = order.index(secondary) if secondary in order else len(order)
    skipped = [p for p in order[:stop] if p not in (master, secondary)]
    for p in skipped:
        owed[p] = owed.get(p, 0) + 1
    if owed.get(master, 0) > 0:
        owed[master] -= 1
    next_cursor = secondary if secondary is not None else master
    return DayPlan(d, master, secondary, skipped=tuple(skipped)), next_cursor


def compute_days(dates: Sequence[date], pool: Sequence[str], cursor: str | None, available: Available,
                 pinned: dict[date, DayPlan] | None = None, owed: dict[str, int] | None = None) -> RotationResult:
    """Plan the given working days in order. Pinned days are kept as they are (ROT-7).

    After a pinned day the cursor moves to its secondary, so the day after still follows ROT-2.
    """
    pinned = pinned or {}
    owed = dict(owed or {})
    out: list[DayPlan] = []
    for i, d in enumerate(dates):
        nxt = dates[i + 1] if i + 1 < len(dates) else None
        if d in pinned:
            p = pinned[d]
            out.append(p)
            cursor = p.secondary or p.master or cursor
            continue
        plan, cursor = plan_day(d, nxt, pool, cursor, available, owed)
        out.append(plan)
    return RotationResult(out, cursor, owed)


def next_available(pool: Sequence[str], after: str | None, d: date, available: Available,
                   exclude: Sequence[str] = ()) -> str | None:
    """The first available person in pool order after `after`, skipping `exclude`."""
    order = rotate(pool, after)
    if after in order:
        order = order[1:] + [after]
    for p in order:
        if p not in exclude and available(p, d):
            return p
    return None


def handover(day: DayPlan, pool: Sequence[str], available: Available, reason: str = "") -> DayPlan:
    """ROT-5: the secondary becomes master; the next available person becomes secondary. Pinned."""
    old_master, new_master = day.master, day.secondary
    if new_master is None:
        new_master = next_available(pool, old_master, day.date, available, exclude=[p for p in [old_master] if p])
    exclude = [p for p in (old_master, new_master) if p]
    new_secondary = next_available(pool, new_master, day.date, available, exclude=exclude)
    return replace(day, master=new_master, secondary=new_secondary, source="handover", pinned=True,
                   reason=reason or f"{old_master} handed over")


def replace_person(day: DayPlan, person: str, pool: Sequence[str], available: Available, reason: str) -> DayPlan:
    """Someone in today's pair is out: hand over if it is the master, else find a new secondary."""
    if day.master == person:
        return handover(day, pool, available, reason)
    if day.secondary == person:
        exclude = [p for p in (day.master, person) if p]
        new_secondary = next_available(pool, day.master, day.date, available, exclude=exclude)
        return replace(day, secondary=new_secondary, source="override", pinned=True, reason=reason)
    return day


def days_held(days: Sequence[DayPlan]) -> dict[str, dict[str, int]]:
    """Fairness ledger over a set of days: days as master and as secondary per person."""
    out: dict[str, dict[str, int]] = {}
    for d in days:
        if d.master:
            out.setdefault(d.master, {"master": 0, "secondary": 0})["master"] += 1
        if d.secondary:
            out.setdefault(d.secondary, {"master": 0, "secondary": 0})["secondary"] += 1
    return out


def review_pair(master: str | None, secondary: str | None, author: str, overflow: bool,
                next_person: Callable[[Sequence[str]], str | None]) -> tuple[str | None, str | None, str]:
    """A-2, A-5 (decided 8 Dec): taken-over repos get two reviewers, an owner and a second.

    The on-duty reviewer owns the first review and the backup is the second pair of eyes. On overflow the
    backup owns new MRs and the on-duty reviewer stays the second reviewer. If the author holds a slot, the next
    available person in the rotation takes it. `next_person(exclude)` returns that person.
    Returns (owner, second, reason)."""
    if master is None:
        return None, None, "unassigned"
    owner, second = (secondary, master) if overflow and secondary else (master, secondary)
    reason = "overflow" if overflow and secondary else "rotation"
    if author == owner:
        owner, second = second, None
        reason = "author_is_master" if author == master else reason
    if author == second:
        second = None
    if owner is None:
        owner = next_person([p for p in (author, master, secondary) if p])
    if second is None:
        second = next_person([p for p in (author, owner, master, secondary) if p])
    return owner, second, reason


# ------------------------------------------------------------------ Rotation page (redesign, 8 Dec)

def default_view(pool_size: int, timeline_max_people: int) -> str:
    """Which view Rotation opens in when the person hasn't picked one: Timeline (one row per person) fits small teams;
    above `timeline_max_people` it is List. A narrow screen and the person's own choice are applied by the page."""
    return "timeline" if pool_size <= timeline_max_people else "list"


def fair_band(working_days: int, pool_size: int) -> tuple[int, int]:
    """Fair share of on-duty days over a stretch: every person gets the floor, some one more."""
    if pool_size <= 0:
        return 0, 0
    lo = working_days // pool_size
    return lo, lo + (1 if working_days % pool_size else 0)


def recommend(pool: Sequence[str], unavailable: set[str], unknown: set[str], load: dict[str, int],
              turns: dict[str, int], limit: int) -> str | None:
    """DW-21. Prefer verified cover below the soft limit, then fewer turns and fewer open reviews."""
    eligible = [p for p in pool if p not in unavailable and p not in unknown and load.get(p, 0) < limit]
    return min(eligible, key=lambda p: (turns.get(p, 0), load.get(p, 0)), default=None)


Pair = tuple[str | None, str | None]


def exchange(kind: str, left: Pair, right: Pair) -> tuple[Pair, Pair]:
    """The two sides of a schedule edit must use the same pre-edit rotation."""
    if kind == "swap":
        return right, left
    if kind == "master":
        return (right[0], left[1]), (left[0], right[1])
    if kind == "secondary":
        return (left[0], right[1]), (right[0], left[1])
    raise ValueError("Unknown duty role")
