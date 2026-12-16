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
        assert path.startswith("/api/v4/projects/42/merge_requests?") and "scope=" not in path
        iid = len(calls)
        payload = [{"iid": iid, "project_id": 42, "state": "opened", "draft": False,
                    "author": {"username": "Ada"}, "reviewers": [{"username": "BO"}]}]
        return 200, {"x-next-page": "2" if iid == 1 else "", "x-total": "2"}, json.dumps(payload).encode()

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
        return 200, {"x-next-page": "2", "x-total": "2"}, json.dumps([row]).encode()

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


@pytest.mark.parametrize("first,last", [("3", "3"), ("2", "1"), ("", "")])
def test_snapshot_fails_when_the_queue_moves(first: str, last: str) -> None:
    """Security review 16 Dec: an MR closing mid-fetch shifts offset pages. The count must match x-total."""
    def fetch(path: str) -> tuple[int, dict[str, str], bytes]:
        page = 2 if "page=2" in path else 1
        row = dict(iid=page, project_id=42, state="opened", draft=False, author={"username": "ada"}, reviewers=[])
        headers = {"x-next-page": "2" if page == 1 else "", "x-total": first if page == 1 else last}
        return 200, headers, json.dumps([row]).encode()

    with pytest.raises(WatchError):
        GitLabReader(42, "dummy", fetch=fetch).opened()


def test_future_rotation_start_is_allowed() -> None:
    """Security review 16 Dec: a rotation that starts next week compares against its first duty day."""
    starts = date(2026, 12, 14)
    result = compare(Roster(42, POOL.pool, starts, "UTC", frozenset(), {}), MON, FakeReader().opened())
    assert result.day.date == starts


def _launcher():
    import importlib.util

    spec = importlib.util.spec_from_file_location("mergeduty_start", Path(__file__).resolve().parents[2] / "start.py")
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@pytest.mark.skipif(__import__("os").name != "posix", reason="POSIX permissions")
def test_init_writes_owner_only_files(tmp_path: Path) -> None:
    """Security review 16 Dec: pilot.toml is 0600 and the folder 0700, even when the folder already existed."""
    import os
    import stat

    start = _launcher()
    home = tmp_path / "pilot"
    home.mkdir(mode=0o755)
    os.chmod(home, 0o755)
    start.private_home(home)
    start.create_private(home / "pilot.toml", "project_id = 1\n")
    assert stat.S_IMODE(home.stat().st_mode) == 0o700
    assert stat.S_IMODE((home / "pilot.toml").stat().st_mode) == 0o600
    with pytest.raises(FileExistsError):
        start.create_private(home / "pilot.toml", "overwrite")


def test_dashboard_restores_the_working_directory(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """Security review 16 Dec: smoke and demo leave their temporary folder (Windows can't remove a current dir)."""
    import os
    import sys
    import types

    start = _launcher()
    (tmp_path / "web/out").mkdir(parents=True)
    (tmp_path / "web/out/index.html").write_text("ok")
    monkeypatch.setattr(start, "ROOT", tmp_path)
    monkeypatch.setattr(os, "environ", dict(os.environ))  # dashboard() rewrites MERGEDUTY_* variables
    monkeypatch.setitem(sys.modules, "mergeduty.tools.check_dashboard", types.SimpleNamespace(main=lambda: None))
    before = os.getcwd()
    start.dashboard("smoke", 8123)
    assert os.getcwd() == before


def _handoff():
    import importlib.util

    path = Path(__file__).resolve().parents[2] / "tools" / "build_handoff.py"
    spec = importlib.util.spec_from_file_location("mergeduty_handoff", path)
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_handoff_scans_for_credentials_and_skips_audits() -> None:
    """Security review 16 Dec: wider credential scan; dated audit notes stay out of the package."""
    handoff = _handoff()
    samples = ["gh" "p_" + "A" * 36, "github" "_pat_" + "1" * 40, "AK" "IA" + "ABCDEFGHIJKLMNOP",
               "xo" "xp-1234567890-ab", "xa" "pp-1-A0B1-123456", "sk-" "ant-api03-abcdefgh",
               "GITLAB_TOKEN=abcd1234efgh",
               "export SIGNING_SECRET='s3cr3tvalue1'", "-----BEGIN " "OPENSSH PRIVATE KEY-----"]
    for sample in samples:
        assert handoff.secret_hits(sample.encode()), sample
    for fine in ["DB_PASSWORD=<your password>", "API_TOKEN=${TOKEN}", "token = getpass.getpass()",
                 "_TOKENS = re.compile(r'x')"]:
        assert not handoff.secret_hits(fine.encode()), fine
    assert not handoff.wanted("docs/PERSONA-AUDIT-2026-12-15.md")
    assert handoff.wanted("docs/PRD.md") and handoff.wanted("START-HERE.md")
