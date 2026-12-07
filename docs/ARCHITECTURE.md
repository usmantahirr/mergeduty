# Architecture

One container on one machine. FastAPI is the only backend. The dashboard is a Next.js app built to static files
and served by FastAPI, so the browser talks to one origin. Okta (any OIDC provider) handles sign-in.

```
                         ┌──────────────────────── one machine (docker compose) ─────────────────────────┐
 Browser ── HTTPS ──►    │  mergeduty container                                                          │
 (Okta sign-in)          │   FastAPI                                                                     │
                         │    /            dashboard (Next.js static export)                             │
                         │    /api/*       JSON API for the dashboard (+ /api/events live updates)       │
                         │    /auth/*      OIDC login, callback, logout (Authlib)                        │
                         │    /webhooks/*  optional GitLab webhooks (polling works without them)         │
                         │   APScheduler   08:45 daily run · GitLab poll every 2 min · calendar 30 min   │
                         │   Slack bot     Socket Mode (outbound only)                                   │
                         │                                                                               │
                         │  postgres container (or RDS)   data volume, nightly dump to S3                 │
                         └───────────────────────────────────────────────────────────────────────────────┘
        outbound only: GitLab API · Slack · SMTP/SES · Google Calendar · Jira · LLM (Bedrock or Anthropic) · Okta
```

The only inbound traffic is the dashboard. GitLab is polled (webhooks are optional), Slack uses Socket Mode, and
everything else is an outbound call. The network setup is one HTTPS route.

## Backend (Python 3.12)

| Piece | Choice |
|---|---|
| Web framework | FastAPI, Pydantic v2, pydantic-settings |
| Database | PostgreSQL 16 via SQLAlchemy 2 + Alembic. A container on the same machine by default; RDS if the company prefers (same code, different URL). |
| Scheduling | APScheduler inside the app, time zone per rotation (Europe/Amsterdam default). A Postgres advisory lock makes each run happen once, even with two app copies or after a restart. |
| Sign-in | Authlib OIDC (authorization code + PKCE) against Okta; server-side session cookie; roles from the Okta `groups` claim |
| Live updates | Server-Sent Events at `/api/events` (queue changed, day reassigned, new MR) |
| Integrations | `python-gitlab`, `slack-bolt` (Socket Mode), `google-api-python-client`, `httpx` (Jira), `anthropic` or `boto3` (Bedrock), SMTP or SES |
| Quality | uv, ruff, pyright, pytest, Hypothesis for the rotation |

### Code layout

```
backend/src/mergeduty/
  main.py            FastAPI app, serves the web build, starts the scheduler and the Slack bot
  config.py          settings from env + config.yaml
  auth.py            OIDC login/callback/logout, session, role checks (dev mode: fake login)
  db/                models.py, migrations/, seed.py (loads sample-data/out)
  domain/            pure logic, no I/O, fully unit-tested:
                     rotation.py, assignment.py, plan_facts.py, checklist.py, summary.py,
                     hints.py, metrics.py, render.py (comment, DM and email text)
  services/          orchestration: process_mr.py, daily_run.py, poll.py, calendar_sync.py, escalate.py
  integrations/      gitlab.py, slack.py, mail.py, gcal.py, jira.py, llm.py
                     each has a Fake class in the same file, chosen by config (used by the demo and tests)
  api/               routers: today, rotation, mrs, metrics, people, owners, repos, settings, audit, events, demo
web/                 Next.js (App Router, output: "export"), TypeScript
```

The one architecture rule: `domain/` never imports from `integrations/`, `services/` or `db/`. Services load data,
call the domain, then call integrations.

## Frontend

Next.js App Router with `output: "export"`, TypeScript strict, Tailwind + shadcn/ui, TanStack Query, Recharts,
dnd-kit (drag and drop on the calendar and pool), cmdk (command palette), date-fns-tz. The API client is generated
from FastAPI's OpenAPI schema with `openapi-typescript`, so types stay in sync. No auth logic in the frontend: an
API call without a session returns 401 and the page redirects to `/auth/login`. Screens: `DASHBOARD.md`.

## Okta

- An Okta OIDC Web app: redirect URI `https://<host>/auth/callback`, sign-out redirect `https://<host>/`, scopes
  `openid profile email groups`, a `groups` claim filtered to the tool's groups.
- Group to role mapping in config, e.g. `mergeduty-managers → manager`, `mergeduty-engineers → engineer`,
  `mergeduty-admins → admin`; anyone else signed in → viewer (or no access, configurable).
