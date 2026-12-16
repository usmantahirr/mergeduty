# Product requirements

Source of truth. Each requirement has an ID, a priority (**M** = v1 must, **S** = v1 should, **L** = later) and an
acceptance check that becomes a test. Terms: **MR** = merge request (pull request on GitHub). **Repo** = one
project on the Git host. **Pool** = the engineers in a rotation. **Day** = a working day in the rotation's time zone.
**On duty** = the day's first reviewer; **backup** = the day's second reviewer and cover (stored as `master` and
`secondary` in code, config and the API).

## 0. Goals and non-goals

Goals: every MR has a named owner within minutes; the owner knows at the start of the day; the approver decides
from a short summary; authors learn what a complete MR looks like; the manager sees load and waiting time.

Non-goals (v1): blocking merges, approving MRs, changing the Git host's approval rules or CODEOWNERS file,
running the AI code review itself (we consume its output), replacing the ticket tracker.

The [persona audit](PERSONA-AUDIT-2026-12-15.md) walks through the portal by job, including authors and
reviewers working outside their area. See the proposed acceptance checks at the end of this document.

## 1. Repos and rotations

| ID | P | Requirement | Acceptance check |
|---|---|---|---|
| R-1 | M | An admin adds a repo by host + project path + token reference (secret name, not the value). | Adding a repo with a bad token shows "cannot read project" and saves nothing. |
| R-2 | M | Each repo belongs to exactly one rotation; one rotation can cover many repos. | Two repos on one rotation share the same person on duty on a day. |
| R-3 | M | A rotation has a name, time zone, working days, holiday calendar, notification time, pool and settings. | Changing the time zone moves the next notification to the new local time. |
| R-4 | S | Per-repo settings override rotation settings (required fields, area mapping, ignore rules). | A repo-level required-field list replaces the rotation's for that repo only. |
| R-5 | M | Ignore rules: draft MRs, MRs from listed bot users, MRs with listed labels, target branches not in a list. | A draft MR is not assigned until it is marked ready. |

## 2. People and owners

| ID | P | Requirement | Acceptance check |
|---|---|---|---|
| P-1 | M | A person has: display name, email, Git host username, chat user ID, calendar ID, active flag. | Saving a person without a Git username is refused. |
| P-2 | M | The pool is an ordered list of people per rotation. The manager is a role, not a pool member, unless added. | The manager receives no rotation days unless in the pool. |
| P-3 | M | **Owners editor:** the dashboard lets an admin add, remove and edit area owners (people or emails) per path pattern, per repo. | Adding `modules/billing/** -> Bo` makes Bo an owner of an MR touching `modules/billing/x.tf`. |
| P-4 | M | Owners import: read the repo's CODEOWNERS file (read-only) and show it beside the portal's own owners; portal entries add to or override it per pattern. The Git host file is never written. | An imported pattern shows source "CODEOWNERS"; an override shows source "portal". |
| P-5 | S | People sync from the identity provider (SCIM or group lookup) is an optional integration (later); manual entry always works. | With no people sync, the people page is fully editable. |
| P-6 | M | Removing a person from the pool keeps their history; future days are recomputed without reshuffling past days. | Removing Cy on Wednesday leaves Monday and Tuesday unchanged. |
| P-6a | M | Deactivating a person also removes them from the pool (decided 8 Dec). The confirm says how many duty days they have left this month; confirming recomputes those days and tells the people affected. Reactivating restores sign-in only; a manager turns "In the rotation" back on. | Deactivating Ada with duty days left moves them to others, notifies those people, and reactivating leaves Ada out of the pool. |

## 3. Rotation

Detail in `ROTATION.md`.

| ID | P | Requirement | Acceptance check |
|---|---|---|---|
| ROT-1 | M | Every working day has one person on duty and one backup. | No working day in the next 60 days lacks either. |
| ROT-2 | M | Round-robin: the backup is on duty the next day. | Day N's backup is on duty on day N+1 when nobody is out. |
| ROT-3 | M | Weekends and holidays (per rotation calendar) are skipped. | Friday's on-duty person is followed by Monday's, not Saturday's. |
| ROT-4 | M | Out-of-office from the calendar integration: an out person is skipped for that day; the next available person fills in. | If the person planned on duty is out, the backup goes on duty and the next available person becomes backup. |
| ROT-5 | M | The person on duty can hand the day to the backup with one action (chat button or dashboard). The next available person becomes backup. Both are notified. | After handover, the dashboard and the next DM show the new pair within 10 s. |
| ROT-6 | M | Manager overrides: reassign a day, swap the backup, mark someone out for a date range. Takes effect at once and notifies the people affected. | Override for today sends DMs to old and new holders. |
| ROT-7 | M | Overrides are pinned: automatic recomputation never changes a pinned day. | Recomputation after a calendar change keeps a manager-set day. |
| ROT-8 | S | Fairness ledger: count days held and reviews done per person; when someone is skipped, they are owed a day and are placed earlier in the next cycle. | Over 4 simulated weeks with one person out 3 days, the max-min difference in days held is at most 1. |
| ROT-9 | S | Engineers can request a swap with another engineer from chat; the other accepts; the manager sees it in the audit log. | A swap is applied only after the other person accepts. |
| ROT-10 | M | Rotation days are computed 30 days ahead and recomputed on any change to the pool, calendar or holidays. | The dashboard calendar shows 30 days ahead. |

## 4. Assignment

| ID | P | Requirement | Acceptance check |
|---|---|---|---|
| A-1 | M | On MR opened or marked ready, set the Git host's reviewer to today's on-duty person and add a configurable label. | Webhook replay of an opened MR sets the reviewer within 30 s. |
| A-2 | M | Taken-over repos get **two reviewers: today's on-duty person and the backup** (decided 8 Dec, from the original requirements). The person on duty owns the first review; the backup is the second pair of eyes and the cover. If the author is one of them, the next available person in the rotation takes that slot. | MR by the person on duty gets the backup plus the next person as reviewers. |
| A-3 | M | MRs that arrive outside working hours or on non-working days are assigned to whoever is on duty the next working day, at that day's start. | A Saturday MR is assigned at Monday's notification time. |
| A-4 | M | Already-assigned MRs that are still open at day change are re-assigned to the new on-duty person, unless the reviewer has already commented or the MR is in "changes requested". The old reviewer is removed only if configured. | An untouched MR from yesterday moves to today's on-duty person; one with a review comment stays. |
| A-5 | M | Overflow: when open MRs owned by the person on duty exceed a threshold (default 8) or the oldest waits past a threshold, the backup becomes the owner of new MRs (both stay reviewers) and is notified. | The 9th MR of the day is owned by the backup. |
| A-6 | M | Every assignment is recorded with reason (rotation, author-is-master, overflow, manual, handover). | Dashboard MR detail shows the reason. |
| A-7 | S | Manual "take this MR" from chat assigns it to the clicker. | Clicking "Take" sets the reviewer to the clicker. |
| A-8 | M | MergeDuty never approves, never sets a blocking status and never edits approval rules. | Code search: no call to the approve or approval-rules API exists. |

