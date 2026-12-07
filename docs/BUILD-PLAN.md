# Build plan

Each milestone fits one focused session with a mid-size model. Each ends with `pnpm check` green and a demo
command. Do them in order; later ones assume earlier ones.

| # | Milestone | Requirement IDs | Done when |
|---|---|---|---|
| 0 | Skeleton: pnpm workspace, strict TS, Fastify health route, Drizzle + Postgres, pg-boss, Vitest, docker compose (app, Postgres, Mailpit), config schema with zod | O-5, O-6 | `docker compose up` → `/health` returns ok |
| 1 | Core types and ports, all fakes, fake team fixture, Clock | — | Contract tests run against fakes |
| 2 | Rotation engine (pure) + property tests + edge cases from ROTATION.md | ROT-1..4, 7, 8, 10 | 4-week simulation fairness test passes |
| 3 | DB schema for rotation, people, pool, day_plan, availability, ledger, audit; daily job computes and stores days | ROT-10, D-6 | `pnpm simulate week` prints 5 day plans |
| 4 | Plan facts, area/env rules, checklist rules (no LLM) with fixtures | S-4, S-5, S-6, C-1..5 | 20 fixture MRs produce expected facts and checklists |
| 5 | Comment renderer (sticky comment, ≤ 5-line summary), message renderers (DM, channel, email) with snapshots | S-1..3, S-7, S-8, N-2, N-7 | Snapshot tests match UX.md |
| 6 | GitLab adapter: webhook verify/parse, get MR, paths, pipeline, artifact, set reviewers, labels, upsert comment; contract test with recorded fixtures | R-1, O-1 | Replay of recorded webhooks works offline |
| 7 | MR pipeline job: process → assign → facts → check → comment; reconcile job; ignore rules; idempotency | A-1..6, A-8, R-5, O-1, O-2 | Simulator shows assignment + comment for each fixture MR |
| 8 | Slack adapter (Bolt, HTTP + Socket Mode): DMs, channel, buttons, interactions → actions; SMTP mailer | N-1, N-3, N-5, N-6, ROT-5, A-7 | Daily send at notify time in a test workspace; "I'm out" hands over |
| 9 | Google Calendar adapter + ICS adapter; calendar sync job; recompute on change | ROT-4, ROT-10 | OOO event in a test calendar skips that person |
| 10 | Tickets (Jira) + ReviewArtifact (JSON mapping) adapters | S-2, C-5 | Fixture ticket and artifact appear in the comment |
| 11 | LLM port + anthropic/bedrock/openai-compatible/none adapters; summary line 1; rollback-plan judgement; injection guards | S-3, C-2, SECURITY | With `llm: none` everything still renders |
| 12 | Decisions, escalation, request-info comment | E-1..5, L-2 | Escalate tags author and owners |
| 13 | Memory: record on close, similarity score, hint, feedback, retention | L-1, L-3..7 | Fixture MR gets the expected hint |
| 14 | Dashboard: OIDC + dev login, roles, Today, Calendar, People & pool, Owners editor (with CODEOWNERS import), Repos & settings, Audit | D-1..4, D-6, P-1..6, R-1..4 | Playwright smoke: manager reassigns a day |
| 15 | Metrics views, Metrics screen, CSV, baseline backfill job | M-1..6, D-5, D-8 | Backfill over a recorded project fills a baseline |
| 16 | Shadow mode, App Home, midday nudge, swap requests | O-3, N-4, N-8, ROT-9 | Shadow mode posts nothing to MRs |
| 17 | Hardening: log scan test, rate limits, error budget alerts, docs pass | O-4, SECURITY | Release checklist done |

## Session prompt template (paste into the coding agent)

```
Read CLAUDE.md, docs/PRD.md and docs/BUILD-PLAN.md. Implement milestone <N> only.
Requirement IDs: <ids>. Write the acceptance tests from the PRD first, then the code.
Keep the core pure; adapters only in packages/adapters. Run pnpm check. Stop and list any OPEN questions
instead of guessing. End with: what changed, which IDs are done, what the next milestone needs.
```

## Company fork (after v1)

1. Fork into the company Git host. Add `config/company.yaml` (not in the public repo).
2. Add adapters only where the defaults don't fit: secret store, internal LLM gateway, mail API, people sync.
3. Point OIDC at the company IdP; map groups to roles.
4. Register the Git host webhook and token, the chat app, the calendar credential.
5. Run 2 weeks in shadow mode, backfill the baseline, then turn on per rotation.
