"""Polling GitLab.com without webhooks (DEPLOYMENT.md, GitLab section). Pure decisions the integration follows:
the incremental `updated_after` window, the ETag cache, back-off on 429, and which approvals endpoint to use.
Nothing here makes a request or reads the clock."""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime, timedelta

OVERLAP = timedelta(minutes=1)  # re-read a minute back so an MR updated during the last poll isn't missed


def updated_after(last_poll_started: datetime | None, first_run_since: datetime) -> datetime:
    """The `updated_after` value for the next MR list call."""
    return (last_poll_started - OVERLAP) if last_poll_started else first_run_since


def backoff_seconds(status: int, retry_after: str | None, attempt: int, cap: int = 900) -> int | None:
    """Seconds to wait before the next call, or None to go ahead. 429 honours Retry-After (seconds); other 5xx
    errors back off exponentially from 30 s, capped."""
    if status == 429:
        try:
            return min(cap, max(1, int(retry_after or "")))
        except ValueError:
            return min(cap, 60 * 2 ** max(0, attempt - 1))
    if status >= 500:
        return min(cap, 30 * 2 ** max(0, attempt - 1))
    return None


@dataclass
class EtagCache:
    """Remembers the ETag and body per URL; a 304 answer reuses the body and costs no rate-limit budget."""
    entries: dict[str, tuple[str, object]] = field(default_factory=dict)

    def headers(self, url: str) -> dict[str, str]:
        hit = self.entries.get(url)
        return {"If-None-Match": hit[0]} if hit else {}

    def answer(self, url: str, status: int, etag: str | None, body: object) -> object:
        if status == 304 and url in self.entries:
            return self.entries[url][1]
        if etag:
            self.entries[url] = (etag, body)
        return body


def approvals_endpoint(premium_answers: bool | None) -> str:
    """Use `approval_state` (Premium and up) when it answered before, fall back to `approvals`. None = try it."""
    return "approvals" if premium_answers is False else "approval_state"


def token_scope_needed(any_taken_over: bool) -> str:
    """`read_api` while every repo is watched; `api` once MergeDuty sets reviewers or posts comments."""
    return "api" if any_taken_over else "read_api"


def project_id(path: str) -> str:
    """GitLab's project id in a URL: the URL-encoded path, e.g. infra%2Fnetwork-terraform."""
    return path.strip("/").replace("/", "%2F")


def list_call(project_path: str, since: datetime) -> str:
    """Call 1 of 3 (EXISTING-BOTS §3): open MRs changed since the last poll."""
    return (f"/projects/{project_id(project_path)}/merge_requests?state=opened"
            f"&updated_after={since.isoformat()}&per_page=100")


def detail_calls(project_path: str, iid: int, premium_answers: bool | None, page: int = 1) -> list[str]:
    """Calls 2 and 3 for one changed MR: approvals (or approval_state) and the newest notes, paginated."""
    base = f"/projects/{project_id(project_path)}/merge_requests/{iid}"
    return [f"{base}/{approvals_endpoint(premium_answers)}", f"{base}/notes?sort=desc&per_page=100&page={page}"]


def needs_detail(last_seen_updated_at: datetime | None, updated_at: datetime) -> bool:
    """Fetch approvals and notes only for MRs whose `updated_at` changed since we last read them."""
    return last_seen_updated_at is None or updated_at > last_seen_updated_at