## 5. Notifications

| ID | P | Requirement | Acceptance check |
|---|---|---|---|
| N-1 | M | At the rotation's notification time (default 08:45) on each working day, the person on duty and the backup each get: a chat DM, a channel post that @-mentions both, and an email. Each channel can be turned off per rotation. | At 08:45 local time the fake Slack has 2 DMs and 1 channel post; the fake mailer has 2 emails. |
| N-2 | M | The message states the role (on duty or backup), the count of open MRs, the oldest waiting MR with its age, what needs attention first (oldest, undeclared destroy, escalations) and links. Nothing else. | Rendered DM text matches the snapshot in `UX.md` and is at most 8 lines. |
| N-3 | M | DM buttons: "I'm out today, hand to {backup}", "Open queue", and per MR "Take". | Pressing "I'm out" performs ROT-5. |
| N-4 | S | Quiet by default: a midday nudge only when an MR passes the turnaround target or an escalation is open. No message when the queue is healthy. | With a healthy queue, no midday message is sent. |
| N-5 | M | When a new MR arrives during the day, the assignee gets one DM per MR, batched if more than 3 arrive within 10 minutes. | 5 MRs in 2 minutes produce one DM listing 5. |
| N-6 | M | Author coaching: when the minimum-information check fails, the MR author gets one DM listing what is missing, with the template link. Not repeated for the same missing set. | Two pushes with the same missing fields send one DM. |
| N-7 | M | All message copy lives in templates and is translatable. | Copy changes need no code change outside `render/`. |
| N-8 | S | App Home (chat home tab) shows today's pair, my queue, and buttons. | Opening the home tab shows the queue count. |
| N-11 | M | Slack delivery is a setting, `slack.mode`: `app`, `webhook` or `off` (Settings › Messages and modes, one line per mode). Off in a fresh install, app in the demo. Managers only; every change is audit-logged (`slack.mode`). | `test_slack_modes.py::test_mode_switch_is_manager_only_and_audited`, `test_fresh_install_default_is_off`; `test_delivery.py::test_routes_per_mode`. |
| N-12 | M | Webhook mode: one Slack Workflow Builder webhook URL for team channel posts and one for DMs. Each POST carries `text` (mrkdwn), `user` (Slack member ID, empty for a channel) and `link`. URLs are secrets: validated, never logged or returned, shown masked after saving. No threads or edits: the per-MR post is sent once and later events are new posts starting "Update on !n:". Connections shows the last delivery and failures in 24 h per URL, with Send test. | `test_webhook_payload_and_links`, `test_webhook_urls_are_masked_and_validated`, `test_thread_update_is_a_new_post_in_webhook_mode`, `test_send_test_per_url`. |
| N-13 | M | In webhook mode (and email) buttons are links: `/mr?id=…&action=take` (or `request_info`, `escalate`). The page opens the confirm with the action ready and never acts on load. | `test_delivery.py::test_buttons_become_links_that_name_the_action`; `test_action_link_opens_without_acting`. |
| N-14 | M | Webhook posts are rate limited (20 a minute; the rest wait), retried with backoff (30 s doubling, 5 tries; 4xx other than 429 are not retried) and then listed as failed deliveries on Connections with Retry. | `test_delivery.py::test_backoff_doubles_and_caps`, `test_after_attempt_retries_then_dead_letters`, `test_rate_limit_per_minute`; `test_retry_with_backoff_then_dead_letter`. |
| N-15 | M | Off mode: DMs go by email as plain text (one email when the message also has an email version); team channel posts show on the dashboard only, with a "Slack is off" note; the Connections row reads "Off · messages go by email". | `test_off_mode_sends_dms_by_email_and_posts_stay_on_the_dashboard`. |
| N-16 | S | Templates preview and checks follow the mode (webhook: links instead of buttons, "Update on" posts, a 2000-character limit; app: 2500; off: no Slack limit). Profile shows only the channels that exist in the mode. | `test_templates_preview_and_checks_follow_the_mode`, `test_profile_shows_only_channels_in_this_mode`. |

## 6. Approver summary (sticky comment)

| ID | P | Requirement | Acceptance check |
|---|---|---|---|
| S-1 | M | One MergeDuty comment per MR, created on first processing and **edited in place** on every new commit, artifact or ticket change. Never a second comment. | After 3 pushes the MR has 1 MergeDuty comment. |
| S-2 | M | The summary block is at most 5 lines: (1) what the change does, (2) areas and environments, (3) destroys / replacements count with names, (4) review-bot findings count by severity, (5) ticket link and status. | Rendered block is ≤ 5 lines for the 20 fixture MRs. |
| S-3 | M | Lines 2 to 5 are computed from data, not written by the LLM. Line 1 is LLM prose from the facts; if the LLM is disabled or fails, line 1 uses the MR title. | With `llm: none`, the comment renders with the title as line 1. |
| S-4 | M | Destroys and replacements come from the plan JSON (`terraform show -json`) or, if absent, from the Claude review bot's comments on the MR; the source is shown. If neither exists, line 3 says "plan not found". | Fixture plan with 2 deletes and 1 replace renders "2 destroyed, 1 replaced". |
| S-5 | M | **Declared-vs-actual check:** if the MR or ticket declares destroys and they differ from the plan, or the plan has destroys not declared, show a top line "Undeclared destroy: request information" (RFC rule: never a judgment call). | Plan deletes a resource not mentioned in the description → the flag shows. |
| S-6 | M | Areas (LOBs) and environments are derived from changed file paths via per-repo mapping rules (glob → area, glob → environment). | `envs/prod/billing/main.tf` maps to area billing, env prod. |
| S-7 | M | Below the summary, collapsed: the change table (resource address, action), the checklist, the similar-MR hint, links. | The details section is collapsed by default in the rendered markdown. |
| S-8 | S | The comment footer shows who is on duty today and the time the comment was last updated. | Footer present. |

## 6b. Reading the Claude review bot

