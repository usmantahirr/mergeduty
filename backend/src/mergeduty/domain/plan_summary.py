"""Reading the plan-summary bot's note (EXISTING-BOTS §8, PRD B-6..B-9). Pure: the input is a note body and config.

The bot posts one note per MR, replaced on every pipeline: a header naming the pipeline and the planned commit, then
one section per environment with a link to its plan job, a counts line (add, update, replace, destroy, import,
forget), an optional "outside expected churn" warning, a table of action, count and resource, and the full addresses
collapsed. A hidden JSON marker is read first when the bot adds one.

A section that doesn't parse is kept as unreadable ("couldn't read the plan for PROD"), never as zeros.
"""

from __future__ import annotations

import json
import re
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field

PARSER_VERSION = "1"
COUNTS = ("add", "update", "replace", "destroy", "import", "forget")
# Plan-summary actions as plan_facts actions (Change.action); import and forget change no infrastructure.
TO_CHANGE = {"add": "create", "create": "create", "update": "update", "replace": "replace", "destroy": "delete",
             "delete": "delete"}


@dataclass(frozen=True)
class PlanSummaryConfig:
    """The `plan_summary:` block (EXISTING-BOTS §4). Names come from config, never from code."""
    usernames: tuple[str, ...] = ()
    heading: str = "Terraform plan summary"
    json_marker: str = r"<!-- [\w-]+:json (.+?) -->"
    environments: Mapping[str, str] = field(default_factory=dict)  # as written in the note -> environment in Settings
    prod_like: tuple[str, ...] = ("prod",)


@dataclass(frozen=True)
class Row:
    action: str
    count: int
    resource: str  # module.type, as the bot writes it


@dataclass(frozen=True)
class EnvPlan:
    env: str  # the environment in Settings (mapped), e.g. "prod"
    label: str  # as written in the note, e.g. "PROD"
    readable: bool
    job_url: str = ""
    counts: Mapping[str, int] = field(default_factory=dict)
    outside_churn: int = 0  # destroys and replaces the bot says are outside expected churn
    churn_warning: str = ""
    rows: tuple[Row, ...] = ()
    addresses: Mapping[str, tuple[str, ...]] = field(default_factory=dict)  # action -> full addresses

    @property
    def destroys(self) -> int:
        return self.counts.get("destroy", 0) + self.counts.get("replace", 0)


@dataclass(frozen=True)
class PlanSummary:
    commit: str  # the commit the bot planned (short or full SHA), "" if not stated
    pipeline: str
    envs: tuple[EnvPlan, ...]
    source: str  # "marker" | "table"

    @property
    def unreadable(self) -> list[EnvPlan]:
        return [e for e in self.envs if not e.readable]


def is_plan_note(body: str, cfg: PlanSummaryConfig) -> bool:
    return cfg.heading.lower() in body.lower() or bool(cfg.json_marker and re.search(cfg.json_marker, body, re.S))


def _env(label: str, cfg: PlanSummaryConfig) -> str:
    return cfg.environments.get(label, cfg.environments.get(label.upper(), label.lower()))


# ------------------------------------------------------------------ JSON marker (preferred)

def _from_marker(body: str, cfg: PlanSummaryConfig) -> PlanSummary | None:
    m = re.search(cfg.json_marker, body, re.S) if cfg.json_marker else None
    if not m:
        return None
    try:
        data = json.loads(m.group(1))
        envs = []
        for e in data["environments"]:
            counts = {k: int(e.get("counts", {}).get(k, 0)) for k in COUNTS}
            rows = tuple(Row(str(r["action"]).lower(), int(r["count"]), str(r["resource"])) for r in e.get("rows", []))
            addrs = {str(k).lower(): tuple(str(a) for a in v) for k, v in (e.get("addresses") or {}).items()}
            envs.append(EnvPlan(_env(str(e["name"]), cfg), str(e["name"]), True, str(e.get("job_url", "")), counts,
                                int(e.get("outside_churn", 0)), "", rows, addrs))
        return PlanSummary(str(data.get("commit", "")), str(data.get("pipeline", "")), tuple(envs), "marker")
    except (ValueError, KeyError, TypeError):
        return None  # a broken marker falls back to the visible table


