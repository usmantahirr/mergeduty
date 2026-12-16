# Architecture

## Portable internal pilot · A-2, A-8, O-3, DW-12

See [START-HERE.md](../START-HERE.md). The independent Python launcher selects a fake reader for rehearsal and the GitLab.com GET reader only for an explicit watch command. It never imports the demo runtime in either mode. A private pilot.toml holds the project ID, ordered pool, rotation start, timezone, holidays and individual absences. These settings are local to the pilot. The command accepts a token only through a hidden terminal prompt. The report and daily counts remain outside the application tree. This comparison covers reviewer pairs only. Automated polling, live dashboard ingestion and full shadow mode remain future work.

The demo launcher uses the packaged static export with a loopback-only, temporary sample instance. The runtime dependencies include httpx because the notification service imports its webhook client on startup. The transfer package is built from reviewed project sources with make handoff. The builder excludes environment files, private settings and runtime state. Rehearse on synthetic data before transferring. Never use a private checkout as the source for an external package.

## Target deployment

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
| Sign-in | Phase 1: MergeDuty accounts (invite link, argon2id password, optional TOTP), server-side session cookie, roles in MergeDuty. Phase 2: Authlib OIDC against Okta added behind the same `auth/provider.py` interface, people matched by email |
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
dnd-kit (moving duty along a row on the Rotation timeline, the pool order in Manage › People and pool, template parts), cmdk
(command palette), date-fns-tz. The API client is generated
from FastAPI's OpenAPI schema with `openapi-typescript`, so types stay in sync. No auth logic in the frontend: an
API call without a session returns 401 and the page redirects to `/auth/login`. Screens: `DASHBOARD.md`.

Rotation settings that shape the dashboard (stored with the rotation, edited in Manage › Rotation and hours):
`timeline_max_people` (default 10): Rotation opens as Timeline up to this many people in the pool and as List
above it; a person's own choice of view wins, and screens under 1024 px open List.

## Sign-in, phase 1 (own accounts)

`auth/provider.py` is the one sign-in interface: `PasswordProvider` now, `OidcProvider` (Okta) in phase 2. Rules
(link expiry, lockout, password strength) are in `domain/accounts.py`; hashing (argon2id), link tokens (stored as
SHA-256), TOTP (RFC 6238) and recovery codes in `auth/secrets.py`; accounts, links and sessions in
`services/accounts.py`, saved to their own file so a demo reset or an Undo never touches them. The session is a
server-side record behind an `HttpOnly`, `SameSite=Lax`, `Secure` cookie; changes also need the `X-CSRF-Token` header
matching the readable `mergeduty_csrf` cookie.

| Setting (`MERGEDUTY_…`) | Default | Meaning |
|---|---|---|
| `AUTH_MODE` | `dev` | `dev`: role switcher (demo only). `password`: phase 1 accounts. |
| `AUTH_STATE_FILE` | `backend/auth_state.json` | Accounts, links, sessions. |
| `BOOTSTRAP_ADMIN_EMAIL` | empty | With no admin who can sign in, a one-time setup link for this email is logged at start. Ignored once an admin exists. |
| `PUBLIC_URL` | `http://localhost:3000` | Base of invite, reset and setup links. |
| `COOKIE_SECURE` | `true` | Secure session cookie (browsers accept it on `http://localhost`). |
| `COMMON_PASSWORDS_FILE` | empty | A larger refused-password list, one per line; the built-in list otherwise. |
| `DEMO_PASSWORD` | `rotation-demo-2026` | With `DEMO_MODE` and `AUTH_MODE=password`, every sample person's password (DEMO.md). |

## Okta (phase 2)

Phase 1 runs on MergeDuty's own accounts (PRD Decisions, 8 Dec). Everything below applies once Okta is added.


- An Okta OIDC Web app: redirect URI `https://<host>/auth/callback`, sign-out redirect `https://<host>/`, scopes
  `openid profile email groups`, a `groups` claim filtered to the tool's groups.
