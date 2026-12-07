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
]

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