# ------------------------------------------------------------------ the visible markdown

_COMMIT = re.compile(r"commit\s+`?([0-9a-f]{7,40})`?", re.I)
_PIPELINE = re.compile(r"pipeline\s+(?:\[)?#?(\d+)", re.I)
# "#### PROD — [plan job](https://…)" or "**PROD** — [plan job](…)": an environment name, a dash, a link.
_SECTION = re.compile(r"^\s*(?:#{2,6}\s*|\*\*)\s*(?P<label>[A-Za-z][\w-]*)\s*(?:\*\*)?\s*[—–-]+\s*"
                      r"(?:\[[^\]]*\]\((?P<url>[^)\s]+)\)|(?P<rest>.*))\s*$")
_COUNT = re.compile(r"\b(add|update|replace|destroy|import|forget)\s+(\d+)\b", re.I)
_CHURN = re.compile(r"(\d+)\s+destroy(?:s)?(?:\s*/\s*replace(?:s)?)?\s+outside\s+(?:the\s+)?expected\s+churn", re.I)
_ROW = re.compile(r"^\s*\|\s*`?(add|create|update|replace|destroy|delete|import|forget)`?\s*\|\s*(\d+)\s*\|\s*"
                  r"`?([^|`]+?)`?\s*\|\s*$", re.I)
_ADDR_HEAD = re.compile(r"(?:<summary>)?\s*(add|create|update|replace|destroy|delete|import|forget)\s*:\s*\d+\s+"
                        r"address(?:es)?", re.I)
_ADDR = re.compile(r"^\s*[-*]\s*`?([\w.\[\]\"'/:-]+)`?\s*$")


def _section(label: str, url: str, lines: Sequence[str], cfg: PlanSummaryConfig) -> EnvPlan:
    counts: dict[str, int] = {}
    churn, warning = 0, ""
    rows: list[Row] = []
    addrs: dict[str, list[str]] = {}
    current: str | None = None
    for ln in lines:
        if not counts:
            found = _COUNT.findall(ln)
            if len(found) >= 4:  # the counts line names (almost) every action; a sentence mentioning one doesn't count
                counts = {k.lower(): int(v) for k, v in found}
                continue
        if m := _CHURN.search(ln):
            churn = int(m.group(1))
            warning = re.sub(r"^[>\s]*", "", ln).strip()
            warning = re.sub(r"^[^\w]+", "", warning)
            continue
        if m := _ROW.match(ln):
            rows.append(Row(m.group(1).lower(), int(m.group(2)), m.group(3).strip()))
            continue
        if m := _ADDR_HEAD.search(ln):
            current = str(m.group(1)).lower()
            addrs.setdefault(current, [])
            continue
        if current and (m := _ADDR.match(ln)):
            addrs[current].append(m.group(1))
    readable = bool(counts)
    if readable:
        counts = {k: counts.get(k, 0) for k in COUNTS}
    return EnvPlan(_env(label, cfg), label, readable, url, counts if readable else {}, churn if readable else 0,
                   warning if readable else "", tuple(rows) if readable else (),
                   {k: tuple(v) for k, v in addrs.items()} if readable else {})


def _from_table(body: str, cfg: PlanSummaryConfig) -> PlanSummary:
    head = body.split("\n", 6)
    commit = m.group(1) if (m := _COMMIT.search("\n".join(head))) else ""
    pipeline = m.group(1) if (m := _PIPELINE.search("\n".join(head))) else ""
    sections: list[tuple[str, str, list[str]]] = []
    known = {k.upper() for k in cfg.environments} | {v.upper() for v in cfg.environments.values()}
    for ln in body.splitlines():
        m = _SECTION.match(ln)
        if m and (m.group("url") or not known or m.group("label").upper() in known) \
                and cfg.heading.lower() not in ln.lower():
            sections.append((m.group("label"), m.group("url") or "", []))
        elif sections:
            sections[-1][2].append(ln)
    return PlanSummary(commit, pipeline, tuple(_section(lbl, url, lines, cfg) for lbl, url, lines in sections),
                       "table")


