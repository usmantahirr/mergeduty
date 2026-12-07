# Rules for the coding agent

This repo is a generic, open-source product. It will be forked into a company's private cloud, where a
different model (often a smaller one) extends it. Write code a mid-size model can extend safely.

## The five rules

1. **No company data, ever.** No real names, emails, chat IDs, repo paths, hostnames, tokens, ticket keys or
   internal URLs in code, tests, fixtures, docs or commit messages. Fixtures use the fake team in
   `fixtures/team.yaml` (Ada, Bo, Cy, Dee, Eli, Fay, Gus, Hal, Ivy) and `example.com`.
2. **The core never imports an adapter.** `packages/core` holds the domain and the ports (interfaces). Adapters
   live in `packages/adapters/*` and are wired in `apps/server/src/wiring.ts` from config. A company adds an
   adapter; it never edits the core to fit its systems.
3. **Facts in code, words from the model.** Destroys, replacements, areas, environments, missing fields and
   rotation are computed deterministically and unit-tested. The LLM only writes prose (the summary's first line,
   the similar-MR hint) from facts it is given. If the LLM is off or fails, the comment still renders from facts.
4. **Never block a merge.** MergeDuty comments, assigns, labels and notifies. It never approves, never sets a
   failing status, never changes approval rules or CODEOWNERS in the Git host.
5. **Every requirement has an ID.** Work from `docs/PRD.md`. Each PR names the IDs it implements and adds the
   acceptance test listed there. If a requirement is unclear, add an `OPEN:` line to the PRD instead of guessing.

## Stack

TypeScript (Node 22, strict), pnpm workspaces, Fastify, PostgreSQL with Drizzle, pg-boss for jobs and schedules,
React + Vite for the dashboard, Vitest, Playwright for two dashboard smoke tests. No Redis. One container.

## Layout

```
apps/server        HTTP (webhooks, Slack interactions, dashboard API), jobs, wiring
apps/web           dashboard (React)
packages/core      domain, ports, rotation, checks, summary builder (no I/O)
packages/db        Drizzle schema and migrations
packages/adapters/ gitlab, github (later), slack, smtp, google-calendar, ics-calendar, oidc,
                   llm-anthropic, llm-bedrock, llm-openai-compatible, llm-none, jira, review-artifact
fixtures/          fake team, recorded webhooks, sample plans and review artifacts
tools/simulate     CLI that replays fixtures through the whole system without real services
```

## How to work

- Start from the milestone in `docs/BUILD-PLAN.md`. One milestone per session.
- Write the test from the PRD's acceptance check first, then the code.
- Run `pnpm check` (typecheck, lint, test) before every commit. Keep it green.
- New external system? Implement the port in a new adapter package, add it to `wiring.ts` behind a config key,
  add a contract test from `packages/core/test/contracts/`. Do not touch the core.
- New setting? Add it to `config.schema.ts` (zod) with a default and a line in `docs/INTEGRATIONS.md`.
- Time and dates: always through the `Clock` port and an IANA time zone from config. Never `new Date()` in core.
- Keep comments and chat messages short. Templates live in `packages/core/src/render/`; change copy there only.

## Do not

- Add a dependency for something under 50 lines of code.
- Put business logic in adapters or route handlers.
- Log tokens, MR bodies, ticket text or LLM prompts at info level.
- Send anything to an external service from tests. Adapters have fakes in `packages/core/test/fakes/`.
