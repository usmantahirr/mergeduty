"""Connection health (PRD O-8, CX-1): pure functions that turn what each integration reports into a status and plain
sentences. The demo feeds them from sample data; the real integrations feed the same inputs.

Wording rules (audit 7 Dec): say what we can't do, never guess why ("can't read Hal's calendar", not "hasn't
shared"); a problem line ends with what to do.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass, field
from datetime import date

TOKEN_WARN_DAYS = 30


@dataclass(frozen=True)
class Line:
    text: str
    ok: bool


@dataclass(frozen=True)
class Health:
    key: str
    name: str
    role: str
    status: str  # ok | warn | off
    when: str
    action: str
    lines: tuple[Line, ...] = field(default_factory=tuple)

    @property
    def problems(self) -> list[str]:
        return [ln.text for ln in self.lines if not ln.ok]


def _status(lines: Sequence[Line]) -> str:
    return "ok" if all(ln.ok for ln in lines) else "warn"


def names(people: Sequence[str]) -> str:
    """'Hal', 'Hal and Ivy', 'Hal, Ivy and Bo'."""
    ps = [p for p in people if p]
    if len(ps) <= 1:
        return "".join(ps)
    return ", ".join(ps[:-1]) + " and " + ps[-1]


def possessive(people: Sequence[str]) -> str:
    return names([f"{p}'s" for p in people])


def gitlab(repos_readable: int, repos: int, open_mrs: int, sticky_found: int, token_expiry: date | None,
           today: date, when: str) -> Health:
    lines = [Line(f"{repos_readable} of {repos} repos readable; reviewers can be set; summary comment found on "
                  f"{sticky_found} of {open_mrs} open MRs", repos_readable == repos and sticky_found == open_mrs)]
    if token_expiry is None:
        lines.append(Line("Token expiry date not entered. Add it in People and repos so we can warn in time", False))
    else:
        left = (token_expiry - today).days
        if left <= TOKEN_WARN_DAYS:
            lines.append(Line(f"Token expires {token_expiry.day} {token_expiry.strftime('%b')} ({left} days). "
                              "Create a new project token and update its secret", False))
        else:
            lines.append(Line(f"Token valid until {token_expiry.isoformat()}", True))
    return Health("gitlab", "GitLab", "Reads MRs, plans and review comments; sets reviewers; posts the summary",
                  _status(lines), when, "Test now", tuple(lines))


def review_bot(reviewed: int, last_n: int, median_minutes: float | None, parsed: int, unknown_refs: Sequence[str],
               when: str) -> Health:
    lines = [Line(f"Reviewed {reviewed} of the last {last_n} MRs"
                  + (f", median {round(median_minutes)} min after opening" if median_minutes is not None else ""),
                  reviewed == last_n),
             Line(f"{parsed} of {reviewed} reviews parsed into severities"
                  + (f"; unknown layout on {', '.join(unknown_refs)}, counted as comments. Update the parser rule "
                     "if the layout stays" if unknown_refs else ""), not unknown_refs)]
    return Health("review_bot", "Claude review bot", "Code review comments MergeDuty reads on every MR",
                  _status(lines), when, "View parser", tuple(lines))


def slack(connected: bool, in_channel: bool, channel: str, reachable: int, people: int, when: str) -> Health:
    if not connected:
        return Health("slack", "Slack", "Morning messages, alerts, buttons", "off", when, "Send test DM",
                      (Line("Not connected. Check the app token and Socket Mode", False),))
    lines = [Line(f"Bot is in {channel}" if in_channel else f"Bot is not in {channel}. Invite it to the channel",
                  in_channel),
             Line(f"Can DM {reachable} of {people} people", reachable == people)]
    return Health("slack", "Slack", "Morning messages, alerts, buttons", _status(lines), when, "Send test DM",
                  tuple(lines))


def email(sent_today: int, bounced: int, when: str) -> Health:
    lines = [Line(f"{sent_today} sent today, {bounced} bounced", bounced == 0)]
    return Health("email", "Email", "Morning email to the merge master and secondary", _status(lines), when,
                  "Send test email", tuple(lines))


def calendar(readable: int, total: int, unreadable: Sequence[str], when: str) -> Health:
    lines = [Line(f"{readable} of {total} calendars readable", True)]
    if unreadable:
        lines.append(Line(f"Can't read {possessive(unreadable)} calendar{'s' if len(unreadable) > 1 else ''}. "
                          "Mark their time off by hand until it's fixed", False))
    return Health("calendar", "Google Calendar", "Out-of-office for the rotation", _status(lines), when,
                  "Show calendars", tuple(lines))


def jira(read: int, linked: int, when: str) -> Health:
    lines = [Line(f"Read {read} of {linked} linked tickets on open MRs", read == linked)]
    return Health("jira", "Jira", "Ticket title, status and body for each MR", _status(lines), when, "Test now",
                  tuple(lines))


def llm(mode: str, fallbacks: int, when: str) -> Health:
    if mode == "off":
        return Health("llm", "LLM", "Writes summary line 1 and hint sentences only", "off", when, "Test now",
                      (Line("Off: messages use the templates' own words; nothing is sent to a model", True),))
    lines = [Line(f"{fallbacks} fallbacks to template today; output length checks passed", fallbacks == 0)]
    return Health("llm", "LLM", "Writes summary line 1 and hint sentences only", _status(lines), when, "Test now",
                  tuple(lines))


def okta(last_sign_in: str, when: str) -> Health:
    return Health("okta", "Okta", "Sign-in for the dashboard", "ok", when or last_sign_in, "Test sign-in",
                  (Line("Sign-in works. Access is granted by Okta access requests; roles are set in MergeDuty",
                        True),))


def banner(items: Sequence[Health]) -> list[str]:
    """One line per system that needs attention, written as what to do."""
    return [f"{h.name}: {h.problems[-1]}" for h in items if h.status == "warn" and h.problems]
