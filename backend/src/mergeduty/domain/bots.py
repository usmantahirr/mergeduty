"""Reading the bots a team already has (docs/EXISTING-BOTS.md). Pure: inputs are labels, API fields, note bodies
and timestamps; nothing here calls GitLab or reads the clock.

Labels, API fields and hidden markers are data. Bot prose is display text only: the checklist and the verdict line
are parsed best-effort for showing, never to decide anything.
"""

from __future__ import annotations

import re
from collections.abc import Sequence
from dataclasses import dataclass, field
from datetime import datetime, timedelta


@dataclass(frozen=True)
class BotsConfig:
    """The `bots:` block (EXISTING-BOTS §4). Usernames and patterns come from settings, never from code."""
    reviewer_bot: tuple[str, ...] = ()
    change_management: tuple[str, ...] = ()
    code_review: tuple[str, ...] = ()
    cm_score_label: str = r"CM Score (\d)/5"
    effort_label_scope: str = "review-effort"
    summary_marker: str = r"<!-- [\w-]+:summary -->"
    sha_marker: str = r"<!-- [\w-]+:sha=([0-9a-f]+) -->"
    size_limits: tuple[int, int, int] = (50, 250, 1000)  # S below 50 changed lines, M below 250, L below 1,000

    def all_usernames(self) -> set[str]:
        return {*self.reviewer_bot, *self.change_management, *self.code_review}


# ------------------------------------------------------------------ labels and stats

def size(additions: int, deletions: int, limits: Sequence[int] = (50, 250, 1000)) -> str:
    """S, M, L or XL from changed lines (additions + deletions)."""
    n = additions + deletions
    for bucket, limit in zip(("S", "M", "L"), limits, strict=False):
        if n < limit:
            return bucket
    return "XL"


def size_label(additions: int, deletions: int, files: int) -> str:
    return f"+{additions} / −{deletions} · {files} file{'s' if files != 1 else ''}"


def cm_score(labels: Sequence[str], pattern: str) -> int | None:
    """The change-management score from its label, e.g. 'CM Score 3/5' -> 3. The bot replaces the label, so the
    last match wins if there are several."""
    rx = re.compile(pattern)
    found = [int(m.group(1)) for lbl in labels if (m := rx.fullmatch(lbl.strip()))]
    return found[-1] if found else None


def review_effort(labels: Sequence[str], scope: str) -> str | None:
    """The scoped label 'review-effort::medium' -> 'medium'."""
    for lbl in reversed(labels):
        if lbl.startswith(scope + "::"):
            value = lbl.split("::", 1)[1].strip().lower()
            return value if value in ("low", "medium", "high") else None
    return None


# ------------------------------------------------------------------ approvals and commits

@dataclass(frozen=True)
class Approval:
    person: str
    at: datetime


def current_approvals(approvals: Sequence[Approval], last_push: datetime | None) -> list[str]:
    """Approvals that still count: given after the latest push (GitLab resets them on a push)."""
    keep = [a for a in approvals if last_push is None or a.at >= last_push]
    return list(dict.fromkeys(a.person for a in keep))


def approval_reset_by_push(approvals: Sequence[Approval], last_push: datetime | None) -> list[str]:
    """People whose approval a later push reset, and who haven't approved again."""
    if last_push is None:
        return []
    still = set(current_approvals(approvals, last_push))
    return list(dict.fromkeys(a.person for a in approvals if a.at < last_push and a.person not in still))


def reviewers_who_committed(reviewers: Sequence[str], committers: Sequence[str]) -> list[str]:
    """Reviewers or approvers who also committed to the MR: their approval may not count."""
    c = set(committers)
    return [r for r in dict.fromkeys(reviewers) if r in c]


# ------------------------------------------------------------------ notes (best-effort)

@dataclass(frozen=True)
class ChecklistLine:
    text: str
    ticked: bool


_CHECK = re.compile(r"^\s*(?:[-*]\s*)?(?:\[(?P<box>[ xX])\]|(?P<emoji>[✅✔☑❌✖☐]))\s*(?P<text>.+?)\s*$")


def parse_checklist(body: str) -> list[ChecklistLine] | None:
    """Ticked and unticked lines from a change-management note. None when nothing looks like a checklist (the page
    then says it couldn't read it and links the note)."""
    out = []
    for line in body.splitlines():
        m = _CHECK.match(line)
        if not m:
            continue
        mark = m.group("box") or m.group("emoji") or ""
        out.append(ChecklistLine(m.group("text")[:200], mark.lower() == "x" or mark in "✅✔☑"))
    return out or None


def checked_before_push(note_updated_at: datetime | None, last_push: datetime | None) -> bool:
    """The change-management check ran before the latest push, so it may not cover it."""
    return note_updated_at is not None and last_push is not None and note_updated_at < last_push


def review_sha(body: str, pattern: str) -> str | None:
    m = re.search(pattern, body)
    return m.group(1) if m else None


def review_covers(marker_sha: str | None, head_sha: str | None) -> str | None:
    """'latest' when the code review's sha marker is the MR head, 'older' when it isn't, None when unknown."""
    if not marker_sha or not head_sha:
        return None
    return "latest" if head_sha.startswith(marker_sha) or marker_sha.startswith(head_sha) else "older"


def verdict_line(body: str, summary_marker: str) -> str | None:
    """The first line of prose after the summary marker, for showing as a quote. Never a gate."""
    if not re.search(summary_marker, body):
        return None
    for line in re.split(summary_marker, body, maxsplit=1)[-1].splitlines():
        text = re.sub(r"<!--.*?-->", "", line).strip().replace("**", "")
        if text:
            return text[:200]
    return None


# ------------------------------------------------------------------ attention reasons (EXISTING-BOTS §6)

