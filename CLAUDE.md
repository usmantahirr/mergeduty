# Rules for the coding agent

For Today, role-specific queues, reviewer workflows or notifications, read [docs/DAWN.md](docs/DAWN.md) first. It records DW-1 through DW-5, the audit evidence, decisions, regression scenarios and remaining integration boundaries.

This repo is a generic, open-source product. It will be copied into a company's private cloud, where another
model (often Sonnet) extends it. Keep it simple enough that a mid-size model can change it safely.

## Rules

1. **No company data, ever.** No real names, emails, chat IDs, repo paths, hostnames, tokens, ticket keys or
   internal URLs in code, tests, fixtures, docs or commit messages. Use `sample-data/` (Ada, Bo, Cy, Dee, Eli,
   Fay, Gus, Hal, Ivy; manager Max; `example.com`).
2. **`domain/` is pure.** It never imports `integrations/`, `services/`, `db/` or `api/`, and never reads the
   clock directly (time is passed in). All decisions live there and are unit-tested.
3. **Facts in code, words from the model.** Destroys, replacements, areas, environments, missing fields and the
   rotation are computed and tested. The LLM only writes summary line 1 and the hint sentence. If it's off or
   fails, everything still renders from templates.
4. **Never block a merge.** Assign, label, comment and notify only. No approvals, no failing statuses, no edits
   to approval rules or CODEOWNERS in GitLab.
5. **Every change names its requirement IDs** from `docs/PRD.md` and adds the acceptance test listed there. If
   something is unclear, add an `OPEN:` line to the PRD instead of guessing.
6. **Keep it simple.** One app container plus Postgres, FastAPI only on the backend, APScheduler. No queues, no Redis, no
   microservices, no new infrastructure without a PRD change.

## Stack

Backend: Python 3.12, uv, FastAPI, Pydantic v2, SQLAlchemy 2 + Alembic on PostgreSQL 16, APScheduler, Authlib
(Okta OIDC), slack-bolt (Socket Mode), python-gitlab, google-api-python-client, httpx, anthropic / boto3.
Quality: ruff, pyright, pytest, Hypothesis.

Frontend: Next.js App Router with `output: "export"` (served by FastAPI), TypeScript strict, Tailwind, shadcn/ui,
TanStack Query, Recharts, dnd-kit, cmdk. API types generated from FastAPI's OpenAPI with openapi-typescript.
No auth or business logic in the frontend.

## Layout

See `docs/ARCHITECTURE.md`. In short: `backend/src/mergeduty/{domain,services,integrations,api,db}`, `web/`,
`sample-data/`, `deploy/` (Dockerfile, docker-compose files, Caddyfile).

## How to work

- One milestone from `docs/BUILD-PLAN.md` per session.
- Write the PRD's acceptance test first, then the code. Run `make check` before every commit.
- New integration: one file in `integrations/` with a real class and a `Fake` class, chosen in config.
- New setting: add it to `config.py` with a default and document it in `docs/ARCHITECTURE.md`.
- All user-facing text (comment, DM, email) lives in `domain/render.py` templates.
- Dashboard screens follow `docs/DASHBOARD.md`; reuse shadcn/ui components before writing new ones.

## Do not

- Add a dependency for something under 50 lines of code.
- Put business logic in routers, services, integrations or the frontend.
- Log tokens, MR bodies, ticket text or LLM prompts at info level.
- Call a real external service from tests.
