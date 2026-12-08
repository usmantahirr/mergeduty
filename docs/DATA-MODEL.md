# Data model (PostgreSQL)

Events are stored once and everything else is derived, so metrics can be recomputed and new metrics backfilled.

| Table | Key columns |
|---|---|
| `rotation` | id, name, time_zone, working_days, holiday_calendar_ref, notify_at, settings jsonb, shadow_mode, created_at |
| `repo` | id, rotation_id, host, project_path, token_ref, webhook_secret_ref, settings jsonb, active |
| `person` | id, display_name, email, git_username, git_user_id, chat_user_id, calendar_id, active |
| `pool_member` | rotation_id, person_id, position, joined_at, left_at |
| `role_grant` | person_id, role (engineer, manager, admin), rotation_id (null = all); see PRD section 14 |
| `owner_rule` | id, repo_id, pattern, owners text[] (people ids or emails), source (codeowners, portal), override bool, updated_by |
| `availability` | person_id, from_date, to_date, source (calendar, manual), external_id |
| `day_plan` | rotation_id, date, master_id, secondary_id, source, pinned, reason, updated_by, updated_at |
| `ledger` | rotation_id, person_id, days_master, days_secondary, reviews, owed_days, updated_at |
| `mr` | id, repo_id, iid, title, author_git_user_id, state, draft, web_url, opened_at, ready_at, merged_at, closed_at, last_processed_at, last_source_update_at |
| `assignment` | id, mr_id, person_id, reason (rotation, author_is_master, overflow, manual, handover, carry_over), assigned_at, removed_at |
| `review_event` | id, mr_id, actor_git_user_id, kind (comment, approval, changes_requested), at, is_bot |
| `facts` | mr_id, pipeline_id, plan_summary jsonb, areas text[], envs text[], findings jsonb, ticket jsonb, computed_at |
| `check_result` | mr_id, computed_at, missing text[], passed text[], llm_used bool |
| `bot_comment` | mr_id, host_comment_id, marker, body_hash, updated_at |
| `decision` | id, mr_id, person_id, kind (approve, request_info, escalate), note, source (git, chat, dashboard), at |
| `escalation` | id, mr_id, opened_by, owner_id, tagged text[], state (open, resolved), opened_at, resolved_at |
| `memory` | id, repo_id, mr_id, paths text[], resource_types text[], actions text[], areas, envs, summary, findings_summary, ticket_summary, final_decision, decision_note, decided_at, expires_at |
| `hint_feedback` | memory_id, mr_id, person_id, useful bool, at |
| `notification` | id, kind, person_id or channel, mr_ids int[], sent_at, transport, external_ref, dedupe_key |
| `job_run` | run_key (unique, e.g. daily:platform-infra:2026-12-07), started_at, finished_at, status, error |
| `webhook_delivery` | delivery_id (unique), repo_id, kind, received_at, processed_at, error (only if webhooks are on) |
| `audit` | id, actor, action, entity, entity_id, before jsonb, after jsonb, at |
| `saved_view` | person_id, name, query (the /mrs URL query string), created_at; unique (person_id, name) |

Notes:
- Similar-MR hints match on shared resource types, areas and path prefixes in Python; no vector database.
- `notification.dedupe_key` enforces "one coaching DM per missing set" (N-6) and the daily send once per day.
- Metrics are SQL views over `mr`, `assignment`, `review_event`, `decision`, `availability`, `day_plan`.
- Purging a repo deletes `memory`, `facts`, `check_result` and MR text; metrics rows keep IDs and timestamps only.

## Indexes for All MRs (/mrs)

`GET /api/mrs` filters, sorts and pages on the server. The demo does it in memory over about 250 MRs. With PostgreSQL,
these indexes keep each page under 100 ms at tens of thousands of MRs:

| Index | Serves |
|---|---|
| `mr (repo_id, state, opened_at desc)` | the default filters (repo, state) and the "Opened" sort and range |
| `mr (author_git_user_id)` | the author filter and sort |
| `assignment (person_id) where removed_at is null` | the reviewer filter |
| `facts using gin (flags)` | the flag filter (store the current flag kinds as `flags text[]` on `facts`) |
| `facts using gin (envs)` | the env filter, including "prod only" |

The `priority` sort is the queue's order (`domain.queue.sort_key`: group, then oldest first). It is computed per row
in Python for open MRs, so it never drifts from Today.
