"""Sign-in phase 1 routes: sign in and out, invite/reset/setup links, Profile password and two-step sign-in, and the
account actions in People. Routers hold no rules: they call services/accounts.py (rules in domain/accounts.py).
Every account change is written to the audit log."""

from __future__ import annotations

import logging
from datetime import UTC, datetime

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel

from .. import auth
from .. import schemas as S
from ..auth import CSRF_COOKIE, SESSION_COOKIE, Caller, caller, require
from ..auth import secrets as sec
from ..auth.provider import PasswordProvider
from ..domain.roles import Role
from ..services import accounts as acc
from ..services import ops
from ..services.facts import Ctx
from ..services.runtime import Runtime

log = logging.getLogger("mergeduty.auth")
router = APIRouter(prefix="/api")
_provider = PasswordProvider()


def _rt() -> Runtime:
    from .routes import rt

    return rt()


def _now() -> datetime:
    """Real time, never the demo clock: TOTP codes, link expiry, lockout and sessions follow the wall clock (the demo
    clock can be frozen or moved, which would break codes and keep locks forever)."""
    return datetime.now(UTC)


# ------------------------------------------------------------------ wiring (called from main.create_app)


def role_of(rt: Runtime, person: str) -> Role | None:
    p = rt.store.state.person(person)
    if p is None:
        return None
    if p.role == "manager":
        return Role.manager
    if p.role == "engineer":
        return Role.engineer
    return Role.admin if p.admin else None


def wire(rt: Runtime) -> None:
    cfg = rt.settings
    auth.wiring.mode = cfg.auth_mode

    def session(token: str | None) -> tuple[str, str] | None:
        with rt.auth.lock:
            rec = acc.session_for(rt.auth.state, token, _now())
            return (rec.person, rec.csrf) if rec else None

    auth.wiring.session = session
    auth.wiring.role_of = lambda person: role_of(rt, person)
    if cfg.auth_mode != "password":
        return
    sec.common_passwords(cfg.common_passwords_file)  # load (and fail early on a bad path)
    with rt.auth.lock:
        st, people, now = rt.auth.state, rt.store.state.people, _now()
        if cfg.demo_mode:
            acc.seed_demo(
                st,
                [(p.id, p.email) for p in people if p.role in ("engineer", "manager") or p.admin],
                cfg.demo_password,
                now,
            )
        admins = sum(
            1
            for p in people
            if p.admin
            and st.accounts.get(p.id)
            and st.accounts[p.id].password_hash
            and not st.accounts[p.id].deactivated
        )
        email = cfg.bootstrap_admin_email.strip().lower()
        if email and not admins:
            person = next((p for p in people if p.email.lower() == email), None)
            pid = person.id if person else email.split("@")[0].replace(".", "-")
            token = acc.bootstrap(st, admins, email, pid, now)
            if token:
                # The one place a link is logged: the first admin has no other way in (DEPLOYMENT.md step 3).
                log.warning(
                    "MergeDuty first start: set the admin password at %s/invite?token=%s (valid 72 h)",
                    cfg.public_url.rstrip("/"),
                    token,
                )
        rt.auth.save()


def _cookies(resp: Response, token: str, csrf: str) -> None:
    secure = _rt().settings.cookie_secure
    resp.set_cookie(SESSION_COOKIE, token, httponly=True, secure=secure, samesite="lax", max_age=12 * 3600, path="/")
    resp.set_cookie(CSRF_COOKIE, csrf, httponly=False, secure=secure, samesite="lax", max_age=12 * 3600, path="/")


def _audit(actor: str, role: str, action: str, person: str, summary: str) -> None:
    def fn(ctx: Ctx) -> str:
        ops.audit(ctx, actor, role, action, "account", person, summary)
        return summary

    _rt().act(fn)


def _err(e: acc.AuthError) -> HTTPException:
    return HTTPException(e.status, {"message": e.message, "needs_code": e.needs_code} if e.needs_code else e.message)


# ------------------------------------------------------------------ public: config, sign in, links


class AuthConfig(BaseModel):
    mode: str  # dev | password
    demo: bool


@router.get("/auth/config", response_model=AuthConfig, tags=["auth"])
def auth_config() -> AuthConfig:
    return AuthConfig(mode=_rt().settings.auth_mode, demo=_rt().settings.demo_mode)


class LoginBody(BaseModel):
    email: str
    password: str
    code: str = ""