- People are matched to Okta users by email.
- Local and demo: a mock OIDC server container (`navikt/mock-oauth2-server`) runs the real login flow offline;
  sign in as any sample person. `AUTH_MODE=dev` skips OIDC for unit tests.
- If the company's proxy already signs people in, `AUTH_MODE=trusted-header` reads the user from a header.

## Integrations (each a small class with a Fake twin)

| File | Real | Notes |
|---|---|---|
| `gitlab.py` | python-gitlab, project access token (Developer, `api`) | Poll open MRs updated since the last poll; set `reviewer_ids` and read back (older GitLab versions had bugs here); one sticky comment found by the marker `<!-- mergeduty:summary v1 -->`; read the Claude review bot's notes and inline discussions (by bot username) and their resolved state; read the plan JSON CI artifact if the pipeline produces one; read CODEOWNERS. Never approves. |
| `slack.py` | slack-bolt, Socket Mode | DMs, channel post with mentions, buttons (hand over, take, request info, escalate). |
| `mail.py` | SMTP or SES | Plain text + simple HTML. |
| `gcal.py` | Calendar API `events.list` with `eventTypes=outOfOffice` | Credentials and calendar access come from the company. Holidays from an ICS URL. |
| `jira.py` | REST, read-only | Ticket key regex from config. |
| `llm.py` | Bedrock or Anthropic API, or off | Writes only summary line 1 and the hint sentence; everything else is computed. Returns None on any failure and the template is used. |

## Deployment

**Image:** one multi-stage Dockerfile: Node builds `web/`, then a slim Python image holds the backend and the
static build. Runs as a non-root user; `/data` is a volume.

**Machine:** any Linux VM with Docker. On AWS, one EC2 `t4g.small` (2 GB, enough for the app and Postgres), Amazon
Linux with automatic security updates, an EBS volume for the database. About $12 to $18 a month with backups, or
nothing extra on a host the company already runs. RDS instead of the Postgres container adds about $15. TLS and the public route come from the company's load balancer or proxy; on a standalone box, a Caddy
container in the compose file handles certificates.

**Backups:** nightly `pg_dump` to S3 (30 days kept) plus daily EBS snapshots. Restore is tested in milestone 10.

**GitLab CI:**
1. `test`: ruff, pyright, pytest, web typecheck and lint.
2. `build`: docker build, push to the GitLab container registry.
3. `deploy` (main only): SSH to the machine, `docker compose pull && docker compose up -d`, then check `/health`.

**Config on the machine:** `config.yaml` (repos, rotation, rules) and an `.env` with secrets (GitLab token, Slack
tokens, Okta client secret, SMTP, calendar credential path, LLM key). Never in the image or the repo.

## Reliability

Simple, but it has to keep working when nobody is watching it.

| Risk | How it's handled |
|---|---|
| App crashes or the machine reboots | Docker `restart: unless-stopped`, a health check, and on start-up a **catch-up**: if today's 08:45 run hasn't been recorded, it runs now; the poll picks up any MR missed while down. |
| A job runs twice (restart, two copies) | Every run takes a Postgres advisory lock and records a run key (`daily:<rotation>:<date>`); every message has a dedupe key; the sticky comment is edited, never re-posted. |
| GitLab, Slack or Google is down | Calls retry with backoff; a failed MR is retried on the next 2-minute poll; the daily message is retried for 2 hours, then the manager is told on the dashboard. |
| A webhook is missed | Polling is the source of truth; webhooks, if enabled, only make it faster. |
| LLM is slow, down or says something odd | The comment renders from facts and templates; LLM output is length-checked and plain text only. |
| Bad deploy | Images are tagged by commit; rollback = deploy the previous tag. Migrations are additive; destructive changes ship in two releases. |
| Data loss | Nightly dump to S3 + daily snapshots; worst case one day of decisions, which the poll can rebuild from GitLab. |
| Clock and daylight saving | All schedules use the rotation's IANA zone; the 08:45 run is keyed by local date, so it fires once per day. |
| Someone notices it's broken | `/health` checks the DB, the scheduler's last run and the Slack connection; an alert (Slack message to the manager or a CloudWatch alarm) fires if the 08:45 run or the poll hasn't succeeded in time. |

**Handover to the company:** the same image runs on the company's container platform (ECS, Kubernetes or a VM)
with an external Postgres. It is safe to run two copies: the advisory lock keeps scheduled work single, and Slack
Socket Mode spreads events across connections. No code change, only config.

## Local

`docker compose up` runs `mergeduty` (with `DEMO_MODE=true`, fake integrations, seeded sample data), `postgres`, `mock-oidc`
(sign in as any sample person) and `mailpit` (shows the emails). Open http://localhost:8000.
