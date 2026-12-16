"""JSON API for the dashboard. Every route checks the caller's role server-side (AC-4).
Routers hold no business logic: they check access, call a service and return its shape."""

from __future__ import annotations

from collections.abc import Callable
from datetime import date, timedelta

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import PlainTextResponse

from .. import schemas as S
from ..auth import Caller, caller, require
from ..domain.roles import Role, permissions_for
from ..services import connections as conn
from ..services import mr_table, notify, ops, planning, views
from ..services import templates as tpl
from ..services.facts import Ctx
from ..services.runtime import Runtime
from ..services.state import AreaRuleModel, EnvRuleModel, RepoSettings

router = APIRouter(prefix="/api")
_rt: Runtime | None = None


def set_runtime(rt: Runtime) -> None:
    global _rt
    _rt = rt


def rt() -> Runtime:
    assert _rt is not None, "runtime not started"
    return _rt


def run(fn: Callable[[Ctx], str], preview: bool = False, undoable: bool = False,
        clears_facts: bool = False, version: int | None = None,
        plan_dates: set[date] | None = None, absence: tuple[date, date] | None = None) -> S.ActionResult:
    impact = None
    revision = None

    def checked(ctx: Ctx) -> str:
        nonlocal revision, impact
        revision = ctx.s.version
        if not preview and version is not None and revision != version:
            raise ops.ActionError(409, "Data changed since this preview. Refresh the preview and check the changes.")
        snapshot = planning.Snapshot(ctx) if plan_dates is not None else None
        message = fn(ctx)
        if snapshot is not None:
            selected = plan_dates or {ctx.today}
            if absence:
                selected = {d for d in snapshot.days if absence[0] <= d <= absence[1]}
            impact = snapshot.impact(ctx, selected)
        return message

    try:
        msg, notify, token, details = rt().act(checked, preview=preview, undoable=undoable, clears_facts=clears_facts)
    except ops.ActionError as e:
        raise HTTPException(e.status, e.message) from e
    return S.ActionResult(message=msg, notify=notify, undo_token=token, preview=preview, details=details,
                          version=revision, plan=impact)


# ------------------------------------------------------------------ session

@router.get("/me", response_model=S.Me, tags=["session"])
def me(c: Caller = Depends(caller)) -> S.Me:
    return rt().read(lambda ctx: S.Me(
        rotation_name=ctx.s.rotation.name, role=c.role.value, person=views.pref(ctx, c.person),
        permissions=sorted(set(permissions_for(c.role)) | ({"managers.edit"} if _is_admin(c.person) else set())),
        demo_mode=rt().settings.demo_mode, now=ctx.now, roles=[r.value for r in Role],
        personas=views.personas(ctx)))


def _is_admin(person: str | None) -> bool:
    p = rt().store.state.person(person) if person else None
    return bool(p and p.admin)


@router.get("/version", response_model=S.VersionView, tags=["session"])
def version() -> S.VersionView:
    """Cheap poll for live updates: the state version changes on every write."""
    s = rt().store.state
    last = max((a.at for a in s.activity), default=s.now)
    return S.VersionView(version=s.version, now=s.now, last_change=last)


# ------------------------------------------------------------------ today, queue, MRs

@router.get("/today", response_model=S.TodayView, tags=["today"])
def today(c: Caller = Depends(require("read.today"))) -> S.TodayView:
    viewer = c.person if c.can("mr.decide") else None
    return rt().read(lambda ctx: views.today_view(ctx, viewer, c.can("read.team_overview")))


@router.post("/today/confirm", response_model=S.ActionResult, tags=["today"])
def confirm_issue(body: S.ConfirmIssue, c: Caller = Depends(require("rotation.reassign"))) -> S.ActionResult:
    from ..services.workday import confirm
    return run(lambda ctx: confirm(ctx, body, c.actor, c.role.value), body.preview, version=body.version, undoable=True)


@router.get("/queue", response_model=S.QueueView, tags=["today"])
def queue_(_: Caller = Depends(require("read.queue"))) -> S.QueueView:
    return rt().read(views.queue_view)


@router.get("/mrs/search", response_model=list[S.MRSearchItem], tags=["mrs"])
def search_mrs(q: str = "", _: Caller = Depends(require("read.queue"))) -> list[S.MRSearchItem]:
    """⌘K: the 20 best matches by number or title."""
    return rt().read(lambda ctx: views.search(ctx, q))


def _table_filters(q: str = "", repo: list[str] = Query([]), team: list[str] = Query([]),  # noqa: B008
                   env: list[str] = Query([]), flag: list[str] = Query([]), state: list[str] = Query([]),  # noqa: B008
                   reviewer: list[str] = Query([]), group: list[str] = Query([]),  # noqa: B008
                   destroys: bool = False, opened_from: date | None = None, opened_to: date | None = None,
                   ready_from: date | None = None, ready_to: date | None = None,
                   waited_min: float | None = None, waited_max: float | None = None):  # noqa: ANN202
    # "open" in links from Today means the API's "opened".
    state = ["opened" if s == "open" else s for s in state]
    return mr_table.filters(q, repo, team, env, flag, state, reviewer, group, destroys, opened_from, opened_to,
                            waited_min, waited_max, ready_from, ready_to)