@router.post("/auth/login", response_model=S.ActionResult, tags=["auth"])
def login(body: LoginBody, response: Response) -> S.ActionResult:
    rt = _rt()
    if rt.settings.auth_mode != "password":
        raise HTTPException(400, "Password sign-in is off (AUTH_MODE=dev).")
    with rt.auth.lock:
        person = next((p for p in rt.store.state.people if p.email.lower() == body.email.strip().lower()), None)
        try:
            pid, token, csrf = _provider.sign_in(
                rt.auth.state, body.email, body.password, body.code, _now(), person is not None
            )
        except acc.AuthError as e:
            rt.auth.save()  # keep the failure count
            raise _err(e) from e
        rt.auth.save()
    _cookies(response, token, csrf)
    _audit(pid, "session", "account.sign_in", pid, f"{rt.store.state.name(pid)} signed in")
    return S.ActionResult(message="Signed in.")


@router.post("/auth/logout", response_model=S.ActionResult, tags=["auth"])
def logout(request: Request, response: Response) -> S.ActionResult:
    rt = _rt()
    with rt.auth.lock:
        acc.logout(rt.auth.state, request.cookies.get(SESSION_COOKIE))
        rt.auth.save()
    response.delete_cookie(SESSION_COOKIE, path="/")
    response.delete_cookie(CSRF_COOKIE, path="/")
    return S.ActionResult(message="Signed out.")


class LinkView(BaseModel):
    kind: str  # invite | reset | setup
    name: str
    email: str
    problem: str | None  # why it can't be used, if it can't


@router.get("/auth/link/{token}", response_model=LinkView, tags=["auth"])
def link_view(token: str) -> LinkView:
    from ..domain import accounts as rules

    rt = _rt()
    with rt.auth.lock:
        link = acc.find_link(rt.auth.state, token)
        if link is None:
            return LinkView(
                kind="invite", name="", email="", problem="This link isn't valid. Ask a manager for a new one."
            )
        a = rt.auth.state.accounts.get(link.person)
        return LinkView(
            kind=link.kind,
            name=rt.store.state.name(link.person),
            email=a.email if a else "",
            problem=rules.link_problem(link.expires_at, link.used_at, _now()),
        )


class SetPasswordBody(BaseModel):
    password: str


@router.post("/auth/link/{token}", response_model=S.ActionResult, tags=["auth"])
def link_accept(token: str, body: SetPasswordBody, response: Response) -> S.ActionResult:
    """Accept an invite (AC-2/AC-3: this is the "first sign-in"), a reset, or the bootstrap setup link."""
    rt = _rt()
    now = _now()
    with rt.auth.lock:
        link = acc.find_link(rt.auth.state, token)
        name = rt.store.state.name(link.person) if link else ""
        try:
            pid, kind = acc.accept_link(
                rt.auth.state, token, body.password, now, name, sec.common_passwords(rt.settings.common_passwords_file)
            )
        except acc.AuthError as e:
            raise _err(e) from e
        session, csrf = acc.new_session(rt.auth.state, pid, now)
        rt.auth.save()

    def fn(ctx: Ctx) -> str:
        p = ctx.s.person(pid)
        if kind == "setup":
            if p is None:
                a = rt.auth.state.accounts[pid]
                ops.add_person(ctx, a.email, pid.capitalize(), "manager", None, "bootstrap", "admin")
                p = ctx.s.person(pid)
            if p:
                p.admin, p.role = True, "manager"
        if p and p.signed_in_at is None:
            p.signed_in_at = now.date()
        ops.audit(
            ctx,
            pid,
            "session",
            f"account.{kind}_accepted",
            "account",
            pid,
            f"{ctx.s.name(pid)} set a password ({kind} link)",
        )
        return "Password set."

    rt.act(fn)
    _cookies(response, session, csrf)
    return S.ActionResult(message="Password set. You're signed in.")


# ------------------------------------------------------------------ Profile: password and two-step sign-in


class ChangePasswordBody(BaseModel):
    current: str
    new: str


@router.post("/profile/password", response_model=S.ActionResult, tags=["auth"])
def change_password(body: ChangePasswordBody, c: Caller = Depends(caller)) -> S.ActionResult:
    rt = _rt()
    with rt.auth.lock:
        try:
            acc.change_password(rt.auth.state, c.person or "", body.current, body.new, rt.store.state.name(c.person))
        except acc.AuthError as e:
            raise _err(e) from e
        rt.auth.save()
    _audit(
        c.actor,
        c.role.value,
        "account.password",
        c.person or "",
        f"{rt.store.state.name(c.person)} changed their password",
    )
    return S.ActionResult(message="Password changed.")


