"""The field catalogue (docs/MESSAGE-TEMPLATES.md section 3): every field a template may use, where its data comes
from, whether it can be empty, and an example from sample-data. Templates never compute; fields do.

The service layer builds a field context (nested dicts) from stored data; helpers here keep the shapes and the
Slack/email differences (mentions, links) in one place.
"""

from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class FieldDef:
    name: str
    source: str
    nullable: bool
    example: str
    note: str = ""
    group: str = ""


def field_kind(f: FieldDef) -> str:
    """What a field holds, for "Swap for" in the template editor (8 Dec): text, person, number, duration, mr, link or
    list. Swapping keeps to the same kind first; a required field can only be swapped for its own kind."""
    last = f.name.rsplit(".", 1)[-1]
    if f.example.startswith("[") or last in ("attention",):
        return "list"
    if last in ("name", "first_name", "mention") and not f.name.startswith(("rotation.", "change.")):
        return "person"
    if last in ("wait", "age") or f.example.endswith((" h", " m", " d")) or " d " in f.example:
        return "duration"
    if last == "link":
        return "link"
    if last == "ref" or f.example.startswith("!"):
        return "mr"
    if f.example.isdigit():
        return "number"
    return "text"


FIELDS: list[FieldDef] = [
    FieldDef("rotation.name", "MergeDuty settings", False, "Platform infra", group="Rotation"),
    FieldDef("rotation.overflow", "MergeDuty settings: overflow threshold", False, "8", group="Rotation"),
    FieldDef("assignment.overflow", "Assignment: true when the master was past the threshold", False, "false",
             group="MR"),
    FieldDef("master.name", "People table", False, "Dee Tanaka", group="People"),
    FieldDef("master.first_name", "People table", False, "Dee", group="People"),
    FieldDef("master.mention", "Slack users.lookupByEmail", True, "<@UDEMODEE000>",
             "Slack mention; the plain name in email", "People"),
    FieldDef("secondary.name", "People table", True, "Eli Novak", "Empty on an understaffed day", "People"),
    FieldDef("secondary.first_name", "People table", True, "Eli", group="People"),
    FieldDef("secondary.mention", "Slack users.lookupByEmail", True, "<@UDEMOELI000>", group="People"),
    FieldDef("tomorrow.master.first_name", "Rotation plan", True, "Eli", group="Rotation"),
    FieldDef("queue.count", "GitLab open MRs", False, "5", group="Queue"),
    FieldDef("queue.oldest.ref", "GitLab MRs", True, "!624", "Empty when the queue is empty", "Queue"),
    FieldDef("queue.oldest.wait", "GitLab MRs + MergeDuty clock", True, "1 d 7 h", "Working hours", "Queue"),
    FieldDef("queue.oldest.link", "GitLab MRs", True, "https://gitlab.example.com/...", group="Queue"),
    FieldDef("queue.attention", "Computed: escalations, undeclared destroys, missing info, past target", True,
             "[{ref, reason, link}]", "List, at most 3 items; loop over it", "Queue"),
    FieldDef("mr.ref", "GitLab MR API", False, "!919", group="MR"),
    FieldDef("mr.title", "GitLab MR API", False, "Add alert topic for partners", "Untrusted text, escaped", "MR"),
    FieldDef("mr.link", "GitLab MR API", False, "https://gitlab.example.com/...", group="MR"),
    FieldDef("mr.author.name", "GitLab user to People", False, "Pia Example", group="MR"),
    FieldDef("mr.author.mention", "Slack users.lookupByEmail", True, "<@UDEMOPIA000>",
             "Falls back to the name when there is no Slack match", "MR"),
    FieldDef("mr.team", "GitLab group mapping, or the People list", False, "Partners", "Unassigned if neither", "MR"),
    FieldDef("mr.facts", "Areas, envs, destroys and findings, computed", False,
             "partners · prod · 1 destroy · 0 findings", group="MR"),
    FieldDef("change.address", "mergeduty-plan.json artifact (checked)", True, "module.partners.aws_sqs_queue.legacy",
             group="Destroy"),
    FieldDef("change.action", "mergeduty-plan.json artifact", True, "destroy", group="Destroy"),
    FieldDef("change.env", "Path rules", True, "prod", group="Destroy"),
    FieldDef("change.declared", "Computed: plan vs the MR's expected destroys", False, "no", group="Destroy"),
    FieldDef("change.estimated", "True when the plan is missing or untrusted", False, "false",
             "Say \"estimated\" when true", "Destroy"),
    FieldDef("risk.level", "Risk rules", False, "High", group="Destroy"),
    FieldDef("risk.reason", "Matched rule, plus the bot's finding on the same file", False,
             "Stateful resource: aws_sqs_queue may hold data", group="Destroy"),
    FieldDef("missing.list", "Checklist (MR description, then the ticket)", True, "rollback plan, test evidence",
             group="MR"),
    FieldDef("ticket.key", "Jira issue API", True, "ABC-315", group="Ticket"),
    FieldDef("ticket.title", "Jira issue API", True, "Add alert topic for partners", group="Ticket"),
    FieldDef("ticket.status", "Jira issue API", True, "In Review", group="Ticket"),
    FieldDef("ticket.link", "Jira issue API", True, "https://jira.example.com/browse/ABC-315", group="Ticket"),
    FieldDef("bot.high", "Claude review bot notes", True, "0", "Counts only, never the bot's text", "Review bot"),
    FieldDef("bot.medium", "Claude review bot notes", True, "1", group="Review bot"),
    FieldDef("bot.low", "Claude review bot notes", True, "2", group="Review bot"),
    FieldDef("bot.open", "Claude review bot discussions", True, "2", group="Review bot"),
    FieldDef("summary.line1", "LLM from facts; the MR title when off or failing", False,
             "Add alert topic for partners", group="MR"),
    FieldDef("template.link", "Settings: the MR description template", True, "https://gitlab.example.com/help/...",
             group="Settings"),
    FieldDef("handover.from", "Rotation change", True, "Dee", group="Rotation"),
    FieldDef("handover.to", "Rotation change", True, "Eli", group="Rotation"),
    FieldDef("handover.moved", "Rotation change: open MRs that moved", True, "3", group="Rotation"),
    FieldDef("swap.requester", "Swap request", True, "Bo", group="Rotation"),
    FieldDef("swap.their_day", "Swap request", True, "Thu 10 Dec", group="Rotation"),
    FieldDef("swap.your_day", "Swap request", True, "Mon 14 Dec", group="Rotation"),
    FieldDef("escalation.owner", "Escalation record (the day's secondary)", True, "Eli", group="Escalation"),
    FieldDef("escalation.tagged", "Author plus area owners (CODEOWNERS and portal)", True, "@pia @gus",
             group="Escalation"),
    FieldDef("escalation.note", "Reviewer's note", True, "Needs the owners to confirm", group="Escalation"),
    FieldDef("digest.median_wait", "Metrics rollup, last week", True, "1.2 h", group="Digest"),
    FieldDef("digest.breaches", "Metrics rollup, last week", True, "0", group="Digest"),
    FieldDef("digest.destroys", "Metrics rollup, last week", True, "3", group="Digest"),
    FieldDef("digest.undeclared", "Metrics rollup, last week", True, "1", group="Digest"),
    FieldDef("connection.system", "Connection checks", True, "Google Calendar", group="Connections"),
    FieldDef("connection.problem", "Connection checks", True, "can't read Hal's calendar", group="Connections"),
    FieldDef("connection.fix", "Connection checks", True, "Ask Hal to share his calendar", group="Connections"),
    # Per-MR post and thread (taken-over repos, MESSAGE-TEMPLATES §7; EXISTING-BOTS §3)
    FieldDef("mr.reviewers", "GitLab reviewers field: the owner first (A-2)", True, "@Dee (owner), @Eli",
             "Empty until 08:45 assigns them", "MR post"),
    FieldDef("mr.size", "GitLab diff stats", False, "L", "S, M, L or XL from changed lines", "MR post"),
    FieldDef("mr.additions", "GitLab diff stats", False, "475", group="MR post"),
    FieldDef("mr.deletions", "GitLab diff stats", False, "177", group="MR post"),
    FieldDef("mr.files", "GitLab diff stats", False, "48", group="MR post"),
    FieldDef("mr.tickets", "MR title and description", True, "ABC-315", group="MR post"),
    FieldDef("mr.pipeline", "GitLab pipeline", False, "Pipeline passed", group="MR post"),
    FieldDef("mr.review_effort", "Code-review bot label", True, "medium", group="MR post"),
    FieldDef("mr.cm_score", "Change-management bot label", True, "3/5", group="MR post"),
    FieldDef("mr.approvals", "GitLab approvals", False, "0 / 1", group="MR post"),
    FieldDef("mr.state", "GitLab and MergeDuty", False, "Ready to review", group="MR post"),
    FieldDef("update.reviewer_changed", "MR event", False, "true", group="MR thread"),
    FieldDef("update.reviewer", "GitLab reviewers field", True, "Eli (owner), Dee", group="MR thread"),
    FieldDef("update.last_approval", "GitLab approvals", False, "false", group="MR thread"),
    FieldDef("update.approver", "GitLab approvals", True, "Dee", group="MR thread"),
    FieldDef("update.reset", "Approvals before and after a push", False, "false", group="MR thread"),
    FieldDef("update.merged", "GitLab MR state", False, "false", group="MR thread"),
    FieldDef("update.time_to_review", "GitLab events, working hours", True, "3 h 10 min", group="MR thread"),
    FieldDef("takeover.repo", "People and repos", False, "infra/storage-terraform", group="Repos"),
    FieldDef("takeover.taken", "People and repos", False, "true", group="Repos"),
    FieldDef("takeover.by", "Audit log", False, "Max", group="Repos"),
    FieldDef("takeover.date", "Audit log", False, "Mon 7 Dec", group="Repos"),
]