@router.get("/mrs", response_model=S.MRTable, tags=["mrs"])
def mrs_table(f=Depends(_table_filters), sort: str = "priority", page: int = 1,  # noqa: ANN001, B008
              per_page: int = 50, c: Caller = Depends(require("read.queue"))) -> S.MRTable:
    """All MRs (/mrs): server-side filters, sort (priority = the queue's order) and pages."""
    return rt().read(lambda ctx: mr_table.table(ctx, f, sort, page, per_page, c.person))


@router.get("/mrs/export.csv", tags=["mrs"], response_class=PlainTextResponse)
def mrs_export(f=Depends(_table_filters), sort: str = "priority",  # noqa: ANN001, B008
               c: Caller = Depends(require("read.queue"))) -> PlainTextResponse:
    """CSV of the current filter, every page. Each download is written to the audit log."""
    out: dict[str, str] = {}

    def fn(ctx: Ctx) -> str:
        text, n = mr_table.export_csv(ctx, f, sort)
        out["csv"] = text
        ops.audit(ctx, c.actor, c.role.value, "mrs.export", "mrs", "all", f"Exported {n} MRs as CSV")
        return f"Exported {n} MRs."
    rt().act(fn)
    return PlainTextResponse(out["csv"], media_type="text/csv",
                             headers={"Content-Disposition": 'attachment; filename="mergeduty-mrs.csv"'})


@router.post("/mrs/views", response_model=S.ActionResult, tags=["mrs"])
def save_mr_view(body: S.SaveViewBody, c: Caller = Depends(require("read.queue"))) -> S.ActionResult:
    if not c.person:
        raise HTTPException(400, "Sign in as a person to save views.")
    return run(lambda ctx: mr_table.save_view(ctx, c.person or "", body.name, body.query))


@router.delete("/mrs/views/{name}", response_model=S.ActionResult, tags=["mrs"])
def delete_mr_view(name: str, c: Caller = Depends(require("read.queue"))) -> S.ActionResult:
    return run(lambda ctx: mr_table.delete_view(ctx, c.person or "", name))


@router.get("/mrs/{mr_id}", response_model=S.MRDetail, tags=["mrs"])
def mr_detail(mr_id: str, c: Caller = Depends(require("read.mr"))) -> S.MRDetail:
    def fn(ctx: Ctx) -> S.MRDetail:
        mr = ctx.s.mrs.get(mr_id)
        if mr is None:
            raise HTTPException(404, f"MR {mr_id} not found.")
        return views.mr_detail(ctx, mr, c.person if c.can("mr.decide") else None, c.can("read.team_overview"))
    return rt().read(fn)


@router.post("/mrs/{mr_id}/take", response_model=S.ActionResult, tags=["mrs"])
def take(mr_id: str, body: S.PreviewBody, c: Caller = Depends(require("mr.take"))) -> S.ActionResult:
    return run(lambda ctx: ops.take(ctx, mr_id, c.actor), body.preview, version=body.version, undoable=True)


@router.post("/mrs/{mr_id}/pass", response_model=S.ActionResult, tags=["mrs"])
def pass_on(mr_id: str, body: S.PassBody, c: Caller = Depends(require("mr.reassign"))) -> S.ActionResult:
    return run(lambda ctx: ops.pass_mr(ctx, mr_id, body.to, c.actor, c.role.value),
               body.preview, version=body.version, undoable=True)


@router.post("/mrs/{mr_id}/request-info", response_model=S.ActionResult, tags=["mrs"])
def request_info(mr_id: str, body: S.NoteBody, c: Caller = Depends(require("mr.decide"))) -> S.ActionResult:
    return run(lambda ctx: ops.request_info(ctx, mr_id, c.actor, c.role.value, body.note),
               body.preview, version=body.version,
               undoable=True)


@router.post("/mrs/{mr_id}/escalate", response_model=S.ActionResult, tags=["mrs"])
def escalate(mr_id: str, body: S.NoteBody, c: Caller = Depends(require("mr.decide"))) -> S.ActionResult:
    return run(lambda ctx: ops.escalate(ctx, mr_id, c.actor, c.role.value, body.note),
               body.preview, version=body.version, undoable=True)


@router.post("/mrs/{mr_id}/record-approval", response_model=S.ActionResult, tags=["mrs"])
def approve(mr_id: str, body: S.ApproveBody, c: Caller = Depends(require("mr.decide"))) -> S.ActionResult:
    return run(lambda ctx: ops.approve(ctx, mr_id, c.actor, c.role.value, body.note, body.checked_dependents),
               body.preview, version=body.version, undoable=True)


@router.post("/mrs/{mr_id}/resolve-escalation", response_model=S.ActionResult, tags=["mrs"])
def resolve_escalation(mr_id: str, body: S.NoteBody, c: Caller = Depends(require("mr.decide"))) -> S.ActionResult:
    return run(lambda ctx: ops.resolve_escalation(ctx, mr_id, c.actor, c.role.value, body.note),
               body.preview, version=body.version, undoable=True)


@router.post("/mrs/{mr_id}/hint-feedback", response_model=S.ActionResult, tags=["mrs"])
def hint_feedback(mr_id: str, body: S.HintVote, c: Caller = Depends(require("mr.hint_feedback"))) -> S.ActionResult:
    return run(lambda ctx: ops.hint_feedback(ctx, mr_id, c.actor, body.useful))