def parse(body: str, cfg: PlanSummaryConfig) -> PlanSummary | None:
    """The plan summary in a note, or None when the note isn't one."""
    if not is_plan_note(body, cfg):
        return None
    return _from_marker(body, cfg) or _from_table(body, cfg)


# ------------------------------------------------------------------ using it

def covers(commit: str, head_sha: str) -> bool | None:
    """True when the note planned the MR's head commit, False when an older one, None when unknown."""
    if not commit or not head_sha:
        return None
    return head_sha.startswith(commit) or commit.startswith(head_sha)


def ordered(envs: Sequence[EnvPlan], order: Sequence[str]) -> list[EnvPlan]:
    """Blocks in the configured order (Settings › Areas and environments), unknown environments last."""
    rank = {e: i for i, e in enumerate(order)}
    return sorted(envs, key=lambda e: rank.get(e.env, len(rank)))


def worst(envs: Sequence[EnvPlan], prod_like: Sequence[str]) -> EnvPlan | None:
    """The environment to name on a row: unreadable or churn first, prod-like first, then the most destroys."""
    if not envs:
        return None
    pos = {id(e): i for i, e in enumerate(envs)}

    def key(e: EnvPlan) -> tuple[int, int, int, int, int]:  # ties: the later section, closer to prod
        return (0 if e.outside_churn else 1 if not e.readable else 2 if e.destroys else 3,
                0 if e.env in prod_like else 1, -e.outside_churn, -e.destroys, -pos[id(e)])
    return min(envs, key=key)


def row_label(e: EnvPlan) -> str:
    """The MR drawer's Plan row: "PROD: 1 destroy outside expected churn"."""
    if not e.readable:
        return f"couldn't read the plan for {e.label}"
    if e.outside_churn:
        return f"{e.label}: {e.outside_churn} destroy{'s' if e.outside_churn != 1 else ''} outside expected churn"
    if e.destroys:
        return f"{e.label}: {plural(e.destroys, 'destroy')}"
    changed = sum(e.counts.get(k, 0) for k in ("add", "update"))
    return f"{e.label}: {plural(changed, 'change')}, no destroys" if changed else f"{e.label}: no changes"


def queue_label(e: EnvPlan) -> str:
    """The queue's plan column: "PROD · 1 destroy"."""
    if not e.readable:
        return f"{e.label} · couldn't read"
    if e.destroys:
        return f"{e.label} · {plural(e.destroys, 'destroy')}"
    return f"{e.label} · no destroys"


def plural(n: int, word: str) -> str:
    return f"{n} {word}{'' if n == 1 else 's'}"


def churn_reason(envs: Sequence[EnvPlan], prod_like: Sequence[str]) -> str | None:
    """Attention reason 6 (EXISTING-BOTS §6): named after the worst environment with churn, prod-like first."""
    hit = [e for e in envs if e.outside_churn]
    if not hit:
        return None
    e = worst(hit, prod_like)
    return f"Destroy outside expected churn in {e.label}" if e else None


def changes(summary: PlanSummary) -> list[tuple[str, str, str, str]]:
    """(address, type, action, env) for plan_facts. Full addresses when the bot lists them, else the table's
    `module.type` repeated by its count. Import and forget change no infrastructure and are left out."""
    out: list[tuple[str, str, str, str]] = []
    for e in summary.envs:
        if not e.readable:
            continue
        for action, addrs in e.addresses.items():
            if action in TO_CHANGE:
                out += [(a, _type_of(a), TO_CHANGE[action], e.env) for a in addrs]
        listed = {a for a in e.addresses if a in TO_CHANGE}
        for r in e.rows:
            if r.action in TO_CHANGE and r.action not in listed:
                out += [(r.resource, _type_of(r.resource), TO_CHANGE[r.action], e.env)] * max(1, r.count)
    return out


def _type_of(address: str) -> str:
    """aws_sqs_queue from module.a.aws_sqs_queue.this[0] or module.a.aws_sqs_queue."""
    parts = [p for p in re.sub(r"\[[^\]]*\]", "", address).split(".") if p]
    typed = [p for p in parts if re.match(r"^[a-z0-9]+_[a-z0-9_]+$", p) and p not in ("module",)]
    return typed[0] if typed else (parts[-1] if parts else address)
