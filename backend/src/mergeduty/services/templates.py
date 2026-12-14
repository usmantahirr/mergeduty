"""Message templates at run time: YAML defaults plus dashboard versions, fields built from stored data, and
rendering for Slack and email (docs/MESSAGE-TEMPLATES.md)."""

from __future__ import annotations

import copy
import re
from dataclasses import replace
from functools import lru_cache
from pathlib import Path
from typing import Any

import yaml

from ..domain import delivery, render
from ..domain.checklist import label as field_label
from ..domain.render import parts as tparts
from ..domain.render.engine import ACTIONS, Template, button_label, template_from_dict, validate
from ..domain.render.fields import LOOP_LABELS, SafeText, link, person
from ..domain.render.fields import field_label as readable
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
    } | post_fields(ctx, mr, mode)


PIPELINE = {"passed": "Pipeline passed", "running": "Pipeline running", "failed": "Pipeline failed"}


def mr_state_text(ctx: Ctx, mr: MRState) -> str:
    """The status word on the per-MR post (computed, never written by the model)."""
    bf = ctx.bot_facts(mr)
    if mr.state == "merged":
        return "Merged"
    if mr.state == "closed":
        return "Closed"
    if ctx.open_escalation(mr):
        return "Escalated"
    if ctx.question(mr):
        return "Waiting on author"
    if bf.reset_by_push:
        return "Needs a new review"
    if bf.approvals_required and bf.approvals_given >= bf.approvals_required:
        from .views import queue_item
        if queue_item(ctx, mr).group != "merge":
            return "Approvals met · check remaining warnings"
        return "Ready to merge"
    return "Ready to review"


def post_fields(ctx: Ctx, mr: MRState, mode: str = "slack") -> dict[str, Any]:
    """Fields for the per-MR post (MESSAGE-TEMPLATES §7), from GitLab data and the existing bots' labels."""
    bf = ctx.bot_facts(mr)
    b = mr.bot
    reviewers = ctx.reviewers(mr)

    def who(pid: str, i: int) -> str:
        p = ctx.s.person(pid)
        m = person(p.display_name, p.chat_user_id, mode)["mention"] if p else pid  # type: ignore[index]
        return f"{m} (owner)" if i == 0 and len(reviewers) > 1 else str(m)
    mr_part = {
        "reviewers": SafeText(", ".join(who(r, i) for i, r in enumerate(reviewers))) if reviewers else None,
        "size": bf.size or "?", "additions": b.additions if b else 0, "deletions": b.deletions if b else 0,
        "files": b.files if b else 0, "tickets": mr.ticket, "pipeline": PIPELINE.get(bf.pipeline or "", "No pipeline"),
        "review_effort": bf.effort, "cm_score": f"{bf.cm_score}/5" if bf.cm_score is not None else None,
        "approvals": f"{bf.approvals_given} / {bf.approvals_required or 1}", "state": mr_state_text(ctx, mr)}
    return {"mr_post": mr_part}


def _merge_mr(fields: dict[str, Any]) -> dict[str, Any]:
    post = fields.pop("mr_post", None)
    if post and isinstance(fields.get("mr"), dict):
        fields["mr"] = {**fields["mr"], **post}
    return fields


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
    fields["update"] = {"reviewer_changed": True, "reviewer": f"{ctx.s.name(secondary)} (owner), {ctx.s.name(master)}",
                        "last_approval": False,
                        "approver": None, "reset": False, "merged": False, "time_to_review": None}
    fields["takeover"] = {"repo": "infra/storage-terraform", "taken": True, "by": "Max", "date": "Mon 7 Dec"}
    return _merge_mr(fields)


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
    fields = _merge_mr(fields)
    for k in ("handover", "swap", "escalation", "digest", "connection", "change", "risk", "missing", "ticket", "bot",
              "mr", "summary", "update", "takeover"):
        fields.setdefault(k, None)
    fields.update(extra or {})
    t = effective(ctx, tid)
    try:
        return render.engine.render(t.body, fields, mode)
    except Exception:  # noqa: BLE001 - a broken edit must never stop a message; the default always renders
        return render.engine.render(defaults()[tid].body, fields, mode)