The MR already gets an AI review from a Claude bot inside GitLab: a review comment and inline discussion comments.
MergeDuty reads them; it never runs its own code review.

| ID | P | Requirement | Acceptance check |
|---|---|---|---|
| B-1 | M | Read all notes and discussions on the MR (general and inline) through the GitLab API and pick the bot's by configured username(s). | The sample bot comments on every sample MR are found; human comments are not counted as bot findings. |
| B-2 | M | Parse the bot's findings into severity counts and short titles with a configurable parser (headings or markers per severity; default fits a "High / Medium / Low" layout). If parsing fails, count the bot's inline comments as findings of unknown severity and still show the link. | A bot comment the parser can't read still yields "Review bot: 4 comments (severity unknown)". |
| B-3 | M | Track resolution: inline bot discussions marked resolved count as resolved findings; the summary shows open vs resolved. | Resolving one discussion changes "3 open" to "2 open, 1 resolved" on the next poll. |
| B-4 | S | Use the bot's own summary text (if it writes one) as input to summary line 1, never copied whole. | Line 1 stays under 160 characters. |
| B-5 | M | Human review activity (comments, approvals by people other than the author and bots) drives the metrics (M-1) and the "already reviewed" rule (A-4). Bot activity never counts as a human review. | A bot comment does not stop the "time to first human review" clock. |
| B-6 | M | Read the plan-summary bot's note (EXISTING-BOTS §8): the latest note by a configured username or with its heading; the hidden JSON marker when present, else each environment section (heading and plan-job link, counts line, churn warning, table rows, collapsed addresses). A section that doesn't parse is "couldn't read the plan for PROD", never zeros. The raw body and parser version are stored; `make reparse-bots` re-reads them. | `test_plan_summary.py`: `test_parses_the_shape_the_bot_posts`, `test_a_section_that_doesnt_parse_is_unreadable_not_zeros`, `test_json_marker_wins_over_the_table`, `test_reparse_reads_the_stored_note`. |
| B-7 | M | Plan facts come from the first trusted source: the `mergeduty-plan` artifact, then the plan-summary note for the head commit, then the diff ("estimated"). The MR page names the source ("From the plan-summary bot, commit a1b2c3d"). A note for an older commit is never the source and raises "Plan is from an older push". | `test_source_order_and_the_drawer_plan_block`, `test_older_push_falls_back_and_flags`, `test_older_commit_is_detected`. |
| B-8 | M | MR drawer › Checks › Plan names the worst environment ("PROD: 1 destroy outside expected churn"); expanded, one block per environment in the configured order with six count chips (zeros muted), the churn warning first, rows with destroys and replaces on top, "Show addresses" and "Open the plan comment". The queue's plan column shows "PROD · 1 destroy"; attention reason "Destroy outside expected churn in PROD" is ranked prod-like first in `domain/queue.py`, so Today, /mrs and the drawer agree. Destroy watch and Insights use the note's destroys when it covers the head commit. | `test_worst_environment_is_prod_like_first`, `test_queue_plan_column_and_churn_reason`, `test_destroy_watch_uses_the_note_on_the_head_commit`, `test_blocks_in_configured_order`. |
| B-9 | S | Connections has a "Plan-summary bot" row: last note read, environment sections unreadable this week, View parser. | `test_connections_row`. |

## 7. Minimum-information check

| ID | P | Requirement | Acceptance check |
|---|---|---|---|
| C-1 | M | Required fields are configurable per repo. Defaults: summary, linked ticket, areas, target environments, expected destroys or replacements, test evidence, rollback plan, dependent MRs. | Config with 3 fields checks only those 3. |
| C-2 | M | Each field is detected by a deterministic rule first (heading present, non-empty, ticket key regex, link present). Optional LLM check only for "is this a real rollback plan" style judgements, returning yes/no with a reason. | With `llm: none`, every field still gets a pass or fail. |
| C-3 | M | Missing fields render as a checklist inside the sticky comment; the list updates on each push; items tick when fixed. | Adding the rollback heading ticks the item on the next push. |
| C-4 | M | The check never blocks. No failing status, no merge block. | No status API call exists for checks. |
| C-5 | M | The ticket is read as written (standard ticket, no custom template). Fields can be found in the MR description or the ticket. | A rollback plan in the ticket body counts. |

## 8. Learning memory and hints

| ID | P | Requirement | Acceptance check |
|---|---|---|---|
| L-1 | M | On MR merge or close, record: repo, paths, resource types and actions from the plan, areas, envs, summary, review findings summary, ticket summary, decision (approved / info requested / escalated, with the final one), approver, decision comments (short excerpt), timestamps. | A merged fixture MR creates one memory record. |
| L-2 | M | Decisions are captured from the Git host (approval event), from chat buttons (Approve note, Request info, Escalate) and from the dashboard. | Pressing "Request info" in chat records that decision. |
| L-3 | M | On a new MR, find similar decided MRs by a score over: shared resource types, shared areas, shared path prefixes, same actions (e.g. new security profile). No vector database. | Fixture MR touching the same module as a past one scores above threshold. |
| L-4 | M | Show at most one hint, at most 2 lines, linking the past MR, only above a confidence threshold. Example: "Similar to !1234: a new security profile was approved after the owner confirmed the permission change." | Below threshold, no hint line appears. |
| L-5 | S | The hint text is LLM-written from the stored decision record; without LLM, a template is used ("Similar to !1234 (approved, same module)."). | `llm: none` renders the template hint. |
| L-6 | M | Retention: memory records are kept for a configurable period (default 365 days) and can be purged per repo. | Purge removes all records for the repo. |
| L-7 | S | Feedback: approver can mark a hint "not useful"; repeated "not useful" for a pair suppresses it. | Two "not useful" on a pair stop that hint. |

## 9. Escalation and triage decisions

| ID | P | Requirement | Acceptance check |
|---|---|---|---|
| E-1 | M | Three decisions (approve, request information, escalate) are available as chat buttons on the per-MR DM and on the dashboard. Approve here only records the decision note; the real approval is done in the Git host. | Pressing Approve does not call the Git host approve API. |
| E-2 | M | Request information: posts a comment on the MR mentioning the author, listing the missing items or the approver's note. | Comment appears on the MR. |
| E-3 | M | Escalate: posts in the team channel tagging the requester and the area owners (P-3/P-4), with the summary block attached; creates an escalation record that shows on the dashboard until resolved. | Escalation post tags the author and the area owners. |
| E-4 | M | Escalation owner order: the day's backup, then anyone in the team channel. Shown on the escalation record. | The escalation record lists the backup as owner. |
| E-5 | M | An undeclared destroy or replacement always suggests "Request information" first (button highlighted, text explains why). | The DM for a flagged MR highlights Request information. |

