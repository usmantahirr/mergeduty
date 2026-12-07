"""Minimum-information check (C-1..5). Deterministic rules only; it warns and never blocks."""

from __future__ import annotations

import re
from collections.abc import Mapping, Sequence
from dataclasses import dataclass

from .plan_facts import markdown_sections

DEFAULT_REQUIRED = ["summary", "ticket", "areas", "environments", "expected_destroys", "test_evidence",
                    "rollback_plan", "dependent_mrs"]
DEFAULT_HEADINGS = {
    "summary": "Summary", "ticket": "Ticket", "areas": "Areas", "environments": "Environments",
    "expected_destroys": "Expected destroys or replacements", "test_evidence": "Test evidence",
    "rollback_plan": "Rollback plan", "dependent_mrs": "Dependent MRs",
}
LABELS = {
    "summary": "Summary", "ticket": "Linked ticket", "areas": "Areas", "environments": "Environments",
    "expected_destroys": "Expected destroys or replacements", "test_evidence": "Test evidence",
    "rollback_plan": "Rollback plan", "dependent_mrs": "Dependent MRs",
}
# Fields that may also be found in the ticket body (C-5), by the first word of their heading ("Rollback: ...").
TICKET_FIELDS = ("rollback_plan", "test_evidence", "dependent_mrs")


@dataclass(frozen=True)
class CheckItem:
    field: str
    label: str
    ok: bool
    where: str  # "description" | "ticket" | ""
    detail: str = ""


@dataclass(frozen=True)
class CheckResult:
    items: tuple[CheckItem, ...]

    @property
    def missing(self) -> list[str]:
        return [i.field for i in self.items if not i.ok]

    @property
    def passed(self) -> list[str]:
        return [i.field for i in self.items if i.ok]


def with_plan(result: CheckResult, undeclared: int, field: str = "expected_destroys") -> CheckResult:
    """The expected-destroys field fails when the plan destroys something the MR doesn't list (S-5), even if the
    heading is there ("None" counts as a claim)."""
    if not undeclared:
        return result
    items = []
    for i in result.items:
        if i.field == field:
            what = f"{undeclared} destroy" + ("s" if undeclared != 1 else "")
            i = CheckItem(i.field, i.label, False, i.where,
                          f"the plan has {what} not listed" if i.ok else f"missing, and the plan has {what}")
        items.append(i)
    return CheckResult(tuple(items))


def label(field: str) -> str:
    return LABELS.get(field, field.replace("_", " ").capitalize())


def check(description: str, required: Sequence[str] = DEFAULT_REQUIRED,
          headings: Mapping[str, str] = DEFAULT_HEADINGS, ticket_key_pattern: str = r"[A-Z][A-Z0-9]+-\d+",
          ticket_body: str | None = None) -> CheckResult:
    sections = markdown_sections(description)
    items: list[CheckItem] = []
    for f in required:
        heading = headings.get(f, label(f)).lower()
        body = sections.get(heading, "").strip()
        if f == "ticket":
            ok = bool(re.search(ticket_key_pattern, description or ""))
        else:
            ok = bool(body)
        where = "description" if ok else ""
        if not ok and f in TICKET_FIELDS and ticket_body:
            word = headings.get(f, label(f)).split()[0]
            if re.search(rf"^\s*(?:#+\s*)?{re.escape(word)}\b", ticket_body, re.IGNORECASE | re.MULTILINE):
                ok, where = True, "ticket"
        items.append(CheckItem(f, label(f), ok, where))
    return CheckResult(tuple(items))


# ------------------------------------------------------------------ review bot (B-2, B-3)

@dataclass(frozen=True)
class Finding:
    severity: str  # high | medium | low | unknown
    title: str
    path: str
    line: int | None
    resolved: bool
    note_id: str = ""


@dataclass(frozen=True)
class BotReview:
    found: bool
    parsed: bool
    counts: Mapping[str, int]
    findings: tuple[Finding, ...]

    @property
    def open_count(self) -> int:
        return sum(1 for f in self.findings if not f.resolved)

    @property
    def resolved_count(self) -> int:
        return sum(1 for f in self.findings if f.resolved)


def parse_bot_notes(notes: Sequence[Mapping[str, object]], bot_usernames: Sequence[str],
                    severity_headings: Sequence[str] = ("High", "Medium", "Low")) -> BotReview:
    """Read the review bot's comment (severity headings with counts) and its inline discussions.

    If the summary comment cannot be parsed, inline discussions count as findings of unknown severity.
    """
    mine = [n for n in notes if n.get("author") in bot_usernames]
    if not mine:
        return BotReview(False, False, {}, ())
    counts: dict[str, int] = {}
    parsed = False
    for n in mine:
        if n.get("kind") != "note":
            continue
        for sev in severity_headings:
            m = re.search(rf"^#+\s*{re.escape(sev)}\s*\((\d+)\)", str(n.get("body", "")), re.MULTILINE)
            if m:
                counts[sev.lower()] = int(m.group(1))
                parsed = True
    findings: list[Finding] = []
    for n in mine:
        if n.get("kind") != "discussion":
            continue
        body = str(n.get("body", ""))
        m = re.match(r"\*\*(\w+):\*\*\s*(.+)", body)
        sev = str(n.get("severity_hint") or (m.group(1) if m else "unknown")).lower()
        if not parsed:
            sev = "unknown"
        title = (m.group(2) if m else body).split(". Consider")[0].strip().rstrip(".")
        line = n.get("line")
        findings.append(Finding(sev, title, str(n.get("path", "")), line if isinstance(line, int) else None,
                                bool(n.get("resolved")), str(n.get("id", ""))))
    if not parsed:
        counts = {"unknown": len(findings)}
    order = {"high": 0, "medium": 1, "low": 2, "unknown": 3}
    findings.sort(key=lambda f: (f.resolved, order.get(f.severity, 3)))
    return BotReview(True, parsed, counts, tuple(findings))