def check(ctx: Ctx, t: Template) -> tuple[list[render.engine.Check], list[str], list[str]]:
    mode = ctx.s.rotation.slack_mode
    return validate(t, example_fields(ctx, t.id, "slack"), example_fields(ctx, t.id, "email"), defaults()[t.id],
                    allow_emoji=ctx.s.rotation.tone_emoji, char_limit=delivery.CHAR_LIMIT[mode],
                    where=delivery.WHERE[mode])


# ------------------------------------------------------------------ example days (Templates redesign, 8 Dec)

def _deep(base: dict[str, Any], patch: dict[str, Any]) -> dict[str, Any]:
    out = dict(base)
    for k, v in patch.items():
        out[k] = _deep(out[k], v) if isinstance(v, dict) and isinstance(out.get(k), dict) else v
    return out


def _busy_attention(n: int) -> list[dict[str, str]]:
    items = [("!601", "waiting 3 days"), ("!624", "escalated, still open"),
             ("!919", "undeclared destroy (1 resource), request information"),
             ("!930", "plan is estimated, not trusted")]
    return [{"ref": r, "reason": t, "link": ""} for r, t in items[:n]]


def scenarios_for(tid: str) -> list[tuple[str, dict[str, Any]]]:
    """2 or 3 example days per template that switch its conditions on and off. Data only, no words."""
    quiet = {"queue": {"count": 0, "oldest": None, "attention": []}}
    busy = {"secondary": None, "queue": {"count": 12, "oldest": {"ref": "!601", "wait": "3 d 2 h", "link": ""},
                                         "attention": _busy_attention(4)}}
    table: dict[str, list[tuple[str, dict[str, Any]]]] = {
        "morning_dm_master": [("Today", {}), ("Quiet day", quiet), ("No secondary, busy", busy)],
        "morning_dm_secondary": [("Today", {}), ("Quiet day", quiet), ("Busy", {"queue": busy["queue"]})],
        "daily_channel_post": [("Today", {}), ("Quiet day", quiet), ("No secondary", {"secondary": None})],
        "monday_digest": [("Last week", {}), ("No target set", {"digest": {"breaches": None}})],
        "new_mr_dm": [("To the master", {}), ("Past the limit", {"assignment": {"overflow": True}})],
        "missing_info_author": [("Today", {}), ("No template set", {"template": {"link": None}})],
        "critical_destroy_alert": [("Undeclared", {"change": {"declared": "no", "estimated": False}}),
                                   ("Declared, estimated plan", {"change": {"declared": "yes", "estimated": True}})],
        "escalation_post": [("With a note", {}), ("No note", {"escalation": {"note": None}})],
        "connection_alert": [("Known fix", {}), ("No known fix", {"connection": {"fix": None}})],
        "handover_notice": [("MRs moved", {}), ("Nothing to move", {"handover": {"moved": 0}})],
        "swap_request": [("This week", {}), ("Next week", {"swap": {"their_day": "Tue 15 Dec",
                                                                     "your_day": "Fri 18 Dec"}})],
        "mr_post": [("Ready to review", {"mr": {"approvals": "0 / 1", "state": "Ready to review"}}),
                    ("Approved", {"mr": {"approvals": "1 / 1", "state": "Ready to merge"}}),
                    ("Approval reset", {"mr": {"approvals": "0 / 1", "state": "Needs a new review",
                                               "pipeline": "Pipeline running"}})],
        "mr_thread_update": [
            ("Reviewer changed", {}),
            ("Last approval", {"update": {"reviewer_changed": False, "last_approval": True, "approver": "Dee"}}),
            ("Merged", {"update": {"reviewer_changed": False, "merged": True, "time_to_review": "3 h 10 min"}})],
        "takeover_notice": [("Taken over", {}), ("Handed back", {"takeover": {"taken": False}})],
    }
    return table.get(tid, [("Today", {})])


