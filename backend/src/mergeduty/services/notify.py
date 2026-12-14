"""Slack delivery modes (PRD N-11..N-16). The notifier for each mode:

- app: the Slack app over Socket Mode (the fake Slack in the demo), buttons and threads work in Slack.
- webhook: Workflow Builder webhooks, one POST of {text, user, link}; buttons become links; no threads or edits;
  rate limited, retried with backoff, dead letters listed on Connections.
- off: DMs go by email, channel posts stay on the dashboard.

Decisions are in domain/delivery.py; this module loads, calls the domain and writes the results.
"""

from __future__ import annotations

from ..config import settings
from ..domain import delivery as D
from ..integrations import slack_webhook
from .facts import Ctx
from .state import Button, Delivery, Message

WEBHOOK_KEYS = {"channel": "Team channel posts", "dm": "Direct messages"}


def mode(ctx: Ctx) -> D.Mode:
    return ctx.s.rotation.slack_mode


def links(ctx: Ctx, buttons: list[Button]) -> list[tuple[str, str]]:
    return [(b.label, D.action_link(settings.public_url, b.action, b.mr_id, b.ref)) for b in buttons]


def names_by_chat_id(ctx: Ctx) -> dict[str, str]:
    return {p.chat_user_id: p.display_name for p in ctx.s.people if p.chat_user_id}


def deliver(ctx: Ctx, m: Message) -> None:
    """Called for every message once it is recorded. Only webhook mode sends from here; the app is the fake Slack
    in the demo, email is the fake mailer, and the dashboard reads the messages list."""
    if ctx.preview or m.delivery != "webhook":
        return
    target = "dm" if m.channel == "dm" else "channel"
    person = ctx.s.person(m.to) if target == "dm" else None
    link = links(ctx, [Button(label="", action="open_mr", mr_id=m.mr_ids[0])])[0][1] if m.mr_ids else \
        D.action_link(settings.public_url, "open_queue")
    d = Delivery(id=ctx.s.next_id("dlv"), message_id=m.id, target=target, to=m.to, created_at=ctx.now,
                 payload=D.webhook_payload(D.webhook_text(m.lines, links(ctx, m.buttons)),
                                           person.chat_user_id if person else None, link))
    ctx.s.deliveries.append(d)
    attempt(ctx, d)


def _sent_times(ctx: Ctx) -> list:  # noqa: ANN401
    return [d.last_at for d in ctx.s.deliveries if d.status == "sent" and d.last_at]


def attempt(ctx: Ctx, d: Delivery) -> None:
    sent = _sent_times(ctx)
    urgent = any(m.id == d.message_id and m.kind == "destroy_alert" for m in ctx.s.messages)
    if not urgent and not D.rate_ok(sent, ctx.now):
        d.status, d.next_at = "queued", D.next_free_slot(sent, ctx.now)
        return
    url = ctx.s.webhook_urls.get(d.target, "")
    d.attempts += 1
    d.last_at = ctx.now
    if not url:
        res = slack_webhook.Result(False, 400, f"No webhook URL for {WEBHOOK_KEYS[d.target].lower()}")
    else:
        res = slack_webhook.sender(settings.demo_mode).post(url, d.payload)
    nxt = D.after_attempt(d.attempts, res.ok, ctx.now, D.retryable(res.status))
    d.status, d.next_at, d.error = nxt.status, nxt.next_at, "" if res.ok else res.error


def retry_due(ctx: Ctx) -> int:
    """Run queued and retrying deliveries whose time has come (the scheduler; the demo clock). Returns tries."""
    due = [d for d in ctx.s.deliveries if d.status in ("queued", "retrying") and (d.next_at or ctx.now) <= ctx.now]
    for d in due:
        attempt(ctx, d)
    return len(due)


def retry_dead(ctx: Ctx, delivery_id: str) -> str:
    d = next((x for x in ctx.s.deliveries if x.id == delivery_id), None)
    if d is None or d.status != "dead":
        raise LookupError("No such failed delivery.")
    d.attempts, d.status = 0, "queued"
    attempt(ctx, d)
    return "Sent." if d.status == "sent" else f"Still failing: {d.error}."