# ------------------------------------------------------------------ rotation

@router.get("/rotation/days", response_model=S.RotationView, tags=["rotation"])
def rotation_days(start: date | None = None, end: date | None = None,
                  _: Caller = Depends(require("read.rotation"))) -> S.RotationView:
    return rt().read(lambda ctx: views.rotation_view(ctx, start, end))


@router.post("/rotation/plan", response_model=S.ActionResult, tags=["rotation"])
def publish_plan(body: S.PlanBody, c: Caller = Depends(require("rotation.reassign"))) -> S.ActionResult:
    if not body.preview and body.version is None:
        raise HTTPException(409, "Review the schedule before publishing.")
    selected = {d for edit in body.edits for d in (edit.day, edit.other) if d}
    return run(lambda ctx: planning.publish(ctx, body, c.actor, c.role.value), body.preview,
               version=body.version, undoable=True, plan_dates=selected)


@router.post("/rotation/availability", response_model=S.ActionResult, tags=["rotation"])
def availability(body: S.AvailabilityBody, c: Caller = Depends(require("read.my_duty"))) -> S.ActionResult:
    if not body.preview and body.version is None:
        raise HTTPException(409, "Refresh availability before confirming.")
    return run(lambda ctx: planning.availability(ctx, body, c.actor, c.role.value, c.can("rotation.reassign")),
               body.preview, version=body.version, undoable=True)


@router.post("/rotation/handover", response_model=S.ActionResult, tags=["rotation"])
def handover(body: S.PreviewBody, c: Caller = Depends(require("rotation.handover"))) -> S.ActionResult:
    return run(lambda ctx: ops.handover(ctx, c.actor, c.role.value), body.preview, version=body.version,
               undoable=True, plan_dates=set())


@router.post("/rotation/reassign", response_model=S.ActionResult, tags=["rotation"])
def reassign(body: S.ReassignBody, c: Caller = Depends(require("rotation.reassign"))) -> S.ActionResult:
    return run(lambda ctx: ops.reassign_day(ctx, body.date, body.master, body.secondary, c.actor, c.role.value),
               body.preview, version=body.version, undoable=True)


@router.post("/rotation/move", response_model=S.ActionResult, tags=["rotation"])
def move_duty(body: S.MoveDutyBody, c: Caller = Depends(require("rotation.reassign"))) -> S.ActionResult:
    return run(lambda ctx: ops.move_duty(ctx, body.from_date, body.to_date, body.role, c.actor, c.role.value),
               body.preview, version=body.version, undoable=True)


@router.post("/rotation/swap", response_model=S.ActionResult, tags=["rotation"])
def swap(body: S.SwapBody, c: Caller = Depends(require("rotation.reassign"))) -> S.ActionResult:
    return run(lambda ctx: ops.swap_days(ctx, body.a, body.b, c.actor, c.role.value),
               body.preview, version=body.version, undoable=True)


@router.post("/rotation/mark-out", response_model=S.ActionResult, tags=["rotation"])
def mark_out(body: S.MarkOutBody, c: Caller = Depends(caller)) -> S.ActionResult:
    self_only = body.person == c.person and c.can("rotation.mark_out_self")
    if not (c.can("rotation.mark_out") or self_only):
        raise HTTPException(403, "You can mark only yourself out.")
    role = c.role.value if c.can("rotation.mark_out") else "engineer"
    return run(lambda ctx: ops.mark_out(ctx, body.person, body.start, body.end, c.actor, role, body.title),
               body.preview, version=body.version, undoable=True, plan_dates=set(),
               absence=(body.start, body.end))


@router.post("/rotation/swap-requests", response_model=S.ActionResult, tags=["rotation"])
def swap_request(body: S.SwapRequestBody, c: Caller = Depends(require("rotation.swap_request"))) -> S.ActionResult:
    return run(lambda ctx: ops.request_swap(ctx, c.actor, body.my_date, body.other, body.other_date),
               body.preview, version=body.version)


@router.post("/rotation/swap-requests/{swap_id}/{answer}", response_model=S.ActionResult, tags=["rotation"])
def swap_answer(swap_id: str, answer: str, body: S.PreviewBody | None = None,
                c: Caller = Depends(require("rotation.swap_request"))) -> S.ActionResult:
    body = body or S.PreviewBody()
    if answer not in ("accept", "decline"):
        raise HTTPException(400, "Choose accept or decline.")
    if answer == "accept" and not body.preview and body.version is None:
        raise HTTPException(409, "Preview the current schedule before accepting.")
    return run(lambda ctx: ops.answer_swap(ctx, swap_id, c.actor, answer == "accept"),
               body.preview, version=body.version)


@router.post("/undo/{token}", response_model=S.ActionResult, tags=["session"])
def undo(token: str, _: Caller = Depends(caller)) -> S.ActionResult:
    if not rt().undo(token):
        raise HTTPException(410, "Too late to undo: changes can be undone for 30 seconds.")
    return S.ActionResult(message="Undone.")


# ------------------------------------------------------------------ insights and team overview

def _check_reporting_repo(repo: str) -> None:
    if repo != "all" and not rt().read(lambda ctx: any(r.id == repo for r in ctx.s.repos)):
        raise HTTPException(404, "Repository unavailable. Choose another repository.")


