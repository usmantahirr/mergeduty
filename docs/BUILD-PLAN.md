# Build plan

## Phase 0: UI first (now)

Decided 7 Dec: finish the whole UI before the real backend. Until the UI is signed off:
- `web/`: Next.js (App Router, TypeScript, Tailwind, shadcn/ui), reusing components from React Bits and BoardUI
  where they fit (copied in through their CLI; licences recorded in `THIRD_PARTY.md`).
- `backend/`: a thin FastAPI app that serves `sample-data/out/*.json` as the API the real backend will have.
  No database, no integrations, no scheduler. Actions (hand over, reassign, request info, escalate) change an
  in-memory copy saved to `backend/demo_state.json`; `POST /api/demo/reset` restores it.
- Sign-in: a dev role switcher (engineer, manager, admin; PRD section 14). Okta comes later.
- The API shapes are the contract for the real backend: typed with Pydantic, exported as OpenAPI, and the
  frontend client is generated from it.

Then the milestones below replace the JSON layer with Postgres and the real integrations, without changing the UI.

Milestones 1 to 7 produce the local demo (`DEMO.md`): fake integrations, mock Okta, sample data, full dashboard.
Milestones 8 to 10 connect the real systems and deploy. Each milestone is one focused session and ends with
`make check` green and something you can open in the browser.

| # | Milestone | Requirement IDs | Done when |
|---|---|---|---|
| 1 | Skeleton: `backend/` (uv, FastAPI `/health`, config, SQLAlchemy + Alembic on Postgres, APScheduler started), `web/` (Next.js static export, Tailwind, shadcn/ui, layout shell with sidebar and dark mode), one Dockerfile, `docker-compose.yml` (mergeduty, postgres, mock-oidc, mailpit), `Makefile` (`up`, `check`, `seed`) | O-5, O-6 | `make up` → dashboard shell at localhost:8000 |
| 2 | Okta sign-in: Authlib OIDC against mock-oidc, session, roles from the groups claim, `AUTH_MODE=dev` and `trusted-header`; DB models (DATA-MODEL.md); seed loader for `sample-data/out/` | D-1, P-1, P-2 | Sign in as Max (manager) and as Ada (engineer); seeded data in the DB |
| 3 | Domain: rotation (with Hypothesis tests and ROTATION.md edge cases), assignment, plan facts, review-bot comment parser (B-1..5), checklist, summary and message rendering, hints, metrics | ROT-1..7, ROT-10, A-1..6, S-2..6, C-1..5, L-3..5, M-1..5 | Unit tests pass; checklist output equals `expected_missing` for every sample MR |
| 4 | Services with fake integrations: process MR, poll, daily 08:45 run, overflow, carry-over, handover, escalation, request info, author coaching; fake Slack page, fake GitLab MR page, Mailpit email | N-1..7, E-1..5, ROT-5, O-1..3 | Demo controls: jump to 08:45 → DMs, channel post and emails appear |
| 5 | Dashboard part 1: Today, MR drawer, live updates (SSE), command palette, demo controls panel | D-2, D-7 | Demo script steps 1 to 6 work in the browser |
| 6 | Dashboard part 2: Rotation calendar with drag-and-drop reassign and swap, People and pool, Owners (CODEOWNERS import + portal overrides + path tester), Settings, Audit log, My duty | D-3, D-4, D-6, P-3..6, R-1..5, ROT-6, ROT-9 | Manager drags Bo onto Thursday; Bo's fake DM arrives; audit row written |
| 7 | Dashboard part 3: Insights (all charts, launch marker, before/after), CSV export, wallboard | D-5, D-8, M-1..6 | Demo script step 7; headline chart shows ~21 h → ~1.4 h |
| 8 | Real integrations: GitLab (token, poll, reviewers with read-back, sticky comment, Claude bot notes and discussions, plan artifact, CODEOWNERS), Slack Socket Mode, SMTP/SES, Google Calendar OOO + ICS holidays, Jira, LLM (Bedrock / Anthropic / off) with injection guards | A-1, A-8, N-1, ROT-4, S-3, C-2, SECURITY | Against a free gitlab.com project and a Slack test workspace, a real MR gets a reviewer, comment and DM |
| 9 | Phase 2, real Okta (after the pilot): config for an Okta OIDC app, group mapping, sign-out; shadow mode | D-1, O-3 | Sign-in against an Okta developer org |
| 10 | Destroy watch and roles: risk rules (protected types, patterns, prod), diff fallback, instant alerts, Critical tick on decisions, Team overview screen, roles and permission checks on every route, super admin bootstrap, team lead read-only view, Monday digest | RK-1..7, AC-1..5, MI-1..4 | A Critical fixture alerts at once; an engineer gets 403 on pool edits |
| 11 | Terraform module + demo env (EC2, EBS, S3, SSM, IAM, SG, alarm, cloud-init), deploy.sh with rollback, backup.sh and restore.sh | DEPLOYMENT.md | `terraform apply` in a sandbox account, then sign in as the super admin |
| 12 | Ship it: production compose (+ optional Caddy), tested restore, catch-up on start, alerts, GitLab CI (test, build, push, deploy over SSH), health check, log hygiene test | O-4, ARCHITECTURE "Deployment" | Pipeline deploys to a test VM and `/health` is green |

**Demo ready after milestone 7.** Milestone 10 can join the demo too (Team overview is part of it).

## Session prompt (paste into the coding agent each time)

```
Read CLAUDE.md, docs/PRD.md, docs/ARCHITECTURE.md and docs/BUILD-PLAN.md (and docs/DASHBOARD.md for UI work).
Implement milestone <N> only. Requirement IDs: <ids>.
Write the acceptance tests first, then the code. Keep domain/ pure. Use sample-data/out/ for data.
Run make check. Stop and list OPEN questions instead of guessing.
End with: what changed, which IDs are done, what the next milestone needs.
```

## Reusing the proof of concept

A proof of concept already talks to GitLab, Jira and Slack through their APIs, reads the Claude bot's review
comments and sends Slack messages. It stays inside the company; don't copy it here. In the company cloud:

1. Compare the POC's GitLab, Jira and Slack code with `integrations/gitlab.py`, `jira.py`, `slack.py`. Where the
   POC handles a company-specific detail (bot username, comment format, Jira fields, Slack workspace quirks),
   move that logic into the matching integration class. Keep the class's method names so the rest of the app
   doesn't change.
2. Point the review-bot parser (B-2) at the real bot comment format; add 3 to 5 real (anonymised) comments as
   test fixtures inside the company repo only.
3. Retire the POC's own notification loop once milestone 8 runs in shadow mode next to it for a week and the
   messages match.

## Moving into the company cloud

1. Copy the repo in. Put `config.yaml` and `.env` on the machine only.
2. Switch integrations from Fake to real in config; create the Okta app and map groups to roles.
3. Give the app a GitLab project access token, a Slack app (Socket Mode), calendar access, a Jira read token,
   and an LLM endpoint (Bedrock in the company account).
4. Point the GitLab CI deploy job at the company VM. Two weeks in shadow mode, then switch on.
