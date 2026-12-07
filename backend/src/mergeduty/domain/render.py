"""All user-facing text: the sticky comment, DMs, channel posts and emails (N-2, N-7, S-1..8, UX.md).

Plain templates. The LLM, when on, may only replace summary line 1 and the hint sentence.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass

WORKDAY_MINUTES = 9 * 60


def duration(minutes: int) -> str:
    """Working time: '42 m', '2 h 10 m', '1 d 7 h' (a day is 9 working hours)."""
    minutes = max(0, int(minutes))
    if minutes < 60:
        return f"{minutes} m"
    if minutes < WORKDAY_MINUTES:
        h, m = divmod(minutes, 60)
        return f"{h} h {m:02d} m" if m else f"{h} h"
    d, rest = divmod(minutes, WORKDAY_MINUTES)
    h = rest // 60
    return f"{d} d {h} h" if h else f"{d} d"


def hours(minutes: float | None) -> str:
    if minutes is None:
        return "n/a"
    h = minutes / 60
    return f"{h:.1f} h" if h < 10 else f"{h:.0f} h"


def first_name(display_name: str) -> str:
    return display_name.split()[0] if display_name else display_name


def join_names(names: Sequence[str]) -> str:
    names = list(names)
    if len(names) <= 1:
        return "".join(names)
    return ", ".join(names[:-1]) + " and " + names[-1]


# ------------------------------------------------------------------ approver summary (S-2..S-5)

@dataclass(frozen=True)
class SummaryInput:
    title: str
    areas: Sequence[str]
    envs: Sequence[str]
    plan_found: bool
    plan_source: str
    counts: dict[str, int]
    destroyed: Sequence[str]
    replaced: Sequence[str]
    undeclared: Sequence[str]
    bot_found: bool
    bot_parsed: bool
    bot_counts: dict[str, int]
    bot_open: int
    bot_resolved: int
    ticket_key: str | None
    ticket_title: str | None
    ticket_status: str | None
    critical: Sequence[str] = ()


def _short(address: str) -> str:
    parts = address.split(".")
    return ".".join(parts[-2:]) if len(parts) >= 2 else address


def top_line(s: SummaryInput) -> str | None:
    if s.undeclared:
        names = ", ".join(f"`{_short(a)}`" for a in s.undeclared[:3])
        return (f"**Undeclared destroy: request information.** The plan deletes {names}; "
                "the description does not list it.")
    if s.critical:
        return f"**Critical destroy: check what depends on it.** {', '.join(f'`{_short(a)}`' for a in s.critical[:3])}"
    return None


def summary_lines(s: SummaryInput, line1: str | None = None) -> list[str]:
    """The five summary lines. Line 1 falls back to the MR title when no LLM text is given (S-3)."""
    l1 = (line1 or s.title).strip().rstrip(".") + "."
    l2 = f"Areas: {', '.join(s.areas) or 'none found'} · Envs: {', '.join(s.envs) or 'none found'}"
    if s.plan_found:
        c = s.counts
        destroyed = f"{c.get('delete', 0)} destroyed"
        if s.destroyed:
            destroyed = f"**{destroyed}** ({', '.join(f'`{_short(a)}`' for a in s.destroyed[:3])})"
        replaced = f"{c.get('replace', 0)} replaced"
        if s.replaced:
            replaced = f"**{replaced}** ({', '.join(f'`{_short(a)}`' for a in s.replaced[:3])})"
        l3 = (f"Plan: {c.get('create', 0)} created, {c.get('update', 0)} updated, {destroyed}, {replaced} "
              f"(source: {s.plan_source})")
    else:
        l3 = "Plan: plan not found"
    if not s.bot_found:
        l4 = "Review bot: no review yet"
    elif not s.bot_parsed:
        l4 = f"Review bot: {s.bot_counts.get('unknown', 0)} comments (severity unknown)"
    else:
        b = s.bot_counts
        l4 = (f"Review bot: {b.get('high', 0)} high, {b.get('medium', 0)} medium, {b.get('low', 0)} low"
              f" · {s.bot_open} open, {s.bot_resolved} resolved")
    if s.ticket_key:
        l5 = f'Ticket: {s.ticket_key} "{s.ticket_title or ""}" · {s.ticket_status or "unknown"}'
    else:
        l5 = "Ticket: none linked"
    return [l1, l2, l3, l4, l5]


def sticky_comment(s: SummaryInput, checklist: Sequence[tuple[str, bool]], changes: Sequence[tuple[str, str]],
                   hint: str | None, master_handle: str | None, updated: str, line1: str | None = None) -> str:
    """The one MergeDuty comment on the MR, edited in place (S-1, S-7, S-8)."""
    out = ["<!-- mergeduty:summary v1 -->"]
    top = top_line(s)
    if top:
        out += [top, ""]
    out += [f"{i}. {line}" for i, line in enumerate(summary_lines(s, line1), start=1)]
    done = sum(1 for _, ok in checklist if ok)
    out += ["", f"<details><summary>Checklist ({done}/{len(checklist)})</summary>", ""]
    out += [f"- [{'x' if ok else ' '}] {label}" for label, ok in checklist]
    out += ["</details>", "", f"<details><summary>Changes ({len(changes)})</summary>", "",
            "| Address | Action |", "|---|---|"]
    out += [f"| `{a}` | {act} |" for a, act in changes]
    out += ["</details>"]
    if hint:
        out += ["", hint]
    footer = f"Merge master today: @{master_handle}" if master_handle else "No merge master today"
    out += ["", f"<sub>{footer} · updated {updated} · MergeDuty</sub>"]
    return "\n".join(out)


# ------------------------------------------------------------------ chat and email (N-1..N-6)

@dataclass(frozen=True)
class Attention:
    ref: str
    text: str


def morning_dm(role: str, rotation: str, other: str | None, open_count: int, oldest_ref: str | None,
               oldest_age: str | None, attention: Sequence[Attention], max_open: int) -> list[str]:
    """At most 8 lines (N-2)."""
    if role == "master":
        first = f"You're today's merge master for {rotation} (secondary: {other or 'nobody'})."
    else:
        first = (f"You're today's secondary for {rotation}. You cover if the queue grows past {max_open} "
                 f"or {other or 'the master'} hands over.")
    lines = [first]
    if open_count:
        lines.append(f"{open_count} open MRs · oldest {oldest_ref}, waiting {oldest_age}")
    else:
        lines.append("No open MRs right now.")
    if attention:
        lines.append("Needs attention first:")
        lines += [f"  {a.ref} {a.text}" for a in attention[:4]]
    return lines[:8]


def channel_post(master: str | None, secondary: str | None, open_count: int, oldest_age: str | None) -> str:
    pair = f"@{master} (master) · @{secondary} (secondary)" if master else "nobody is on duty (understaffed)"
    tail = f" {open_count} open, oldest {oldest_age}." if open_count else " Queue is empty."
    return f"Merge duty today: {pair}.{tail}"


def new_mr_dm(items: Sequence[tuple[str, str, str]], overflow: bool = False) -> list[str]:
    """One DM per MR, or one batched DM listing several (N-5). items: (ref, title, facts line)."""
    lead = "Queue is past the limit, so these come to you as secondary. " if overflow else ""
    if len(items) == 1:
        ref, title, facts = items[0]
        return [f'{lead}New MR for you: {ref} "{title}" · {facts}']
    lines = [f"{lead}{len(items)} new MRs for you:"]
    lines += [f'  {ref} "{title}" · {facts}' for ref, title, facts in items]
    return lines


def coaching_dm(ref: str, missing_labels: Sequence[str], template_url: str) -> list[str]:
    """N-6: once per missing set."""
    items = ", ".join(m.lower() for m in missing_labels)
    return [f"Your MR {ref} is missing: {items}.",
            f"Add them to the description (template: {template_url}). The reviewer can't decide without them."]


def request_info_comment(author: str, missing_labels: Sequence[str], undeclared: Sequence[str],
                         note: str | None) -> str:
    """E-2: comment on the MR mentioning the author."""
    lines = [f"@{author} please add the following before this can be reviewed:"]
    lines += [f"- {m}" for m in missing_labels]
    lines += [f"- Confirm the destroy of `{a}` and list it under Expected destroys or replacements"
              for a in undeclared]
    if note:
        lines += ["", note]
    lines += ["", "<sub>Posted by MergeDuty for the reviewer</sub>"]
    return "\n".join(lines)


def escalation_post(ref: str, title: str, author: str, owners: Sequence[str], owner: str | None,
                    note: str | None) -> str:
    """E-3: team channel post tagging the requester and the area owners."""
    tags = " ".join(f"@{o}" for o in [author, *owners])
    text = f'Escalated {ref} "{title}". {tags} please confirm.'
    if note:
        text += f" Reviewer note: {note}"
    if owner:
        text += f" Escalation owner: @{owner}."
    return text


def handover_dms(old: str, new_master: str, new_secondary: str | None, moved: int) -> dict[str, list[str]]:
    moved_txt = f" {moved} open MRs moved to you." if moved else ""
    out = {
        old: [f"Done. {new_master} is merge master for the rest of today."],
        new_master: [f"{old} handed over: you're today's merge master.{moved_txt}"],
    }
    if new_secondary:
        out[new_secondary] = [f"You're today's secondary now ({old} handed over to {new_master})."]
    return out


def reassign_dms(day: str, old_master: str | None, old_secondary: str | None, master: str | None,
                 secondary: str | None, by: str) -> dict[str, list[str]]:
    out: dict[str, list[str]] = {}
    for p in {old_master, old_secondary} - {master, secondary, None}:
        if p:
            out[p] = [f"{by} changed {day}: you're no longer on duty that day."]
    if master and master != old_master:
        out[master] = [f"{by} set you as merge master on {day} (secondary: {secondary or 'nobody'})."]
    if secondary and secondary != old_secondary and secondary != old_master or secondary and secondary != old_secondary:
        out[secondary] = [f"{by} set you as secondary on {day} (master: {master or 'nobody'})."]
    return out


def destroy_alert(ref: str, title: str, level: str, address: str, env: str, undeclared: bool) -> str:
    tail = " Not declared in the MR." if undeclared else ""
    return f"{level} destroy in {ref} \"{title}\": `{address}` in {env}.{tail} Check what depends on it."


def swap_request_dm(requester: str, their_day: str, your_day: str) -> list[str]:
    return [f"{requester} asks to swap duty: they take your {your_day}, you take their {their_day}."]


def out_dm(person: str, start: str, end: str, by: str) -> list[str]:
    span = start if start == end else f"{start} to {end}"
    return [f"{by} marked you out of office {span}. Your duty days are covered."]


def duty_change_dm(by: str, changes: Sequence[str]) -> list[str]:
    """One DM per person whose duty changed in the next two weeks (ROT-6)."""
    return [f"{by} changed the rotation. Your duty now:"] + [f"  {c}" for c in changes[:6]]


def welcome_dm(name: str, rotation: str, first_day: str | None) -> list[str]:
    tail = f" Your first duty day is {first_day}." if first_day else ""
    return [f"Welcome to the {rotation} merge rotation, {name}.{tail}",
            "You'll get a DM at 08:45 on your duty days."]
