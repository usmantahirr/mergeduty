"""A template body as a stack of parts for the plain editor (Templates redesign, 8 Dec 2026).

The body string stays the single source. `split` cuts it into parts:
- "Always" parts: lines outside any condition,
- condition parts: a whole-line `{% if %}` block, with an optional "Otherwise" (`{% else %}`) inside it,
and `join` puts them back. Each part keeps its fixed pieces (the tags and their line breaks) apart from the
editable words, so a manager changes the words while the conditions stay fixed: `join(split(b)) == b` always.

A list (`{% for %}`) stays inside its part's words, with the tags hidden in the editor; the part is tagged
"One line per MR". Conditions in the middle of a line (only possible through "Edit as code") stay inside the words.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, replace

from .fields import field_label

TAG = re.compile(r"\{%-?\s*(\w+)\s*(.*?)\s*-?%\}", re.S)

# Condition -> (part tag, why it's hidden when false). Unknown conditions get a generic wording.
CONDITIONS: dict[str, tuple[str, str]] = {
    "queue.oldest": ("If there are open MRs", "the queue is empty"),
    "queue.attention": ("If something needs attention", "nothing needs attention"),
    "change.estimated": ("If the plan can't be trusted", "the plan is trusted"),
    'change.declared == "no"': ("If the destroy wasn't declared", "it was declared"),
    "template.link": ("If a description template is set", "no template is set"),
    "escalation.note": ("If the reviewer wrote a note", "there's no note"),
    "escalation.owner": ("If someone owns the escalation", "nobody owns it yet"),
    "assignment.overflow": ("If the on-duty reviewer is past the limit", "the on-duty reviewer is under the limit"),
    "handover.moved": ("If open MRs moved", "no MRs moved"),
    "connection.fix": ("If there's a known fix", "there's no known fix"),
    "update.reviewer_changed": ("If the reviewer changed", "the reviewer didn't change"),
    "update.last_approval": ("If the last approval was given", "approvals are still missing"),
    "update.reset": ("If a push reset the approval", "no push reset it"),
    "update.merged": ("If the MR was merged", "it isn't merged"),
    "takeover.taken": ("If MergeDuty takes over", "the repo was handed back"),
    "secondary": ("If there's a backup", "there's no backup"),
}


def condition_label(cond: str) -> tuple[str, str]:
    if cond in CONDITIONS:
        return CONDITIONS[cond]
    name = cond.split()[0]
    return f"If {field_label(name).lower()} is set", f"{field_label(name).lower()} is empty"


@dataclass(frozen=True)
class Part:
    id: str
    kind: str  # always | if
    tag: str  # "Always", "If there are open MRs", "Status line, rewritten on every change"
    head: str  # fixed: the opening tag and its line break
    text: str  # editable words
    mid: str = ""  # fixed: the else tag
    else_text: str | None = None  # editable words shown under "Otherwise"
    tail: str = ""  # fixed: the closing tag and line breaks
    cond: str | None = None
    hidden_because: str = ""
    repeat: bool = False  # contains a list: "One line per MR"
    locked: bool = False  # holds a required field of a locked template

    @property
    def source(self) -> str:
        return self.head + self.text + self.mid + (self.else_text or "") + self.tail


def join(parts: list[Part]) -> str:
    return "".join(p.source for p in parts)


def _tokens(body: str) -> list[tuple[int, int, str, str]]:
    return [(m.start(), m.end(), m.group(1), m.group(2)) for m in TAG.finditer(body)]


def _line_start(body: str, i: int) -> bool:
    return i == 0 or body[i - 1] == "\n"


def _line_end(body: str, i: int) -> bool:
    return i == len(body) or body[i] == "\n"


def _blocks(body: str) -> list[tuple[int, int, int | None, int | None, str]]:
    """Top-level whole-line if blocks: (start, end incl. newline, else_start, else_end, condition)."""
    toks = _tokens(body)
    out = []
    depth = 0
    i = 0
    while i < len(toks):
        s, e, kind, arg = toks[i]
        if depth == 0 and kind == "if" and _line_start(body, s):
            d, j, else_at, has_elif = 0, i, None, False
            while j < len(toks):
                k = toks[j][2]
                if k in ("if", "for"):
                    d += 1
                elif k in ("endif", "endfor"):
                    d -= 1
                    if d == 0:
                        break
                elif d == 1 and k == "else":
                    else_at = j
                elif d == 1 and k == "elif":
                    has_elif = True
                j += 1
            if j < len(toks) and _line_end(body, toks[j][1]):
                end = toks[j][1] + (1 if toks[j][1] < len(body) else 0)
                es = ee = None
                if else_at is not None and not has_elif:
                    es, ee = toks[else_at][0], toks[else_at][1]
                out.append((s, end, es, ee, arg))
                i = j + 1
                continue
        if kind in ("if", "for"):
            depth += 1
        elif kind in ("endif", "endfor"):
            depth -= 1
        i += 1
    return out


def _always(body: str, a: int, b: int, n: int) -> list[Part]:
    """Lines between condition blocks; whitespace-only runs become fixed text."""
    chunk = body[a:b]
    if not chunk:
        return []
    lead = len(chunk) - len(chunk.lstrip("\n"))
    core = chunk.strip("\n")
    if not core.strip():
        return [Part(id=f"p{n}", kind="fixed", tag="", head=chunk, text="")]
    trail = len(chunk) - lead - len(core)
    return [Part(id=f"p{n}", kind="always", tag="Always", head=chunk[:lead], text=core,
                 tail=chunk[len(chunk) - trail:] if trail else "", repeat="{% for" in core)]


def _move_newline(text: str) -> tuple[str, str]:
    """Editable words never end in the line break before a fixed tag; it goes to the fixed side."""
    return (text[:-1], "\n") if text.endswith("\n") else (text, "")


def split(body: str, *, required: list[str] | tuple[str, ...] = (), locked: bool = False,
          status_line: bool = False) -> list[Part]:
    parts: list[Part] = []
    pos = 0
    for s, end, es, ee, cond in _blocks(body):
        parts += _always(body, pos, s, len(parts))
        m = TAG.match(body, s)
        assert m is not None
        head_end = m.end() + (1 if m.end() < len(body) and body[m.end()] == "\n" else 0)
        close = body.rfind("{%", s, end)
        if es is not None and ee is not None:
            text, nl = _move_newline(body[head_end:es])
            mid_end = ee + (1 if ee < len(body) and body[ee] == "\n" else 0)
            else_text, nl2 = _move_newline(body[mid_end:close])
            mid, tail = nl + body[es:mid_end], nl2 + body[close:end]
        else:
            text, nl = _move_newline(body[head_end:close])
            else_text, mid, tail = None, "", nl + body[close:end]
        tag, because = condition_label(cond)
        parts.append(Part(id=f"p{len(parts)}", kind="if", tag=tag, head=body[s:head_end], text=text, mid=mid,
                          else_text=else_text, tail=tail, cond=cond, hidden_because=because,
                          repeat="{% for" in text))
        pos = end
    parts += _always(body, pos, len(body), len(parts))
    if status_line:
        parts = _split_status_line(parts)
    if locked and required:
        parts = [replace(p, locked=any(r in p.text or r in (p.else_text or "") for r in required)) for p in parts]
    return [replace(p, id=f"p{i}") for i, p in enumerate(parts)]


def _split_status_line(parts: list[Part]) -> list[Part]:
    """mr_post: its last line is the status line, rewritten in place on every change."""
    idx = max((i for i, p in enumerate(parts) if p.kind == "always"), default=None)
    if idx is None or "\n" not in parts[idx].text:
        return parts
    p = parts[idx]
    first, last = p.text.rsplit("\n", 1)
    return [*parts[:idx], replace(p, text=first, tail="\n"),
            Part(id="", kind="always", tag="Status line, rewritten on every change", head="", text=last, tail=p.tail),
            *parts[idx + 1:]]
