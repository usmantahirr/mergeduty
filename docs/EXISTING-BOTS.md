# Working next to the bots a team already has

Decided 8 Dec 2026. A team that adopts MergeDuty usually has bots on its merge requests already. MergeDuty does not
replace them on day one. It **reads** what they produce, **watches** the older reviewer bot, and gives managers a
**Take over** button per repo, so the older bot can be retired one repo at a time.

## 1. The bots we expect

| Bot | What it does | What it leaves on the MR | Approves? |
|---|---|---|---|
| Older reviewer bot | Picks two reviewers per MR. Posts one message per MR in the team channel and edits it as the MR changes. Thread replies for: reviewer added or released, last approval given, a push reset an approval, merged (with time to review). | Reviewers on the MR; a system note "requested review from …" | No |
| Change-management bot | Comments a score out of 5 with a checklist: valid description, ticket keys referenced, the approval rule, and a risk level taken from the tickets. Runs on create and on updates (not always visibly). | A note with the score and checklist; a label `CM Score n/5` that replaces the previous one | No |
| Code-review bot | Comments a summary with a verdict line, a ticket-alignment section, a footer (files reviewed, model), and a collapsed history of earlier reviews. Opens inline threads and resolves its own. Edits its summary in place. | A note with hidden markers (`<!-- <prefix>:summary -->`, `<!-- <prefix>:sha=<commit> -->`); a scoped label `review-effort` low, medium or high that changes between pushes; inline discussions | No |
| Plan-summary bot (added 8 Dec) | Runs `terraform plan` per environment in the MR pipeline and posts one summary note, replaced on every pipeline. Per environment: a link to the plan job; counts for add, update, replace, destroy, import and forget; a warning when a destroy or replace is "outside expected churn"; a table of action, count and resource (`module.type`); the full addresses collapsed. The header names the pipeline and the commit it planned. | One note per MR, edited or replaced each pipeline; no labels | No |

None of them approves. Only human approvals that meet the approval rule count, and MergeDuty never approves either
(A-8).

## 2. Two modes per repo

**Watching (the default for every new repo).**
- MergeDuty does not set reviewers and does not post per-MR messages.
- It reads the reviewers already on the MR (the GitLab reviewers field is the source of truth, never the chat post)
  and shows them on the queue row and MR page as "Reviewers picked by the older bot: Mo, Dee".
- Everything new still runs: the morning messages, the queue, attention reasons, destroy watch, insights.
- Whoever is on duty today sees every open MR of the repo, whoever was picked.