@router.get("/insights", response_model=S.InsightsView, tags=["insights"])
def insights(period: str = Query("12w", pattern="^(12w|4w|1w)$"), repo: str = "all",
             clock: str = Query("working", pattern="^(wall|working)$"),
             c: Caller = Depends(require("read.insights"))) -> S.InsightsView:
    _check_reporting_repo(repo)
    return rt().read(lambda ctx: views.insights_view(ctx, period, repo, clock, c.can("read.insights.people"), c.actor))


@router.get("/team-overview", response_model=S.TeamOverview, tags=["insights"])
def team_overview(period: str = Query("launch", pattern="^(launch|week|month|1w|4w|12w)$"),
                  repo: str = "all", clock: str = Query("working", pattern="^(wall|working)$"),
                  _: Caller = Depends(require("read.team_overview"))) -> S.TeamOverview:
    _check_reporting_repo(repo)
    return rt().read(lambda ctx: views.team_overview(ctx, period, repo, clock))


# ------------------------------------------------------------------ my duty, people, repos

@router.get("/profile", response_model=S.ProfileView, tags=["people"])
def profile(c: Caller = Depends(require("read.today"))) -> S.ProfileView:
    """Your own profile (design round 8 Dec). Always the signed-in person; nobody reads someone else's."""
    if not c.person:
        raise HTTPException(404, "No person for this session.")
    return rt().read(lambda ctx: views.profile_view(ctx, c.person))  # type: ignore[arg-type]


@router.put("/profile/notifications", response_model=S.ActionResult, tags=["people"])
def profile_pref(body: S.PrefBody, c: Caller = Depends(require("read.today"))) -> S.ActionResult:
    if not c.person:
        raise HTTPException(404, "No person for this session.")
    return run(lambda ctx: ops.set_pref(ctx, c.person, body.kind, body.channel, body.on))  # type: ignore[arg-type]


@router.post("/profile/test-dm", response_model=S.ActionResult, tags=["people"])
def profile_test_dm(c: Caller = Depends(require("read.today"))) -> S.ActionResult:
    if not c.person:
        raise HTTPException(404, "No person for this session.")

    def fn(ctx: Ctx) -> str:
        ops.send(ctx, c.person, "connection_test", ["Test from your profile: MergeDuty can reach you."])  # type: ignore[arg-type]
        return "Test DM sent. See Chat (demo)."
    return run(fn)


@router.get("/my-duty", response_model=S.MyDuty, tags=["people"])
def my_duty(c: Caller = Depends(require("read.my_duty"))) -> S.MyDuty:
    return rt().read(lambda ctx: views.my_duty(ctx, c.person))


@router.get("/people", response_model=S.PeopleView, tags=["people"])
def people(_: Caller = Depends(require("read.people"))) -> S.PeopleView:
    return rt().read(views.people_view)


@router.post("/people", response_model=S.ActionResult, tags=["people"])
def add_person(body: S.AddPersonBody, c: Caller = Depends(require("people.edit"))) -> S.ActionResult:
    return run(lambda ctx: ops.add_person(ctx, body.email, body.display_name, body.role, body.position, c.actor,
                                          c.role.value), body.preview, version=body.version, undoable=True)


@router.patch("/people/{pid}", response_model=S.ActionResult, tags=["people"])
def edit_person(pid: str, body: S.EditPersonBody, c: Caller = Depends(caller)) -> S.ActionResult:
    """Managers edit anyone; engineers edit their own profile."""
    if not (c.can("people.edit") or (c.can("people.edit_self") and pid == c.person)):
        raise HTTPException(403, "You can edit only your own profile.")
    changes = body.model_dump(exclude_none=True)
    return run(lambda ctx: ops.edit_person(ctx, pid, changes, c.actor, c.role.value), undoable=True)


@router.get("/managers", response_model=S.ManagersView, tags=["people"])
def managers(_: Caller = Depends(require("read.managers"))) -> S.ManagersView:
    return rt().read(views.managers_view)


@router.put("/managers/{pid}", response_model=S.ActionResult, tags=["people"])
def set_manager(pid: str, body: S.ActiveBody, c: Caller = Depends(caller)) -> S.ActionResult:
    """Admins add and remove managers (decided 8 Dec). Nothing else is an admin's. A person who is admin and
    manager can do it from either role."""
    if not (c.can("managers.edit") or _is_admin(c.person)):
        raise HTTPException(403, "Only an admin adds or removes managers.")
    return run(lambda ctx: ops.set_manager(ctx, pid, body.active, c.actor, c.role.value), undoable=True)


@router.post("/people/{pid}/active", response_model=S.ActionResult, tags=["people"])
def set_active(pid: str, body: S.ActiveBody, c: Caller = Depends(require("pool.edit"))) -> S.ActionResult:
    return run(lambda ctx: ops.set_active(ctx, pid, body.active, c.actor, c.role.value),
               body.preview, version=body.version, undoable=True)


@router.post("/people/{pid}/remove-from-pool", response_model=S.ActionResult, tags=["people"])
def remove_from_pool(pid: str, body: S.PreviewBody, c: Caller = Depends(require("pool.edit"))) -> S.ActionResult:
    return run(lambda ctx: ops.remove_from_pool(ctx, pid, c.actor, c.role.value),
               body.preview, version=body.version, undoable=True)


