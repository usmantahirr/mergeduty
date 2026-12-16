"""FastAPI app: the JSON API, plus the static dashboard build when present (one origin in production)."""

from __future__ import annotations

import json
import sys
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from .api import auth_routes
from .api.routes import router, set_runtime
from .config import Settings, settings
from .services.runtime import Runtime


def dashboard_file(web: Path, path: str) -> Path:
    """DW-12. Restrict static files to the public export, including resolved links."""
    root = web.resolve()
    for candidate in (root / path, root / f"{path}.html", root / path / "index.html"):
        try:
            resolved = candidate.resolve()
            if resolved.is_relative_to(root) and resolved.is_file():
                return resolved
        except (OSError, ValueError, RuntimeError):
            continue
    return root / "index.html"


def create_app(cfg: Settings | None = None) -> FastAPI:
    cfg = cfg or settings
    app = FastAPI(title="MergeDuty", version="0.1.0",
                  description="Daily merge-request rotation. Phase 0: demo API over sample data.")
    runtime = Runtime(cfg)
    set_runtime(runtime)
    auth_routes.wire(runtime)
    # Credentials: the phase 1 session cookie travels from the dev dashboard (another port) to the API.
    app.add_middleware(CORSMiddleware, allow_origins=cfg.cors_origins, allow_methods=["*"], allow_headers=["*"],
                       allow_credentials=True)
    app.include_router(router)
    app.include_router(auth_routes.router)

    @app.get("/health", tags=["session"])
    def health() -> dict[str, str]:
        return {"status": "ok"}

    web = Path(cfg.web_dir)
    if web.exists():
        app.mount("/_next", StaticFiles(directory=web / "_next"), name="next")

        @app.get("/{path:path}", include_in_schema=False)
        def spa(path: str) -> FileResponse:
            return FileResponse(dashboard_file(web, path))

    return app


app = create_app()


def export_openapi() -> None:
    """Write the OpenAPI schema for the frontend client generator: `python -m mergeduty.main out.json`."""
    out = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("openapi.json")
    out.write_text(json.dumps(app.openapi(), indent=2) + "\n")
    print(f"wrote {out}")


if __name__ == "__main__":
    export_openapi()
