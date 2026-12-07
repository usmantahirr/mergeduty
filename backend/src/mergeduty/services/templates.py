"""Message templates at run time: YAML defaults plus dashboard versions, fields built from stored data, and
rendering for Slack and email (docs/MESSAGE-TEMPLATES.md)."""

from __future__ import annotations

import copy
from dataclasses import replace
from functools import lru_cache
from pathlib import Path
from typing import Any

import yaml

from ..domain import render
from ..domain.checklist import label as field_label
from ..domain.render.engine import ACTIONS, Template, button_label, template_from_dict, validate
from ..domain.render.fields import link, person
from .facts import Ctx
from .state import Button, MRState

TEMPLATE_DIR = Path(__file__).resolve().parents[1] / "templates"


@lru_cache(maxsize=1)
def defaults() -> dict[str, Template]:
    out = {}
    for p in sorted(TEMPLATE_DIR.glob("*.yaml")):
        t = template_from_dict(yaml.safe_load(p.read_text()))
        out[t.id] = t
    return out


def effective(ctx: Ctx, tid: str) -> Template:
    base = defaults()[tid]
    versions = ctx.s.template_versions.get(tid)
    if not versions:
        return copy.deepcopy(base)
    v = versions[-1]
    return replace(base, body=v.body, buttons=list(v.buttons), channels=list(v.channels))


# ------------------------------------------------------------------ fields

def base_fields(ctx: Ctx, mode: str) -> dict[str, Any]:
    from .ops import attention_items, oldest, ref  # local import: ops imports this module

    master, secondary = ctx.pair_today()
    tomorrow = ctx.day(ctx.next_workday(ctx.today))
    o, age = oldest(ctx)

    def p(pid: str | None) -> dict[str, str] | None:
        pp = ctx.s.person(pid) if pid else None
        return person(pp.display_name, pp.chat_user_id, mode) if pp else None

    attn = [{"ref": a.ref, "reason": a.text, "link": ""} for a in attention_items(ctx)[:3]]
    return {
        "rotation": {"name": ctx.s.rotation.name, "overflow": ctx.s.rotation.overflow_max_open},
        "master": p(master),
        "secondary": p(secondary),
        "tomorrow": {"master": p(tomorrow.master if tomorrow else None)},
        "queue": {"count": len(ctx.open_mrs()),
                  "oldest": {"ref": ref(o), "wait": age, "link": link(o.web_url, ref(o), mode)} if o else None,
                  "attention": attn},
        "template": {"link": ctx.s.rotation.template_url},
        "assignment": {"overflow": False},
    }


def mr_fields(ctx: Ctx, mr: MRState, mode: str) -> dict[str, Any]:
    from .ops import facts_line, ref

    f = ctx.facts(mr)
    author = ctx.s.person(mr.author)
    t = f.ticket
    top = f.risks[0] if f.risks else None
    b = f.bot.counts
    return {
        "mr": {"ref": ref(mr), "title": mr.title, "link": link(mr.web_url, ref(mr), mode),
               "author": person(author.display_name if author else mr.author, author.chat_user_id if author else None,
                                mode),
               "team": ctx.author_team(mr.author)[0], "facts": facts_line(ctx, mr)},
        "change": {"address": top.address, "action": "replace" if top.action == "replace" else "destroy",
                   "env": top.env, "declared": "yes" if top.declared else "no", "estimated": not f.plan.found}
        if top else None,
        "risk": {"level": top.level, "reason": top.rule} if top else None,
        "missing": {"list": render.engine.missing_list([field_label(m) for m in f.check.missing])}
        if f.check.missing else None,
        "ticket": {"key": t["key"], "title": t["title"], "status": t["status"], "link": t["url"]} if t else None,
        "bot": {"high": b.get("high", 0), "medium": b.get("medium", 0), "low": b.get("low", 0),
                "open": f.bot.open_count} if f.bot.found else None,
        "summary": {"line1": mr.title},
    }


def example_fields(ctx: Ctx, tid: str, mode: str) -> dict[str, Any]:
    """Fields for a template's preview, from today's demo data."""
    fields = base_fields(ctx, mode)
    # Preview each template with an MR that would trigger it.
    pick = {"missing_info_author": "messaging-918"}.get(tid, "messaging-919")
    sample_mr = ctx.s.mrs.get(pick) or next(iter(ctx.open_mrs()), None)
    if sample_mr:
        fields.update(mr_fields(ctx, sample_mr, mode))
    master, secondary = ctx.pair_today()
    fields["handover"] = {"from": ctx.s.name(master), "to": ctx.s.name(secondary), "moved": 3}
    fields["swap"] = {"requester": "Bo", "their_day": "Thu 10 Dec", "your_day": "Mon 14 Dec"}
    fields["escalation"] = {"owner": ctx.s.name(secondary), "tagged": "@pia @gus",
                            "note": "Needs the owning team to confirm."}
    fields["digest"] = {"median_wait": "1.2 h", "breaches": None, "destroys": 4, "undeclared": 1}
    fields["connection"] = {"system": "Google Calendar", "problem": "can't read Hal's calendar",
                            "fix": "ask Hal to share his calendar with the MergeDuty account"}
    return fields


# ------------------------------------------------------------------ render for sending

