"""Facts from the Terraform plan: creates, updates, destroys, replacements, declared vs actual (S-4, S-5, RK-1)
and the risk rating of each destroy or replace (RK-3, RK-6)."""

from __future__ import annotations

import re
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from typing import Any

from .paths import glob_match

ACTIONS = ("create", "update", "delete", "replace")
RISK_ORDER = ["Low", "Medium", "High", "Critical"]


def classify(actions: Sequence[str]) -> str:
    acts = set(actions)
    if acts == {"delete", "create"}:
        return "replace"
    if "delete" in acts:
        return "delete"
    if "create" in acts:
        return "create"
    if "update" in acts:
        return "update"
    return "no-op"


@dataclass(frozen=True)
class Change:
    address: str
    type: str
    action: str  # create | update | delete | replace | no-op
    declared: bool = True  # for delete / replace: listed in the MR's expected destroys
    env: str = ""  # the environment the plan was for, when the source says (the plan-summary bot does)


@dataclass(frozen=True)
class PlanFacts:
    found: bool
    source: str  # "plan artifact" | "plan-summary bot" | "plan not found" | "estimated"
    changes: tuple[Change, ...] = ()
    counts: Mapping[str, int] = field(default_factory=dict)
    reason: str = ""  # why the plan isn't used, e.g. "no mergeduty-plan job in this repo yet"
    commit: str = ""  # the planned commit, when the source names it (plan-summary bot)

    @property
    def destroys(self) -> list[Change]:
        return [c for c in self.changes if c.action in ("delete", "replace")]

    @property
    def undeclared(self) -> list[Change]:
        return [c for c in self.destroys if not c.declared]


def parse_declared(description: str, heading: str = "Expected destroys or replacements") -> list[str]:
    """Addresses listed under the expected-destroys heading. "None" or an empty section means none."""
    section = markdown_sections(description).get(heading.lower())
    if not section:
        return []
    items = [s.strip(" -*`\t") for s in re.split(r"[,\n]", section)]
    return [s for s in items if s and s.lower() not in ("none", "n/a", "-")]


def markdown_sections(text: str) -> dict[str, str]:
    """Map of lower-case heading text to the body under it (any heading level)."""
    out: dict[str, str] = {}
    current: str | None = None
    body: list[str] = []
    for line in (text or "").splitlines():
        m = re.match(r"^\s{0,3}#{1,6}\s+(.+?)\s*#*\s*$", line)
        if m:
            if current is not None:
                out[current] = "\n".join(body).strip()
            current, body = m.group(1).strip().lower(), []
        elif current is not None:
            body.append(line)
    if current is not None:
        out[current] = "\n".join(body).strip()
    return out


def plan_facts(plan: Mapping[str, Any] | None, declared: Sequence[str]) -> PlanFacts:
    """Facts from `terraform show -json` output (only `resource_changes` is read)."""
    if not plan or "resource_changes" not in plan:
        return PlanFacts(found=False, source="plan not found")
    declared_set = set(declared)
    changes: list[Change] = []
    counts: dict[str, int] = dict.fromkeys(ACTIONS, 0)
    for rc in plan["resource_changes"]:
        action = classify(rc.get("change", {}).get("actions", []))
        if action == "no-op":
            continue
        counts[action] += 1
        is_destroy = action in ("delete", "replace")
        changes.append(Change(rc["address"], rc.get("type", ""), action,
                              declared=(rc["address"] in declared_set) if is_destroy else True))
    return PlanFacts(found=True, source="plan artifact", changes=tuple(changes), counts=counts)


def estimated_facts(changes: Sequence[tuple[str, str, str]], declared: Sequence[str], reason: str) -> PlanFacts:
    """No trusted plan: changes estimated from the diff, marked "estimated" with the reason (1d70688: the pilot
    repo has no mergeduty-plan job yet)."""
    declared_set = set(declared)
    counts: dict[str, int] = dict.fromkeys(ACTIONS, 0)
    out = []
    for address, typ, action in changes:
        counts[action] = counts.get(action, 0) + 1
        out.append(Change(address, typ, action,
                          declared=(address in declared_set) if action in ("delete", "replace") else True))
    return PlanFacts(found=False, source="estimated", changes=tuple(out), counts=counts, reason=reason)


def summary_facts(changes: Sequence[tuple[str, str, str, str]], declared: Sequence[str], commit: str) -> PlanFacts:
    """Facts from the plan-summary bot's note for the head commit (EXISTING-BOTS §8): (address, type, action, env)."""
    declared_set = set(declared)
    counts: dict[str, int] = dict.fromkeys(ACTIONS, 0)
    out = []
    for address, typ, action, env in changes:
        counts[action] = counts.get(action, 0) + 1
        out.append(Change(address, typ, action,
                          declared=(address in declared_set) if action in ("delete", "replace") else True, env=env))
    return PlanFacts(found=True, source="plan-summary bot", changes=tuple(out), counts=counts, commit=commit)


