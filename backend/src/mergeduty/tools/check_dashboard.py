"""Verify the standalone local build, deep links, and persistence with disposable sample workspaces."""

from __future__ import annotations

import os
import re
from pathlib import Path
from tempfile import TemporaryDirectory

from fastapi.testclient import TestClient

ENGINEER = {"X-MergeDuty-Role": "engineer", "X-MergeDuty-User": "dee"}
MANAGER = {"X-MergeDuty-Role": "manager", "X-MergeDuty-User": "max"}


def check_export(client: TestClient, web: Path) -> None:
    routes = {
        "/": "index", "/sign-in": "sign-in", "/invite": "invite", "/?tab=team": "index",
        "/mr?id=messaging-919": "mr", "/mrs?state=opened&group=attention": "mrs",
        "/rotation?date=2026-12-10": "rotation", "/my-duty": "my-duty", "/insights?tab=team": "insights",
        "/manage/setup": "manage/setup", "/manage/hours": "manage/hours", "/manage/people": "manage/people",
    }
    assets = {"/dawn.svg", "/crew.svg", "/mergeduty-icon.svg"}
    for url, page in routes.items():
        response = client.get(url)
        # A missing route can return the index fallback with HTTP 200.
        assert response.content == (web / f"{page}.html").read_bytes(), url
        assets.update(re.findall(r'(?:src|href)="(/_next/[^"?]+)', response.text))
    for url in assets:
        response = client.get(url)
        assert response.is_success and response.content and "text/html" not in response.headers["content-type"], url
    print(f"Verified {len(routes)} dashboard URLs and {len(assets)} local assets.")


def main() -> None:
    project = Path(__file__).resolve().parents[4]
    web = project / "web" / "out"
    if not (web / "index.html").is_file():
        raise SystemExit("Run make build before make smoke.")
    with TemporaryDirectory() as folder:
        root = Path(folder)
        # main constructs an app at import time. Isolate that store as well.
        os.environ.update(MERGEDUTY_AUTH_MODE="dev", MERGEDUTY_DEMO_MODE="true",
                          MERGEDUTY_AUTH_STATE_FILE=str(root / "auth.json"),
                          MERGEDUTY_STATE_FILE=str(root / "state.json"), MERGEDUTY_WEB_DIR=str(web))
        from mergeduty.config import Settings
        from mergeduty.main import create_app

        def start(workspace: str) -> TestClient:
            cfg = Settings(web_dir=web, auth_mode="dev", demo_mode=True, state_file=root / f"{workspace}.json",
                           auth_state_file=root / f"{workspace}-auth.json", sample_dir=project / "sample-data" / "out")
            return TestClient(create_app(cfg))

        with start("one") as client:
            check_export(client, web)
            assert client.get("/health").json() == {"status": "ok"}
            assert client.get("/api/setup", headers=ENGINEER).status_code == 403
            assert client.get("/api/setup", headers=MANAGER).is_success
            assert client.patch("/api/settings", headers=MANAGER, json={"name": "Preview team"}).is_success
            today = client.get("/api/today", headers=ENGINEER).json()
            first = next(item for item in today["ranked"] if item["featured"])
            mr = client.get("/api/mrs/" + first["id"], headers=ENGINEER).json()
            assert mr["ref"] == first["ref"] and mr["plan_exact"]
        with start("two") as client:
            assert client.get("/api/me", headers=ENGINEER).json()["rotation_name"] != "Preview team"
        with start("one") as client:
            assert client.get("/api/me", headers=ENGINEER).json()["rotation_name"] == "Preview team"
        print("Verified role access, featured review, restart and separate local state files.")


if __name__ == "__main__":
    main()
