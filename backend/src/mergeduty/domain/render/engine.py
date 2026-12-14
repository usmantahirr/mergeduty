"""Template engine (docs/MESSAGE-TEMPLATES.md): Jinja2 SandboxedEnvironment with StrictUndefined, a few filters,
escaping of every field value for Slack, and the validator that runs before anything is saved or sent."""

from __future__ import annotations

import re
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from typing import Any

from jinja2 import StrictUndefined, TemplateSyntaxError, UndefinedError, nodes
from jinja2.sandbox import SandboxedEnvironment

from .fields import FIELD_NAMES, SafeText, escape_slack

MAX_SECTION_CHARS = 2500
CHANNELS = ("slack_dm", "slack_channel", "email")

# Action catalogue (section 5): id -> (label, who may press)
ACTIONS: dict[str, tuple[str, str]] = {
    "open_queue": ("Open queue", "anyone"),
    "open_mr": ("Open MR", "anyone"),
    "hand_over": ("I'm out today, hand to {secondary}", "today's on-duty reviewer only"),
    "take_mr": ("Take", "pool members"),
    "request_info": ("Request information", "assignee, backup, manager"),
    "escalate": ("Escalate", "assignee, backup, manager"),
    "accept_swap": ("Accept", "the person asked"),
    "decline_swap": ("Decline", "the person asked"),
}


@dataclass
class Template:
    id: str
    title: str
    trigger: str
    audience: str
    channels: list[str]
    body: str
    group: str = "Other"
    required_fields: list[str] = field(default_factory=list)
    locked: bool = False
    max_lines: int | None = None
    buttons: list[str] = field(default_factory=list)
    when: str = ""  # "every working day at 08:45": the header sentence (Templates redesign, 8 Dec)
    when_short: str = ""  # the template list's subline
    who: str = ""
    allowed_channels: list[str] = field(default_factory=lambda: list(CHANNELS))
    status_line: bool = False  # the last line is a status line rewritten in place (mr_post)


def template_from_dict(raw: Mapping[str, Any]) -> Template:
    data = dict(raw)
    limits = data.pop("limits", {}) or {}
    return Template(**data, max_lines=limits.get("max_lines"))


def _finalize(mode: str):  # noqa: ANN202
    def fin(value: Any) -> Any:
        if value is None:
            return ""
        if isinstance(value, SafeText) or mode != "slack":
            return value
        if isinstance(value, str):
            return escape_slack(value)
        return value
    return fin


def _env(mode: str) -> SandboxedEnvironment:
    env = SandboxedEnvironment(undefined=StrictUndefined, autoescape=False, finalize=_finalize(mode),
                               trim_blocks=True, lstrip_blocks=False, keep_trailing_newline=False)
    allowed = {"default", "length", "join", "upper", "lower"}
    env.filters = {k: v for k, v in env.filters.items() if k in allowed}
    return env


def render(body: str, fields: Mapping[str, Any], mode: str = "slack") -> list[str]:
    """Render a body to message lines. Raises UndefinedError or TemplateSyntaxError."""
    text = _env(mode).from_string(body).render(**fields)
    lines = [ln.rstrip() for ln in text.split("\n")]
    while lines and not lines[-1]:
        lines.pop()
    return [ln for i, ln in enumerate(lines) if ln or (i and lines[i - 1])]


def referenced_fields(body: str) -> set[str]:
    """Dotted names used in the body, e.g. {"queue.count", "secondary.first_name"} (loop variables excluded)."""
    env = _env("slack")
    ast = env.parse(body)
    loop_vars = {n.target.name for n in ast.find_all(nodes.For) if isinstance(n.target, nodes.Name)}
    names: set[str] = set()
    for g in ast.find_all(nodes.Getattr):
        parts = [g.attr]
        cur: nodes.Node = g.node
        while isinstance(cur, nodes.Getattr):
            parts.append(cur.attr)
            cur = cur.node
        if isinstance(cur, nodes.Name) and cur.name not in loop_vars:
            parts.append(cur.name)
            names.add(".".join(reversed(parts)))
    for n in ast.find_all(nodes.Name):
        if n.ctx == "load" and n.name not in loop_vars:
            names.add(n.name)
    # Keep only the longest dotted forms (drop "queue" when "queue.count" is there).
    return {n for n in names if not any(o != n and o.startswith(n + ".") for o in names)}


