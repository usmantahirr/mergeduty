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
    auth_mode: str = "dev"  # dev: role from the X-MergeDuty-Role header (role switcher). Okta comes later.
    cors_origins: list[str] = ["http://localhost:3000", "http://127.0.0.1:3000"]
    undo_seconds: int = 30


settings = Settings()