class TotpStart(BaseModel):
    secret: str
    uri: str


@router.post("/profile/totp/start", response_model=TotpStart, tags=["auth"])
def totp_start(c: Caller = Depends(caller)) -> TotpStart:
    rt = _rt()
    with rt.auth.lock:
        try:
            secret, uri = acc.totp_start(rt.auth.state, c.person or "")
        except acc.AuthError as e:
            raise _err(e) from e
        rt.auth.save()
    return TotpStart(secret=secret, uri=uri)


class CodeBody(BaseModel):
    code: str


class RecoveryCodes(BaseModel):
    codes: list[str]


@router.post("/profile/totp/confirm", response_model=RecoveryCodes, tags=["auth"])
def totp_confirm(body: CodeBody, c: Caller = Depends(caller)) -> RecoveryCodes:
    rt = _rt()
    with rt.auth.lock:
        try:
            codes = acc.totp_confirm(rt.auth.state, c.person or "", body.code, _now())
        except acc.AuthError as e:
            raise _err(e) from e
        rt.auth.save()
    _audit(
        c.actor,
        c.role.value,
        "account.totp_on",
        c.person or "",
        f"{rt.store.state.name(c.person)} turned on two-step sign-in",
    )
    return RecoveryCodes(codes=codes)


class PasswordBody(BaseModel):
    password: str


@router.post("/profile/totp/disable", response_model=S.ActionResult, tags=["auth"])
def totp_disable(body: PasswordBody, c: Caller = Depends(caller)) -> S.ActionResult:
    rt = _rt()
    with rt.auth.lock:
        try:
            acc.totp_disable(rt.auth.state, c.person or "", body.password)
        except acc.AuthError as e:
            raise _err(e) from e
        rt.auth.save()
    _audit(
        c.actor,
        c.role.value,
        "account.totp_off",
        c.person or "",
        f"{rt.store.state.name(c.person)} turned off two-step sign-in",
    )
    return S.ActionResult(message="Two-step sign-in is off.")


class AccountView(BaseModel):
    mode: str
    status: str  # active | invited | invite_expired | deactivated | none
    totp: bool
    recovery_left: int


@router.get("/profile/account", response_model=AccountView, tags=["auth"])
def account_view(c: Caller = Depends(caller)) -> AccountView:
    rt = _rt()
    with rt.auth.lock:
        a = rt.auth.state.accounts.get(c.person or "")
        return AccountView(
            mode=rt.settings.auth_mode,
            status=acc.status(rt.auth.state, c.person or "", _now()),
            totp=bool(a and a.totp_secret),
            recovery_left=len(a.recovery_hashes) if a else 0,
        )


# ------------------------------------------------------------------ People: invite, reset, deactivate


class LinkResult(S.ActionResult):
    link: str


def _person_email(person: str) -> str:
    p = _rt().store.state.person(person)
    if p is None:
        raise HTTPException(404, "No such person.")
    return p.email


def _make_link(person: str, kind: str, c: Caller) -> LinkResult:
    rt = _rt()
    email = _person_email(person)
    with rt.auth.lock:
        token = acc.create_link(rt.auth.state, person, email, kind, c.actor, _now())
        rt.auth.save()
    url = f"{rt.settings.public_url.rstrip('/')}/invite?token={token}"
    word = "Invite" if kind == "invite" else "Reset link"

    def fn(ctx: Ctx) -> str:
        first = ctx.s.name(person).split()[0]
        # Sent by Slack DM when Slack is connected (the fake Slack in the demo); always shown to copy.
        ops.send(
            ctx,
            person,
            f"account_{kind}",
            [
                f"Hi {first}, {ctx.s.name(c.actor)} "
                + (
                    "invited you to MergeDuty."
                    if kind == "invite"
                    else "made you a link to set a new MergeDuty password."
                ),
                f"Set your password here (valid 72 hours, works once): {url}",
            ],
        )
        ops.audit(
            ctx,
            c.actor,
            c.role.value,
            f"account.{kind}",
            "account",
            person,
            f"{word} for {ctx.s.name(person)} created (valid 72 h)",
        )
        return f"{word} for {ctx.s.name(person)} created. Single use, valid for 72 hours."

    msg, destinations, _, _ = rt.act(fn)
    delivery = " Demo notification simulated." if destinations else " No notification sent."
    return LinkResult(message=msg + delivery, notify=[], link=url)


