"""Slack delivery modes (PRD N-11..N-16, decided 8 Dec 2026): where each message goes in `app`, `webhook` and `off`
mode, what a Workflow Builder webhook receives, button links, retry backoff, the rate limit and per-mode limits.

Pure: no clock reads (times are passed in), no I/O.
"""

from __future__ import annotations

import re
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Literal
from urllib.parse import urlencode

Mode = Literal["app", "webhook", "off"]
Route = Literal["app", "webhook", "email", "dashboard"]
MODES: tuple[Mode, ...] = ("app", "webhook", "off")

# Slack's section text limit is 3000 characters (2500 leaves room for the buttons). A Workflow Builder text
# variable is kept to 2000 because the buttons are added to the text as links. Off: no Slack limit.
CHAR_LIMIT: dict[Mode, int] = {"app": 2500, "webhook": 2000, "off": 0}
WHERE: dict[Mode, str] = {"app": " (Slack app)", "webhook": " (webhook)", "off": ""}
WEBHOOK_PER_MINUTE = 20  # stay well under Slack's per-trigger limit; the rest wait for the next minute
MAX_ATTEMPTS = 5  # then the delivery goes to the dead-letter list on Connections
BACKOFF_BASE_SECONDS = 30
BACKOFF_MAX_SECONDS = 1800


def route(mode: Mode, channel: str) -> Route:
    """Where a message goes. `channel` is the message's channel: dm, channel (team channel post) or email."""
    if channel == "email":
        return "email"
    if mode == "off":
        return "email" if channel == "dm" else "dashboard"
    return mode


def profile_channels(mode: Mode) -> tuple[str, ...]:
    """The channels a person can switch on Profile: only the ones that exist in this mode."""
    return ("email",) if mode == "off" else ("dm", "email")


def mode_note(mode: Mode, template_id: str, channels: Sequence[str]) -> str:
    """One line under the Templates preview saying what this mode changes for this message."""
    if mode == "off":
        if "slack_channel" in channels:
            return "Slack is off: this shows on the dashboard only."
        return "Slack is off: this goes by email." if "slack_dm" in channels else ""
    if mode == "webhook":
        if template_id == "mr_thread_update":
            return "Webhooks can't reply in a thread: this goes out as its own post, starting \"Update on !624:\"."
        if template_id == "mr_post":
            return "Webhooks can't edit a post: later changes go out as new update posts."
        return "Sent by your Slack workflow. Buttons are links that open MergeDuty to confirm."
    return ""


def threads(mode: Mode) -> bool:
    """Only the app can reply in a thread or edit a post; webhooks post new messages."""
    return mode == "app"


# ------------------------------------------------------------------ buttons as links (webhook and email)

_PAGE = {"open_queue": "/", "handover": "/my-duty", "accept_swap": "/my-duty", "decline_swap": "/my-duty"}


def action_link(base_url: str, action: str, mr_id: str | None = None, ref: str | None = None) -> str:
    """A button sent as a link. The page opens the confirm with the action ready and never acts on load."""
    base = base_url.rstrip("/")
    if mr_id and action not in _PAGE:
        q = {"id": mr_id} if action == "open_mr" else {"id": mr_id, "action": action}
        return f"{base}/mr?{urlencode(q)}"
    path = _PAGE.get(action, "/")
    q = {"action": action, **({"ref": ref} if ref else {})} if action != "open_queue" else {}
    return f"{base}{path}" + (f"?{urlencode(q)}" if q else "")


def links_line(links: Sequence[tuple[str, str]]) -> str:
    """Buttons as one line of Slack links: `<url|Take> · <url|Open MR>`."""
    return " · ".join(f"<{url}|{label}>" for label, url in links)


# ------------------------------------------------------------------ webhook payload

def webhook_text(lines: Sequence[str], links: Sequence[tuple[str, str]] = ()) -> str:
    return "\n".join([*lines, *([links_line(links)] if links else [])])


def webhook_payload(text: str, user: str | None, link: str) -> dict[str, str]:
    """The variables a Workflow Builder webhook trigger takes (DEPLOYMENT.md): text (mrkdwn), user, link.
    `user` is the Slack member ID for a DM and empty for a channel post."""
    return {"text": text, "user": user or "", "link": link}


def as_new_post(lines: Sequence[str], ref: str) -> list[str]:
    """Webhook mode can't reply in a thread, so an update becomes its own short post that names the MR."""
    if not lines:
        return []
    return [f"Update on {ref}: {lines[0]}", *lines[1:]]


# ------------------------------------------------------------------ off mode: Slack text to email text

_LINK = re.compile(r"<(https?://[^|>]+)\|([^>]+)>")
_BARE = re.compile(r"<(https?://[^|>]+)>")
_MENTION = re.compile(r"<@([A-Z0-9]+)>")


def to_plain(lines: Sequence[str], names: Mapping[str, str]) -> list[str]:
    """Slack mrkdwn to plain email text: links become `text (url)`, mentions become names, bold marks go."""
    out = []
    for ln in lines:
        ln = _LINK.sub(lambda m: f"{m.group(2)} ({m.group(1)})", ln)
        ln = _BARE.sub(lambda m: m.group(1), ln)
        ln = _MENTION.sub(lambda m: names.get(m.group(1), "someone"), ln)
        out.append(re.sub(r"(?<![\w*])\*([^*\n]+)\*(?![\w*])", r"\1", ln))
    return out


# ------------------------------------------------------------------ retry, backoff, rate limit

Status = Literal["sent", "retrying", "dead", "queued"]


@dataclass(frozen=True)
class Attempt:
    status: Status
    next_at: datetime | None


def backoff_seconds(attempt: int) -> int:
    """Seconds before retry number `attempt` (1-based): 30 s, 1 min, 2 min, 4 min, capped at 30 min."""
    return min(BACKOFF_BASE_SECONDS * 2 ** max(0, attempt - 1), BACKOFF_MAX_SECONDS)


def after_attempt(attempts: int, ok: bool, now: datetime, retryable: bool = True) -> Attempt:
    """What happens after the `attempts`-th try. 4xx other than 429 are not retried (a wrong URL won't heal)."""
    if ok:
        return Attempt("sent", None)
    if not retryable or attempts >= MAX_ATTEMPTS:
        return Attempt("dead", None)
    return Attempt("retrying", now + timedelta(seconds=backoff_seconds(attempts)))


def retryable(status_code: int | None) -> bool:
    return status_code is None or status_code == 429 or status_code >= 500


def rate_ok(sent_at: Sequence[datetime], now: datetime, per_minute: int = WEBHOOK_PER_MINUTE) -> bool:
    return sum(1 for t in sent_at if now - timedelta(minutes=1) < t <= now) < per_minute


def next_free_slot(sent_at: Sequence[datetime], now: datetime, per_minute: int = WEBHOOK_PER_MINUTE) -> datetime:
    recent = sorted(t for t in sent_at if now - timedelta(minutes=1) < t <= now)
    return recent[len(recent) - per_minute] + timedelta(minutes=1) if len(recent) >= per_minute else now


def mask(url: str) -> str:
    """A saved webhook URL is shown only as its host and last 4 characters."""
    if not url:
        return ""
    host = re.sub(r"^https?://", "", url).split("/")[0]
    return f"{host}/…{url[-4:]}"


def valid_webhook_url(url: str) -> bool:
    return bool(re.fullmatch(r"https://hooks\.slack\.com/(triggers|workflows)/[A-Za-z0-9/_-]+", url))