## 10. Dashboard

| ID | P | Requirement | Acceptance check |
|---|---|---|---|
| D-1 | M | Sign-in through OIDC (any IdP); access granted in the IdP; roles engineer, manager, admin stored in MergeDuty (section 14). Dev mode has a local login. | A user without a role sees "no access". |
| D-2 | M | Today: the pair per rotation, the open queue with age, assignee, flags (undeclared destroy, missing info, escalated). | Queue sorted by age, oldest first. |
| D-3 | M | Calendar: 30 days ahead, 90 days back; pinned days marked; out-of-office shown. | Calendar renders both directions. |
| D-4 | M | Manager controls: reassign a day, swap backup, mark out of office (date range), edit pool order, add/remove people, edit owners, edit repos, edit settings. Viewers and engineers are read-only (engineers can hand over their own day and request swaps). | An engineer cannot open the pool editor. |
| D-5 | M | Metrics for any day or week (see section 11), per rotation and per repo. | Week view shows arrived, resolved, resolved by backup. |
| D-6 | M | Audit log: every change with who, what, when, before and after. | Reassigning a day creates an audit row. |
| D-7 | S | MR detail page: assignment history, summary, checklist, decision, hint, timeline. | Page shows all assignment reasons. |
| D-8 | S | Export metrics as CSV. | CSV download for a week. |
| H-1 | M | Every widget has a "?" (24 px, aria-label "What is this?") that opens four short lines: what it shows, why it matters, where the data comes from, what to do with it. Copy lives in one registry (`web/src/help/registry.ts`), under 60 words each; opens on click or Enter, closes on Esc; no auto-open, no tour. | A panel header or chart without a registry id fails the typecheck in `make check`. |
| P-7 | M | People shows the pool order as "Order" with an explanation: each day's backup is on duty the next day, so neighbours are paired. Reordering keeps past, pinned and the next 3 days, and its preview lists which future days and pairs change. | Reorder preview lists the changed days; the next 3 days don't move. |

## 10b. Message templates (decided 7 Dec, docs/MESSAGE-TEMPLATES.md)

| ID | P | Requirement | Acceptance check |
|---|---|---|---|
| T-1 | M | Every DM, channel post and email is rendered from a template (YAML default, or the latest dashboard version) through one engine: Jinja2 sandbox, StrictUndefined, field values escaped for Slack. | Editing the morning DM changes the next 08:45 message; `make check-templates` renders all templates against sample data. |
| T-2 | M | Managers and admins edit templates in the dashboard; a save is refused unless every check passes (fields exist, renders with today's data, required fields kept, line and length limits, buttons from the catalogue, no @here, no exclamation marks or emoji). | A body with an unknown field or "!" can't be saved (422). |
| T-3 | M | Saves are versioned with author and note; "Reset to default" returns to the YAML file; locked templates keep their required fields. | Removing `change.address` from the destroy alert fails the check. |
| T-4 | S | "Send a test to me" sends the draft to the editor's own DMs. | The test message appears in the editor's chat. |

## 11. Metrics

Definitions are fixed so numbers compare over time.

| ID | P | Metric | Definition |
|---|---|---|---|
| M-1 | M | Time to first human review | MR ready (opened non-draft, or marked ready) → first comment, review or approval by a human other than the author. Business hours only, in the rotation's time zone. Median and worst per period. |
| M-2 | M | Waiting past target | Count of open MRs whose time-to-first-review exceeds the turnaround target. Target is a setting (empty until the team agrees an SLA; then this metric turns on). |
| M-3 | M | Arrived / resolved / resolved by backup | Per day and week. Resolved = merged or closed, or first decision recorded (configurable). |
| M-4 | M | Reviews per engineer per week | First reviews done, decisions recorded, days held. |
| M-5 | M | Warnings per MR | Count of missing fields at MR ready, trend by week. |
| M-6 | S | Baseline | Backfill job reads the last N days (default 180) of MRs from the Git host to compute M-1, M-3 before launch. |
| M-7 | L | Hint usefulness | Share of hints not marked "not useful". |

## 12. Operations

| ID | P | Requirement | Acceptance check |
|---|---|---|---|
| O-1 | M | GitLab is polled every 2 minutes and is the source of truth; processing is idempotent. Optional webhooks are verified and only speed things up. | Processing the same MR update twice changes nothing the second time. |
| O-2 | M | On start-up the app catches up: runs today's daily send if not yet recorded and processes MRs updated while it was down. | Stopping the app over 08:45 and starting it at 09:10 sends the morning messages once. |
| O-3 | M | Shadow mode per rotation: compute everything, but send messages only to a test channel and post no MR comments. | In shadow mode no MR comment is posted. |
| O-4 | M | Health endpoint and structured logs; no secrets or MR bodies in logs. | Log scan test finds no token patterns. |
| O-5 | M | Config from environment + one YAML file + database; secrets only from the machine's `.env` (or the company's secret store injecting env vars). | Startup fails clearly when a referenced secret is missing. |
| O-6 | M | Runs as one app container plus PostgreSQL on one machine; safe to run two app copies (advisory lock). | `docker compose up` runs the full system with fakes; two copies send the 08:45 messages once. |
| O-7 | M | Demo mode: fake integrations, mock Okta, seeded sample data, demo controls (clock, inject MR, mark out, reset). | The 7-minute script in DEMO.md runs offline. |
| O-8 | M | Alerts: the manager is told (Slack DM and dashboard banner) if the daily send or the poll has not succeeded in time. | Breaking the Slack token shows the banner within 10 minutes. |
| SU-1 | M | First-run setup checklist (managers): connect GitLab, Slack, Jira and calendar, add repositories, add managers, add engineers to the rotation and set the order, run in shadow mode then switch on. Each step is judged from the live state; nothing is ticked by hand. | Turning shadow mode on un-ticks the last step. |
| CX-1 | M | Connections (managers): one list of every system MergeDuty depends on (GitLab with token expiry from the date entered at setup, Claude review bot, Slack, email, Google Calendar, Jira, LLM, Okta) with status, last check, plain check results and an action; healthy systems collapse to one line; a banner only when something needs attention, written as what to do; side panels for the review bot, scheduled runs and errors in the last 24 hours. Checks are pure functions (`domain/connections.py`) so the real integrations fill the same inputs. Wording says what we can't do ("can't read Hal's calendar"), never a guess why. | Unreadable calendars show "Can't read Hal's and Ivy's calendars" and the banner. |
| O-9 | M | Nightly database backup to S3, 30 days kept; restore documented and tested. | Restore into an empty database reproduces the dashboard. |

