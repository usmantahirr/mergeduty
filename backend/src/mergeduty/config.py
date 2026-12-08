"""Settings from the environment. Phase 0: demo API over sample data, no database."""

from __future__ import annotations

from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

ROOT = Path(__file__).resolve().parents[3]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="MERGEDUTY_", env_file=".env", extra="ignore")

    sample_dir: Path = ROOT / "sample-data" / "out"
    state_file: Path = ROOT / "backend" / "demo_state.json"
    web_dir: Path = ROOT / "web" / "out"  # static export served at / when present
    demo_mode: bool = True
    # dev: role from the X-MergeDuty-Role header (role switcher, demo only). password: phase 1 accounts (invite,
    # argon2id, lockout, optional TOTP) with a server-side session cookie. Okta OIDC is phase 2.
    auth_mode: str = "dev"
    auth_state_file: Path = ROOT / "backend" / "auth_state.json"  # accounts, links, sessions (not demo data)
    bootstrap_admin_email: str = ""  # first start with no admin: a one-time setup link for this email in the logs
    public_url: str = "http://localhost:3000"  # where invite, reset and setup links point
    cookie_secure: bool = True  # the session cookie is Secure (browsers allow it on http://localhost)
    common_passwords_file: str = ""  # a bigger refused-passwords list, one per line; built-in list if empty
    demo_password: str = "rotation-demo-2026"  # AUTH_MODE=password with DEMO_MODE: every sample person (DEMO.md)
    cors_origins: list[str] = ["http://localhost:3000", "http://127.0.0.1:3000"]
    undo_seconds: int = 30

    # GitLab.com with SAML SSO (DEPLOYMENT.md, GitLab): polling only, one service account or group access token.
    gitlab_url: str = "https://gitlab.com"
    # group_access_token | service_account; personal_token (read-only) only for a pilot, as a secret (267af06)
    gitlab_credential: str = "group_access_token"
    gitlab_poll_seconds: int = 120
    gitlab_webhooks: bool = False  # optional Merge request and Note events; needs a public endpoint

    # Existing bots (EXISTING-BOTS.md §4). Usernames, label patterns and markers live here and in the company
    # fork's config, never in code. The defaults match sample-data.
    bots_reviewer_usernames: list[str] = ["reviewer-bot"]
    bots_cm_usernames: list[str] = ["cm-bot"]
    bots_code_review_usernames: list[str] = ["claude-review-bot"]
    bots_cm_score_label: str = r"CM Score (\d)/5"
    bots_effort_label_scope: str = "review-effort"
    bots_summary_marker: str = r"<!-- [\w-]+:summary -->"
    bots_sha_marker: str = r"<!-- [\w-]+:sha=([0-9a-f]+) -->"
    # Plan-summary bot (EXISTING-BOTS §4, §8): who posts it, its heading, the optional JSON marker, how its
    # environment names map to Settings › Areas and environments, and which of those are prod-like.
    plan_summary_usernames: list[str] = ["plan-bot"]
    plan_summary_heading: str = "Terraform plan summary"
    plan_summary_json_marker: str = r"<!-- [\w-]+:json (.+?) -->"
    plan_summary_environments: dict[str, str] = {"DEV": "dev", "STAGING": "staging", "PROD": "prod"}
    plan_summary_prod_like: list[str] = ["prod"]
    size_limits: list[int] = [50, 250, 1000]  # changed lines: S below the first, M, L, XL above the last
    two_systems_window_minutes: int = 2


settings = Settings()


def bots_config(s: Settings | None = None):  # noqa: ANN201 - domain type, imported lazily to keep config light
    from .domain.bots import BotsConfig

    s = s or settings
    return BotsConfig(tuple(s.bots_reviewer_usernames), tuple(s.bots_cm_usernames),
                      tuple(s.bots_code_review_usernames), s.bots_cm_score_label, s.bots_effort_label_scope,
                      s.bots_summary_marker, s.bots_sha_marker, tuple(s.size_limits))  # type: ignore[arg-type]


def plan_summary_config(s: Settings | None = None):  # noqa: ANN201 - domain type, imported lazily
    from .domain.plan_summary import PlanSummaryConfig

    s = s or settings
    return PlanSummaryConfig(tuple(s.plan_summary_usernames), s.plan_summary_heading, s.plan_summary_json_marker,
                             dict(s.plan_summary_environments), tuple(s.plan_summary_prod_like))