_TOKENS = re.compile(r"\{\{[^{}%]*\}\}|\{%[^{}]*%\}")


def syntax_problem(body: str, e: TemplateSyntaxError) -> str:
    """Say what is wrong in the user's words: a stray brace is the usual cause, not the '%' Jinja points at."""
    rest = _TOKENS.sub("", body)
    if "{" in rest or "}" in rest:
        return "A { on its own can't be used. Pick a field or remove it."
    return f"Line {e.lineno}: {e.message}"


@dataclass(frozen=True)
class Check:
    key: str
    label: str
    ok: bool
    detail: str = ""


def validate(t: Template, fields_slack: Mapping[str, Any], fields_email: Mapping[str, Any],
             default: Template | None = None, allow_emoji: bool = False, char_limit: int = MAX_SECTION_CHARS,
             where: str = "") -> tuple[list[Check], list[str], list[str]]:
    """The "check before saving" list. Returns (checks, slack lines, email lines). `char_limit` follows the Slack
    delivery mode (domain/delivery.CHAR_LIMIT); 0 skips the Slack length check (Slack off)."""
    checks: list[Check] = []
    slack: list[str] = []
    email: list[str] = []
    try:
        used = referenced_fields(t.body)
        syntax_ok = True
        checks.append(Check("syntax", "The template reads", True))
    except TemplateSyntaxError as e:
        used = set()
        syntax_ok = False
        checks.append(Check("syntax", "The template reads", False, syntax_problem(t.body, e)))
    unknown = sorted(u for u in used if u not in FIELD_NAMES and not any(f.startswith(u + ".") for f in FIELD_NAMES))
    checks.append(Check("fields", "Every field exists", syntax_ok and not unknown,
                        f"Unknown: {', '.join(unknown)}" if unknown else ""))
    if syntax_ok and not unknown:
        try:
            slack = render(t.body, fields_slack, "slack")
            email = render(t.body, fields_email, "email")
            checks.append(Check("render", "Renders with today's data", True))
        except UndefinedError as e:
            checks.append(Check("render", "Renders with today's data", False,
                                f"{e.message}. Wrap a field that can be empty in {{% if %}} or | default."))
    required = list(default.required_fields if (default and default.locked) else t.required_fields)
    missing_req = [r for r in required if not any(u == r or u.startswith(r + ".") or r.startswith(u + ".")
                                                  for u in used)]
    checks.append(Check("required", "Required fields are kept", not missing_req,
                        f"Put back: {', '.join(missing_req)}" if missing_req else ""))
    if t.max_lines:
        checks.append(Check("lines", f"At most {t.max_lines} lines in a DM", len(slack) <= t.max_lines,
                            f"{len(slack)} lines" if slack else ""))
    longest = max((len("\n".join(slack)),), default=0)
    if char_limit:
        checks.append(Check("length", f"Under {char_limit} characters{where}", longest <= char_limit,
                            f"{longest} characters"))
    bad_buttons = [b for b in t.buttons if b not in ACTIONS]
    checks.append(Check("buttons", "Buttons are from the action catalogue", not bad_buttons,
                        f"Unknown: {', '.join(bad_buttons)}" if bad_buttons else ""))
    loud = re.search(r"@(here|channel|everyone)|<!(here|channel|everyone)>", t.body)
    checks.append(Check("no_broadcast", "No @here, @channel or @everyone", not loud))
    # MESSAGE-TEMPLATES rule 2: emoji and exclamation marks follow the team's tone.emoji setting (default off).
    style = re.search(r"!\s*$|![^\w]|[\U0001F300-\U0001FAFF]", t.body.replace("{{", "").replace("}}", ""))
    if allow_emoji:
        checks.append(Check("voice", "Emoji allowed by the team's tone setting", True))
    else:
        checks.append(Check("voice", "No exclamation marks or emoji", not style))
    bad_channels = [c for c in t.channels if c not in CHANNELS]
    checks.append(Check("channels", "Sent somewhere", bool(t.channels) and not bad_channels))
    return checks, slack, email


def button_label(action: str, names: Mapping[str, str]) -> str:
    label = ACTIONS[action][0]
    try:
        return label.format(**names)
    except KeyError:
        return label.replace(" {secondary}", "").replace(", hand to", "")


def missing_list(labels: Sequence[str]) -> str:
    return ", ".join(x.lower() for x in labels)
