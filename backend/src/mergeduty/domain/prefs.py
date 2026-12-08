"""What MergeDuty sends you (Profile, design round 8 Dec): per-user switches per message and channel.

Messages someone is waiting on (swaps, handovers) and destroy alerts are always on; their switches don't exist and
any stored value is ignored. Pure: the notifier asks `allowed` before it sends.
"""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass


@dataclass(frozen=True)
class Kind:
    key: str
    title: str
    sub: str
    channels: tuple[str, ...]  # dm | email
    message_kinds: tuple[str, ...]
    locked: bool = False
    managers_only: bool = False
    off_by_default: tuple[str, ...] = ()


KINDS: tuple[Kind, ...] = (
    Kind("morning", "Morning message on your duty days", "08:45 · who's on duty and what needs attention",
         ("dm", "email"), ("morning_master", "morning_secondary")),
    Kind("new_mr", "New MR assigned to you", "Grouped every 15 minutes, never at night", ("dm",),
         ("new_mr", "new_mr_batch")),
    Kind("swaps", "Swaps and handovers", "Someone is waiting on your answer", (),
         ("swap_request", "swap_answer", "handover", "handover_notice"), locked=True),
    Kind("destroy", "Critical and High destroy alerts", "Sent at once to the reviewer and the secondary", (),
         ("destroy_alert",), locked=True),
    Kind("digest", "Monday digest", "Mondays 08:30 · the week in numbers", ("email", "dm"), ("monday_digest",),
         managers_only=True, off_by_default=("dm",)),
)


def is_on(prefs: Mapping[str, bool], kind: Kind, channel: str) -> bool:
    return prefs.get(f"{kind.key}.{channel}", channel not in kind.off_by_default)


def allowed(prefs: Mapping[str, bool], message_kind: str, channel: str) -> bool:
    """May MergeDuty send this message on this channel to this person? Unknown and locked kinds always go out."""
    kind = next((k for k in KINDS if message_kind in k.message_kinds), None)
    if kind is None or kind.locked or channel not in kind.channels:
        return True
    return is_on(prefs, kind, channel)