@router.post("/people/{pid}/invite", response_model=LinkResult, tags=["people"])
def invite(pid: str, c: Caller = Depends(require("people.edit"))) -> LinkResult:
    """Create (or resend) the invite: a single-use link valid 72 h. Earlier invites stop working."""
    return _make_link(pid, "invite", c)


@router.post("/people/{pid}/reset-password", response_model=LinkResult, tags=["people"])
def reset_password(pid: str, c: Caller = Depends(require("people.edit"))) -> LinkResult:
    return _make_link(pid, "reset", c)


class DeactivateBody(S.PreviewBody):
    off: bool


@router.post("/people/{pid}/deactivate", response_model=S.ActionResult, tags=["people"])
def deactivate(pid: str, body: DeactivateBody, c: Caller = Depends(require("people.edit"))) -> S.ActionResult:
    """Deactivate: they can't sign in, their sessions end, and they leave the rotation (their duty days are
    recomputed and the people affected are told). History stays; nothing is deleted. With preview, nothing changes
    and the message says what would. Reactivate only restores sign-in."""
    rt = _rt()
    if pid == c.person and body.off:
        raise HTTPException(400, "You can't deactivate yourself.")
    email = _person_email(pid)
    name = rt.store.state.name(pid)
    if not body.off:
        if body.preview:
            return S.ActionResult(message=f"{name} can sign in again.", preview=True)
        with rt.auth.lock:
            acc.set_deactivated(rt.auth.state, pid, email, False, _now())
            rt.auth.save()
        _audit(c.actor, c.role.value, "account.reactivate", pid, f"{name} reactivated")
        return S.ActionResult(message=f"{name} can sign in again. Turn on In the rotation to give them duty days.")
    revision = None

    def leave(ctx: Ctx) -> str:
        nonlocal revision
        revision = ctx.s.version
        if not body.preview and body.version is not None and body.version != revision:
            raise ops.ActionError(409, "Assignments changed. Refresh the preview.")
        return ops.leave_on_deactivate(ctx, pid, c.actor, c.role.value)

    try:
        msg, notify, _token, details = rt.act(leave, preview=body.preview)
    except ops.ActionError as e:
        raise HTTPException(e.status, e.message) from e
    if body.preview:
        return S.ActionResult(message=msg, notify=notify, details=details, preview=True, version=revision)
    with rt.auth.lock:
        acc.set_deactivated(rt.auth.state, pid, email, True, _now())
        rt.auth.save()
    _audit(c.actor, c.role.value, "account.deactivate", pid, f"{name} deactivated")
    done = f"{name} is deactivated and signed out, and out of the rotation. {len(notify)} notified."
    return S.ActionResult(message=done, notify=notify, details=details)


class AccountRow(BaseModel):
    person: str
    status: str


@router.get("/people/accounts", response_model=list[AccountRow], tags=["people"])
def account_rows(_: Caller = Depends(require("people.edit"))) -> list[AccountRow]:
    rt = _rt()
    with rt.auth.lock:
        return [
            AccountRow(person=p.id, status=acc.status(rt.auth.state, p.id, _now()))
            for p in rt.store.state.people
            if p.role in ("engineer", "manager") or p.admin
        ]


class NewPersonBody(BaseModel):
    display_name: str
    email: str
    role: str = "engineer"  # engineer | manager


@router.post("/people/add-with-invite", response_model=LinkResult, tags=["people"])
def add_with_invite(body: NewPersonBody, c: Caller = Depends(require("people.edit"))) -> LinkResult:
    """Add person (phase 1): the person, outside the pool (AC-3), plus their invite link to set a password."""
    if body.role not in ("engineer", "manager"):
        raise HTTPException(400, "Pick Engineer or Manager.")
    rt = _rt()
    email = body.email.strip().lower()

    def fn(ctx: Ctx) -> str:
        return ops.add_person(ctx, email, body.display_name.strip(), body.role, None, c.actor, c.role.value)

    try:
        rt.act(fn)
    except ops.ActionError as e:
        raise HTTPException(e.status, e.message) from e
    person = next(p for p in rt.store.state.people if p.email.lower() == email)
    return _make_link(person.id, "invite", c)
