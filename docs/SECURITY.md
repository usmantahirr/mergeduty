# Security and data

## Secrets
- Secrets live only in the machine's `.env` (or are injected as environment variables by the company's secret
  store). Never in the image, the repo or `config.yaml`.
- GitLab.com behind SSO: a service account or group access token, never a person's token; `read_api` while a repo
  is watched, `api` only after take-over.
- Bot notes (change-management, code review) are untrusted text: escaped when shown, fenced before any prompt,
  extracted fields plus the latest raw body per bot per MR, deleted 30 days after the MR closes.
- Tokens least-privilege: Git host Developer role on listed projects only; chat bot scopes only
  for DM, post, read users, home tab; calendar read-only; ticket read-only.
- Logs never contain tokens, MR bodies, ticket text, prompts or LLM output above debug level. A test scans logs
  for token patterns (O-4).

## Prompt injection
MR descriptions, ticket bodies and review findings are written by other people and go into LLM prompts.
- The LLM decides nothing: it only writes line 1 of the summary and the hint text. Facts, flags, checklist results
  and routing are computed in code (CLAUDE.md rule 3).
- Untrusted text is truncated, quoted and placed in a clearly delimited input field; the system prompt says to
  treat it as data.
- LLM output is validated against a schema and a length cap; anything else falls back to the template.
- The LLM output is rendered as plain text in the comment (markdown links and mentions stripped), so it cannot
  ping people or inject links.

## Webhooks and interactions
- Verify every webhook (shared secret or signature) and every chat interaction (signing secret).
- Idempotent processing by delivery ID; replay-safe.
- Rate limit per repo; reject payloads over 2 MB.

## Dashboard
- Phase 1 accounts: invite-only (no self sign-up), argon2id hashes, lockout after 5 failures for 15 minutes, invite and reset links single-use and valid 72 h, optional TOTP, every account change in the audit log.
- Phase 2: Okta (OIDC) in production; roles from IdP groups; session cookie `HttpOnly`, `Secure`, `SameSite=Lax`; CSRF token
  on state-changing requests; every change audited.

## Data retention
- MR text, facts and memory: configurable (default 365 days), purge per repo.
- Metrics keep IDs and timestamps only.
- Data stays in the deployment's Postgres and the configured LLM endpoint. For a company, point `Llm` at the
  company's approved gateway (e.g. a cloud-provider model endpoint inside its own account).

## Open-source hygiene
- No company names, people, IDs, hostnames or paths anywhere in the public repo (CLAUDE.md rule 1).
- A CI check greps for configured "forbidden strings" (kept in the company fork only) before any push to a public
  remote.