def _plain(text: str, loop: dict[str, str]) -> str:
    """A part's words with fields as readable names, for the "not shown" note."""
    text = re.sub(r"\{%.*?%\}", "", text)

    def name(m: re.Match[str]) -> str:
        raw = m.group(1).split("|")[0].strip()
        return loop.get(raw) or readable(raw)
    return re.sub(r"\{\{(.*?)\}\}", name, text).strip().splitlines()[0].rstrip(":") if text.strip() else ""


def _part_lines(ps: list[tparts.Part], fields: dict[str, Any], mode: str) -> list[tuple[str | None, str]]:
    out: list[tuple[str | None, str]] = []
    for p in ps:
        if p.kind == "fixed":
            if "\n" in p.head:
                out.append((None, ""))
            continue
        try:
            lines = render.engine.render(p.source, fields, mode)
        except Exception:  # noqa: BLE001 - a part that doesn't render yet shows nothing; the checks say why
            lines = []
        out += [(p.id, ln) for ln in lines]
    clean: list[tuple[str | None, str]] = []
    for pid, ln in out:
        if not ln and (not clean or not clean[-1][1]):
            continue
        clean.append((pid, ln))
    while clean and not clean[-1][1]:
        clean.pop()
    return clean


def scenarios(ctx: Ctx, t: Template, ps: list[tparts.Part]):  # noqa: ANN201
    from .. import schemas as S
    from .views import _mentions

    loop = {f"item.{k}": v for labels in LOOP_LABELS.values() for k, v in labels.items()}
    base_s, base_e = example_fields(ctx, t.id, "slack"), example_fields(ctx, t.id, "email")
    out = []
    for label, patch in scenarios_for(t.id):
        fs, fe = _deep(base_s, patch), _deep(base_e, patch)
        slack = _part_lines(ps, fs, "slack")
        email = _part_lines(ps, fe, "email")
        shown = {pid for pid, _ in slack}
        hidden = [p for p in ps if p.kind == "if" and p.else_text is None and p.id not in shown]
        note = None
        if hidden:
            what = "; ".join(f"“{_plain(p.text, loop)}”, because {p.hidden_because}" for p in hidden)
            note = f"Not shown on this day: {what}."
        texts = _mentions(ctx, [ln for _, ln in slack])
        out.append(S.TemplateScenario(label=label, slack=[S.TemplateScenarioLine(part=pid, text=tx) for (pid, _), tx
                                                  in zip(slack, texts, strict=True)],
                              email=[S.TemplateScenarioLine(part=pid, text=ln) for pid, ln in email], hidden=note,
                              chars=sum(len(ln) for _, ln in slack)))
    return out


def when_text(ctx: Ctx, t: Template) -> str:
    return t.when.format(notify_at=ctx.s.rotation.notify_at) if t.when else t.trigger.replace("_", " ")


def when_short(ctx: Ctx, t: Template) -> str:
    return t.when_short.format(notify_at=ctx.s.rotation.notify_at) if t.when_short else when_text(ctx, t)


def _flat(d: Any, prefix: str = "") -> dict[str, str]:
    out: dict[str, str] = {}
    if isinstance(d, dict):
        for k, v in d.items():
            out |= _flat(v, f"{prefix}{k}.")
    elif isinstance(d, list):
        out[prefix[:-1]] = f"{len(d)} item{'s' if len(d) != 1 else ''}"
    elif d is not None:
        out[prefix[:-1]] = str(d)
    return out


# ------------------------------------------------------------------ API views and edits

