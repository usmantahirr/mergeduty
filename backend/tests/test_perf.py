"""Performance budgets on three years of generated history (audit 7 Dec, "Staying fast after months of use"):
Today and MR detail under 300 ms, Insights under 800 ms, measured warm (the server keeps per-MR facts cached)."""

import copy
import time
from dataclasses import replace
from datetime import datetime, timedelta
from typing import Any

import pytest

from mergeduty.config import settings
from mergeduty.services import views
from mergeduty.services.facts import Ctx
from mergeduty.services.sample import Sample, load_sample
from mergeduty.services.seed import seed

COPIES = 22  # 22 x 12 weeks ~ 5 years of slots; at ~18 MRs a week this is ~5,300 MRs, above 3 years at spike rate


def _shift(raw: dict[str, Any], weeks: int, iid: int) -> dict[str, Any]:
    d = copy.deepcopy(raw)
    delta = timedelta(weeks=weeks)

    def sh(s: str) -> str:
        return (datetime.fromisoformat(s) - delta).isoformat()

    d["iid"] = iid
    d["created_at"], d["ready_at"] = sh(d["created_at"]), sh(d["ready_at"])
    for a in d.get("assignments", []):
        a["at"] = sh(a["at"])
    for e in d.get("events", []):
        e["at"] = sh(e["at"])
    if d.get("decision"):
        for k in ("at", "final_at"):
            if d["decision"].get(k):
                d["decision"][k] = sh(d["decision"][k])
    return d


def big_sample() -> Sample:
    s = load_sample(str(settings.sample_dir))
    history = [m for m in s.merge_requests if m["state"] == "merged"]
    mrs = list(s.merge_requests)
    plans, notes = dict(s.plans), dict(s.review_bot_notes)
    iid = 10_000
    for k in range(1, COPIES + 1):
        for m in history:
            iid += 1
            new = _shift(m, 12 * k, iid)
            mrs.append(new)
            plans[f"{m['repo']}!{iid}"] = s.plans[f"{m['repo']}!{m['iid']}"]
            notes[f"{m['repo']}!{iid}"] = s.review_bot_notes[f"{m['repo']}!{m['iid']}"]
    return replace(s, merge_requests=mrs, plans=plans, review_bot_notes=notes)


@pytest.fixture(scope="module")
def ctx() -> Ctx:
    sample = big_sample()
    state = seed(sample)
    c = Ctx(state, sample, {})
    assert len(state.mrs) > 5000
    return c


def timed(fn) -> float:  # noqa: ANN001
    fn()  # warm: per-MR facts are cached by the running server
    t = time.perf_counter()
    fn()
    return (time.perf_counter() - t) * 1000


def fresh(ctx: Ctx) -> Ctx:
    """A new request context sharing the server's facts cache."""
    return Ctx(ctx.s, ctx.sample, ctx._facts)  # noqa: SLF001


def test_today_under_300ms(ctx: Ctx) -> None:
    ms = timed(lambda: (views.today_view(fresh(ctx), "dee"), views.queue_view(fresh(ctx))))
    assert ms < 300, f"Today took {ms:.0f} ms"


def test_mr_detail_under_300ms(ctx: Ctx) -> None:
    mr = ctx.s.mrs["messaging-919"]
    ms = timed(lambda: views.mr_detail(fresh(ctx), mr, "dee"))
    assert ms < 300, f"MR detail took {ms:.0f} ms"


def test_insights_under_800ms(ctx: Ctx) -> None:
    ms = timed(lambda: views.insights_view(fresh(ctx), "12w", "all", "working", True))
    assert ms < 800, f"Insights took {ms:.0f} ms"