@router.post("/people/{pid}/move-mrs", response_model=S.ActionResult, tags=["people"])
def move_mrs(pid: str, body: S.MoveMRsBody, c: Caller = Depends(require("pool.edit"))) -> S.ActionResult:
    return run(lambda ctx: ops.reassign_person_mrs(ctx, pid, body.to, c.actor, c.role.value),
               body.preview, version=body.version, undoable=True)


@router.post("/pool/{pid}/add", response_model=S.ActionResult, tags=["people"])
def add_to_pool(pid: str, body: S.AddToPoolBody, c: Caller = Depends(require("pool.edit"))) -> S.ActionResult:
    return run(lambda ctx: ops.add_to_pool(ctx, pid, body.position, c.actor, c.role.value),
               body.preview, version=body.version,
               undoable=True)


@router.post("/pool/order", response_model=S.ActionResult, tags=["people"])
def pool_order(body: S.PoolOrderBody, c: Caller = Depends(require("pool.edit"))) -> S.ActionResult:
    return run(lambda ctx: ops.reorder_pool(ctx, body.order, c.actor, c.role.value),
               body.preview, version=body.version, undoable=True)


@router.get("/people/authors", response_model=S.AuthorsView, tags=["people"])
def authors(_: Caller = Depends(require("read.people"))) -> S.AuthorsView:
    return rt().read(views.authors_view)


@router.put("/people/{pid}/team", response_model=S.ActionResult, tags=["people"])
def set_team(pid: str, body: S.TeamBody, c: Caller = Depends(require("people.edit"))) -> S.ActionResult:
    return run(lambda ctx: ops.set_author_team(ctx, pid, body.team, c.actor, c.role.value), undoable=True)


@router.get("/repos", response_model=S.ReposView, tags=["repos"])
def repos(_: Caller = Depends(require("read.repos"))) -> S.ReposView:
    return rt().read(views.repos_view)


@router.patch("/repos/{repo_id}", response_model=S.ActionResult, tags=["repos"])
def patch_repo(repo_id: str, body: S.RepoRulesBody, c: Caller = Depends(require("settings.edit"))) -> S.ActionResult:
    changes: dict[str, object] = {"area_rules": [AreaRuleModel(**r) for r in body.area_rules if r.get("glob")],
                                  "env_rules": [EnvRuleModel(**r) for r in body.env_rules if r.get("glob")]}
    if body.bot_usernames is not None:
        changes["bot_usernames"] = body.bot_usernames
    if body.shadow_mode is not None:
        changes["shadow_mode"] = body.shadow_mode
    return run(lambda ctx: ops.update_repo(ctx, repo_id, changes, c.actor, c.role.value), undoable=True,
               clears_facts=True)


@router.post("/repos/{repo_id}/take-over", response_model=S.ActionResult, tags=["repos"])
def take_over_repo(repo_id: str, body: S.PreviewBody, c: Caller = Depends(require("repos.edit"))) -> S.ActionResult:
    """EXISTING-BOTS §2: MergeDuty starts picking reviewers on this repo. Previewed, audited, undoable."""
    return run(lambda ctx: ops.take_over_repo(ctx, repo_id, c.actor, c.role.value),
               body.preview, version=body.version, undoable=True,
               clears_facts=True)


@router.post("/repos/{repo_id}/hand-back", response_model=S.ActionResult, tags=["repos"])
def hand_back_repo(repo_id: str, body: S.PreviewBody, c: Caller = Depends(require("repos.edit"))) -> S.ActionResult:
    return run(lambda ctx: ops.hand_back_repo(ctx, repo_id, c.actor, c.role.value),
               body.preview, version=body.version, undoable=True,
               clears_facts=True)


@router.post("/repos/test", response_model=S.RepoTest, tags=["repos"])
def test_repo(body: S.RepoTestBody, _: Caller = Depends(require("repos.edit"))) -> S.RepoTest:
    ok, msg = ops.test_repo(body.project_path, body.token_ref)
    preview = ["!101 would go to today's on-duty reviewer (rotation)",
               "!102 would go to the backup (author is on duty)"]
    return S.RepoTest(ok=ok, message=msg, codeowners_rules=6 if ok else 0, recent_mrs=20 if ok else 0,
                      preview=preview if ok else [])


@router.post("/repos", response_model=S.ActionResult, tags=["repos"])
def add_repo(body: S.RepoBody, c: Caller = Depends(require("repos.edit"))) -> S.ActionResult:
    repo = RepoSettings(id=body.id, host=body.host, project_path=body.project_path, token_ref=body.token_ref,
                        bot_usernames=[body.bot_username], shadow_mode=body.shadow_mode,
                        token_expires_on=body.token_expires_on)
    return run(lambda ctx: ops.add_repo(ctx, repo, c.actor, c.role.value), undoable=True)


# ------------------------------------------------------------------ owners

@router.get("/owners", response_model=S.OwnersView, tags=["owners"])
def owners(repo: str = "network", _: Caller = Depends(require("read.owners"))) -> S.OwnersView:
    return rt().read(lambda ctx: views.owners_view(ctx, repo))