def detail(ctx: Ctx, tid: str, edit: Template | None = None):  # noqa: ANN201
    from .. import schemas as S
    from ..domain.render.fields import FIELDS, field_kind
    from .views import _mentions

    base = defaults()[tid]
    t = edit or effective(ctx, tid)
    checks, slack, email = check(ctx, t)
    names = {"secondary": ctx.s.name(ctx.pair_today()[1])}
    versions = ctx.s.template_versions.get(tid, [])
    ps = tparts.split(t.body, required=base.required_fields, locked=base.locked, status_line=base.status_line)
    values = _flat(example_fields(ctx, tid, "email"))
    if versions:
        v = versions[-1]
        d = v.at.astimezone(ctx.tz)
        meta = f"Edited by {ctx.s.name(v.author)} on {d.day} {d.strftime('%b')} · version {len(versions) + 1}"
    else:
        meta = "Default text · never edited"
    if tid in ("mr_post", "mr_thread_update", "takeover_notice"):
        meta += " · off for repos MergeDuty only watches"
    scen = scenarios(ctx, t, ps)
    mode = ctx.s.rotation.slack_mode
    if tid == "mr_thread_update" and not delivery.threads(mode):
        slack = delivery.as_new_post(slack, "!624")
        for sc in scen:  # the example days show the same "Update on !624:" start the post will have
            first = next((ln for ln in sc.slack if ln.text), None)
            if first is not None:
                first.text = delivery.as_new_post([first.text], "!624")[0]
    return S.TemplateDetail(
        slack_mode=mode, mode_note=delivery.mode_note(mode, tid, t.channels),
        id=t.id, title=t.title, group=t.group, trigger=t.trigger, audience=t.audience, channels=t.channels,
        required_fields=base.required_fields, locked=base.locked, max_lines=t.max_lines, buttons=t.buttons,
        body=t.body, default_body=base.body, edited=bool(versions),
        versions=[S.VersionInfo(n=i + 1, author=v.author, at=v.at, note=v.note, body=v.body)
                  for i, v in enumerate(versions)][::-1],
        fields=[S.FieldInfo(name=f.name, label=readable(f.name), source=f.source, nullable=f.nullable,
                            example=f.example, value=values.get(f.name), note=f.note, group=f.group,
                            kind=field_kind(f)) for f in FIELDS],
        actions=[S.ActionInfo(id=k, label=v[0], who=v[1]) for k, v in ACTIONS.items()],
        checks=[S.CheckView(key=c.key, label=c.label, ok=c.ok, detail=c.detail) for c in checks],
        ok=all(c.ok for c in checks), preview_slack=_mentions(ctx, slack), preview_email=email,
        preview_buttons=[button_label(b, names) if b in ACTIONS else b for b in t.buttons],
        when=when_text(ctx, t),
        when_note="The time is set in Settings" if "{notify_at}" in base.when else "Fixed for this message",
        who=base.who or base.audience.replace("_", " "), meta=meta, allowed_channels=base.allowed_channels,
        parts=[S.TemplatePart(id=p.id, kind=p.kind, tag=p.tag, head=p.head, text=p.text, mid=p.mid,
                              else_text=p.else_text, tail=p.tail, repeat=p.repeat, locked=p.locked) for p in ps],
        loop_labels={f"item.{k}": v for labels in LOOP_LABELS.values() for k, v in labels.items()},
        scenarios=scen, subject=EMAIL_SUBJECTS.get(tid, t.title), recipient=recipient(ctx, base),
        channel_name=ctx.s.rotation.team_channel,
        channel_members=sum(1 for p in ctx.s.people if p.chat_user_id), lines_used=len(slack),
        chars_used=len("\n".join(slack)))


def recipient(ctx: Ctx, t: Template) -> str:
    """Whose copy the preview shows (design round 8 Dec: "as Dee sees it")."""
    master, secondary = ctx.pair_today()
    who = {"merge_master": master, "secondary": secondary, "assignee": master, "people_affected": secondary,
           "other_engineer": secondary, "mr_author": "pia", "manager": "max", "admins": "max"}
    if t.audience in who:
        return ctx.s.name(who[t.audience])
    return ctx.s.rotation.team_channel


EMAIL_SUBJECTS = {"morning_dm_master": "You're merge master today", "morning_dm_secondary": "You're secondary today",
                  "monday_digest": "Last week in merge duty"}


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