def buttons_for(ctx: Ctx, t: Template, mr: MRState | None = None, swap_id: str | None = None) -> list[Button]:
    _, secondary = ctx.pair_today()
    names = {"secondary": ctx.s.name(secondary) if secondary else "the secondary"}
    action_map = {"open_queue": "open_queue", "open_mr": "open_mr", "hand_over": "handover", "take_mr": "take",
                  "request_info": "request_info", "escalate": "escalate",
                  "accept_swap": f"accept_swap:{swap_id}", "decline_swap": f"decline_swap:{swap_id}"}
    out = []
    for a in t.buttons:
        if a not in ACTIONS or (a in ("open_mr", "take_mr", "request_info", "escalate") and mr is None):
            continue
        undeclared = mr is not None and bool(ctx.facts(mr).plan.undeclared)
        style = "primary" if (a == "open_queue" or (a == "request_info" and undeclared)) else "default"
        label = "Request info" if a == "request_info" else button_label(a, names)
        out.append(Button(label=label, action=action_map[a], mr_id=mr.id if mr else None,
                          ref=f"!{mr.iid}" if mr else None, style=style))  # type: ignore[arg-type]
    return out


def render_message(ctx: Ctx, tid: str, extra: dict[str, Any] | None = None, mr: MRState | None = None,
                   mode: str = "slack") -> list[str]:
    """Render a template with today's base fields, the MR's fields and extras. Falls back to the default
    template if a saved version fails at send time, so a bad edit never stops a message."""
    fields = base_fields(ctx, mode)
    if mr is not None:
        fields.update(mr_fields(ctx, mr, mode))
    for k in ("handover", "swap", "escalation", "digest", "connection", "change", "risk", "missing", "ticket", "bot",
              "mr", "summary"):
        fields.setdefault(k, None)
    fields.update(extra or {})
    t = effective(ctx, tid)
    try:
        return render.engine.render(t.body, fields, mode)
    except Exception:  # noqa: BLE001 - a broken edit must never stop a message; the default always renders
        return render.engine.render(defaults()[tid].body, fields, mode)


def check(ctx: Ctx, t: Template) -> tuple[list[render.engine.Check], list[str], list[str]]:
    return validate(t, example_fields(ctx, t.id, "slack"), example_fields(ctx, t.id, "email"), defaults()[t.id])


# ------------------------------------------------------------------ API views and edits

def detail(ctx: Ctx, tid: str, edit: Template | None = None):  # noqa: ANN201
    from .. import schemas as S
    from ..domain.render.fields import FIELDS
    from .views import _mentions

    base = defaults()[tid]
    t = edit or effective(ctx, tid)
    checks, slack, email = check(ctx, t)
    names = {"secondary": ctx.s.name(ctx.pair_today()[1])}
    versions = ctx.s.template_versions.get(tid, [])
    return S.TemplateDetail(
        id=t.id, title=t.title, group=t.group, trigger=t.trigger, audience=t.audience, channels=t.channels,
        required_fields=base.required_fields, locked=base.locked, max_lines=t.max_lines, buttons=t.buttons,
        body=t.body, default_body=base.body, edited=bool(versions),
        versions=[S.VersionInfo(n=i + 1, author=v.author, at=v.at, note=v.note, body=v.body)
                  for i, v in enumerate(versions)][::-1],
        fields=[S.FieldInfo(name=f.name, source=f.source, nullable=f.nullable, example=f.example, note=f.note,
                            group=f.group) for f in FIELDS],
        actions=[S.ActionInfo(id=k, label=v[0], who=v[1]) for k, v in ACTIONS.items()],
        checks=[S.CheckView(key=c.key, label=c.label, ok=c.ok, detail=c.detail) for c in checks],
        ok=all(c.ok for c in checks), preview_slack=_mentions(ctx, slack), preview_email=email,
        preview_buttons=[button_label(b, names) if b in ACTIONS else b for b in t.buttons])


def edited(ctx: Ctx, tid: str, e) -> Template:  # noqa: ANN001
    return replace(effective(ctx, tid), body=e.body, buttons=list(e.buttons), channels=list(e.channels))


def save(ctx: Ctx, tid: str, e, actor: str, role: str) -> str:  # noqa: ANN001
    from .ops import ActionError, audit
    from .state import TemplateVersion

    if tid not in defaults():
        raise ActionError(404, "No such template.")
    t = edited(ctx, tid, e)
    checks, _, _ = check(ctx, t)
    failed = [c for c in checks if not c.ok]
    if failed:
        raise ActionError(422, "Fix these first: " + "; ".join(f"{c.label}{': ' + c.detail if c.detail else ''}"
                                                                 for c in failed))
    before = effective(ctx, tid).body
    ctx.s.template_versions.setdefault(tid, []).append(
        TemplateVersion(body=t.body, buttons=t.buttons, channels=t.channels, author=actor, at=ctx.now, note=e.note))
    audit(ctx, actor, role, "templates.save", "template", tid, f"Saved {t.title}", {"body": before}, {"body": t.body})
    return f"{t.title} saved. The next message uses it."


def reset(ctx: Ctx, tid: str, actor: str, role: str) -> str:
    from .ops import audit

    before = effective(ctx, tid).body
    ctx.s.template_versions.pop(tid, None)
    audit(ctx, actor, role, "templates.reset", "template", tid, f"Reset {defaults()[tid].title} to the default",
          {"body": before}, {"body": defaults()[tid].body})
    return "Back to the default text."


def send_test(ctx: Ctx, tid: str, e, actor: str) -> str:  # noqa: ANN001
    from .ops import ActionError, send

    t = edited(ctx, tid, e) if e else effective(ctx, tid)
    checks, slack, _ = check(ctx, t)
    if not all(c.ok for c in checks):
        raise ActionError(422, "This template doesn't pass its checks yet.")
    mr = ctx.s.mrs.get("messaging-919")
    send(ctx, actor, "template_test", ["Test: " + slack[0], *slack[1:]] if slack else ["Test: (empty)"],
         buttons=buttons_for(ctx, t, mr))
    return "Test sent to your DMs (Chat, demo)."
