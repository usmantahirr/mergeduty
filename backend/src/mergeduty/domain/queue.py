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
           "churn_destroy": 2, "plan_outdated": 4, "approval_reset": 4,
           "reviewer_committed": 4, "cm_outdated": 4, "review_outdated": 4, "two_systems": 4,
           "long_wait": 5, "long_review": 5, "similar": 6, "ready": 9}

# EXISTING-BOTS §6 reasons -> short amber flags on the queue row.
BOT_FLAGS = (("Approval reset", "approval_reset", "Approval reset"),
             ("has committed", "reviewer_committed", "Reviewer committed"),
             ("Change-management", "cm_outdated", "CM check outdated"),
             ("older commit", "review_outdated", "Review on older commit"),
             ("Two systems", "two_systems", "Two systems assigning"),
             ("older push", "plan_outdated", "Plan from an older push"))


def flags_for(*, escalated: bool, undeclared: int, max_risk: str | None, missing_labels: Sequence[str],
              hint_ref: str | None, wait_minutes: int, long_wait_minutes: int,
              bot_reasons: Sequence[str] = (), prod_like: Sequence[str] = ("prod",),
              first_review_pending: bool = True) -> list[Flag]:
    out: list[Flag] = []
    if escalated:
        out.append(Flag("escalated", "Escalated", "red"))
    if undeclared:
        out.append(Flag("undeclared_destroy", "Undeclared destroy", "red"))
    elif max_risk == "Critical":
        out.append(Flag("critical_destroy", "Critical destroy", "red"))
    elif max_risk:
        out.append(Flag("destroy", f"{max_risk} destroy", "amber"))
    # One flag per missing field (Research 8 Dec): the status pill names one; the row's single "+N" counts the rest.
    for label in missing_labels:
        out.append(Flag("missing", f"Missing: {label.lower()}", "amber"))
    for reason in bot_reasons:
        if reason.startswith("Destroy outside expected churn in "):  # EXISTING-BOTS §6 reason 6
            env = reason.rsplit(" in ", 1)[1]
            # The row's status pill is short; the full reason is in the drawer and the morning message.
            out.append(Flag("churn_destroy", f"Outside churn · {env}", "red" if env.lower() in prod_like else "amber"))
            continue
        hit = next((b for b in BOT_FLAGS if b[0] in reason), None)
        if hit:
            out.append(Flag(hit[1], hit[2], "amber"))
    if wait_minutes >= long_wait_minutes and not escalated:
        # DW-8 (16 Dec): one wording with Today's reason line, from review_wait().
        out.append(Flag("long_wait" if first_review_pending else "long_review", review_wait(first_review_pending),
                        "amber"))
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


# ------------------------------------------------------------------ queue redesign (design round 8 Dec)

# Flag priority, most important first. The first one is the row's status; the rest sit behind "+N".
PRIORITY = ("info_requested", "critical_destroy", "escalated", "undeclared_destroy", "churn_destroy", "approval_reset",
            "reviewer_committed", "destroy", "missing", "cm_outdated", "review_outdated",
            "plan_outdated", "two_systems", "long_wait", "long_review", "similar")
_ATTENTION = set(PRIORITY) - {"long_wait", "long_review", "similar"}
LONG = ("long_wait", "long_review")


def review_wait(pending: bool) -> str:
    """One wording for an MR waiting on review, on Today and in All MRs: before or after its first review."""
    return "No first review yet" if pending else "Review in progress"


def ordered(flags: Sequence[Flag]) -> list[Flag]:
    rank = {k: i for i, k in enumerate(PRIORITY)}
    return sorted(flags, key=lambda f: rank.get(f.kind, len(PRIORITY)))


GROUP_ORDER = {"attention": 0, "review": 1, "merge": 2}


def sort_key(group: str, age_minutes: int) -> tuple[int, int]:
    """The queue's order: by group (attention, review, merge), oldest first inside each. Today and /mrs both use it."""
    return GROUP_ORDER.get(group, 3), -age_minutes


