"""Read-only sample data from sample-data/out (the demo's GitLab, Jira, calendar and plan artifacts)."""

from __future__ import annotations

import json
from dataclasses import dataclass
from datetime import date, datetime
from functools import lru_cache
from pathlib import Path
from typing import Any


@dataclass(frozen=True)
class Sample:
    dir: Path
    meta: dict[str, Any]
    people: list[dict[str, Any]]
    rotation: dict[str, Any]
    day_plans: list[dict[str, Any]]
    repos: list[dict[str, Any]]
    holidays: dict[date, str]
    out_of_office: list[dict[str, Any]]
    tickets: dict[str, dict[str, Any]]
    merge_requests: list[dict[str, Any]]
    inject_scenarios: list[dict[str, Any]]
    plans: dict[str, Any]
    review_bot_notes: dict[str, list[dict[str, Any]]]
    codeowners: dict[str, str]
    bots: dict[str, Any]  # out/bots.json: repo modes, watching repos and MRs, per-MR bot data (EXISTING-BOTS)

    @property
    def demo_now(self) -> datetime:
        return datetime.fromisoformat(self.meta["demo_now"])

    @property
    def launch(self) -> date:
        return date.fromisoformat(self.meta["launch"])

    @property
    def history_start(self) -> date:
        return date.fromisoformat(self.meta["history_start"])


def _read(d: Path, name: str) -> Any:
    return json.loads((d / name).read_text())


@lru_cache(maxsize=4)
def load_sample(directory: str) -> Sample:
    d = Path(directory)
    bots = _read(d, "bots.json") if (d / "bots.json").exists() else {"modes": {}, "repos": [], "merge_requests": [],
                                                                     "signals": {}}
    codeowners = {p.name.split(".")[0]: p.read_text() for p in sorted((d / "codeowners").glob("*.CODEOWNERS"))}
    return Sample(
        dir=d,
        meta=_read(d, "meta.json"),
        people=_read(d, "people.json"),
        rotation=_read(d, "rotation.json"),
        day_plans=_read(d, "day_plans.json"),
        repos=_read(d, "repos.json"),
        holidays={date.fromisoformat(h["date"]): h["name"] for h in _read(d, "holidays.json")},
        out_of_office=_read(d, "out_of_office.json"),
        tickets={t["key"]: t for t in [*_read(d, "tickets.json"), *bots.get("tickets", [])]},
        merge_requests=_read(d, "merge_requests.json"),
        inject_scenarios=_read(d, "inject_scenarios.json"),
        plans=_read(d, "plans.json"),
        review_bot_notes={**_read(d, "review_bot_notes.json"), **bots.get("review_bot_notes", {})},
        codeowners=codeowners,
        bots=bots,
    )


def mr_key(repo: str, iid: int) -> str:
    """Sample files key MRs as 'repo!iid'; URLs and the API use 'repo-iid'."""
    return f"{repo}!{iid}"


def mr_id(repo: str, iid: int) -> str:
    return f"{repo}-{iid}"
