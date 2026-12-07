# Architecture

## Shape: ports and adapters

```
            Git host        Chat         Email      Calendar      LLM        Tickets     Review artifact
              │              │             │           │           │            │              │
        ┌─────▼──────────────▼─────────────▼───────────▼───────────▼────────────▼──────────────▼─────┐
        │                                   adapters (one package each)                              │
        └─────┬──────────────────────────────────────────────────────────────────────────────────────┘
              │ implements ports
        ┌─────▼──────────────────────────── core (pure Python, no I/O) ─ ───────────────────────────┐
        │ rotation · assignment · facts (plan, areas, envs) · checklist · summary · memory scoring │
        │ notifications planner · escalation · metrics · render (templates)                       │
        └─────▲─────────────────────────────────────────────────────────────────────────────────────┘
              │ calls
        ┌─────┴──────────── backend api + worker ─────────────┐        ┌──── web (Next.js) ────┐
        │ webhooks · chat interactions · REST API    │◄──────►│ React dashboard │
        │ jobs (procrastinate): tick, reconcile, sync│        └──────────────────┘
        └─────┬──────────────────────────────────────┘
              │
         PostgreSQL (state, events, memory, audit, job queue)
```

The core is pure functions over data plus port interfaces. It decides; the server and adapters do I/O. This is
what lets a company swap GitLab Cloud for its own GitLab, Slack for another chat, Okta for any OIDC IdP, the
public Anthropic API for an internal LLM gateway, without touching the logic.

## Ports (full signatures in INTEGRATIONS.md)

| Port | Job | Default adapters |
|---|---|---|
| `GitHost` | read MRs, diffs, pipelines, artifacts, CODEOWNERS; set reviewers, labels; create/edit one comment | `gitlab` (v1), `github` (later), `fake` |
| `ReviewArtifact` | read the AI code-review result for an MR (from a CI artifact or an MR comment) | `ci-artifact-json`, `mr-comment-marker`, `fake` |
| `PlanSource` | read `terraform show -json` output for the MR's pipeline | `ci-artifact`, `fake` |
| `Chat` | DM, channel post with mentions, interactive buttons, home tab | `slack`, `fake` |
| `Mailer` | send email (plain text + simple HTML) | `smtp`, `fake` |
| `Calendar` | out-of-office ranges per person, holidays | `google-calendar`, `ics` (holidays, OOO feed), `fake` |
| `Tickets` | read a ticket by key: title, status, body, links | `jira`, `fake` |
| `Llm` | complete a bounded prompt to a JSON schema | `anthropic`, `bedrock`, `openai-compatible`, `none` |
| `Embeddings` | optional text vectors for memory similarity | `none` (default), `openai-compatible`, `bedrock` |
| `Identity` | OIDC sign-in, group → role mapping, optional people sync | `oidc`, `dev-local` |
| `Secrets` | resolve a secret reference | `env`, `file`; companies add theirs |
| `Clock` | now, in a time zone | `system`, `fake` |

## Flows

**MR opened / ready** → webhook verified → event stored (idempotent by delivery ID) → job `mr.process`:
1. Load MR, diff paths, pipeline. Ignore if rules say so (R-5).
2. Assignment decision (core) → set reviewer + label (adapter) → record assignment.
3. Gather facts: plan JSON → changes; paths → areas, envs; review artifact → findings; ticket → status, body.
4. Checklist (core rules, optional LLM judgement) → missing fields.
5. Memory search → best hint above threshold.
6. Summary line 1 from LLM (facts in, ≤ 160 chars out) or the MR title.
7. Render the sticky comment (core) → create or edit (adapter, found by a hidden marker).
8. Notify assignee (batched) and author coaching if fields are missing.

**New commit / new pipeline / ticket changed** → `mr.process` again; steps 2 and 8 are skipped unless the
reviewer changed or the missing set changed.

**Daily** (the worker ticks every minute; the core decides when each rotation's notify time is due, in its zone) → compute today's pair (core) → re-assign carry-over MRs
(A-4) → send DMs, channel post, emails.

**Reconcile** every 10 min → list open MRs per repo → run `mr.process` for any not processed since their last
update. Covers lost webhooks and patchy reviewer data in GitLab webhooks.

**Calendar sync** every 30 min (or push notifications where the company allows) → OOO ranges → recompute days
(ROT-10).

**Decision capture** → approval webhooks, chat buttons, dashboard → `decision` rows → memory record on close.

## Stack choices and why

| Choice | Why |
|---|---|
| Python 3.12 backend (FastAPI, Pydantic v2, SQLAlchemy 2, Alembic) | The team works in Python; typed with pyright, so a mid-size model extends it safely. |
| Procrastinate (jobs in Postgres) | Queues, retries and periodic ticks without Redis, SQS or Celery. |
| PostgreSQL (RDS in AWS) | One store for state, events, audit, jobs and memory (pgvector). See DEPLOYMENT.md. |
| Next.js static export + TanStack Query + shadcn/ui | Fast dashboard served from S3/CloudFront; no server, no business logic, typed client generated from OpenAPI. |
| slack-bolt (HTTP or Socket Mode) | Socket Mode needs no public URL inside a corporate network. |
| Ports as `typing.Protocol` | Adapters are swappable without inheritance; the core stays pure. |

Note: interface signatures in INTEGRATIONS.md are written in TypeScript-like notation for brevity; implement them
as Python `Protocol` classes with Pydantic models for the data types.

## Deployment profiles

| Profile | Use |
|---|---|
| `local` | docker compose: api, worker, web, Postgres, Mailpit; `mock_*` adapters; seeded sample data; demo controls (DEMO.md). |
| `demo` | real Slack test workspace + gitlab.com test project; `llm: anthropic` or `none`. |
| `company` | AWS (DEPLOYMENT.md): ECS Fargate, RDS, S3 + CloudFront, Secrets Manager, SES, Bedrock; OIDC to the company IdP. |

Everything a company changes is in `config/*.yaml`, environment variables and (if needed) one new adapter package.