## 13. Destructive changes (destroy watch)

The owning team reviews other teams' Terraform. The worst outcome is an unnoticed destroy of shared architecture.
MergeDuty finds every destroy or replace before a human reviews, rates it, and puts it in front of the reviewer.

| ID | P | Requirement | Acceptance check |
|---|---|---|---|
| RK-1 | M | Detect every resource delete and replace from the plan JSON (`actions` contains `delete`). | Every fixture plan's deletes and replaces are found. |
| RK-2 | M | When no plan is available, fall back to the diff: removed `resource` blocks, `removed` blocks, removed `prevent_destroy`, renamed resource addresses without a `moved` block. Then the Claude review bot's comments. The source is shown. | A diff that deletes a `resource` block is flagged without a plan. |
| RK-3 | M | Rate each change Critical, High, Medium or Low from rules: **protected resource types** (default list: DNS zones, KMS keys, VPCs and subnets, transit gateways, storage buckets, databases and tables, IAM roles used across teams, log archives), address or module patterns, prod vs non-prod, replace vs update, and declared vs undeclared. Rules are editable per repo by admins. | `aws_route53_zone` delete in prod rates Critical. |
| RK-4 | M | Critical and High destroys alert at once (not at 08:45): DM to the assignee and backup, a post in the team channel, a `destroy-review` label on the MR, and a top line in the sticky comment. | A Critical fixture sends 2 DMs and 1 channel post within one poll. |
| RK-5 | M | Never block. For Critical destroys, recording the decision asks the reviewer to tick "I checked what depends on this", stored in the audit log. | Approving a Critical item without the tick is not possible in the dashboard. |
| RK-6 | S | "Why it matters" text per item: from the rule that matched plus the Claude bot's finding on the same file, when there is one. | Item shows the rule name and the bot finding. |
| RK-7 | M | Destroy watch list on the Team overview: open items first, then the period's history with outcome. | Matches the Team overview design. |

## 14. Roles and access (decided 8 Dec 2026, replaces the earlier six roles)

Access is granted in Okta: people request the MergeDuty app through the company's Okta access request; once
approved they can sign in. MergeDuty does no approval of its own. Roles live in MergeDuty; Okta groups don't map
roles. There are three:

| Role | Who | Can |
|---|---|---|
| Engineer | Everyone who signs in | See everything about the work read-only, and act on their own work: take an MR, request information, escalate, record a decision, hand over their own day, request and accept swaps, mark themselves out, edit their own profile, mark hints useful. |
| Manager | The owning team's manager(s) | Everything: rotation, pool and order, people, repositories, owners, settings, protected resource rules, connections, message templates, audit log, Insights, Team overview, Monday digest. |
| Admin | One or two people | Only add and remove managers. One person can be admin and manager. |

Being in a rotation is separate from having access: a person is in a project's pool only when a manager adds
them. Signed in but not in a pool shows "Not in the rotation" on My duty ("Ask a manager to add you to a project").

| ID | P | Requirement | Acceptance check |
|---|---|---|---|
| AC-1 | M | Roles are stored per person in MergeDuty; changes are audited and the person is told. | Making Bo a manager writes an audit row and DMs Bo. |
| AC-2 | M | Bootstrap: the email in `BOOTSTRAP_ADMIN_EMAIL` becomes admin and manager at its first Okta sign-in, so someone can run setup. Once an admin exists, the variable is ignored. | Fresh deploy + first sign-in by that email lands on the setup checklist as admin and manager. |
| AC-3 | M | First sign-in creates the person from the Okta profile (name, email; GitLab, Slack and calendar matched by email) as an engineer, not in any pool. | A new sign-in sees My duty say "Not in the rotation". |
| AC-4 | M | Every API route checks the role server-side; the dashboard only hides what the API refuses. | An engineer calling the pool edit API gets 403; an admin calling Settings gets 403. |
| AC-5 | M | Per-person review numbers are visible to that person (My duty) and to managers only. | An engineer's Insights has no per-person chart. |
| AC-6 | M | At least one manager always exists; the last one can't be removed. | Removing the only manager is refused. |

## 15. Manager insights

| ID | P | Requirement | Acceptance check |
|---|---|---|---|
| MI-1 | M | Team overview: destroy summary tiles, destroy watch, changes by requesting team (MRs, with destroys, undeclared, missing fields per MR, median wait, escalations), our reviewers' load, Claude findings by severity. | Matches the design. |
| MI-2 | M | Monday digest (email and Slack DM to the manager): last week's waits, breaches, destroys, undeclared destroys by team, load per engineer, anything open past target. | Digest renders from the sample week. |
| MI-3 | - | Removed 8 Dec with the team lead role. |
| MI-4 | S | Trends: each tile compares with the previous period. | "was 21 h before launch" shows. |

## OPEN

- OPEN: does "resolved" (M-3) mean merged, or first decision? Default: first decision; configurable.
- OPEN: turnaround target value (team has no SLA yet). M-2 and N-4 stay off until set.
- OPEN: who receives email: both the person on duty and the backup (as in the source requirements) or only the person on duty.
  Phase 0 sends both.
- Decided 7 Dec (working hours): M-1 is shown in working hours by default (09:00 to 18:00, working days,
  holidays excluded); clock hours stay as a toggle on Insights.
- OPEN: M-1 sample numbers: 5.6 working hours before launch, 1.2 after (21.3 h and 1.4 h in clock hours).
- OPEN: after a pinned day (override, handover, swap) the pinned day's backup is on duty the next day, so ROT-2
  still holds; ROTATION.md said "cursor unchanged". Phase 0 follows ROT-2.
- OPEN: owed days (ROT-8) are created for everyone the turn passed over that day (out, or the backup was moved
  because they are out tomorrow), not only the person due on duty; this keeps the 4-week fairness check true.
- OPEN: hints (L-3) only learn from decisions that carry a lesson: escalations, and information requested on an MR
  that already had every required field. Plain approvals and "fill in the template" requests make noisy hints.
- OPEN: the "missing-rollback" sample MR had its rollback in the linked ticket, which C-5 counts. generate.py now
  strips it for that scenario only.
- OPEN: webhook limits (N-12, N-14). Slack doesn't publish a size limit for Workflow Builder text variables or a
  rate for webhook triggers. Phase 1 uses 2000 characters and 20 posts a minute; adjust once the pilot workspace
  shows real numbers.