- Group to role mapping in config, e.g. `mergeduty-managers → manager`, `mergeduty-engineers → engineer`,
  `mergeduty-admins → admin`; superseded 8 Dec: roles live in MergeDuty (engineer, manager, admin), access is granted
  in Okta, and a first sign-in creates an engineer (PRD section 14).
- People are matched to Okta users by email.
- Local and demo: a mock OIDC server container (`navikt/mock-oauth2-server`) runs the real login flow offline;
  sign in as any sample person. `AUTH_MODE=dev` skips OIDC for unit tests.
- If the company's proxy already signs people in, `AUTH_MODE=trusted-header` reads the user from a header.

## Integrations (each a small class with a Fake twin)

| File | Real | Notes |
|---|---|---|
| `gitlab.py` | python-gitlab, GitLab.com service account or group access token (Developer; `read_api` watching, `api` after take-over) | Poll open MRs updated since the last poll (no webhooks: GitLab.com can't reach the box); read approvals, diff stats, commits, labels (`CM Score n/5`, `review-effort`) and the existing bots' notes per docs/EXISTING-BOTS.md; set `reviewer_ids` and read back (older GitLab versions had bugs here); one sticky comment found by the marker `<!-- mergeduty:summary v1 -->`; read the Claude review bot's notes and inline discussions (by bot username) and their resolved state; read the plan JSON CI artifact if the pipeline produces one; read CODEOWNERS. Never approves. |
| `slack.py` | slack-bolt, Socket Mode | `slack_mode: app` (phase 2): DMs, channel post with mentions, buttons (hand over, take, request info, escalate), threads. |
| `slack_webhook.py` | httpx | `slack_mode: webhook` (PRD N-12): one POST of `{text, user, link}` to a Workflow Builder webhook. `HttpWebhookSender` and `FakeWebhookSender` (chosen by `DEMO_MODE`). Routing, links, backoff and the rate limit are in `domain/delivery.py`; sending and retries in `services/notify.py`. |
| `mail.py` | SMTP or SES | Plain text + simple HTML. |
| `gcal.py` | Calendar API `events.list` with `eventTypes=outOfOffice` | Credentials and calendar access come from the company. Holidays from an ICS URL. |
| `jira.py` | REST, read-only | Ticket key regex from config. |
| `llm.py` | Bedrock or Anthropic API, or off | Writes only summary line 1 and the hint sentence; everything else is computed. Returns None on any failure and the template is used. |

### Slack delivery modes (PRD N-11..N-16)

`slack_mode` is a rotation setting changed in Manage › Delivery (not an environment variable), default
`off`; the demo seeds `app`. Webhook URLs are stored with the state as secrets and only ever returned masked. Each
message records how it went out (`delivery`: app, webhook, email or dashboard); webhook POSTs are rows in
`deliveries` with their attempts, next try and error, retried by the scheduler (the demo clock) and listed on
Connections when they give up.

| Mode | DMs | Team channel posts | Buttons | Per-MR post |
|---|---|---|---|---|
| `app` | Slack app DM | Slack app post | Slack buttons | edited in place, updates in its thread |
| `webhook` | DM workflow (`user` = member ID) | channel workflow | links to `/mr?id=…&action=…` | sent once, updates are new posts |
| `off` | email, plain text | dashboard only | links in the email | dashboard only |

## Deployment

Local: Docker Compose. AWS: one EC2 machine built by Terraform, Postgres on its own encrypted volume, secrets in
SSM Parameter Store, no SSH (SSM only), nightly backups to S3, deploys from GitLab CI through SSM. About $15 a
month. Full detail, Terraform layout, variables and the first-deploy steps: `DEPLOYMENT.md`.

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

## Phase 0 (UI first, now)

Until the UI is signed off there is no database, no scheduler and no integration. `backend/` is a thin FastAPI app
over `sample-data/out/`:

- `domain/` is the real, tested logic (rotation, plan facts and risk, checklist, review-bot parser, owners, hints,
  metrics, render). It carries over unchanged.
- `services/state.py` holds the demo state in memory and saves it to `backend/demo_state.json` (the database later).
  `services/ops.py` runs actions; `services/views.py` builds the API shapes in `schemas.py`.
- `auth.py`: `AUTH_MODE=dev` reads the role and person from `X-MergeDuty-Role` / `X-MergeDuty-User`, set by the
  dashboard's role switcher. Every route checks a permission from `domain/roles.py`.
- Actions accept `preview: true` (run on a copy, return who would be notified) and return an undo token (30 s).
- Live updates: the dashboard polls `/api/version` every 3 s; SSE replaces this with the real backend.

Settings (env, prefix `MERGEDUTY_`): `SAMPLE_DIR`, `STATE_FILE`, `WEB_DIR` (static build served at `/`),
`DEMO_MODE` (default true), `AUTH_MODE` (`dev`), `CORS_ORIGINS`, `UNDO_SECONDS` (30).

GitLab.com (DEPLOYMENT.md, GitLab): `GITLAB_URL` (`https://gitlab.com`), `GITLAB_CREDENTIAL`
(`group_access_token` or `service_account`; `personal_token`, read-only, for a pilot only and flagged on
Connections), `GITLAB_POLL_SECONDS` (120), `GITLAB_WEBHOOKS` (false; Merge request and Note events are optional
and need a public endpoint). The pure
polling decisions (`updated_after` overlap, ETag cache, 429 back-off with `Retry-After`, `approval_state` with a
fallback to `approvals`, `read_api` vs `api`) live in `domain/gitlab_poll.py`.

Existing bots (EXISTING-BOTS.md §4), all lists or patterns, never hard-coded: `BOTS_REVIEWER_USERNAMES`,
`BOTS_CM_USERNAMES`, `BOTS_CODE_REVIEW_USERNAMES`, `BOTS_CM_SCORE_LABEL` (`CM Score (\d)/5`),
`BOTS_EFFORT_LABEL_SCOPE` (`review-effort`), `BOTS_SUMMARY_MARKER`, `BOTS_SHA_MARKER`, `SIZE_LIMITS`
(`[50, 250, 1000]` changed lines for S/M/L/XL), `TWO_SYSTEMS_WINDOW_MINUTES` (2). Plan-summary bot (§8):
`PLAN_SUMMARY_USERNAMES`, `PLAN_SUMMARY_HEADING` (`Terraform plan summary`), `PLAN_SUMMARY_JSON_MARKER` (optional,
read first), `PLAN_SUMMARY_ENVIRONMENTS` (the note's names to Settings environments, JSON, default
`{"DEV": "dev", "STAGING": "staging", "PROD": "prod"}`) and `PLAN_SUMMARY_PROD_LIKE` (`["prod"]`); parsed in
`domain/plan_summary.py`. Reading them is pure:
`domain/bots.py`. Each repo has a `mode` (`watching` by default, `taken_over` after a manager's Take over), and
the rotation has `tone_emoji` (false). Repos also carry `pilot` and `plan_job` (no plan job: destroys are
estimated with that reason). Notes: the latest raw body per bot per MR is stored with the parser version
(`services/bots.py`), deleted 30 days after the MR closes; `make reparse-bots` re-reads them without GitLab. Sample data for all of this: `sample-data/generate_bots.py` writes
`out/bots.json` without touching the other sample files.

Run: `make install`, then `make dev` (API :8000, dashboard :3000 with Turbopack; it warms every route once after start, `make dev-warm` alone). Navigation timings and bundle sizes: `docs/PERFORMANCE.md`. `make check` runs the OpenAPI export, lint,
typecheck and tests.

## Dawn workflow state · DW-1 to DW-5

See [Dawn](DAWN.md) for role boundaries and acceptance scenarios. The demo uses the existing versioned state store and simulated clock. Rotation setting `secondary_max_open` defaults to 8 (1–500). It controls the manager relief proposal independently of the on-duty overflow limit. The setting is editable in Manage › Rotation and hours. Existing saved states load with defaults for confirmations, alert revisions, question fingerprints and buffered routine assignments. Previews collect recipients and details on a copy without contacting webhooks. No extra service is required.
