"""All MRs (/mrs, queue round 8 Dec): builds the table rows from state; filtering, sorting and paging are decided
in domain/mr_table.py. Saved views are stored per person; CSV exports are written to the audit log."""

from __future__ import annotations

import csv
import io
from datetime import date

from .. import schemas as S
from ..domain import mr_table as T
from ..domain import queue
from . import views
from .facts import Ctx
from .ops import ref

PER_PAGE = (25, 50, 100)
CSV_COLUMNS = ("ref", "title", "repo", "author", "team", "reviewers", "envs", "size", "cm", "effort", "approvals",
               "opened", "waited_hours", "state", "outcome", "flags", "ready_at")


def rows(ctx: Ctx, labels: dict[str, str] | None = None) -> list[T.Row]:
    """One row per MR. Flags are the queue's; a closed MR keeps its flags except the wait, which only means something
    while it is open. `labels` collects each flag's label for the filter menu."""
    out = []
    for m in ctx.s.mrs.values():
        qi = views.queue_item(ctx, m)
        if labels is not None:
            labels.update({x.kind: x.label for x in qi.flags})
            labels["missing"] = "Missing information"  # the filter is per kind; the field names vary per MR
        f = ctx.facts(m)
        fr = ctx.first_review(m)
        out.append(T.Row(
            id=m.id, ref=ref(m), iid=m.iid, title=m.title, repo=m.repo, author=ctx.s.name(m.author),
            team=qi.author_team, reviewers=tuple(p.name for p in qi.reviewers) or ((qi.assignee.name,) if qi.assignee
                                                                                    else ()),
            envs=tuple(qi.envs), size=qi.size, cm=qi.cm_score, effort=qi.effort,
            approvals_given=qi.approvals_given, approvals_required=qi.approvals_required,
            opened_at=m.created_at.astimezone(ctx.tz), ready_at=m.ready_at.astimezone(ctx.tz),
            waited_minutes=ctx.bm(m.ready_at, fr.at) if fr else None, state=m.state,
            outcome=views.outcome(ctx, m), flags=tuple(dict.fromkeys(
                x.kind for x in qi.flags if x.kind != "ready" and (m.state == "opened" or x.kind not in queue.LONG))),
            group=qi.group if m.state == "opened" else None, age_minutes=qi.age_minutes,
            destroys=sum(1 for c in f.plan.changes if c.action in ("delete", "replace")), plan=qi.plan_label))
    return out


def filters(q: str, repo: list[str], team: list[str], env: list[str], flag: list[str], state: list[str],
            reviewer: list[str], group: list[str], destroys: bool, opened_from: date | None, opened_to: date | None,
            waited_min: float | None, waited_max: float | None,
            ready_from: date | None = None, ready_to: date | None = None) -> T.Filters:
    """Query parameters to filters; waited bounds come in hours."""
    return T.Filters(q=q, repos=frozenset(repo), teams=frozenset(team), envs=frozenset(env), flags=frozenset(flag),
                     states=frozenset(state), reviewers=frozenset(reviewer), groups=frozenset(group),
                     destroys=destroys, opened_from=opened_from, opened_to=opened_to,
                     ready_from=ready_from, ready_to=ready_to,
                     waited_min=int(waited_min * 60) if waited_min is not None else None,
                     waited_max=int(waited_max * 60) if waited_max is not None else None)


def _row(r: T.Row) -> S.MRTableRow:
    return S.MRTableRow(id=r.id, ref=r.ref, title=r.title, repo=r.repo, author=r.author, team=r.team,
                        reviewers=list(r.reviewers), envs=list(r.envs), size=r.size, cm=r.cm, effort=r.effort,
                        approvals_given=r.approvals_given, approvals_required=r.approvals_required,
                        opened_at=r.opened_at, ready_at=r.ready_at,
                        waited_minutes=r.waited_minutes, state=r.state, outcome=r.outcome,
                        flags=list(r.flags), group=r.group, destroys=r.destroys, plan_label=r.plan)


def table(ctx: Ctx, f: T.Filters, sort: str, number: int, per: int, viewer: str | None) -> S.MRTable:
    flag_labels: dict[str, str] = {}
    allrows = rows(ctx, flag_labels)
    keys = T.parse_sort(sort)
    shown = T.sort_rows([r for r in allrows if T.matches(r, f)], keys)
    page_rows, total, number = T.page(shown, number, per)
    facet = lambda values: sorted({v for v in values if v})  # noqa: E731
    return S.MRTable(
        items=[_row(r) for r in page_rows], total=total, page=number, per_page=per if per in PER_PAGE else 50,
        sort=",".join(("-" if d else "") + n for n, d in keys), all_count=len(allrows),
        facets=S.MRFacets(repos=facet(r.repo for r in allrows), teams=facet(r.team for r in allrows),
                          envs=facet(e for r in allrows for e in r.envs),
                          flags=[S.FacetOption(value=k, label=flag_labels.get(k) or k)
                                 for k in facet(k for r in allrows for k in r.flags)],
                          states=facet(r.state for r in allrows),
                          reviewers=facet(n for r in allrows for n in r.reviewers)),
        views=[S.SavedView(name=v["name"], query=v["query"]) for v in ctx.s.saved_views.get(viewer or "", [])])


def export_csv(ctx: Ctx, f: T.Filters, sort: str) -> tuple[str, int]:
    """Every row of the current filter (all pages). Returns (csv text, row count)."""
    shown = T.sort_rows([r for r in rows(ctx) if T.matches(r, f)], T.parse_sort(sort))
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(CSV_COLUMNS)
    for r in shown:
        w.writerow([r.ref, r.title, r.repo, r.author, r.team, " ".join(r.reviewers), " ".join(r.envs), r.size or "",
                    r.cm if r.cm is not None else "", r.effort or "", f"{r.approvals_given}/{r.approvals_required}",
                    r.opened_at.isoformat(), round(r.waited_minutes / 60, 1) if r.waited_minutes is not None else "",
                    r.state, r.outcome, " ".join(r.flags), r.ready_at.isoformat()])
    return buf.getvalue(), len(shown)


def save_view(ctx: Ctx, person: str, name: str, query: str) -> str:
    name = name.strip()[:60] or "Untitled view"
    views_ = [v for v in ctx.s.saved_views.get(person, []) if v["name"] != name]
    views_.append({"name": name, "query": query.lstrip("?")})
    ctx.s.saved_views[person] = views_
    return f"Saved the view “{name}”."


def delete_view(ctx: Ctx, person: str, name: str) -> str:
    ctx.s.saved_views[person] = [v for v in ctx.s.saved_views.get(person, []) if v["name"] != name]
    return f"Removed the view “{name}”."
