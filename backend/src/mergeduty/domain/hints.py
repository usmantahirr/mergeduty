"""Similar past MR hints (L-3..5). A weighted overlap score; no vector database."""

from __future__ import annotations

import re
from collections.abc import Sequence
from dataclasses import dataclass

STOP = {"for", "the", "a", "an", "to", "on", "of", "and", "in", "new"}
DEFAULT_THRESHOLD = 0.75


@dataclass(frozen=True)
class Features:
    resource_types: frozenset[str]
    areas: frozenset[str]
    prefixes: frozenset[str]
    actions: frozenset[str]
    title_words: frozenset[str]


def features(resource_types: Sequence[str], areas: Sequence[str], paths: Sequence[str], actions: Sequence[str],
             title: str) -> Features:
    prefixes = {"/".join(p.split("/")[:2]) for p in paths}
    words = {w for w in re.findall(r"[a-z]+", title.lower()) if w not in STOP}
    return Features(frozenset(resource_types), frozenset(areas), frozenset(prefixes), frozenset(actions),
                    frozenset(words))


def _jaccard(a: frozenset[str], b: frozenset[str]) -> float:
    if not a and not b:
        return 1.0
    return len(a & b) / len(a | b)


def similarity(a: Features, b: Features) -> float:
    return round(0.30 * _jaccard(a.resource_types, b.resource_types)
                 + 0.15 * (1.0 if a.areas & b.areas else 0.0)
                 + 0.20 * _jaccard(a.prefixes, b.prefixes)
                 + 0.10 * _jaccard(a.actions, b.actions)
                 + 0.25 * _jaccard(a.title_words, b.title_words), 3)


@dataclass(frozen=True)
class PastMR:
    id: str
    ref: str  # "!916"
    features: Features
    decision: str  # approve | request_info | escalate (first decision)
    final: str | None  # final decision when it differs
    note: str
    decided_at: str
    # True when the decision taught something about the change itself: an escalation, or information
    # requested on an MR that already had every required field. Plain approvals and "fill in the template"
    # requests make poor hints.
    informative: bool = True


def is_informative(decision: str, missing_at_review: int) -> bool:
    return decision == "escalate" or (decision == "request_info" and missing_at_review == 0)


@dataclass(frozen=True)
class Hint:
    past_id: str
    ref: str
    score: float
    text: str
    decision: str


def outcome_text(decision: str, final: str | None) -> str:
    if decision == "approve":
        return "approved"
    first = {"request_info": "information requested", "escalate": "escalated"}.get(decision, decision)
    return f"{first}, then approved" if final == "approve" else first


def hint_text(p: PastMR) -> str:
    """Template hint (L-5, used when the LLM is off). At most 2 lines."""
    note = p.note.strip().rstrip(".")
    base = f"Similar to {p.ref} ({outcome_text(p.decision, p.final)}, same module)."
    if p.decision != "approve" and note:
        base += f" Reviewer note: {note[:120]}."
    return base


def best_hint(target: Features, past: Sequence[PastMR], threshold: float = DEFAULT_THRESHOLD,
              suppressed: frozenset[str] = frozenset()) -> Hint | None:
    """At most one hint, only above the threshold (L-4). Ties go to the most recent decision."""
    scored = [(similarity(target, p.features), p.decided_at, p) for p in past
              if p.informative and p.id not in suppressed]
    scored = [s for s in scored if s[0] >= threshold]
    if not scored:
        return None
    score, _, p = max(scored, key=lambda s: (s[0], s[1]))
    return Hint(p.id, p.ref, score, hint_text(p), p.decision)