def group_of(flags: Sequence[Flag], approved: bool) -> str:
    """attention (something blocks or is risky), merge (approved; the author merges in GitLab) or review."""
    if any(f.kind in _ATTENTION for f in flags):
        return "attention"
    if approved:
        return "merge"
    return "review"


_NEXT = {"critical_destroy": "Check the destroy", "escalated": "Follow up", "undeclared_destroy": "Ask the author",
         "approval_reset": "Review again", "reviewer_committed": "Pick another reviewer",
         "destroy": "Check the destroy",
         "missing": "Ask the author", "info_requested": "View request", "cm_outdated": "Review now",
         "review_outdated": "Review now", "two_systems": "Pick another reviewer",
         "churn_destroy": "Check the destroy", "plan_outdated": "Review now"}


def next_step(flags: Sequence[Flag], group: str, past_target: bool) -> tuple[str, bool]:
    """The one verb for the row's button, and whether it is urgent (shown as the primary button)."""
    if group == "merge":
        return "Merge in GitLab", False
    top = ordered(flags)[0].kind if flags else "ready"
    if group == "attention":
        return _NEXT.get(top, "Review now"), top in ("critical_destroy", "escalated") or past_target
    return ("Review now", True) if past_target else ("Review", False)


# ------------------------------------------------------------------ MR drawer (readability pass, 8 Dec)

# One answer per top flag: what is going on, then what to do. {age} is the wait (or the escalation's age).
_ANSWER = {
    "critical_destroy": "Destroys a Critical resource · check what depends on it",
    "escalated": "Escalated {age} ago · follow up with the owner",
    "undeclared_destroy": "Destroys something it doesn't declare · request information",
    "approval_reset": "A push reset the approval · review again",
    "reviewer_committed": "The reviewer committed to it · pass it to someone else",
    "destroy": "Destroys or replaces infrastructure · check the destroy",
    "missing": "Information is missing · request it from the author",
    "info_requested": "Waiting on the author · question sent {age} ago",
    "cm_outdated": "The CM score is from before the last push · review now",
    "review_outdated": "The code review is older than the last push · review now",
    "two_systems": "Two systems picked reviewers · pass it to one reviewer",
    "churn_destroy": "The plan destroys more than the usual churn · check the plan first",
    "plan_outdated": "The plan is from an older push · wait for the pipeline or read the diff",
}

# The drawer's one primary button: an action id the dashboard knows, and its label.
_PRIMARY = {
    "critical_destroy": ("dependents", "Record dependents check"),
    "escalated": ("gitlab", "Follow up in GitLab"),
    "undeclared_destroy": ("request", "Request information"),
    "missing": ("request", "Request information"),
    "info_requested": ("gitlab", "View request in GitLab"),
    "reviewer_committed": ("pass", "Pass on"),
    "two_systems": ("pass", "Pass on"),
}


def drawer_answer(top: str | None, group: str, age_label: str, tone: str = "blue") -> tuple[str, str]:
    """The line under the MR title: the top flag's meaning and the next step, with its tone (red, amber, blue, green).
    Same flag priority as the queue, so the drawer and the queue row never disagree."""
    if group == "merge":
        return "Approved · the author merges in GitLab", "green"
    if group == "attention" and top in _ANSWER:
        return _ANSWER[top].format(age=age_label), tone
    return (f"Waiting {age_label} for a first review" if age_label != "New" else "New · review it"), "blue"


def can_pass(managed: bool, owner: str | None, viewer: str | None, manager: bool) -> bool:
    return managed and viewer is not None and (manager or owner == viewer)


def primary_action(top: str | None, group: str) -> tuple[str, str]:
    """The drawer's primary button. Anything without a specific action is reviewed in GitLab."""
    if group == "merge":
        return "gitlab", "Open in GitLab"
    if group == "attention" and top in _PRIMARY:
        return _PRIMARY[top]
    return "gitlab", "Review in GitLab"


# ------------------------------------------------------------------ busy days (queue round, 8 Dec)

BUSY_DAY_OPEN = 15  # above this many open MRs, Today's answer line leads with the count and the overflow state
QUEUE_CAP = 500  # /api/queue returns at most this many rows, with the true total


