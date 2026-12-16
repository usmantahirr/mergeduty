"""Portable one-project comparison, independent of the demo server and its sample state."""
from __future__ import annotations

import getpass
import json
import os
import sys
import tempfile
import tomllib
import warnings
from datetime import UTC, date, datetime
from html import escape
from pathlib import Path
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from ..domain.pilot import Roster, Snapshot, compare
from ..integrations.gitlab_watch import FakeReader, GitLabReader, Reader, WatchError, username


def read_config(path: Path) -> Roster:
    try:
        raw = tomllib.loads(path.read_text(encoding="utf-8"))
        if set(raw) - {"project_id", "pool", "start", "timezone", "holidays", "away"}:
            raise ValueError
        project = raw["project_id"]
        if type(project) is not int or project < 1 or not isinstance(raw["pool"], list):
            raise ValueError
        pool = tuple(username(v) for v in raw["pool"])
        if len(set(pool)) != len(pool) or len(pool) < 2:
            raise ValueError

        def dates(values: object) -> set[date]:
            if not isinstance(values, list) or not all(type(v) is date for v in values):
                raise ValueError
            return set(values)

        away = {username(p): dates(ds) for p, ds in raw.get("away", {}).items()}
        if len(away) != len(raw.get("away", {})) or set(away) - set(pool) or type(raw["start"]) is not date:
            raise ValueError
        zone = raw["timezone"]
        if not isinstance(zone, str):
            raise ValueError
        if zone != "UTC":
            ZoneInfo(zone)
        return Roster(project, pool, raw["start"], zone, frozenset(dates(raw.get("holidays", []))), away)
    except ZoneInfoNotFoundError:
        raise WatchError("Unknown timezone. Check your IANA name or install timezone data. UTC is built in.") from None
    except (KeyError, AttributeError, ValueError, TypeError):
        raise WatchError("Invalid pilot.toml. Check the project number, unique pool, dates and keys.") from None


def write_private(path: Path, text: str) -> None:
    with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=path.parent, delete=False) as f:
        tmp = Path(f.name)
        try:
            f.write(text)
            f.flush()
            os.fsync(f.fileno())
            f.close()
            tmp.replace(path)
        finally:
            tmp.unlink(missing_ok=True)


def report(data: Snapshot, heading: str, now: datetime, history: dict[str, list[int]]) -> str:
    def names(group: tuple[str, ...]) -> str:
        return " · ".join("@" + escape(name) for name in group) or "None"

    rows = []
    for row in sorted(data.rows, key=lambda x: (bool(x.actual), x.matches, -x.iid)):
        status = ("Short staffed" if len(row.suggested) < 2 else "No reviewers" if not row.actual else
                  "Same pair" if row.matches else "Different")
        rows.append(f'<tr><th>!{row.iid}</th><td>{names(row.actual)}</td><td>{names(row.suggested)}</td>'
                    f'<td class="{"ok" if row.matches else "review"}">{status}</td></tr>')
    trend = "".join(f'<tr><th>{day}</th>{"".join(f"<td>{value}</td>" for value in counts)}</tr>'
                    for day, counts in sorted(history.items(), reverse=True))
    day = data.day
    return f"""<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>MergeDuty · Review coverage</title>
<style>
*{{box-sizing:border-box}} body{{margin:0 auto;padding:clamp(16px,4vw,48px);max-width:1100px;
font:15px/1.5 system-ui,sans-serif;background:#f6f8fc;color:#122746}}
header{{display:flex;flex-wrap:wrap;justify-content:space-between;gap:8px;color:#425675}}
h1{{font:600 clamp(28px,4vw,40px) Georgia,serif;margin:26px 0 8px}}h2{{margin:28px 0 10px;font-size:19px}}
p{{color:#41526a;max-width:78ch}}section{{overflow:auto;background:white;border:1px solid #d5deeb;border-radius:10px}}
table{{border-collapse:collapse;width:100%;text-align:left;font-variant-numeric:tabular-nums}}
th,td{{padding:12px;border-bottom:1px solid #e8eef5;overflow-wrap:anywhere;min-width:88px}}
thead{{background:#ebf1fa;font-size:14px}}.review{{color:#905200}}.ok{{color:#146748}}
</style><header><b>MergeDuty · {escape(heading)}</b>
<span>Read only · {now.isoformat(timespec="seconds")}</span></header>
<h1>Review coverage</h1>
<strong>{len(data.rows)} ready · {data.unassigned} without reviewers
 · {data.drafts} {"draft" if data.drafts == 1 else "drafts"} excluded</strong>
<p>Duty on {day.date} · {escape(day.master or "Unfilled")} on duty · {escape(day.secondary or "Unfilled")} backup</p>
<p>The comparison treats each ready request as a new arrival on this duty day. Existing reviews, handovers,
working hours and overflow can explain differences. GitLab reviewers are compared as an unordered set.</p>
<section tabindex="0" aria-label="Reviewers"><table><thead><tr><th>MR</th><th>GitLab</th><th>Suggested pair</th>
<th>Coverage</th></tr></thead>
<tbody>{"".join(rows) or '<tr><td colspan="4">No ready requests</td></tr>'}</tbody></table></section>
<h2>Latest observation per day</h2><section tabindex="0" aria-label="Daily totals"><table><thead><tr>
<th>Day</th><th>Ready</th><th>No reviewers</th><th>Same pair</th><th>Short staffed</th><th>Drafts</th></tr></thead>
<tbody>{trend}</tbody></table></section><p>Each row counts open requests at the time of the check.
An MR may appear on several days. No assignments or messages were sent.</p></html>"""


