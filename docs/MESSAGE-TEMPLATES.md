# Message templates

How MergeDuty's Slack and email messages are built, where every field's data comes from, what Slack supports,
and the rules for changing them. Written for the coding agent (often Sonnet) that extends this repo: follow it
exactly, and add an `OPEN:` line to `docs/PRD.md` when something here doesn't cover your case.

## 1. How a message is made

```
event (daily run, new MR, destroy found, missing info, handover, swap, escalation, digest)
  → notification planner (domain/notify.py): who gets which template, once (dedupe key)
  → field builder (domain/render/fields.py): every field computed from stored data, typed, may be empty
  → template (templates/<id>.yaml + admin override in the database, if any)
  → renderer (domain/render/): Slack blocks + fallback text, email text + HTML
  → validator: limits, required fields, no undefined names, escaping
  → integrations/slack.py or mail.py sends; the send is recorded with its dedupe key
```

Templates contain words and field names only. They never compute, call an API or call the LLM.

## 2. Template file format

One file per template in `backend/src/mergeduty/templates/`. These are the defaults; an admin's edit in the
dashboard is stored as a newer version in the database and wins until "Reset to default".

```yaml
id: morning_dm_master            # stable, never renamed
title: Morning message to the on-duty reviewer
trigger: daily_run               # one of the planner's events
audience: merge_master           # resolved by the planner, never by the template
channels: [slack_dm, email]      # slack_dm | slack_channel | email
required_fields: [rotation.name, queue.count]   # validator refuses a save without them
locked: false                    # true = admins can edit words but not remove required fields
limits: { max_lines: 8 }
buttons: [open_queue, hand_over] # from the action catalogue (section 5) only
body: |
  You're on duty today for {{ rotation.name }} (backup: {{ secondary.first_name }}).
  {{ queue.count }} open MRs · oldest {{ queue.oldest.ref }}, waiting {{ queue.oldest.wait }}
  {% if queue.attention %}Needs attention first:
  {% for item in queue.attention %}• {{ item.ref }} {{ item.reason }}
  {% endfor %}{% endif %}
```

Since 8 Dec each file also has `group` (when it is sent: Every day, When an MR changes, Alerts, Per MR
(taken-over repos), Rotation), `when` and `when_short` (the sentence and the list subline; `{notify_at}` is filled
from Settings), `who`, optionally `allowed_channels` and `status_line: true` (mr_post). Conditions sit on their own
lines, so the dashboard's plain editor shows each one as a labelled part; managers change the words, not the
conditions (Templates redesign).

Syntax: Jinja2 in a `SandboxedEnvironment` with `StrictUndefined` (an unknown field is an error, not an empty
string). Allowed: `{{ field }}`, `{% if %}`, `{% for %}`, and the filters `default`, `length`, `join`, `upper`,
`lower`. Nothing else. No inline Slack mentions or links typed by hand: use the `.mention` and `.link` fields.

## 3. Field catalogue (where the data comes from)

Every field is defined once in `domain/render/fields.py` with its type, whether it can be empty, an example from
`sample-data/`, and a test. If a field can be empty, the template must handle it (`{% if %}` or `| default`).