def busy_answer(open_count: int, overflow: bool, secondary: str | None) -> str | None:
    """Today's answer on a busy day: "41 open · overflow is on, new MRs go to Eli" (A-5). None on a normal day."""
    if open_count <= BUSY_DAY_OPEN:
        return None
    if overflow and secondary:
        return f"{open_count} open · overflow is on, new MRs go to {secondary}"
    return f"{open_count} open · overflow is off, new MRs go to the on-duty reviewer"


def author_prompt(resource: str, undeclared: bool, missing: list[str]) -> str:
    if resource and undeclared:
        return f"List {resource} under Expected destroys or replacements"
    return f"Complete {missing[0]}" if missing else "Answer the reviewer’s question"


def risk_summary(resource_type: str, action: str, author: str) -> str:
    subject = {"aws_sqs_queue": "a queue", "aws_s3_bucket": "a bucket",
               "aws_iam_role_policy": "an IAM policy"}.get(resource_type, "a resource")
    verb = "replaces" if action == "replace" else "deletes"
    return f"The plan {verb} {subject} that {author.split()[0]} didn’t list."


def reason(kind: str, label: str, exact: bool, resource: str, pending: bool, author: str) -> str:
    if kind == "escalated":
        return "Waiting for owner confirmation"
    if kind == "info_requested":
        return f"Waiting on {author.split()[0]}"
    if resource and not exact:
        return "Possible deletion · verify the current plan"
    if kind == "undeclared_destroy":
        return "Undeclared deletion or replacement"
    if kind == "reviewer_committed":
        return "A reviewer pushed a commit"
    if kind in ("new", "to_review"):
        return review_wait(pending)
    return label


def ranked(items: Sequence) -> list:
    """DW-1. Reserve space near the top for escalation and oldest untouched work even during a flood."""
    def priority(item) -> int:
        kind = item.status.kind
        if kind == "info_requested" or item.group == "merge":
            return 9
        if item.plan_exact and item.max_risk in ("High", "Critical") and item.env == "prod":
            return 0
        if item.escalated:
            return 1
        if item.max_risk in ("High", "Critical"):
            return 2
        if item.past_target:
            return 3
        return {"reviewer_committed": 4, "destroy": 5, "undeclared_destroy": 5,
                "approval_reset": 6}.get(kind, 7 if item.group == "attention" else 8)

    rows = sorted(items, key=lambda x: (priority(x), x.max_risk != "Critical", -x.age_minutes, x.id))
    active = [x for x in rows if priority(x) < 9]
    oldest = max((x for x in active if x.first_review_pending and not x.escalated),
                 key=lambda x: x.age_minutes, default=None)
    picks = [rows[0] if active else None, next((x for x in active if x.escalated), None), oldest]
    head = {x.id: x for x in picks if x}
    return [*head.values(), *(x for x in rows if x.id not in head)]


def escalation_owner(pair: tuple[str | None, str | None], actor: str | None) -> str | None:
    primary, backup = pair
    return next((person for person in (backup, primary) if person and person != actor), None)


def responsibilities(items: Sequence, viewer: str | None) -> tuple[list, list, list, list]:
    mine, support, urgent, author = [], [], [], []
    for item in ranked(items):
        if not viewer:
            break
        if item.author.id == viewer:
            if item.missing_count or item.status.kind in ("info_requested", "undeclared_destroy"):
                author.append(item)
        elif item.assignee and item.assignee.id == viewer:
            mine.append(item)
        elif viewer == item.owner_followup or any(p.id == viewer for p in item.reviewers):
            support.append(item)
            if (item.owner_followup == viewer or (not item.escalated and item.max_risk in ("Critical", "High"))) and (
                    item.status.kind != "info_requested" and item.group != "merge"):
                urgent.append(item)
    urgent = ranked(urgent)
    urgent_ids = {item.id for item in urgent}
    return ranked(mine), urgent + ranked([i for i in support if i.id not in urgent_ids]), urgent, author


def eligible_reviewer(person: str, author: str, owner: str | None, available: bool) -> bool:
    return available and person not in (author, owner)