- OPEN: Phase 0 demo starts at 08:52 on Mon 7 Dec, after the 08:45 run (as in the approved design), not at 08:40.

## Decisions (7 Dec 2026)

- Audit of 7 Dec (`docs/audit-2026-12-07.html`): every Cut and Change in its widget table is approved and applied.
  On the built screens: sidebar by role (engineers 4 items, managers 6, Admin group for admins); no rotation picker
  while there is one rotation; no "updates live" line (a note appears only when updates stop); Today shows open
  MRs, oldest waiting, "assigned to you" (engineers) and "waiting past target" (once a target exists), no trend
  number; queue tabs All / Flagged / Mine, empty tabs hidden; up to two flags; wait as text, amber past half the
  target, red past it; no Escalations panel (the escalated MR leads the queue); three latest activity items.
  MR detail: Take hidden when it is yours; approval stays in GitLab (only Critical destroys keep "Record
  dependents check", RK-5); plan table shows destroys and replacements, with "show all"; review bot as counts plus
  open high and medium items linking to their GitLab threads; checklist lists what is missing ("7 of 8 present");
  owners shown inside the Escalate dialog; timeline collapsed. Rotation: month view only; out-of-office as one band
  per date range; the day editor and days-per-person bars for managers only.
- M-1 uses working hours by default (5.6 h before launch, 1.2 h after); clock hours stay as a toggle on Insights.
- Plan JSON: MergeDuty ships `ci/mergeduty-plan.gitlab-ci.yml` and reads only that job's artifact, checked by
  `plan_trust` (head SHA, pipeline succeeded, supported format, not older than the latest push). Otherwise results
  are "estimated" with the reason shown. Sample data stands for the job's output.
- Author's team: GitLab group membership mapped to team names in Settings, with a manual list in People that
  overrides it; default "Unassigned"; the source is shown per author.
- GitLab: ~~self-managed with a project access token~~ replaced 8 Dec: GitLab.com with SAML SSO, service account or
  group access token, polling only (DEPLOYMENT.md).
- RK-6 "why it matters" is the matched rule plus the review bot's own finding on the same file, nothing else.

## Decisions (8 Dec 2026)

- Animate UI components stay in their own folder, `web/src/components/animate-ui/`, with their licence copied in
  (`LICENSE.md`, MIT + Commons Clause): they may be used and redistributed as part of MergeDuty, not sold on their
  own. Recorded in `THIRD_PARTY.md` and pointed to from the README's licence section.
- GitLab is GitLab.com with SAML SSO (an enterprise group), not self-managed. Service account or group access
  token, `read_api` while watching and `api` after take-over; polling only; Premium APIs used when present, never
  required (DEPLOYMENT.md).
- Existing bots: MergeDuty starts every repo in **watching** mode. It reads the older reviewer bot's picks from the
  GitLab reviewers field and doesn't set reviewers or post per-MR messages. A manager's **Take over reviewer
  picking** button per repo switches it to MergeDuty (A-1 to A-7, plus the per-MR post and thread); **Hand back**
  reverses it. The goal is to retire the older bot repo by repo (docs/EXISTING-BOTS.md).
- Read the change-management bot and the code-review bot as data: labels (`CM Score n/5`, `review-effort`), API
  fields and hidden markers (`sha=` against the head SHA). Their prose is display only, never a gate.
- New attention reasons: approval reset by a push; reviewer has committed to the MR (their approval may not count);
  change-management check older than the latest push; code review for an older commit; two systems assigning
  reviewers (taken-over repos).
- Queue rows gain size (S–XL, +/−, files), approvals x/y, review effort and CM score.
- Templates page redesigned (design canvas, Templates board): a plain "Sent … to … by …" sentence, readable field
  names, conditions as labelled parts, example days in the preview, checks folded into one line, save bar only
  after a change. New per-MR templates for taken-over repos (MESSAGE-TEMPLATES §7).
- Tone: emoji and exclamation marks are a per-team setting (`tone.emoji`, default off), because teams' existing
  posts use them.
- Licence: Apache 2.0 (`LICENSE`), decided 8 Dec 2026.
- Reviewers after take-over: two, the person on duty (owner) and the backup (A-2).
- Pilot: one repo in watching mode for 2 weeks, then Take over if the numbers look right.
- **Sign-in, phase 1: MergeDuty's own accounts; Okta moves to phase 2** (decided 8 Dec 2026). Okta needs more
  access than the pilot should wait for. Managers create the team's accounts in People (name, email, role); each
  person gets a one-time invite link (shown to copy, and sent by Slack DM once Slack is connected) to set a password.
  Passwords are hashed with argon2id, with lockout after 5 failed tries, reset links made by a manager, and optional
  TOTP. `BOOTSTRAP_ADMIN_EMAIL` plus a one-time setup link printed in the logs creates the first admin. Sign-in sits
  behind one interface (`auth/provider.py`), so phase 2 adds Okta OIDC alongside it, matched by email, and can then
  turn passwords off. Until then, AC-2 and AC-3 read "first sign-in" as "accepting the invite", and access is granted
  by a manager creating the account instead of by an Okta access request.
- **Slack delivery is a setting with three modes** (decided 8 Dec 2026): `app` (phase 2: the Slack app over Socket Mode,
  with buttons that work in Slack), `webhook` (phase 1 if the workspace allows it: Slack Workflow Builder webhooks for
  channel posts and DMs, with buttons sent as links that open MergeDuty with the action ready), and `off` (email and
  the dashboard only). The same templates render in all three; the founder checks whether members can build webhook
  workflows. A Slack app needs admin approval, like Okta, so it moves to phase 2.
- Plan-summary bot (8 Dec): a team bot now posts a Terraform plan summary per environment on every pipeline. MergeDuty
  reads it (EXISTING-BOTS §8): the source order is the `mergeduty-plan` artifact, then that note for the head commit,
  then the diff ("estimated"). Per-environment counts, the "outside expected churn" warning, action rows and addresses
  show in the MR drawer's Plan block, the queue's plan column and a new attention reason; destroy watch and insights
  use it.
- ~~OPEN (founder asks the repo owners): adding the `mergeduty-plan` CI job to the pilot repo.~~ Not needed where the
  plan-summary bot runs; the job stays for teams without one.
- OPEN (founder asks the bot's author): a hidden JSON marker in the plan-summary note. Until then the visible table is
  parsed, with "couldn't read" per environment instead of zeros.
- OPEN (founder asks the bot teams): an API or a stable marker for the change-management and code-review bots.

## Dawn workflow milestone · 14 December 2026

Founder decisions after review (14 Dec): top nav for daily work plus a Manage area with its own grouped side nav
(Settings split by job), a slim Today header without the landscape, and "on duty / backup" wording everywhere.
Detail: DAWN.md, "Decisions after review".

See [the workflow audit and implementation notes](DAWN.md). These acceptance criteria supersede older Today grouping and local approval copy.

- DW-1 (D-2, A-2, N-2) Personal responsibility and priority. Dee owns seven, Eli backs up seven and Ada has no first task. Start Dee with !919, !624 and the oldest untouched review. Share ordering with morning messages.
- DW-2 (E-1, RK-5, D-6) GitLab alone establishes approval. Keep evidence, dependency notes, escalation and unresolved questions independent. Test !301 at 0/1 and duplicate asks on !919 through tomorrow.
- DW-3 (RK-4, N-5) Alert on new urgent evidence after hours, deduplicate on assignment and group routine arrivals across polls. Test the 18:00 burst and nine separate polls.
- DW-4 (ROT-5, ROT-9, A-4) Preview changed pairs and transferred work. Test an absence after a question and an open escalation. Preserve watched reviewers.
- DW-5 (AC-5, SU-1, A-5) Surface actionable manager exceptions, scoped confirmations and previewed relief. Test permissions, stale previews, unreadable calendars and saturated reviewers.
- DW-6 (decisions 1–2, 14 Dec) Top nav for everyone: Today · My duty · Rotation · All MRs · Insights, then a divider and Manage for managers and admins. Team overview is the Team tab of Insights (`/team` redirects to `/insights?tab=team`). Manage has a side nav grouped by job (Team, Repositories, Messages, Rules, System); old Settings is split into its pages and the old routes redirect. A breadcrumb sits above each title; the only status in the side nav is a dot on Connections. Admin-only accounts land on Manage › Managers and access; engineers never see Manage. Test `test_dw6_links_open_the_manage_area`.
- DW-7 (decisions 3–4, 14 Dec) Today opens with one slim band (~76 px): date, sun mark, serif headline, partner line, See week and one primary action per role; the founder later kept the whole landscape at the band's right end as decoration, actions beside the partner line, and dropped the sun mark; the band is about 140 px (14 Dec). "On duty / backup" replaces "merge master", "secondary" and "primary" in UI, messages, templates, help and docs; config keys and API fields keep their names. Test `test_dw7_on_duty_and_backup_wording`.
- DW-8 (Dawn fixes, 14 Dec) The queue opens on the first non-empty scope (I own, Also reviewing, Team) for every role, and the header never repeats the queue's empty text. A request ready under a minute ago shows "New", not "0 m since ready". Every top-level page shares one container (1368 px) and left edge; Manage tables read as cards below 640 px; Insights › Team switches sections with a segmented control on the period row; every team member (Ada to Ivy, Max) has an illustrated avatar. Test `test_dw1_just_ready_reads_new`.
- DW-9 Personal actions. Feature current, confirmed risk only for the owner and urgent support. Keep team risk visible without assigning work to observers. Show reassignment only to the owner or a manager on a managed repo. Check Dee, Eli, Ada and admin on !919 and !920.
- DW-10 Review evidence. Show the reviewer, plan provenance, affected resource and independent GitLab approval count before action. Keep supporting detail accessible. All MRs must support a filtered, shareable list and a readable phone view.
- DW-11 Rotation. Jump to the next personal shift and the earliest upcoming coverage problem. Distinguish missing coverage, calendar uncertainty and a manual confirmation for one person, date and role.
- DW-12 First run. Distinguish sample accounts and simulated delivery from real sign-in. Direct the operator to outstanding setup tasks, retain links for completed steps and respect access boundaries. Check static export, isolated role journeys and local configuration without live credentials.
- DW-13 Weekly drill-down. Use the rotation’s local ready date for digest links. Keep opening and ready dates distinct, filterable and available in exports. Test a draft opened in one week and ready in the next.

## DW-14 through DW-18 · Detail surfaces

See DETAIL-AUDIT-2026-12-15.md for the original walkthrough and examples.

- DW-14 · Reviewer changes use one eligibility rule. Check that unavailable, author and self assignments never move work or send misleading notices. Preview the actual bulk delta and reject stale confirmations.
- DW-15 · Preview swaps on request and acceptance, including roles, dates and workload. Reject absences and changed roles. Show distant edits even outside the notice window. Reopening an absence starts with the newly selected date and person.
- DW-16 · Separate passing checks, pending approvals, unknowns and problems. Show current evidence, previous evidence, GitLab reviewers and latest decisions. Verify the author comment, shortcuts and return to the originating filtered list.
- DW-17 · Make impacts and recipients scannable. Keep People searchable, distinguish access from rotation, label simulations and compare template, ownership and audit changes. Link weekly review evidence to the corresponding ready-date list.
- DW-18 · Keep dialogs operable in both themes at narrow widths, zoom and keyboard navigation. Test dismissal order, focus return, preview errors, retries and duplicate submits.

## DW-19 · Visual consistency across roles

Give each screen one clear title, group related actions and keep emphasis on duty, risk and the next decision. Preserve the Dawn landscape, portraits and role-specific navigation. Keep administration usable on short screens and narrow tablets.

Acceptance checks cover one primary heading per screen, no repeated page title as a section heading, contrast in both themes and no document overflow at 320, 390, 768, 1024 and 1440 pixels. Check the duty agenda with one day, multiple days and no partner.

## DW-20 · Manager decisions on Today

Check ownership must distinguish follow-up from GitLab review, show the MR, evidence quality, resource, reviewers and proposed owner, and allow inspection before confirmation. Check availability must identify each person, date and duty role, start with no shifts selected and support confirming only the shifts verified directly. Keep remaining checks open. Preserve version checks, preview, recipients and audit history. Test the seeded risk, partial and full confirmation, empty and invalid selections, stale state, cancellation and narrow screens.

## DW-21 · Rotation planning

Managers can preview, stage and publish a set of date changes together. Preserve unrelated assignments by default. Allow an explicit recalculation after showing its full effects. Compare both roles by date, current work, risk, workload, follow-ups, checks and delivery destinations. Keep the two-week notification window explicit. Test 7–8 December with both modes, cross-month moves, duplicate or invalid edits, permissions, stale versions, preview isolation and undo.

Week, fortnight, month and quarter navigation share the same selection and coverage breakdown. Test period-specific counts, horizon limits, per-role assignments, availability and load. Allow a manager to request confirmation or record a verified shift in Rotation. Engineers can reply from My duty. Test access, duplicate and outdated requests, declines and unchanged calendar access. Use simulated delivery only.

## Persona review · 15 December 2026

Implemented in the local portal with simulated delivery. See [the implementation notes](DAWN.md) for verification and limits.
The three access roles in §14 stay unchanged.
One developer can be on duty, act as backup, author an MR or have prior experience with the affected code.
Show relevant development history inline. No additional role, workflow or setup is needed. Managers can also take shifts.
The MR assignee coordinates the review. An escalation has a separate follow-up owner. GitLab governs approval.

| ID | Status | Requirement | Acceptance check |
|---|---|---|---|
| PX-1 | Implemented | Use the same actor-aware escalation outcome in the dialog, confirmation, timeline and queues (E-3, E-4). | On !918, Dee escalating shows Eli following up. Eli escalating shows Dee. In both cases Dee retains the MR. Recheck a changed duty pair before sending. |
| PX-2 | Implemented | Make personal work explicit on Today (DW-1, DW-8). | Pia sees one author update on !919 and no invitation to join duty as her primary task. Eli sees that Dee follows up on !624. After Dee escalates !918, Eli sees a personal follow-up on !918. Show each MR once per work category and explain the action. |
| PX-3 | Implemented | Show who worked on the affected code in the existing MR drawer and full page (D-7). Keep the current MR author visible. When useful, add one quiet line linking to a previous change. | On !918, retain Sam as author. For `modules/workers/main.tf`, show “Previous change · Lou · !908 · 1 Dec”. Use the latest accessible merged MR for the same repository and exact path. Omit duplicate names and omit the line when history is unavailable. Never infer original authorship from CODEOWNERS. No assignment, notification or approval changes. |
| PX-7 | Implemented | Reconcile throughput (M-1 to M-4, D-5, MI-1, AC-5). | For a selected week and repo, reconcile arrivals, resolutions and backup resolutions to their MRs. Keep personal reporting scoped. |

PX-4 through PX-6 were withdrawn during review. A developer’s prior work is context for the reviewer.
The existing actions for requesting information, passing a review and escalating remain available.

### Acceptance details

- ROT-5, DW-21 and PX-1. “Hand over today” preserves the automatic schedule after today. Verify both pairs, the names of retained and moving reviews, separate escalation transfers and actual recipients. A started review stays with the current reviewer on a normal handover. Marking someone absent is a separate action.
- DW-1 and PX-2. Test an author without shifts, a reviewer returning after a handover and the backup with a mixture of follow-ups and ordinary second reviews. An updated MR may need another review even after the author has completed the requested change.
- D-5 and PX-7. Weekly activity uses the existing first-decision definition of resolved. The first approval in GitLab, information request or escalation counts once in the decision week. A decision and a merge are different events. A first decision can still leave an MR open. Verify the repository, ready week, decision week, backup on the decision date, drill-down lists and CSV period. Current open work has its own breakdown independent of the selected date range.

## Insights · 15 December 2026

The [decision audit](INSIGHTS-AUDIT-2026-12-15.md) supersedes the earlier chart layout and default launch comparison. The following acceptance criteria apply to the existing portal and sample data.

| ID | Priority | Requirement | Acceptance check |
|---|---|---|---|
| IN-1 | M | Apply one local completed period, repository and clock across sections. Compare with the previous equal period when covered. | Last week gives 22 arrivals across both endpoints. Exclude Monday. Keep open work outside date bounds. Hide working targets in wall time. |
| IN-2 | M | Show wait distribution, pending age, weekly first decisions, actual finishes and exact evidence. | Eight waiting of 22, first decisions include !624 while it remains open. Check cross-week work, personal filters, sparse weeks and export. |
| IN-3 | M | Use measured end-to-end medians and show recurring checklist gaps with examples. | The 50 information-request cases have 6.4 working hours median. Check team and developer views, denominators and missing data. Move arrival timing to hours settings. |
| IN-4 | M | Report staff capacity with duty context and separate persistent concentration. | A single high week cannot produce an all-clear or a repeated warning. Check days, backup contribution, leave and permissions. |
| IN-5 | M | Distinguish risk interventions, approvals and no decision. Keep live risk and selected history distinct. | Four completed weeks contain 11 interventions, one initial approval and two undecided undeclared MRs. Check multiple resources on one MR, old unresolved risk and filtered evidence. |

## Pilot and handoff safety · 16 December 2026

From the security review of the pilot round. The `watch` command stays read-only (GET only, token from a hidden prompt, never stored or logged).

| ID | Priority | Requirement | Acceptance check |
|---|---|---|---|
| HS-1 | M | The ZIP is the default transfer. Git updates only when the repository is public or through an approved read-only deploy key; no guide step asks for a personal GitHub token, password or key on a company laptop. The outer checksum travels by a different channel than the ZIP. | START-HERE has no personal repository URL and puts the ZIP first. |
| HS-2 | M | The handoff package is built from `git archive HEAD`. A dirty tree is refused unless `--allow-dirty` is given. Dated `docs/*-AUDIT-*.md` notes are excluded. Every file is scanned for credential shapes (GitHub, GitLab, AWS, Slack, Anthropic, private keys, `.env`-style secret assignments). | `test_handoff_scans_for_credentials_and_skips_audits`. |
| HS-3 | M | The pilot folder is owner-only (0700, also when it exists); `pilot.toml` is created new with 0600. Smoke and demo return to the caller's directory. | `test_init_writes_owner_only_files`, `test_dashboard_restores_the_working_directory`. |
| HS-4 | M | A snapshot is complete or fails: the MR count must equal GitLab's `x-total` on the first and last page. A rotation that starts in the future compares against its first duty day. | `test_snapshot_fails_when_the_queue_moves`, `test_future_rotation_start_is_allowed`. |
| DW-22 | M | One fact, one answer: a long-waiting MR reads "No first review yet" (or "Review in progress" once reviewed) on Today and in All MRs, from `domain/queue.review_wait`. | `test_dw8_one_wording_for_a_long_wait` (!906). |

OPEN (16 Dec): below 1024 px, on Rotation, choosing a person in "Mark someone out" within a moment of opening it can leave Escape unable to close the day sheet afterwards (the Close button still works). Journeys closes the sheet with its button meanwhile. Likely a Radix layer left registered by a Select opened during the dialog's opening; needs a focused fix and a journey step that presses Escape again.