@router.get("/owners/test", response_model=S.OwnerTest, tags=["owners"])
def owners_test(repo: str, path: str, _: Caller = Depends(require("read.owners"))) -> S.OwnerTest:
    return rt().read(lambda ctx: views.owner_test(ctx, repo, path))


@router.post("/owners", response_model=S.ActionResult, tags=["owners"])
def add_owner_rule(body: S.OwnerRuleBody, c: Caller = Depends(require("owners.edit"))) -> S.ActionResult:
    return run(lambda ctx: ops.save_owner_rule(ctx, body.repo, body.pattern, body.owners, body.override, None, c.actor,
                                               c.role.value), body.preview, version=body.version,
               undoable=True, clears_facts=True)


@router.put("/owners/{rule_id}", response_model=S.ActionResult, tags=["owners"])
def edit_owner_rule(rule_id: str, body: S.OwnerRuleBody, c: Caller = Depends(require("owners.edit"))) -> S.ActionResult:
    return run(lambda ctx: ops.save_owner_rule(ctx, body.repo, body.pattern, body.owners, body.override, rule_id,
                                               c.actor, c.role.value), body.preview, version=body.version,
               undoable=True, clears_facts=True)


@router.delete("/owners/{rule_id}", response_model=S.ActionResult, tags=["owners"])
def delete_owner_rule(rule_id: str, preview: bool = False, version: int | None = None,
                      c: Caller = Depends(require("owners.edit"))) -> S.ActionResult:
    return run(lambda ctx: ops.delete_owner_rule(ctx, rule_id, c.actor, c.role.value), preview, version=version,
               undoable=True,
               clears_facts=True)


# ------------------------------------------------------------------ settings and audit

@router.get("/settings", response_model=S.SettingsView, tags=["settings"])
def get_settings(_: Caller = Depends(require("read.settings"))) -> S.SettingsView:
    return rt().read(lambda ctx: S.SettingsView(rotation=ctx.s.rotation, repos=ctx.s.repos,
                                                slack_webhooks=notify.webhook_views(ctx)))


@router.put("/settings/slack", response_model=S.ActionResult, tags=["settings"])
def set_slack_mode(body: S.SlackModeBody, c: Caller = Depends(require("settings.edit"))) -> S.ActionResult:
    """N-11: app, webhook or off. Audit-logged as slack.mode."""
    return run(lambda ctx: notify.set_mode(ctx, body.mode, c.actor, c.role.value), undoable=True)


@router.put("/settings/slack/webhooks/{key}", response_model=S.ActionResult, tags=["settings"])
def set_webhook_url(key: str, body: S.WebhookUrlBody, c: Caller = Depends(require("settings.edit"))) -> S.ActionResult:
    """N-12: saved as a secret; only the masked form is ever returned. An empty url removes it."""
    return run(lambda ctx: notify.save_url(ctx, key, body.url, c.actor, c.role.value))


@router.patch("/settings", response_model=S.ActionResult, tags=["settings"])
def patch_settings(body: dict[str, object], c: Caller = Depends(require("settings.edit"))) -> S.ActionResult:
    return run(lambda ctx: ops.update_settings(ctx, body, c.actor, c.role.value), undoable=True, clears_facts=True)


@router.put("/settings/target", response_model=S.ActionResult, tags=["settings"])
def set_target(body: S.TargetBody, c: Caller = Depends(require("settings.turnaround"))) -> S.ActionResult:
    return run(lambda ctx: ops.update_settings(ctx, {"turnaround_target_minutes": body.minutes}, c.actor,
                                               c.role.value), undoable=True)


@router.put("/settings/digest", response_model=S.ActionResult, tags=["settings"])
def set_digest(body: S.ActiveBody, c: Caller = Depends(require("pool.edit"))) -> S.ActionResult:
    """MI-2: the manager turns the Monday digest on or off."""
    return run(lambda ctx: ops.update_settings(ctx, {"monday_digest": body.active}, c.actor, c.role.value),
               undoable=True)


@router.post("/settings/rules-preview", response_model=list[S.RulePreviewRow], tags=["settings"])
def rules_preview(body: S.RulesPreviewBody, _: Caller = Depends(require("read.settings"))) -> list[S.RulePreviewRow]:
    from ..domain.paths import AreaRule, EnvRule, areas_for, envs_for

    ar = [AreaRule(**AreaRuleModel(**x).model_dump()) for x in body.area_rules if x.get("glob")]
    er = [EnvRule(**EnvRuleModel(**x).model_dump()) for x in body.env_rules if x.get("glob")]

    def fn(ctx: Ctx) -> list[S.RulePreviewRow]:
        last = sorted((m for m in ctx.s.mrs.values() if m.repo == body.repo), key=lambda m: m.ready_at)[-20:]
        return [S.RulePreviewRow(ref=f"!{m.iid}", title=m.title, paths=m.changed_paths,
                                 areas=areas_for(m.changed_paths, ar), envs=envs_for(m.changed_paths, er))
                for m in reversed(last)]
    return rt().read(fn)


@router.get("/audit", response_model=S.AuditView, tags=["audit"])
def audit(actor: str | None = None, action: str | None = None, q: str | None = None,
          _: Caller = Depends(require("read.audit"))) -> S.AuditView:
    return rt().read(lambda ctx: views.audit_view(ctx, actor, action, q))


