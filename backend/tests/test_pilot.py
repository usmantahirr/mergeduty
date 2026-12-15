"""A-2, A-8, O-3, ROT-1..4. Offline first run and the private GitLab watching pilot."""
import json
from datetime import date
from pathlib import Path
from unittest.mock import patch

import pytest

from mergeduty.domain.pilot import Roster, compare
from mergeduty.integrations.gitlab_watch import FakeReader, GitLabReader, WatchError
from mergeduty.tools.pilot import run_once

MON = date(2026, 12, 7)
POOL = Roster(42, ("ada", "bo", "cy"), MON, "UTC", frozenset(), {})


def test_pilot_never_suggests_author_and_ignores_drafts() -> None:
    result = compare(POOL, MON, FakeReader().opened())
    assert result.drafts == 1
    assert result.rows[0].suggested == ("bo", "cy")
    assert result.rows[0].matches
    assert result.unassigned == 1
    assert result.rows[1].suggested == ("ada", "bo")
    assert result.rows[1].actual == ()


def test_holidays_and_absences_and_short_staffing() -> None:
    roster = Roster(42, POOL.pool, date(2026, 12, 4), "UTC", frozenset([MON]), {"bo": {date(2026, 12, 8)}})
    result = compare(roster, date(2026, 12, 5), FakeReader().opened())
    assert result.day.date == date(2026, 12, 8)
    assert result.rows[0].suggested == ("cy",)
    assert not result.rows[0].matches


def test_private_report(tmp_path: Path) -> None:
    from datetime import UTC, datetime

    when = datetime(2026, 12, 7, 9, tzinfo=UTC)
    for _ in range(2):
        run_once(POOL, FakeReader(), tmp_path, when)
    report = (tmp_path / "report.html").read_text()
    assert "Synthetic" in report and "!101" in report and "PRIVATE" not in report
    assert len(json.loads((tmp_path / "history.json").read_text())) == 1
    with pytest.raises(WatchError):
        run_once(POOL, GitLabReader(42, "dummy", fetch=lambda _: (401, {}, b"PRIVATE")), tmp_path, when)
    assert (tmp_path / "report.html").read_text() == report


def test_only_get_exact_project_paginated_no_redirects() -> None:
    calls: list[str] = []

    def fetch(path: str) -> tuple[int, dict[str, str], bytes]:
        calls.append(path)
        assert path.startswith("/api/v4/projects/42/merge_requests?") and "scope=all" in path
        iid = len(calls)
        payload = [{"iid": iid, "project_id": 42, "state": "opened", "draft": False,
                    "author": {"username": "Ada"}, "reviewers": [{"username": "BO"}]}]
        return 200, {"x-next-page": "2" if iid == 1 else ""}, json.dumps(payload).encode()

    rows = GitLabReader(42, "dummy", fetch=fetch).opened()
    assert [r.iid for r in rows] == [1, 2]
    assert rows[0].author == "ada" and rows[0].reviewers == ("bo",)
    assert "page=2" in calls[1]
    with patch("mergeduty.integrations.gitlab_watch.HTTPSConnection") as ctor:
        response = ctor.return_value.getresponse.return_value
        response.status = 302
        response.getheaders.return_value = [("Location", "https://example.com/")]
        response.read.return_value = b""
        with pytest.raises(WatchError):
            GitLabReader(42, "dummy").opened()
        ctor.assert_called_once_with("gitlab.com", timeout=20)
        assert ctor.return_value.request.call_count == 1
        assert ctor.return_value.request.call_args.args[0] == "GET"


@pytest.mark.parametrize("status", [301, 401, 403, 404, 429, 500])
def test_failure_never_includes_secrets_or_body(status: int) -> None:
    with pytest.raises(WatchError) as err:
        GitLabReader(42, "SECRET", fetch=lambda _: (status, {}, b"PRIVATE")).opened()
    assert "SECRET" not in str(err.value) and "PRIVATE" not in str(err.value)


@pytest.mark.parametrize("body", [b"{}", b"null", b"[{}]", b"bad", b'[{"project_id":43,"iid":1}]'])
def test_bad_pages_never_count_as_empty(body: bytes) -> None:
    with pytest.raises(WatchError):
        GitLabReader(42, "dummy", fetch=lambda _: (200, {}, body)).opened()


def test_external_config_is_strict(tmp_path: Path) -> None:
    from mergeduty.tools.pilot import read_config

    config = tmp_path / "pilot.toml"
    base = 'project_id=42\npool=["Ada","Bo","Cy"]\nstart=2026-12-07\ntimezone="UTC"\n'
    config.write_text(base + '[away]\n"Bo"=[2026-12-07]\n')
    assert read_config(config).away == {"bo": {MON}}
    for bad in [base + 'token="SECRET"', base.replace('"Bo"', '"ADA"'), base + "holidays=[0]",
                base.replace("42", "0"), base + '[away]\n"dee"=[2026-12-07]']:
        config.write_text(bad)
        with pytest.raises(WatchError) as err:
            read_config(config)
        assert "SECRET" not in str(err.value)


def test_partial_results_never_published(tmp_path: Path) -> None:
    from datetime import UTC, datetime

    def fetch(path: str) -> tuple[int, dict[str, str], bytes]:
        if "page=2" in path:
            return 429, {"retry-after": "120"}, b""
        row = dict(iid=1, project_id=42, state="opened", draft=False, author={"username": "ada"}, reviewers=[])
        return 200, {"x-next-page": "2"}, json.dumps([row]).encode()

    with pytest.raises(WatchError, match="120s"):
        run_once(POOL, GitLabReader(42, "dummy", fetch=fetch), tmp_path, datetime(2026, 12, 7, tzinfo=UTC))
    assert not list(tmp_path.iterdir())


def test_dashboard_only_serves_files_from_export(tmp_path: Path) -> None:
    from mergeduty.main import dashboard_file

    web = tmp_path / "out"
    web.mkdir()
    (web / "index.html").write_text("home")
    (web / "rotation.html").write_text("rotation")
    assert dashboard_file(web, "rotation") == web / "rotation.html"
    assert dashboard_file(web, "missing") == web / "index.html"
    private = tmp_path / "state.json"
    private.write_text("{}")
    assert dashboard_file(web, str(private)) == web / "index.html"
