# MergeDuty (working name)

For the portable ZIP (the default transfer) or approved read-only Git updates, start with [START-HERE.md](START-HERE.md). The dashboard uses synthetic data. A separate read-only command compares one GitLab.com project's current reviewer sets against a locally configured rotation. Only run it on the authorised internal laptop.

For the current Today experience, see the [Dawn workflow handoff](docs/DAWN.md) and [illustrated usefulness audit](design/usefulness/MergeDuty-Audit.html).

A daily merge-request rotation for teams that review a lot of incoming changes. Each working day one engineer is
**on duty** and one is the **backup**. MergeDuty assigns every new merge request, tells the right
people at the start of the day, writes a short summary on each MR for the approver, warns when an MR is missing
information, remembers how similar MRs were decided, and gives the manager a dashboard to run the rotation.

It is built to be **generic and open source**: one FastAPI app with a Next.js dashboard, PostgreSQL, Okta (OIDC)
sign-in, deployed as one container on one machine for a few dollars a month. Everything company-specific (Okta
app, GitLab address and token, Slack workspace, calendar credentials, LLM endpoint) is configuration. A company
forks it, adds its adapters and config inside its own cloud, and no company data ever lives in this repo.

## Why

Teams that own a shared repo get a steady stream of MRs from other teams. Without a named owner per day, MRs wait,
people chase each other, and the approver opens each MR without context. Existing tools either assign a reviewer
silently (nobody notices) or only send reminders (nobody owns the queue). MergeDuty does the whole loop:
**own, notify, summarise, check, learn, measure.**

## Features (v1)

| Feature | What it does |
|---|---|
| Rotation | One person on duty + one backup per working day, round-robin, holidays and out-of-office aware, fair by load |
| Assignment | New or ready MR gets the person on duty as reviewer; author is never their own reviewer |
| Notifications | 08:45 (configurable) chat DM, channel mention and email with the open queue and what needs attention first |
| Approver summary | One sticky comment per MR, at most 5 lines: what it does, which areas and environments, destroys or replacements |
| Minimum-information check | Checklist of required fields; warns, never blocks; ticks itself off as the author fixes things |
| Learning memory | Records each decision; shows a 2-line hint when a new MR resembles a decided one |
| Escalation | One button: requester + area owners are pulled in, the summary goes with it |
| Dashboard | Calendar, live queue, metrics, owners editor, reassign / swap / out-of-office, audit log; SSO |
| Multi-repo | Each repo has its own pool, rules and owners, or shares a rotation |

## Docs

- [docs/PRD.md](docs/PRD.md): requirements with IDs and acceptance checks (the source of truth)
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): stack, Okta, integrations, deployment, reliability
- [docs/DASHBOARD.md](docs/DASHBOARD.md): the dashboard screens and their design
- [docs/ROTATION.md](docs/ROTATION.md): the rotation algorithm and its edge cases
- [docs/DATA-MODEL.md](docs/DATA-MODEL.md): tables
- [docs/UX.md](docs/UX.md): chat messages, MR comment, dashboard screens
- [docs/SECURITY.md](docs/SECURITY.md): secrets, prompt injection, retention
- [docs/BUILD-PLAN.md](docs/BUILD-PLAN.md): demo-first milestones, one AI-assisted session each
- [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md): Docker locally, Terraform on AWS, CI deploys, backups, first super admin
- [docs/MESSAGE-TEMPLATES.md](docs/MESSAGE-TEMPLATES.md): Slack and email templates, field sources, Slack limits, rules for changing them
- [docs/DEMO.md](docs/DEMO.md): the local demo, mock services and the 7-minute script
- [sample-data/](sample-data/): deterministic generator and the generated demo data
- [docs/LANDSCAPE.md](docs/LANDSCAPE.md): existing tools compared, and what we copy
- [CLAUDE.md](CLAUDE.md): rules for the coding agent

## Status

Phase 0 (UI first): the whole dashboard runs against a thin FastAPI app over `sample-data/`, with no database
and no integrations. Domain logic in `backend/src/mergeduty/domain/` is real and tested; messages go through the
template engine; actions change an in-memory demo state saved to `backend/demo_state.json`.

```bash
make install   # uv sync + pnpm install
make dev       # API on http://localhost:8000, dashboard on http://localhost:3000
make check     # OpenAPI export + client, lint, typecheck, tests, template checks
```

Open [demo sign-in](http://localhost:3000/sign-in) to choose the manager, on-duty engineer, backup or another account.
Demo controls include the clock, sample MRs, absences and reset. Managers can inspect simulated delivery in Manage → Chat preview.
For a [standalone local preview](docs/DEPLOYMENT.md#local-verification), `make preview` builds the dashboard, runs the export smoke check and serves the UI and API together on loopback.

## Licence

MergeDuty is licensed under the Apache License 2.0 ([LICENSE](LICENSE)).

Third-party code copied into this repo is listed in [THIRD_PARTY.md](THIRD_PARTY.md). `web/src/components/animate-ui/` is MIT + Commons Clause (its `LICENSE.md` is in that folder): it may be used and redistributed with MergeDuty, not sold on its own.