# Readable names for the plain editor (Templates redesign, 8 Dec). Dotted paths stay in "Edit as code".
FIELD_LABELS: dict[str, str] = {
    "rotation.name": "Team name", "rotation.overflow": "Overflow limit", "assignment.overflow": "Past the limit",
    "master.name": "Merge master", "master.first_name": "Merge master's first name", "master.mention": "Merge master",
    "secondary.name": "Secondary", "secondary.first_name": "Secondary's first name", "secondary.mention": "Secondary",
    "tomorrow.master.first_name": "Tomorrow's merge master", "queue.count": "Open MR count",
    "queue.oldest.ref": "Oldest MR", "queue.oldest.wait": "Oldest MR wait", "queue.oldest.link": "Oldest MR link",
    "queue.attention": "MRs that need attention", "mr.ref": "MR", "mr.title": "MR title", "mr.link": "MR link",
    "mr.author.name": "Author", "mr.author.mention": "Author", "mr.team": "Author's team", "mr.facts": "MR facts",
    "change.address": "Resource", "change.action": "Action", "change.env": "Environment",
    "change.declared": "Declared", "change.estimated": "Plan is estimated", "risk.level": "Risk level",
    "risk.reason": "Why", "missing.list": "Missing items", "ticket.key": "Ticket", "ticket.title": "Ticket title",
    "ticket.status": "Ticket status", "ticket.link": "Ticket link", "bot.high": "High findings",
    "bot.medium": "Medium findings", "bot.low": "Low findings", "bot.open": "Open bot threads",
    "summary.line1": "Summary", "template.link": "Template link", "handover.from": "Handed over by",
    "handover.to": "New merge master", "handover.moved": "MRs moved", "swap.requester": "Asked by",
    "swap.their_day": "Their day", "swap.your_day": "Your day", "escalation.owner": "Escalation owner",
    "escalation.tagged": "People tagged", "escalation.note": "Reviewer note", "digest.median_wait": "Median wait",
    "digest.breaches": "Past the target", "digest.destroys": "Destroys", "digest.undeclared": "Undeclared destroys",
    "connection.system": "System", "connection.problem": "Problem", "connection.fix": "Fix",
    "mr.reviewers": "Reviewers", "mr.size": "Size", "mr.additions": "Lines added", "mr.deletions": "Lines removed",
    "mr.files": "Files", "mr.tickets": "Ticket keys", "mr.pipeline": "Pipeline", "mr.review_effort": "Review effort",
    "mr.cm_score": "CM score", "mr.approvals": "Approvals", "mr.state": "State",
    "update.reviewer_changed": "Reviewer changed", "update.reviewer": "New reviewers",
    "update.last_approval": "Last approval given", "update.approver": "Approver", "update.reset": "Approval reset",
    "update.merged": "Merged", "update.time_to_review": "Time to review", "takeover.repo": "Repo",
    "takeover.taken": "Taken over", "takeover.by": "Changed by", "takeover.date": "Date",
}

# Fields of a list's items, shown inside "One line per MR" parts.
LOOP_LABELS: dict[str, dict[str, str]] = {"queue.attention": {"ref": "MR", "reason": "Reason", "link": "MR link"}}


def field_label(name: str) -> str:
    return FIELD_LABELS.get(name) or name.split(".")[-1].replace("_", " ").capitalize()

FIELD_NAMES = {f.name for f in FIELDS}


class SafeText(str):
    """A value the renderer must not escape (a Slack mention or link it built itself)."""


def mention(name: str, slack_id: str | None, mode: str) -> str:
    if mode == "slack" and slack_id:
        return SafeText(f"<@{slack_id}>")
    return name


def link(url: str, text: str, mode: str) -> str:
    if mode == "slack":
        return SafeText(f"<{url}|{escape_slack(text)}>")
    return url


def escape_slack(s: str) -> str:
    return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


def person(name: str | None, slack_id: str | None, mode: str) -> dict[str, str] | None:
    if not name:
        return None
    return {"name": name, "first_name": name.split()[0], "mention": mention(name, slack_id, mode)}