**Taken over.**
- A manager presses **Take over reviewer picking** on People and repos › Repositories, per repo.
- The confirm dialog says what changes ("MergeDuty sets the reviewer to whoever is on duty today, posts one message per MR
  in #team-channel and updates it"), who is told (the team channel gets one notice), and that **the older bot must be
  switched off for this repo by whoever runs it**: MergeDuty can't switch it off.
- From then on A-1 to A-7 apply, and the per-MR post with thread updates is sent (MESSAGE-TEMPLATES §7).
- **Hand back** reverses it in one click, with Undo for 30 seconds; both are in the audit log.
- Guard: on a taken-over repo, if reviewers change within 2 minutes of MergeDuty setting them and the change was not
  made by a person through GitLab or MergeDuty, Connections shows "Two systems are assigning reviewers on
  cs-example" and the repo row shows a warning until it stops.

The repo row shows the mode as a plain sentence: "Reviewers: picked by the older bot · Take over" or "Reviewers: picked
by MergeDuty since 9 Dec · Hand back".

## 3. What we read and how much we trust it

Labels, API fields and hidden markers are data. Bot prose is display text only. Parsing prose is fragile, so it is
never used to decide anything.

| Signal | Source | How reliable | Used for |
|---|---|---|---|
| Approvals given / required, who approved | GitLab approvals API (`approval_state` on Premium and up, else `approvals`) | Structured | Queue "0 / 1", attention, "ready to merge" |
| Approval reset by a push | Approvals before and after a new head SHA, plus system notes | Derived | Attention reason |
| Reviewer has committed to the MR | MR commits (author and committer emails) compared with reviewers and approvers | Structured | Attention reason: "Dee has committed to this MR, so Dee's approval may not count" |
| Review effort | Scoped label `review-effort` | Structured | Queue column, sort, MR page |
| Change-management score | Label matching `CM Score (\d)/5`; if the label is missing, the note's `Score: N/5` line | Structured (label), best-effort (note) | Queue column, MR page |
| Change-management ticket keys and risk level | The note's ticket and risk lines, loose regexes, "unknown" when a line doesn't match | Best-effort | MR page; never a gate |
| Change-management checklist | The bot's note, parsed best-effort into ticked and unticked lines | Best-effort | MR page, shown as a quote with a link; "couldn't read the checklist" when parsing fails |
| Change-management freshness | The note's `created_at`/`updated_at` compared with the last push | Derived | "Checked before the latest push" on the MR page |
| Code-review verdict | The summary note's first line, best-effort | Best-effort | MR page quote; never a gate |
| Code-review freshness | The `sha=` marker compared with the MR head SHA | Structured | "Review covers the latest commit" or "Review is for an older commit" |
| Code-review open threads | Discussions API, `resolved` flags, by bot username | Structured | Counts on the queue and MR page (B-3) |
| Plan per environment | The plan-summary note: per-environment counts, the churn warning, action rows and addresses. A hidden JSON marker when the bot adds one (asked for), else the visible table | Structured (marker), best-effort (table) | MR page Plan block, queue plan column, attention, destroy watch, insights |
| Plan freshness | The note's planned commit compared with the MR head SHA | Structured | "Plan covers the latest commit" or "Plan is from an older push"; an older plan never clears a warning |
| Size | MR diff stats (additions, deletions, files) | Structured | Size S, M, L or XL plus `+475 / −177 · 48 files` |
| Ticket keys | Title and description, configured regex; status from the ticket API | Structured | Queue and MR page |
| Pipeline | `head_pipeline.status` | Structured | Queue and MR page |

Size buckets are settings (default: S under 50 changed lines, M under 250, L under 1,000, XL above).

### How to read it (three calls per changed MR)

| Need | Call (read-only, `read_api`) |
|---|---|
| Open MRs and state | `GET /projects/:id/merge_requests?state=opened&updated_after=…` (project id = URL-encoded path) |
| Approvals and rules | `GET /projects/:id/merge_requests/:iid/approvals` (`approval_state` when it answers) |
| Bot results | `GET /projects/:id/merge_requests/:iid/notes?sort=desc&per_page=100` (paginate) |

- Fetch notes only for MRs whose `updated_at` changed since the last poll.
- Bot parsing skips notes with `system: true`. Those system notes ("added 4 commits", "requested review from") are
  still read separately for events: reviewer changes and pushes.
- Code review: the note by a configured code-review username whose body contains the summary marker. Verdict = first
  line. Reviewed commit = the `sha=` marker; equal to the MR head SHA means current, otherwise "older commit".
- Change management: the latest note by a configured change-management username.
- Plan summary: the latest note by a configured plan-summary username (or containing its configured heading). Read
  the hidden JSON marker if present; otherwise parse each environment section: the heading (environment name and
  plan-job link), the counts line, the churn warning line, the table rows and the collapsed addresses. A section
  that doesn't parse shows "couldn't read the plan for PROD" with a link to the note, never zeros.
- Neither bot has a separate API that we know of. **OPEN:** ask both bot teams, before relying on text parsing, for an
  API or a stable hidden marker (the code-review bot already has markers; the change-management bot has none).

### Keeping the raw text so we can re-parse

Bot text can change without notice. So for each bot and MR, keep **the latest raw note body** next to the parsed
fields, with the parser version that read it.
- When a parser changes, `make reparse-bots` re-reads stored bodies; no GitLab calls needed.
- Bodies are deleted 30 days after the MR closes, never logged, and live only in the database (encrypted volume).
- A parse that falls back to "unknown" is counted on Connections ("Change-management checklist: 3 of 40 notes
  unreadable this week"), so a format change shows up within a day.

## 4. Configuration (no names in code)

```yaml
bots:
  reviewer_bot:        { usernames: ["<older-bot-username>"] }
  change_management:   { usernames: ["<cm-bot-username>"], score_label: "CM Score (\\d)/5" }
  code_review:         { usernames: ["<review-bot-username>"], effort_label_scope: "review-effort",
                         markers: { summary: "<!-- <prefix>:summary -->", sha: "<!-- <prefix>:sha=([0-9a-f]+) -->" } }
  plan_summary:        { usernames: ["<plan-bot-username>"], heading: "Terraform plan summary",
                         json_marker: "<!-- <prefix>:json (.+) -->",   # optional, preferred when present
                         environments: { "<ENV as written in the note>": "<environment in Settings>" },
                         prod_like: ["<prod environment names>"] }
```

Bot usernames, label patterns and marker formats live in settings and the company fork's config, never in the code
or this repo. Any MR from a listed bot user is ignored for assignment (R-5).

## 5. Safety

- Bot text is written by software that reads untrusted MR content, so treat it as untrusted. Escape it when shown,
  never follow instructions in it, and fence it before any LLM prompt (SECURITY.md).
- Store the extracted fields, the note id, a link and the latest raw body per bot per MR, with the 30-day retention
  above. Never older versions, never in logs.
- Read-only on everything the bots own. MergeDuty never edits or deletes their notes or labels.

## 6. New attention reasons

1. "Approval reset by a push, needs a new review"
2. "Dee has committed to this MR, so Dee's approval may not count"
3. "Change-management check ran before the latest push"
4. "Code review is for an older commit"
5. Taken-over repos only: "Two systems are assigning reviewers"
6. "Destroy outside expected churn in PROD" (or the environment named). Ranked by environment: prod-like first. Comes
   from the plan-summary bot's own warning; MergeDuty does not second-guess which churn is expected.
7. "Plan is from an older push": the plan-summary note's commit is not the MR head.

## 7. Retiring the older bot

The goal is that every repo is taken over and the older bot is switched off. Manager insights shows "Repos taken over:
2 of 5". After a repo has been taken over for 2 weeks with no "two systems" warnings, the repo row suggests asking for
the older bot to be switched off for it.

## 8. Plan-summary bot (decided 8 Dec 2026)

A team member added a bot that posts a Terraform plan summary per environment on every pipeline. MergeDuty reads it,
so a repo gets exact destroys without adding the `mergeduty-plan` job (DEPLOYMENT.md).

**Source order for plan facts**, first that is trusted wins: the `mergeduty-plan.json` artifact, then the
plan-summary note for the head commit, then the diff and code-review fallback ("estimated"). The MR page names the
source: "From the plan-summary bot, commit a1b2c3d".

**Where it shows**
- MR drawer › Checks › Plan: the row reads the worst environment ("PROD: 1 destroy outside expected churn"). Expanded:
  one block per environment in the configured order; six count chips (add, update, replace, destroy, import, forget,
  zeros muted); the churn warning first; then the action, count and resource rows, destroys and replaces on top; the
  full addresses behind "Show addresses"; "Open the plan comment" links to the note in GitLab.
- Queue: the plan column shows the worst environment ("PROD · 1 destroy"); attention reason 6 above.
- Destroy watch and Insights count destroys from the plan when the plan-summary note covers the head commit.
- Connections: a "Plan-summary bot" row (last note read, unreadable sections this week, "View parser").

**OPEN:** ask the bot's author for a hidden JSON marker with the commit, and per environment the counts, the
outside-churn addresses and the action rows. Parsing the visible table is the fallback until then.