def run_once(roster: Roster, reader: Reader, folder: Path, now: datetime) -> None:
    now = now.astimezone(UTC if roster.timezone == "UTC" else ZoneInfo(roster.timezone))
    compare(roster, now.date(), [])  # Validate the local rotation before contacting GitLab.
    log = folder / "history.json"
    try:
        history = json.loads(log.read_text(encoding="utf-8")) if log.exists() else {}
        if not isinstance(history, dict) or not all(
            date.fromisoformat(k).isoformat() == k and isinstance(vals, list) and len(vals) == 5
            and all(type(n) is int and n >= 0 for n in vals) for k, vals in history.items()
        ):
            raise ValueError
    except (ValueError, TypeError):
        raise WatchError("Invalid history.json. Restore the last good copy or move it aside.") from None
    data = compare(roster, now.date(), reader.opened())
    history[now.date().isoformat()] = [len(data.rows), data.unassigned, sum(r.matches for r in data.rows),
                                       sum(len(r.suggested) < 2 for r in data.rows), data.drafts]
    heading = "Synthetic rehearsal" if isinstance(reader, FakeReader) else f"GitLab · Project {roster.project}"
    html = report(data, heading, now, history)
    folder.mkdir(mode=0o700, parents=True, exist_ok=True)
    write_private(log, json.dumps(history, indent=2))
    write_private(folder / "report.html", html)


def pilot(home: Path, live: bool) -> None:
    now = datetime.now(UTC)
    if live:
        roster = read_config(home / "pilot.toml")
        folder = home / f"project-{roster.project}"
        if not sys.stdin.isatty():
            raise WatchError("Use an interactive terminal for the hidden token prompt.")
        print(f"Read open MRs from gitlab.com project {roster.project}. Press Ctrl+C to cancel.")
        with warnings.catch_warnings():
            warnings.simplefilter("error", getpass.GetPassWarning)
            try:
                token = getpass.getpass("GitLab read_api token (hidden, never saved): ")
            except (getpass.GetPassWarning, EOFError):
                raise WatchError("Hidden input unavailable. Use an interactive terminal.") from None
        run_once(roster, GitLabReader(roster.project, token), folder, now)
    else:
        folder = home / "rehearsal"
        roster = Roster(42, ("ada", "bo", "cy"), now.date(), "UTC", frozenset(), {})
        run_once(roster, FakeReader(), folder, now)
    print(f"Open {folder / 'report.html'}")
