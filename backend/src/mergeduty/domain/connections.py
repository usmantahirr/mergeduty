"""Connection health (PRD O-8, CX-1): pure functions that turn what each integration reports into a status and plain
sentences. The demo feeds them from sample data; the real integrations feed the same inputs.

Wording rules (audit 7 Dec): say what we can't do, never guess why ("can't read Hal's calendar", not "hasn't
shared"); a problem line ends with what to do.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass, field
from datetime import date

TOKEN_WARN_DAYS = 14  # DEPLOYMENT.md: Connections warns 14 days before the credential expires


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


CREDENTIALS = {"group_access_token": "group access token", "service_account": "service account",
               "personal_token": "personal read-only token"}


def gitlab(repos_readable: int, repos: int, open_mrs: int, sticky_found: int, token_expiry: date | None,
           today: date, when: str, *, credential: str = "group_access_token", scope: str = "api",
           host: str = "GitLab.com", taken_over: int | None = None, webhooks: bool = False) -> Health:
    """GitLab.com with SSO (DEPLOYMENT.md): names the credential type, its scope and expiry."""
    kind = CREDENTIALS.get(credential, credential.replace("_", " "))
    taken = repos if taken_over is None else taken_over
    lines = [Line(f"{repos_readable} of {repos} repos readable; {taken} taken over, {repos - taken} watched; summary "
                  f"comment found on {sticky_found} of {open_mrs} open MRs",
                  repos_readable == repos and sticky_found == open_mrs)]
    if token_expiry is None:
        lines.append(Line(f"The {kind}'s expiry date isn't entered. Add it in People and repos so we can warn in "
                          "time", False))
    else:
        left = (token_expiry - today).days
        when_txt = f"{token_expiry.day} {token_expiry.strftime('%b')} {token_expiry.year}"
        if left <= TOKEN_WARN_DAYS:
            # Text audit: the first amber line is one short sentence with the fix; the detail follows.
            lines.append(Line(f"Token expires in {left} days. Renew it", False))
            lines.append(Line(f"The {kind} ({scope}) expires {when_txt}. Create a new one and update its secret",
                              False))
        else:
            lines.append(Line(f"Signs in with a {kind} ({scope}), valid until {when_txt}", True))
    if credential == "personal_token":
        lines.append(Line("A person's token is fine for the pilot only. Replace it with a group access token or a "
                          "service account before rollout", False))
    lines.append(Line(f"Polls {host} every 2 min for MRs updated since the last check"
                      + ("; webhooks (MR and note events) on as well" if webhooks else "; webhooks off (optional)"),
                      True))
    return Health("gitlab", "GitLab", "Reads MRs, approvals, plans and the existing bots' labels and notes; sets "
                  "reviewers and posts on taken-over repos", _status(lines), when, "Test now", tuple(lines))


def reviewer_picking(taken_over: int, watched: int, two_systems: Sequence[str], when: str) -> Health:
    """EXISTING-BOTS §2 guard: two systems assigning reviewers on the same repo."""
    lines = [Line(f"Two systems are assigning reviewers on {r}. Ask for the older bot to be switched off there",
                  False) for r in two_systems]
    if not two_systems:
        lines.append(Line(f"One system picks reviewers on each repo: MergeDuty on {taken_over}, the older bot on "
                          f"{watched}", True))
    return Health("reviewers", "Reviewer picking", "Who sets reviewers on each repo: MergeDuty or the older bot",
                  _status(lines), when, "Open repos", tuple(lines))


def review_bot(reviewed: int, last_n: int, median_minutes: float | None, parsed: int, unknown_refs: Sequence[str],
               when: str) -> Health:
    missing = last_n - reviewed
    med = f", median {round(median_minutes)} min after opening" if median_minutes is not None else ""
    lines = [Line(f"{missing} of {last_n} MRs unreviewed. Check the bot runs on every MR"
                  if missing else f"Reviewed all of the last {last_n} MRs{med}", missing == 0)]
    if missing:
        lines.append(Line(f"Reviewed {reviewed} of the last {last_n} MRs{med}", True))
    lines += [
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


def slack_webhook(urls: Sequence[tuple[str, bool, str, int]], dead: int, when: str) -> Health:
    """Webhook mode (N-12): per URL (label, saved, last delivery HH:MM, failures in 24 h); dead letters listed below."""
    lines = []
    for label, saved, last, failed in urls:
        if not saved:
            lines.append(Line(f"{label}: no webhook URL. Add it in Settings › Messages and modes", False))
            continue
        bits = [f"last delivery {last}" if last else "nothing sent yet",
                f"{failed} failure{'s' if failed != 1 else ''} in 24 h"]
        lines.append(Line(f"{label}: {', '.join(bits)}", failed == 0))
    if dead:
        lines.append(Line(f"{dead} message{'s' if dead != 1 else ''} not delivered. See Failed deliveries", False))
    return Health("slack", "Slack", "Webhooks from your Slack workflows; buttons open MergeDuty", _status(lines), when,
                  "Send test", tuple(lines))


def slack_off() -> Health:
    return Health("slack", "Slack", "Not used", "off", "", "",
                  (Line("Off · messages go by email", True),))


def email(sent_today: int, bounced: int, when: str) -> Health:
    lines = [Line(f"{sent_today} sent today, {bounced} bounced", bounced == 0)]
    return Health("email", "Email", "Morning email to the on-duty reviewer and backup", _status(lines), when,
                  "Send test email", tuple(lines))


def calendar(readable: int, total: int, unreadable: Sequence[str], when: str) -> Health:
    lines = [Line(f"{readable} of {total} calendars readable", True)]
    if unreadable:
        lines.append(Line(f"Can't read {possessive(unreadable)} calendar{'s' if len(unreadable) > 1 else ''}. "
                          "Mark their time off by hand", False))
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
    """Phase 1 signs in with MergeDuty's own accounts (PRD Decisions 8 Dec); Okta is phase 2, so it shows as off,
    not as an error."""
    return Health("okta", "Okta", "Single sign-on for the dashboard (phase 2)", "off", "Phase 2 · not set up",
                  "Read the plan",
                  (Line("Phase 1 uses MergeDuty's own accounts: managers invite people from People. Okta comes after "
                        "the pilot", True),))


def banner(items: Sequence[Health]) -> list[str]:
    """One line per system that needs attention, written as what to do."""
    return [f"{h.name}: {h.problems[-1]}" for h in items if h.status == "warn" and h.problems]


def change_management(last_seen: str | None, scored: int, from_note: int, last_n: int, unreadable: int,
                      week_total: int, kept: int, when: str) -> Health:
    """The change-management bot (EXISTING-BOTS §3, addendum 267af06): last note, scores read, unreadable notes.
    Counting "couldn't read" makes a format change show up within a day."""
    lines = [Line(f"Last note seen {last_seen}" if last_seen else "No change-management note seen yet",
                  last_seen is not None),
             Line(f"Score read on {scored} of the last {last_n} MRs"
                  + (f" ({from_note} from the note because the label was missing)" if from_note else ""),
                  scored == last_n or scored + 1 >= last_n),
             *([Line(f"{unreadable} {'note' if unreadable == 1 else 'notes'} unreadable. Check the bot's format",
                     False)] if unreadable else []),
             Line(f"{unreadable} of {week_total} notes unreadable this week"
                  + (". Shown as \"couldn't read\" on the MR; check the bot's format, then run make reparse-bots"
                     if unreadable else ""), unreadable == 0),
             Line(f"Latest raw note kept for {kept} MRs, deleted 30 days after an MR closes", True)]
    return Health("cm_bot", "Change-management bot", "Score, checklist, tickets and risk, read best-effort from its "
                  "label and note; never a gate", _status(lines), when, "Test now", tuple(lines))


def plan_summary_bot(last_read: str | None, notes: int, sections_week: int, unreadable_week: int,
                     older: int, when: str) -> Health:
    """The plan-summary bot (EXISTING-BOTS §8): last note read and sections that couldn't be read this week. An
    unreadable section shows "couldn't read" on the MR, never zeros."""
    lines = [Line(f"Last note read {last_read}" if last_read else "No plan-summary note seen yet",
                  last_read is not None),
             Line(f"{unreadable_week} of {sections_week} sections unreadable this week"
                  + (". Check the bot's format, then run make reparse-bots" if unreadable_week else ""),
                  unreadable_week == 0)]
    if notes:
        lines.append(Line(f"{older} of {notes} notes on open MRs are for an older push", True))
    return Health("plan_bot", "Plan-summary bot", "Terraform plan per environment", _status(lines), when,
                  "View parser", tuple(lines))