def test_webhook(ctx: Ctx, key: str, actor: str) -> str:
    """Connections › Send test: one post to this URL, outside the retry queue."""
    url = ctx.s.webhook_urls.get(key)
    if not url:
        return f"No URL saved for {WEBHOOK_KEYS[key].lower()}. Add it in Settings › Messages and modes."
    person = ctx.s.person(actor)
    res = slack_webhook.sender(settings.demo_mode).post(url, D.webhook_payload(
        "Test from MergeDuty Connections: this workflow works.",
        person.chat_user_id if person and key == "dm" else None, D.action_link(settings.public_url, "open_queue")))
    return f"Test sent to {WEBHOOK_KEYS[key].lower()}." if res.ok else f"Test failed: {res.error}."


# ------------------------------------------------------------------ settings and the Connections row

def set_mode(ctx: Ctx, new: D.Mode, actor: str, role: str) -> str:
    from .ops import audit

    old = ctx.s.rotation.slack_mode
    if new == old:
        return f"Slack is already {LABEL[new].lower()}."
    ctx.s.rotation.slack_mode = new
    audit(ctx, actor, role, "slack.mode", "rotation", ctx.s.rotation.id,
          f"Slack delivery: {LABEL[old]} to {LABEL[new]}", {"slack_mode": old}, {"slack_mode": new})
    missing = [WEBHOOK_KEYS[k].lower() for k in WEBHOOK_KEYS if not ctx.s.webhook_urls.get(k)]
    if new == "webhook" and missing:
        return f"Slack: {LABEL[new]}. Add the webhook URL for {' and '.join(missing)} before messages can go out."
    return f"Slack: {LABEL[new]}. {EXPLAIN[new]}"


def save_url(ctx: Ctx, key: str, url: str, actor: str, role: str) -> str:
    from .ops import ActionError, audit

    if key not in WEBHOOK_KEYS:
        raise ActionError(404, "No such webhook.")
    url = url.strip()
    if url and not D.valid_webhook_url(url):
        raise ActionError(400, "That isn't a Slack workflow webhook URL. It starts with https://hooks.slack.com/triggers/")
    before = D.mask(ctx.s.webhook_urls.get(key, ""))
    if url:
        ctx.s.webhook_urls[key] = url
    else:
        ctx.s.webhook_urls.pop(key, None)
    audit(ctx, actor, role, "slack.webhook", "rotation", ctx.s.rotation.id,
          f"Webhook for {WEBHOOK_KEYS[key].lower()} {'saved' if url else 'removed'}",
          {"url": before}, {"url": D.mask(url)})  # masked only: the URL is a secret
    return f"Webhook for {WEBHOOK_KEYS[key].lower()} {'saved' if url else 'removed'}."


LABEL: dict[D.Mode, str] = {"app": "Slack app", "webhook": "Webhooks", "off": "Off"}
EXPLAIN: dict[D.Mode, str] = {
    "app": "Messages come from the MergeDuty app; buttons work inside Slack.",
    "webhook": "Messages come from your Slack workflows; buttons open MergeDuty to confirm.",
    "off": "DMs go by email; team posts show on the dashboard only.",
}


def webhook_views(ctx: Ctx):  # noqa: ANN201 - list[S.WebhookUrlView]
    from datetime import timedelta

    from .. import schemas as S

    out = []
    for key, label in WEBHOOK_KEYS.items():
        mine = [d for d in ctx.s.deliveries if d.target == key and d.last_at]
        sent = [d.last_at for d in mine if d.status == "sent" and d.last_at]
        last = max(sent) if sent else None
        failed = sum(1 for d in mine if d.status in ("retrying", "dead") and d.last_at
                     and d.last_at > ctx.now - timedelta(hours=24))
        out.append(S.WebhookUrlView(
            key=key, label=label, masked=D.mask(ctx.s.webhook_urls.get(key, "")), failures_24h=failed,
            last_delivery=last.astimezone(ctx.tz).strftime("%H:%M") if last else ""))
    return out


def delivery_view(ctx: Ctx):  # noqa: ANN201 - S.SlackDeliveryView
    from .. import schemas as S

    first = {m.id: (m.lines[0] if m.lines else "") for m in ctx.s.messages}
    dead = [S.DeadLetterView(
        id=d.id, time=(d.last_at or d.created_at).astimezone(ctx.tz).strftime("%a %H:%M"),
        target="Team channel" if d.target == "channel" else ctx.s.name(d.to),
        preview=first.get(d.message_id, ""), error=d.error, attempts=d.attempts)
        for d in reversed(ctx.s.deliveries) if d.status == "dead"]
    return S.SlackDeliveryView(mode=mode(ctx), webhooks=webhook_views(ctx), dead_letters=dead[:20],
                               retrying=sum(1 for d in ctx.s.deliveries if d.status in ("queued", "retrying")))
