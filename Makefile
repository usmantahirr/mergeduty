# MergeDuty Phase 0: demo API over sample data + the dashboard.
.PHONY: dev dev-warm api web install check test lint typecheck build reset check-templates reparse-bots a11y words

install:
	cd backend && uv sync
	cd web && pnpm install

## Run the API (port 8000) and the dashboard (port 3000) together.
dev:
	@trap 'kill 0' INT TERM; \
	(cd backend && uv run uvicorn mergeduty.main:app --reload --port 8000) & \
	(cd web && pnpm dev --port 3000) & \
	(cd web && node scripts/warm.mjs) & \
	wait

## Dev only: request every route once after start, so the first click isn't a compile.
dev-warm:
	cd web && node scripts/warm.mjs

## Export OpenAPI from FastAPI and regenerate the typed frontend client.
api:
	cd backend && uv run python -m mergeduty.main ../web/openapi.json
	cd web && pnpm exec openapi-typescript openapi.json --default-non-nullable false -o src/lib/api-types.ts

lint:
	cd backend && uv run ruff check src tests
	cd web && pnpm lint

typecheck:
	cd backend && uv run pyright
	cd web && pnpm exec tsc --noEmit

test:
	cd backend && uv run pytest -q

## Render every message template against the sample data; fails on undefined fields, limits, broken buttons.
check-templates:
	cd backend && uv run python -m mergeduty.tools.check_templates

## Re-read the stored raw bot notes with the current parsers; no GitLab calls (docs/EXISTING-BOTS.md section 3).
reparse-bots:
	cd backend && uv run python -m mergeduty.tools.reparse_bots

## Colour contrast of the running dashboard with axe-core (light and dark). Needs `make dev` running.
a11y:
	cd web && node scripts/a11y.mjs

## Words in <main> per screen against the text-audit targets. Needs `make dev` running.
words:
	cd web && node scripts/words.mjs

check: api lint typecheck test check-templates

## Static dashboard build, served by FastAPI at http://localhost:8000
build:
	cd web && pnpm build

reset:
	rm -f backend/demo_state.json

.PHONY: smoke preview
## Verify the exported dashboard and role-specific API using disposable workspaces.
smoke:
	cd backend && uv run python -m mergeduty.tools.check_dashboard

## Serve the verified static dashboard and API together on loopback.
preview: build smoke
	cd backend && MERGEDUTY_PUBLIC_URL=http://127.0.0.1:8000 uv run uvicorn mergeduty.main:app --host 127.0.0.1 --port 8000

.PHONY: journeys
journeys:
	cd web && node scripts/journeys.mjs

.PHONY: laptop
## Exercise laptop and split-window layouts on the local demo.
laptop:
	cd web && node scripts/laptop.mjs

.PHONY: handoff
## Build the portable internal package in isolation. Requires a reviewed, generic working tree.
handoff:
	python3 tools/build_handoff.py