@router.get("/setup", response_model=S.SetupView, tags=["settings"])
def setup(_: Caller = Depends(require("read.connections"))) -> S.SetupView:
    return rt().read(views.setup_view)


# ------------------------------------------------------------------ connections (CX-1)

@router.get("/connections", response_model=S.ConnectionsView, tags=["connections"])
def connections(_: Caller = Depends(require("read.connections"))) -> S.ConnectionsView:
    return rt().read(conn.connections_view)


@router.post("/connections/{key}/test", response_model=S.ActionResult, tags=["connections"])
def test_connection(key: str, c: Caller = Depends(require("read.connections"))) -> S.ActionResult:
    return run(lambda ctx: conn.test(ctx, key, c.actor))


@router.post("/connections/slack/webhooks/{key}/test", response_model=S.ActionResult, tags=["connections"])
def test_webhook(key: str, c: Caller = Depends(require("settings.edit"))) -> S.ActionResult:
    if key not in notify.WEBHOOK_KEYS:
        raise HTTPException(404, "No such webhook.")
    return run(lambda ctx: notify.test_webhook(ctx, key, c.actor))


@router.post("/connections/slack/deliveries/{delivery_id}/retry", response_model=S.ActionResult, tags=["connections"])
def retry_delivery(delivery_id: str, _: Caller = Depends(require("settings.edit"))) -> S.ActionResult:
    def fn(ctx: Ctx) -> str:
        try:
            return notify.retry_dead(ctx, delivery_id)
        except LookupError as e:
            raise ops.ActionError(404, str(e)) from e
    return run(fn)


# ------------------------------------------------------------------ message templates

@router.get("/templates", response_model=list[S.TemplateSummary], tags=["templates"])
def list_templates(_: Caller = Depends(require("read.templates"))) -> list[S.TemplateSummary]:
    def fn(ctx: Ctx) -> list[S.TemplateSummary]:
        # Templates redesign: grouped by when each message is sent, in the defaults' order.
        order = ["Every day", "When an MR changes", "Alerts", "Per MR (taken-over repos)", "Rotation"]
        within = ["morning_dm_master", "morning_dm_secondary", "daily_channel_post", "monday_digest", "new_mr_dm",
                  "missing_info_author", "critical_destroy_alert", "escalation_post", "connection_alert", "mr_post",
                  "mr_thread_update", "takeover_notice", "handover_notice", "swap_request"]
        out = [S.TemplateSummary(id=t.id, title=t.title, group=t.group, when=tpl.when_short(ctx, t),
                                 channels=t.channels, locked=t.locked, edited=bool(ctx.s.template_versions.get(t.id)))
               for t in (tpl.effective(ctx, k) for k in tpl.defaults())]
        return sorted(out, key=lambda t: (order.index(t.group) if t.group in order else 9,
                                          within.index(t.id) if t.id in within else 99))
    return rt().read(fn)


@router.get("/templates/{tid}", response_model=S.TemplateDetail, tags=["templates"])
def get_template(tid: str, _: Caller = Depends(require("read.templates"))) -> S.TemplateDetail:
    if tid not in tpl.defaults():
        raise HTTPException(404, "No such template.")
    return rt().read(lambda ctx: tpl.detail(ctx, tid))


@router.post("/templates/{tid}/check", response_model=S.TemplateDetail, tags=["templates"])
def check_template(tid: str, body: S.TemplateEdit, _: Caller = Depends(require("read.templates"))) -> S.TemplateDetail:
    if tid not in tpl.defaults():
        raise HTTPException(404, "No such template.")
    return rt().read(lambda ctx: tpl.detail(ctx, tid, tpl.edited(ctx, tid, body)))


@router.put("/templates/{tid}", response_model=S.ActionResult, tags=["templates"])
def save_template(tid: str, body: S.TemplateEdit, c: Caller = Depends(require("templates.edit"))) -> S.ActionResult:
    return run(lambda ctx: tpl.save(ctx, tid, body, c.actor, c.role.value), undoable=True)


@router.post("/templates/{tid}/reset", response_model=S.ActionResult, tags=["templates"])
def reset_template(tid: str, c: Caller = Depends(require("templates.edit"))) -> S.ActionResult:
    return run(lambda ctx: tpl.reset(ctx, tid, c.actor, c.role.value), undoable=True)


@router.post("/templates/{tid}/test", response_model=S.ActionResult, tags=["templates"])
def test_template(tid: str, body: S.TemplateEdit, c: Caller = Depends(require("templates.edit"))) -> S.ActionResult:
    return run(lambda ctx: tpl.send_test(ctx, tid, body, c.actor))


# ------------------------------------------------------------------ demo: fake Slack and controls

def _demo() -> None:
    if not rt().settings.demo_mode:
        raise HTTPException(404, "Demo mode is off.")


@router.get("/slack", response_model=S.SlackView, tags=["demo"])
def slack(person: str = "dee", _: Caller = Depends(caller)) -> S.SlackView:
    _demo()
    return rt().read(lambda ctx: views.slack_view(ctx, person))


