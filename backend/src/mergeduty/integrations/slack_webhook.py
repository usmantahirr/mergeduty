"""Slack Workflow Builder webhooks (PRD N-12): one POST of {text, user, link} per message. No Slack app needed.

The URL is a secret: it is never logged, and only its masked form leaves the server.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Protocol

import httpx


@dataclass(frozen=True)
class Result:
    ok: bool
    status: int | None  # HTTP status, or None when the request didn't complete
    error: str = ""


class WebhookSender(Protocol):
    def post(self, url: str, payload: dict[str, str]) -> Result: ...


class HttpWebhookSender:
    def __init__(self, timeout: float = 10.0) -> None:
        self.timeout = timeout

    def post(self, url: str, payload: dict[str, str]) -> Result:
        try:
            r = httpx.post(url, json=payload, timeout=self.timeout)
        except httpx.HTTPError as e:
            return Result(False, None, type(e).__name__)
        if r.is_success:
            return Result(True, r.status_code)
        return Result(False, r.status_code, f"HTTP {r.status_code}")


@dataclass
class FakeWebhookSender:
    """Records what would be sent. `fail` makes the next N posts fail with `fail_status`."""
    posts: list[tuple[str, dict[str, str]]] = field(default_factory=list)
    fail: int = 0
    fail_status: int | None = 503

    def post(self, url: str, payload: dict[str, str]) -> Result:
        if self.fail > 0:
            self.fail -= 1
            return Result(False, self.fail_status, f"HTTP {self.fail_status}" if self.fail_status else "timeout")
        self.posts.append((url, payload))
        return Result(True, 200)


_fake = FakeWebhookSender()


def sender(fake: bool) -> WebhookSender:
    return _fake if fake else HttpWebhookSender()


def fake() -> FakeWebhookSender:
    return _fake