| Field | Source | Can be empty | Notes |
|---|---|---|---|
| `rotation.name` | MergeDuty settings | no | |
| `master.name`, `.first_name`, `.mention` (the person on duty) | People table; Slack ID from `users.lookupByEmail` | `.mention` yes | `.mention` renders `<@U…>` in Slack and the plain name in email. Never type names to mention. |
| `secondary.*` (the backup) | same as master | yes (understaffed day) | |
| `tomorrow.master.first_name` | rotation plan | yes | |
| `queue.count` | GitLab open MRs (polled with `updated_after`) | no | |
| `queue.oldest.ref`, `.wait`, `.link` | GitLab MRs + MergeDuty clock | yes (empty queue) | `wait` in working hours, formatted "1 d 7 h". |
| `queue.attention[]` → `ref`, `reason`, `link` | computed: escalations, undeclared destroys, missing info, past target | yes | Max 3 items, ordered by the planner. |
| `mr.ref`, `.title`, `.link` | GitLab MR API | no | `title` is untrusted text: escaped by the renderer. |
| `mr.author.name`, `.mention` | GitLab user → People (by email) | `.mention` yes | Authors from other teams may have no Slack match: falls back to the name. |
| `mr.team` | GitLab group mapping, overridden by the People list | no ("Unassigned") | |
| `change.address`, `.action`, `.env` | `mergeduty-plan.json` artifact (checked: head SHA, success, format) | yes | When the plan is missing or untrusted, `change.estimated` is true and the template must say "estimated". |
| `change.declared` | computed: plan vs the MR description's expected destroys | no | yes / no |
| `risk.level`, `.reason` | risk rules (protected types, patterns, env) | no | `reason` is the matched rule's text plus the Claude bot's finding on the same file, if any. Never LLM. |
| `missing.list` | checklist (MR description, then Jira ticket) | yes | Joined with commas. |
| `ticket.key`, `.title`, `.status`, `.link` | Jira issue API (service account) | yes | Jira may be down or the MR may have no ticket. |
| `bot.high`, `.medium`, `.low`, `.open` | Claude review bot's GitLab notes and discussions | yes | Counts only; never quote the bot's text in a message. |
| `summary.line1` | LLM, from facts | no | Falls back to `mr.title` when the LLM is off or fails. |
| `template.link` | settings: link to the MR description template | yes | |
| `rotation.overflow` | settings: overflow threshold | no | |
| `assignment.overflow` | assignment: the on-duty reviewer was past the threshold | no | true / false |
| `mr.facts` | computed: areas · envs · destroys · findings | no | One line, e.g. "partners · prod · 1 destroy · 0 findings". |
| `handover.from`, `.to`, `.moved` | rotation change (ROT-5) | yes | `moved` = open MRs that moved. |
| `swap.requester`, `.their_day`, `.your_day` | swap request (ROT-9) | yes | |
| `escalation.owner`, `.tagged`, `.note` | escalation record (E-3, E-4) | yes | `tagged` is built from mentions, never typed. |
| `digest.median_wait`, `.breaches`, `.destroys`, `.undeclared` | metrics rollup, last week | yes | `breaches` is empty until a target is set. |
| `connection.system`, `.problem`, `.fix` | connection checks | yes | `problem` says what we can't do ("can't read Hal's calendar"), never a guess at why. |
| `mr.reviewers`, `.size`, `.additions`, `.deletions`, `.files`, `.tickets`, `.pipeline`, `.review_effort`, `.cm_score`, `.approvals`, `.state` | GitLab reviewers, diff stats, pipeline and approvals; the existing bots' labels (EXISTING-BOTS §3) | some | Per-MR post only. `size` is S–XL from changed lines; `state` is computed ("Ready to review", "Ready to merge", "Needs a new review"). |
| `update.reviewer_changed`, `.reviewer`, `.last_approval`, `.approver`, `.reset`, `.merged`, `.time_to_review` | the MR event that caused a thread reply | yes | One of the four flags is true per reply. |
| `takeover.repo`, `.taken`, `.by`, `.date` | the take-over or hand-back action (audit log) | no | `taken` is false for a hand-back. |

Adding a field: define it in `fields.py` with source, type, nullable and an example; add a unit test; add a row
here. Never compute a value inside a template.

## 4. What Slack supports (checked 7 Dec 2026; re-check items marked *)

- Formatting is Slack `mrkdwn`: `*bold*`, `_italic_`, `` `code` ``, `<https://…|text>` links, `<@U123>` user
  mentions, `<!subteam^ID>` group mentions. The renderer escapes `&`, `<`, `>` in every field value.
- Each message is sent with `blocks` and a plain `text` fallback (used for notifications and screen readers).
  The renderer builds both from the same body; templates never write blocks by hand.
- A section block holds up to 3,000 characters; a message up to 50 blocks. The validator rejects a rendered
  message over 2,500 characters per section to leave room.