@dataclass(frozen=True)
class BotFacts:
    size: str | None = None
    size_text: str = ""
    approvals_given: int = 0
    approvals_required: int = 0
    approved_by: tuple[str, ...] = ()
    reset_by_push: tuple[str, ...] = ()
    committed_reviewers: tuple[str, ...] = ()
    effort: str | None = None
    cm_score: int | None = None
    cm_score_from: str | None = None  # label | note (the note only when the label is missing)
    cm_tickets: tuple[str, ...] = ()
    cm_risk: str = "unknown"
    cm_readable: bool = True
    cm_checklist: tuple[ChecklistLine, ...] | None = None
    cm_stale: bool = False
    review_covers: str | None = None
    review_verdict: str | None = None
    pipeline: str | None = None
    reasons: tuple[str, ...] = field(default_factory=tuple)


def reasons(*, reset_by_push: Sequence[str], committed: Sequence[str], cm_stale: bool, review_covers: str | None,
            two_systems: bool, names: dict[str, str] | None = None, plan_churn: str | None = None,
            plan_older: bool = False) -> list[str]:
    """The attention reasons, in the order of EXISTING-BOTS §6."""
    n = names or {}
    out = []
    if reset_by_push:
        out.append("Approval reset by a push, needs a new review")
    for p in committed:
        who = n.get(p, p)
        out.append(f"{who} has committed to this MR, so {who}'s approval may not count")
    if cm_stale:
        out.append("Change-management check ran before the latest push")
    if review_covers == "older":
        out.append("Code review is for an older commit")
    if two_systems:
        out.append("Two systems are assigning reviewers")
    if plan_churn:  # 6: the plan-summary bot's own warning, named after the worst environment (§8)
        out.append(plan_churn)
    if plan_older:  # 7: the plan-summary note planned an older commit
        out.append("Plan is from an older push")
    return out


def two_systems(mergeduty_set_at: datetime | None, changed_at: datetime, changed_by: str, people: set[str],
                window_minutes: int = 2) -> bool:
    """EXISTING-BOTS §2 guard: reviewers changed within the window after MergeDuty set them, and not by a person
    (a pool member or manager acting in GitLab or MergeDuty)."""
    if mergeduty_set_at is None or changed_by in people:
        return False
    return timedelta(0) <= changed_at - mergeduty_set_at <= timedelta(minutes=window_minutes)


# ------------------------------------------------------------------ notes (EXISTING-BOTS §3, addendum 267af06)

PARSER_VERSION = "2"  # bump when a parser changes; `make reparse-bots` re-reads the stored bodies
RAW_BODY_DAYS = 30  # keep the latest raw body per bot per MR until 30 days after the MR closes


@dataclass(frozen=True)
class Note:
    id: int
    author: str
    body: str
    system: bool
    created_at: datetime
    updated_at: datetime


def bot_notes(notes: Sequence[Note]) -> list[Note]:
    """Notes a bot wrote. System notes ("added 4 commits") are never parsed as bot results."""
    return [n for n in notes if not n.system]


def latest_note(notes: Sequence[Note], usernames: Sequence[str], must_match: str | None = None) -> Note | None:
    """The newest non-system note by one of the usernames (and containing the marker, if given)."""
    found = [n for n in bot_notes(notes) if n.author in usernames and (not must_match or re.search(must_match, n.body))]
    return max(found, key=lambda n: (n.updated_at, n.id)) if found else None


@dataclass(frozen=True)
class SystemEvent:
    kind: str  # push | review_requested
    at: datetime
    actor: str
    people: tuple[str, ...] = ()


_PUSH = re.compile(r"^added \d+ (?:new )?commits?", re.I)
_REVIEW = re.compile(r"requested review from (.+)$", re.I)


def system_events(notes: Sequence[Note]) -> list[SystemEvent]:
    """Events read from system notes: pushes and reviewer requests (GitLab writes these, not the bots)."""
    out = []
    for n in notes:
        if not n.system:
            continue
        text = n.body.strip()
        if _PUSH.search(text):
            out.append(SystemEvent("push", n.created_at, n.author))
        elif m := _REVIEW.search(text):
            people = tuple(p.lstrip("@") for p in re.split(r",\s*|\s+and\s+", m.group(1)) if p.strip())
            out.append(SystemEvent("review_requested", n.created_at, n.author, people))
    return sorted(out, key=lambda e: e.at)


@dataclass(frozen=True)
class CmNote:
    """The change-management note, read best-effort. Never a gate."""
    score: int | None
    tickets: tuple[str, ...]
    risk: str  # low | medium | high | critical | unknown
    checklist: tuple[ChecklistLine, ...] | None
    readable: bool  # False when nothing we expect could be read: counted on Connections


_SCORE = re.compile(r"score\s*[:=]?\s*(\d)\s*/\s*5", re.I)
_RISK = re.compile(r"risk(?:\s+level)?\s*[:=-]\s*\**\s*(low|medium|high|critical)\b", re.I)


def read_cm_note(body: str, ticket_pattern: str = r"[A-Z][A-Z0-9]+-\d+") -> CmNote:
    score = int(m.group(1)) if (m := _SCORE.search(body)) else None
    risk = m.group(1).lower() if (m := _RISK.search(body)) else "unknown"
    tickets = tuple(dict.fromkeys(re.findall(rf"\b{ticket_pattern}\b", body)))
    lines = parse_checklist(body)
    return CmNote(score, tickets, risk, tuple(lines) if lines else None,
                  readable=score is not None or lines is not None)


def body_expired(closed_at: datetime | None, now: datetime, days: int = RAW_BODY_DAYS) -> bool:
    """Raw note bodies are deleted 30 days after the MR closes (SECURITY.md, retention)."""
    return closed_at is not None and now - closed_at > timedelta(days=days)
