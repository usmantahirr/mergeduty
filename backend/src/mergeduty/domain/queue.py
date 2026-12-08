"""Queue flags and the "needs attention" order (D-2, DASHBOARD Today)."""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass


@dataclass(frozen=True)
class Flag:
    kind: str  # escalated | undeclared_destroy | critical_destroy | destroy | missing | long_wait | similar | ready
    label: str
    tone: str  # red | amber | blue | green | grey


# Red only for undeclared destroys and escalations; amber for missing information and long waits.
_WEIGHT = {"escalated": 0, "undeclared_destroy": 1, "critical_destroy": 2, "destroy": 3, "missing": 4,
           "approval_reset": 4, "reviewer_committed": 4, "cm_outdated": 4, "review_outdated": 4, "two_systems": 4,
           "long_wait": 5, "similar": 6, "ready": 9}

# EXISTING-BOTS §6 reasons -> short amber flags on the queue row.
BOT_FLAGS = (("Approval reset", "approval_reset", "Approval reset"),
             ("has committed", "reviewer_committed", "Reviewer committed"),
             ("Change-management", "cm_outdated", "CM check outdated"),
             ("older commit", "review_outdated", "Review on older commit"),
             ("Two systems", "two_systems", "Two systems assigning"))


def flags_for(*, escalated: bool, undeclared: int, max_risk: str | None, missing_labels: Sequence[str],
              hint_ref: str | None, wait_minutes: int, long_wait_minutes: int,
              bot_reasons: Sequence[str] = ()) -> list[Flag]:
    out: list[Flag] = []
    if escalated:
        out.append(Flag("escalated", "Escalated", "red"))
    if undeclared:
        out.append(Flag("undeclared_destroy", "Undeclared destroy", "red"))
    elif max_risk == "Critical":
        out.append(Flag("critical_destroy", "Critical destroy", "red"))
    elif max_risk:
        out.append(Flag("destroy", f"{max_risk} destroy", "amber"))
    if missing_labels:
        first = missing_labels[0].lower()
        more = f" +{len(missing_labels) - 1}" if len(missing_labels) > 1 else ""
        out.append(Flag("missing", f"Missing: {first}{more}", "amber"))
    for reason in bot_reasons:
        hit = next((b for b in BOT_FLAGS if b[0] in reason), None)
        if hit:
            out.append(Flag(hit[1], hit[2], "amber"))
    if wait_minutes >= long_wait_minutes and not escalated:
        out.append(Flag("long_wait", "Waiting long", "amber"))
    if hint_ref:
        out.append(Flag("similar", f"Similar to {hint_ref}", "blue"))
    if not out:
        out.append(Flag("ready", "Ready to review", "green"))
    return out


def attention_key(flags: Sequence[Flag], wait_minutes: int) -> tuple[int, int]:
    """Sort key: most urgent flag first, then the longest wait."""
    return (min(_WEIGHT.get(f.kind, 9) for f in flags), -wait_minutes)


def is_flagged(flags: Sequence[Flag]) -> bool:
    return any(f.tone in ("red", "amber") for f in flags)
