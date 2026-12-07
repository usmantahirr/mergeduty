# Build plan

Demo first: milestones 0 to 9 produce the local demo in `DEMO.md` with sample data and mock services. Milestones
10 onward add the real adapters and AWS. Each milestone fits one focused session with a mid-size model and ends
with `make check` green and a command that shows it working.

## Track A: local demo

| # | Milestone | Requirement IDs | Done when |
|---|---|---|---|
| 0 | Skeleton: `backend/` (uv, FastAPI `/health`, Pydantic settings, SQLAlchemy async + Alembic, Procrastinate worker, ruff, pyright, pytest), `web/` (Next.js static export, shadcn/ui), `deploy/docker-compose.yml` (db with pgvector, api, worker, web, mailpit), `Makefile` (`up`, `check`, `seed`) | O-5, O-6 | `make up` → `/health` ok, web loads |
| 1 | Core types, ports (Protocols), Clock, all `mock_*` adapters reading `sample-data/out/` | — | Contract tests pass against mocks |
| 2 | Rotation engine (pure) with Hypothesis property tests and the edge cases in ROTATION.md | ROT-1..4, 7, 8, 10 | 4-week fairness property passes; matches `day_plans.json` for the post-launch weeks |
| 3 | DB models + migrations (DATA-MODEL.md); seed loader that imports `sample-data/out/` | ROT-10, D-6 | `make seed` loads 244 MRs, 22 people, holidays, OOO |
| 4 | Facts and checks: plan facts, area/env rules, checklist rules, declared-vs-actual destroys (no LLM) | S-4..6, C-1..5 | Each MR's checklist equals its `expected_missing` in the sample data |
| 5 | Renderers: sticky comment, DM, channel post, email (snapshot tests against UX.md) | S-1..3, S-7, S-8, N-2, N-7 | Snapshots match |
| 6 | MR pipeline job (process → assign → facts → check → comment → notify) + tick job (08:45 daily send) + reconcile; ignore rules; idempotency; overflow | A-1..6, A-8, R-5, N-1, N-5, N-6, O-1, O-2 | `make simulate-week` prints a week of assignments and messages |
| 7 | Mock GitLab page, mock chat page (person switcher, buttons), Mailpit wiring, demo controls (clock, inject, OOO, reset) | DEMO.md, ROT-5, N-3, E-1..5 | Demo script steps 2 to 6 work end to end |
| 8 | Dashboard: dev login with roles, Today, Calendar, People & pool, Owners editor (CODEOWNERS import + portal overrides), Repos & settings, MR detail, Audit | D-1..4, D-6, D-7, P-1..6, R-1..4 | Playwright: manager reassigns a day and the mock chat shows the DMs |
| 9 | Metrics views + Metrics screen + CSV; memory records from history + similarity hint + feedback | M-1..6, D-5, D-8, L-1..7 | Demo script step 7 works; the open "similar-to-past" MR shows its hint |

**Demo ready after milestone 9.**

## Track B: real systems and AWS

| # | Milestone | Requirement IDs | Done when |
|---|---|---|---|
| 10 | GitLab adapter (python-gitlab + webhook verify/parse, read-back after setting reviewers); contract test against a free gitlab.com test project | R-1, O-1, A-1 | Real MR in a test project gets reviewer + sticky comment |
| 11 | Slack adapter (Bolt, HTTP + Socket Mode, App Home), SMTP and SES mailers | N-1, N-3, N-8 | Test workspace receives the 08:45 DM; "I'm out" works |
| 12 | Google Calendar adapter (`eventTypes=outOfOffice`) + ICS holidays; calendar sync job | ROT-4, ROT-10 | OOO in a test calendar skips that person |
| 13 | Jira adapter + review-artifact JSON mapping adapter | S-2, C-5 | Real ticket and artifact appear in the comment |
| 14 | LLM port: `llm_anthropic`, `llm_bedrock`, `llm_none`; summary line 1, rollback-plan judgement, hint prose; injection guards | S-3, C-2, L-5, SECURITY | `llm_none` and `llm_bedrock` both render valid comments |
| 15 | OIDC sign-in (Authlib) with group → role mapping; trusted-header mode for company ingress | D-1 | Sign-in against a test OIDC issuer |
| 16 | Shadow mode, midday nudge, swap requests, baseline backfill job | O-3, N-4, ROT-9, M-6 | Shadow mode posts nothing to MRs |
| 17 | `deploy/aws/` Terraform: RDS, ECS Fargate (api, worker), ALB target, S3 + CloudFront, Secrets Manager names, SES, IAM; GitLab CI to build images | DEPLOYMENT.md | `terraform plan` clean in a sandbox account |
| 18 | Hardening: log scan test, rate limits, alarms, docs pass | O-4 | Release checklist done |

## Session prompt (paste into the coding agent each time)

```
Read CLAUDE.md, docs/PRD.md and docs/BUILD-PLAN.md. Implement milestone <N> only.
Requirement IDs: <ids>. Write the acceptance tests from the PRD first, then the code.
Keep core pure; adapters only in adapters/. Use sample-data/out/ for all data. Run make check.
Stop and list OPEN questions instead of guessing. End with: what changed, which IDs are done,
what the next milestone needs.
```

## Handing over to the company cloud

1. Copy the repo in. Add `config/company.yaml` and secrets there only.
2. Replace `mock_*` with the real adapters in config; add any company-only adapter (secret store, LLM gateway,
   mail API, people sync from Okta).
3. Point OIDC at Okta, or switch on trusted-header mode behind the company ingress.
4. Apply `deploy/aws/` with the company's network and account variables.
5. Two weeks in shadow mode, backfill the baseline, then switch on.