@router.post("/slack/actions", response_model=S.ActionResult, tags=["demo"])
def slack_action(body: S.SlackActionBody, _: Caller = Depends(caller)) -> S.ActionResult:
    """A button press in the fake Slack, acting as the person whose DMs are shown (Slack identifies them)."""
    _demo()

    def fn(ctx: Ctx) -> str:
        msg = next((m for m in ctx.s.messages if m.id == body.message_id), None)
        if msg is None or (msg.channel == "dm" and msg.to != body.person):
            raise ops.ActionError(404, "Message not found.")
        btn = next((b for b in msg.buttons if b.action == body.action), None)
        if btn is None:
            raise ops.ActionError(400, "Unknown button.")
        p = body.person
        kind = btn.action.split(":")[0]
        if kind == "take":
            out = ops.take(ctx, btn.mr_id or "", p, "Slack")
        elif kind == "request_info":
            out = ops.request_info(ctx, btn.mr_id or "", p, "engineer", source="chat")
        elif kind == "escalate":
            out = ops.escalate(ctx, btn.mr_id or "", p, "engineer", source="chat")
        elif kind == "handover":
            out = ops.handover(ctx, p, "engineer", out_today=True)
        elif kind in ("accept_swap", "decline_swap"):
            if kind == "accept_swap" and not body.preview and body.version is None:
                raise ops.ActionError(409, "Preview the current schedule before accepting.")
            out = ops.answer_swap(ctx, btn.action.split(":", 1)[1], p, kind == "accept_swap")
        else:
            return "Opened."
        msg.done.append(f"{btn.action}:{btn.mr_id}" if btn.mr_id else btn.action)
        return out
    return run(fn, body.preview, version=body.version)


@router.get("/demo", response_model=S.DemoView, tags=["demo"])
def demo(_: Caller = Depends(require("read.today"))) -> S.DemoView:
    _demo()
    return rt().read(views.demo_view)


@router.post("/demo/author-update/{mr_id}", response_model=S.ActionResult, tags=["demo"])
def author_update(mr_id: str, c: Caller = Depends(require("demo.control"))) -> S.ActionResult:
    _demo()
    return run(lambda ctx: ops.author_update(ctx, mr_id, c.actor), undoable=True, clears_facts=True)


@router.post("/demo/clock", response_model=S.ActionResult, tags=["demo"])
def demo_clock(body: S.ClockBody, _: Caller = Depends(require("demo.control"))) -> S.ActionResult:
    _demo()

    def fn(ctx: Ctx) -> str:
        now = ctx.now
        if body.action == "next_morning":
            target = ctx.notify_time(ctx.next_workday(ctx.today)) + timedelta(minutes=5)
        elif body.action == "plus_hour":
            target = now + timedelta(hours=1)
        elif body.action == "end_of_day":
            target = now.replace(hour=18, minute=0)
            if target <= now:
                raise ops.ActionError(400, "It's already past 18:00.")
        elif body.action == "play_week":
            target = now + timedelta(days=7)
        elif body.to is not None:
            target = body.to if body.to.tzinfo else body.to.replace(tzinfo=ctx.tz)
        else:
            raise ops.ActionError(400, "Give a time or an action.")
        runs = ops.advance_clock(ctx, target)
        t = ctx.now
        return f"Clock set to {t.strftime('%a')} {t.day} {t.strftime('%b %H:%M')}." + (
            f" {runs} morning run{'s' if runs != 1 else ''} sent." if runs else "")
    return run(fn)


@router.post("/demo/inject", response_model=S.ActionResult, tags=["demo"])
def demo_inject(body: S.InjectBody, _: Caller = Depends(require("demo.control"))) -> S.ActionResult:
    _demo()
    return run(lambda ctx: ops.inject(ctx, body.scenario, max(1, min(body.count, 15))))


@router.post("/demo/flood", response_model=S.ActionResult, tags=["demo"])
def demo_flood(_: Caller = Depends(require("demo.control"))) -> S.ActionResult:
    """Queue round: 45 more open MRs with a mix of flags, envs, sizes and repos. Reset undoes it."""
    _demo()
    return run(lambda ctx: ops.flood(ctx, 45), clears_facts=True)


@router.post("/demo/older-bot", response_model=S.ActionResult, tags=["demo"])
def demo_older_bot(_: Caller = Depends(require("demo.control"))) -> S.ActionResult:
    """Demo of the "two systems" guard: a new MR on a taken-over repo, then the older bot changes its reviewers."""
    _demo()

    def fn(ctx: Ctx) -> str:
        ops.inject(ctx, "complete", 1)
        mr = max((m for m in ctx.open_mrs() if m.injected and ctx.taken_over(m)), key=lambda m: m.ready_at)
        return ops.reviewers_changed(ctx, mr, "reviewer-bot", ["bo", "cy"])
    return run(fn)


@router.post("/demo/mark-out", response_model=S.ActionResult, tags=["demo"])
def demo_mark_out(body: S.MarkOutBody, c: Caller = Depends(require("demo.control"))) -> S.ActionResult:
    _demo()
    return run(lambda ctx: ops.mark_out(ctx, body.person, body.start, body.end, c.actor, "manager",
                                        body.title or "Out of office (calendar)"),
               body.preview, version=body.version, undoable=True)


@router.post("/demo/reset", response_model=S.ActionResult, tags=["demo"])
def demo_reset(_: Caller = Depends(require("demo.control"))) -> S.ActionResult:
    _demo()
    rt().reset()
    return S.ActionResult(message="Demo data reset to Monday 7 December, 08:52.")