- Button labels: keep under 30 characters (Slack's limit is 75*). Button values carry an action id and an MR or
  day id only, never user text.
- No `@here`, `@channel` or `@everyone`, ever.
- Rate: about one message per second per channel; DMs are batched by the planner (one DM for up to 10 new MRs in
  10 minutes). On HTTP 429, wait `Retry-After`.
- DMs need the `chat:write` and `im:write` scopes; posting in a channel needs the bot to be a member.
- Buttons arrive through Socket Mode and are acknowledged at once; the work runs after the ack.

Email: the same body renders to plain text and simple HTML. Mentions become names, links become full URLs,
buttons become links.

## 5. Action catalogue (buttons)

| Action id | Label | Who may press | What it does |
|---|---|---|---|
| `open_queue` | Open queue | anyone | link to Today |
| `open_mr` | Open MR | anyone | link to the MR in GitLab |
| `hand_over` | I'm out today, hand to {name} | today's on-duty reviewer only | ROT-5 handover |
| `take_mr` | Take | pool members | assigns the MR to the presser |
| `request_info` | Request information | assignee, backup, manager | posts the request comment on the MR |
| `escalate` | Escalate | assignee, backup, manager | E-3 escalation |
| `accept_swap` / `decline_swap` | Accept / Decline | the person asked | ROT-9 |

A new button needs: an action id here, a handler with a server-side role check, idempotency (pressing twice does
nothing twice), an audit row, and a test. Templates can only list existing action ids.

## 6. Rules for changing templates

1. **Change words:** edit the YAML body only. Run `make check-templates`: it renders every template against the
   sample data and fails on an undefined field, a missing required field, a limit breach or broken escaping.
2. **Keep the voice:** short, plain, one action per message, a verb on every button. Emoji and exclamation marks
   are off by default and a per-team setting (`tone.emoji`), because some teams' existing posts use them. Lead with what the reader must do.
3. **Locked templates** (the critical destroy alert): words may change; `required_fields` may not.
4. **Untrusted text** (MR titles, ticket titles, names) only ever goes in through fields, which the renderer
   escapes. Never paste raw text into a body.
5. **Never** put the LLM, an API call, a date calculation or business logic in a template.
6. **Snapshot tests:** every template has a rendered snapshot in `tests/snapshots/`; update it in the same commit
   and say why in the message.
7. **Versions:** each dashboard save is a new version with author and time; "Reset to default" returns to the
   YAML file. Repo defaults change only through a commit.

## 7. Templates in v1

| id | Trigger | Audience | Channels | Locked |
|---|---|---|---|---|
| `morning_dm_master` | daily run | on-duty reviewer | Slack DM, email | no |
| `morning_dm_secondary` | daily run | backup | Slack DM, email | no |
| `daily_channel_post` | daily run | team channel | Slack channel | no |
| `new_mr_dm` | MR assigned (batched) | assignee | Slack DM | no |
| `critical_destroy_alert` | Critical or High destroy found | assignee, backup, team channel | Slack DM, channel | yes |
| `missing_info_author` | checklist fails (once per missing set) | MR author | Slack DM | no |
| `handover_notice` | handover or reassignment | people affected | Slack DM | no |
| `swap_request` | swap asked | the other engineer | Slack DM | no |
| `escalation_post` | escalate pressed | team channel, author, owners | Slack channel | no |
| `monday_digest` | Monday 08:30 | manager | email, Slack DM | no |
| `connection_alert` | a check fails past its window | admins | Slack DM | no |
| `mr_post` | MR opened or marked ready, **taken-over repos only**; edited in place on every change | team channel | Slack channel | no |
| `mr_thread_update` | reviewer changed, approval given, approval reset by a push, merged (with time to review); reply in the `mr_post` thread | team channel thread | Slack channel | no |
| `takeover_notice` | a manager takes over or hands back a repo | team channel | Slack channel | no |

`mr_post` shape, kept to 3 lines plus a status line that is rewritten in place:
`Merge request by {author}: {mr.title} ({mr.link})` · `Reviewers: {reviewers}` (owner first, A-2) ·
`{size} · +{additions}/−{deletions} · {files} files | {ticket keys} | {pipeline} | effort {review_effort} | CM {cm_score} | {approvals} approvals | {state}`.
Watching repos send none of these three; the older bot still posts there.

Slack delivery modes (PRD N-11..N-16) use the same templates. In `webhook` mode buttons become links (`<url|Take>`
on one line after the text), `mr_post` is sent once and never edited, and each `mr_thread_update` is its own post
starting "Update on !n:". In `off` mode Slack DMs go by email as plain text and channel posts stay on the dashboard.
The length check follows the mode: 2500 characters for the app, 2000 for a webhook, none when Slack is off.