# ------------------------------------------------------------------ risk (RK-3)

DEFAULT_PROTECTED_TYPES = [
    "aws_route53_zone", "aws_kms_key", "aws_vpc", "aws_subnet", "aws_ec2_transit_gateway*",
    "aws_s3_bucket", "aws_db_instance", "aws_rds_cluster", "aws_dynamodb_table", "aws_iam_role",
]
DEFAULT_STATEFUL_TYPES = ["aws_sqs_queue", "aws_sns_topic", "aws_cloudwatch_log_group", "aws_lb_target_group"]


@dataclass(frozen=True)
class RiskRules:
    protected_types: tuple[str, ...] = tuple(DEFAULT_PROTECTED_TYPES)
    protected_addresses: tuple[str, ...] = ()  # globs over the resource address, e.g. "module.shared.*"
    stateful_types: tuple[str, ...] = tuple(DEFAULT_STATEFUL_TYPES)


@dataclass(frozen=True)
class RiskItem:
    address: str
    type: str
    action: str
    env: str
    level: str
    rule: str  # which rule matched, shown as "why it matters"
    declared: bool


def _bump(level: str) -> str:
    return RISK_ORDER[min(RISK_ORDER.index(level) + 1, len(RISK_ORDER) - 1)]


def _matches_type(t: str, patterns: Sequence[str]) -> bool:
    return any(glob_match(p, t) for p in patterns)


def rate(change: Change, envs: Sequence[str], rules: RiskRules) -> RiskItem:
    """Rate one destroy or replace.

    Protected type or address: Critical in prod, High elsewhere. Stateful type or a replace: High in prod,
    Medium elsewhere. Anything else: Medium in prod, Low elsewhere. Undeclared moves one level up (to at most
    High, unless the item is protected).
    """
    env = change.env or ("prod" if "prod" in envs else (envs[-1] if envs else "unknown"))
    prod = env == "prod"
    protected = _matches_type(change.type, rules.protected_types) or any(
        glob_match(p, change.address) for p in rules.protected_addresses)
    if protected:
        level, rule = ("Critical" if prod else "High"), f"Protected type: {change.type}"
    elif _matches_type(change.type, rules.stateful_types):
        level, rule = ("High" if prod else "Medium"), f"Stateful resource: {change.type} may hold data"
    elif change.action == "replace":
        level, rule = ("High" if prod else "Medium"), "Replaced: the resource is destroyed and recreated"
    else:
        level, rule = ("Medium" if prod else "Low"), "Removed resource"
    if not change.declared:
        rule += "; not declared in the MR"
        if not protected and level != "High":
            level = _bump(level)
    return RiskItem(change.address, change.type, change.action, env, level, rule, change.declared)


def rate_all(facts: PlanFacts, envs: Sequence[str], rules: RiskRules) -> list[RiskItem]:
    items = [rate(c, envs, rules) for c in facts.destroys]
    return sorted(items, key=lambda i: -RISK_ORDER.index(i.level))


def max_risk(items: Sequence[RiskItem]) -> str | None:
    if not items:
        return None
    return max((i.level for i in items), key=RISK_ORDER.index)


# ------------------------------------------------------------------ plan trust (decided 7 Dec)

SUPPORTED_FORMATS = ("1.0", "1.1", "1.2")


@dataclass(frozen=True)
class PlanArtifact:
    """What GitLab tells us about the mergeduty-plan job's artifact for an MR."""
    job_found: bool
    pipeline_sha: str
    pipeline_status: str  # success | failed | running | ...
    format_version: str
    created_at: str  # ISO time the pipeline finished
    mr_head_sha: str
    last_push_at: str  # ISO time of the MR's latest push


def plan_trust(a: PlanArtifact) -> tuple[bool, str]:
    """Use the plan only if it is from the MR's head commit, from a pipeline that succeeded, in a format we read,
    and not older than the latest push. Otherwise say why; the caller falls back to "estimated"."""
    if not a.job_found:
        return False, "no mergeduty-plan job"
    if a.pipeline_status != "success":
        return False, f"plan pipeline {a.pipeline_status}"
    if a.pipeline_sha != a.mr_head_sha:
        return False, "plan is from an older commit"
    if a.format_version not in SUPPORTED_FORMATS:
        return False, f"plan format {a.format_version} not supported"
    if a.created_at < a.last_push_at:
        return False, "plan is older than the latest push"
    return True, "from the mergeduty-plan job on the MR's latest commit"
