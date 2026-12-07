# Rules for the coding agent

This repo is a generic, open-source product. It will be copied into a company's private AWS-based cloud, where
another model (often Sonnet) extends it. Write code a mid-size model can extend safely.

## The five rules

1. **No company data, ever.** No real names, emails, chat IDs, repo paths, hostnames, tokens, ticket keys or
   internal URLs in code, tests, fixtures, docs or commit messages. Use the fake team and data in `sample-data/`
   (Ada, Bo, Cy, Dee, Eli, Fay, Gus, Hal, Ivy; manager Max; domain `example.com`).
2. **The core never imports an adapter.** `backend/src/mergeduty/core` holds the domain, the ports
   (`typing.Protocol`) and pure logic, with no I/O. Adapters live in `backend/src/mergeduty/adapters/` and are
   wired in `backend/src/mergeduty/wiring.py` from config. A company adds an adapter; it never edits the core
   to fit its systems.
3. **Facts in code, words from the model.** Destroys, replacements, areas, environments, missing fields and
   rotation are computed deterministically and unit-tested. The LLM only writes prose (summary line 1, the
   similar-MR hint) from facts it is given. If the LLM is off or fails, everything still renders.
4. **Never block a merge.** MergeDuty comments, assigns, labels and notifies. It never approves, never sets a
   failing status, never changes approval rules or CODEOWNERS in the Git host.
5. **Every requirement has an ID.** Work from `docs/PRD.md`. Each change names the IDs it implements and adds the
   acceptance test listed there. If a requirement is unclear, add an `OPEN:` line to the PRD instead of guessing.

## Stack

Backend: Python 3.12, uv, FastAPI, Pydantic v2 (+ pydantic-settings), SQLAlchemy 2 (async) + Alembic,
PostgreSQL 16, Procrastinate (jobs and periodic tasks in Postgres), httpx, slack-bolt, python-gitlab,
google-api-python-client, anthropic / boto3 (Bedrock). Quality: ruff, pyright (strict on `core`), pytest,
Hypothesis.

Frontend: Next.js (App Router) with `output: "export"` (static), TypeScript strict, TanStack Query, shadcn/ui,
API client generated from FastAPI's OpenAPI with openapi-typescript. No business logic and no auth logic in the
frontend; sign-in is owned by the backend (or the company's ingress).

## Layout

```
backend/
  src/mergeduty/core/        domain types, ports (Protocols), rotation, assignment, facts, checklist,
                             summary, memory scoring, notification planner, render templates, prompts
  src/mergeduty/adapters/    gitlab, github (later), slack, smtp, ses, google_calendar, ics, jira,
                             review_artifact, llm_anthropic, llm_bedrock, llm_none, secrets_env, secrets_aws
                             and mock_* (the demo stand-ins: mock_gitlab, mock_chat, mock_calendar, mock_jira)
  src/mergeduty/api/         FastAPI routers: webhooks, chat interactions, dashboard API, auth, demo controls
  src/mergeduty/jobs/        Procrastinate tasks: tick, mr_process, reconcile, calendar_sync, backfill
  src/mergeduty/db/          SQLAlchemy models, Alembic migrations, seed loader
  tests/                     unit, property, contract, API
web/                         Next.js dashboard (static export)
sample-data/                 generator script + generated demo data
deploy/                      docker compose (local), AWS CDK or Terraform (later)
```

## How to work

- Start from the milestone in `docs/BUILD-PLAN.md`. One milestone per session.
- Write the PRD's acceptance test first, then the code.
- Run `make check` (ruff, pyright, pytest, web typecheck and lint) before every commit. Keep it green.
- New external system? Implement the Protocol in a new adapter module, wire it behind a config key, add a
  contract test in `tests/contracts/`. Do not touch `core`.
- New setting? Add it to `config.py` (Pydantic) with a default and a line in `docs/INTEGRATIONS.md`.
- Time: always through the `Clock` port and an IANA zone from config. Never `datetime.now()` in `core`.
- Message and comment copy lives in `core/render/` templates only.

## Do not

- Add a dependency for something under 50 lines of code.
- Put business logic in adapters, routers, jobs or the frontend.
- Log tokens, MR bodies, ticket text or LLM prompts at info level.
- Call a real external service from tests. Use the `mock_*` adapters or fakes.
