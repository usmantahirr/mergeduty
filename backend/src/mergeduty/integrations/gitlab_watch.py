"""A-8, O-3. One GitLab.com project. Only a GET of open MRs, no redirects or response logging."""
from __future__ import annotations

import json
import re
from collections.abc import Callable
from http.client import HTTPException, HTTPSConnection
from typing import Protocol

from ..domain.gitlab_poll import backoff_seconds
from ..domain.pilot import Request


class WatchError(Exception):
    """Only non-sensitive, actionable messages reach the console."""


class Reader(Protocol):
    def opened(self) -> list[Request]: ...


class FakeReader:
    def opened(self) -> list[Request]:
        return [Request(101, "ada", ("cy", "bo"), False), Request(102, "dee", (), False),
                Request(103, "eli", ("ada",), True), Request(104, "bo", ("cy",), False)]


Fetch = Callable[[str], tuple[int, dict[str, str], bytes]]
MAX_PAGE = 16 * 1024 * 1024


def username(value: object) -> str:
    if not isinstance(value, str) or not re.fullmatch(r"[a-zA-Z0-9_.-]{1,255}", value):
        raise ValueError("Invalid GitLab username. Use the username without @.")
    return value.lower()


def parse_page(body: bytes, project: int) -> list[Request]:
    try:
        items = json.loads(body)
        if not isinstance(items, list):
            raise ValueError
        result = []
        for mr in items:
            if (not isinstance(mr, dict) or mr["project_id"] != project or mr["state"] != "opened"
                    or type(mr["iid"]) is not int or mr["iid"] <= 0 or type(mr["draft"]) is not bool
                    or not isinstance(mr["reviewers"], list)):
                raise ValueError
            reviewers = tuple(username(user["username"]) for user in mr["reviewers"])
            result.append(Request(mr["iid"], username(mr["author"]["username"]), reviewers, mr["draft"]))
        return result
    except (ValueError, KeyError, TypeError, RecursionError):
        raise WatchError("Unexpected GitLab response. Verify project access and the API version.") from None


class GitLabReader:
    def __init__(self, project: int, token: str, *, fetch: Fetch | None = None):
        if type(project) is not int or project < 1:
            raise WatchError("Enter a positive numeric GitLab project ID.")
        if not token or not token.isascii() or not token.isprintable() or " " in token:
            raise WatchError("Missing or invalid read-only token.")
        self.project = project
        self._token = token
        self._fetch = fetch or self._get

    def _get(self, path: str) -> tuple[int, dict[str, str], bytes]:
        connection = HTTPSConnection("gitlab.com", timeout=20)
        try:
            connection.request("GET", path, headers={"PRIVATE-TOKEN": self._token, "Accept": "application/json"})
            response = connection.getresponse()
            body = response.read(MAX_PAGE + 1)
            if len(body) > MAX_PAGE:
                raise WatchError("GitLab page exceeds the size limit. No partial results saved.")
            return response.status, {k.lower(): v for k, v in response.getheaders()}, body
        except (HTTPException, OSError):
            raise WatchError("Cannot reach GitLab.com. Check the approved network and TLS configuration.") from None
        finally:
            connection.close()

    def opened(self) -> list[Request]:
        """Offset pages can skip an MR that closes mid-fetch, so the count must match GitLab's x-total on the first
        and the last page (security review 16 Dec). Any mismatch fails the whole snapshot."""
        found: dict[int, Request] = {}
        total: int | None = None
        for page in range(1, 101):
            path = (f"/api/v4/projects/{self.project}/merge_requests?state=opened"
                    f"&order_by=created_at&sort=asc&per_page=100&page={page}")
            status, headers, body = self._fetch(path)
            if status != 200:
                wait = backoff_seconds(status, headers.get("retry-after"), 1)
                reason = {
                    401: "Check token expiry and read_api scope.",
                    403: "Verify project membership and SSO access.",
                    404: "Check project ID and read access.",
                }.get(status, f"Retry in {wait}s." if wait else "Expected GitLab JSON. Redirects are disabled.")
                raise WatchError(f"GitLab HTTP {status}. {reason}")
            rows = parse_page(body, self.project)
            reported = headers.get("x-total", "")
            if not reported.isdigit():
                raise WatchError("GitLab did not report the queue size. No partial results saved.")
            if total is None:
                total = int(reported)
            for row in rows:
                if row.iid in found:
                    raise WatchError("Queue changed during pagination. Retry the snapshot.")
                found[row.iid] = row
            next_page = headers.get("x-next-page")
            if next_page:
                if next_page != str(page + 1) or not rows:
                    raise WatchError("Unexpected pagination. No partial results saved.")
            elif next_page == "" or len(rows) < 100:
                if int(reported) != total or len(found) != total:
                    raise WatchError("Queue changed during the snapshot. Retry; no partial results saved.")
                return list(found.values())
        raise WatchError("More than 100 pages. No partial results saved.")
