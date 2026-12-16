# Dawn · Today and the daily review workflow

**15 December 2026 · Implementation handoff · DW-1 through DW-13**

Read the [original usefulness audit](../design/usefulness/MergeDuty-Audit.html) for the walkthrough, initial measurements and rationale. It opens offline with its illustrations embedded. The engineer and manager reference images and the direction board (Relay, Signal, Daybreak, Dawn) were moved out of the repository on 14 December to keep it small; they are in git history before that date. The running app uses the API, local SVG art and live session permissions.

Start with [PRD acceptance criteria](PRD.md#dawn-workflow-milestone--14-december-2026), then the tests named `test_dw` in [test_api.py](../backend/tests/test_api.py). These notes take precedence over earlier descriptions of Today, its sidebar and its local approval action. Keep the existing rules in [CLAUDE.md](../CLAUDE.md), particularly the boundary around GitLab approvals and watched repositories.

## What changed on 15 December

Keep the founder’s navigation and full Today landscape. The common page title uses the same serif as Today. Dense tables, filters and controls keep the existing sans serif. The sign-in and invite pages use the local landscape and mark. No artwork depends on an external host.

| Decision | Why | How to check |
|---|---|---|
| DW-9 · Personal priority | The Team fallback gave Ada and Nia the same red instruction as Dee. Eli saw a reassignment action he could not use. | On !919, only the assigned reviewer and urgent support get the prominent plan. Team observers still see the risk and owner. On !920, compare Dee’s available pass recipients with Eli’s read action. Managers may reassign in the drawer. |
| DW-10 · MR detail and search | Engineers need the person, evidence and approval count before choosing an action. Large tables were cumbersome on phones. | Compare !919 with the estimate on !301. Check approval counts, disclosure panels, deep links, mobile cards, state and review filters, saved views and CSV. |
| DW-11 · Shift planning | A broken calendar does not establish that someone is away. Earlier confirmations disappeared outside Today. | Open a date from My duty or the upcoming coverage summary. Confirm the affected shifts from Today and check the same dates again. A new role, person or date needs its own confirmation. |
| DW-12 · Getting started | Sample users need a clear way to try either side of the workflow. A green local checklist previously claimed live delivery. | Compare dev and password sign-in. Manage → Connections → Setup checklist shows the next outstanding check and keeps completed links. Manage → Rotation and hours changes the display name for the current installation. |
| DW-13 · Digest reconciliation | The list labelled the ready date as the opening date. Drafts can span two reporting weeks. | Open the digest link. The ready interval uses the rotation time zone. Opened uses creation time. Both are filters and sortable columns, and the CSV appends ready_at. |

The supported local model uses one process and state directory per workspace. The display name does not create an isolation boundary. The export smoke check uses temporary state files, restarts the application and verifies that changing one workspace leaves the other unchanged. See [local verification](DEPLOYMENT.md#local-verification) for the commands and limits.

## Decisions after review (14 Dec 2026, founder)

These replace the matching parts above. Mock: [design/ia/index.html](../design/ia/index.html).

1. **Navigation: top nav stays.** Top nav holds the daily work for everyone, five items: Today · My duty · Rotation ·
   All MRs · Insights. Team overview becomes a tab inside Insights (with review speed, load, destroy watch and the
   Monday digest). After a divider, **Manage** (managers and admins only) opens the Manage area.
2. **Manage has its own slim side nav, grouped by job.** Settings is split into these pages; nothing is lost.
   - Team: People and pool · Managers and access
   - Repositories: Repositories (watch / take over) · Owners
   - Messages: Templates · Delivery (Slack mode, webhook URLs, channels, email) · Chat preview
   - Rules: Required fields · Areas and environments · Protected resources · Requesting teams
   - System: Connections · Rotation and hours (time zone, morning time, working days, thresholds) · Audit log
   The only status in the side nav is a dot on Connections when something needs attention. A breadcrumb
   ("Manage › Team") sits above each page title. On phones the side nav becomes a section list at the top of the page.
   *PM review, 16 Dec:* the breadcrumb is plain text. Narrow windows (below 1120 px) and Templates get a separate
   "Sections" button, labelled "Manage sections", that opens the same list and carries the attention dot.
   Admin-only accounts land on Manage › Managers and access. Engineers never see Manage.
3. **Slim Today header.** One band, about 76 px: date label, a small sun mark, the serif headline ("You're on duty,
   Dee."), the partner line ("Eli Novak is your backup"), See week and the one primary action (Hand over / Swap or
   mark out / Edit rotation). No landscape illustration on Today; `dawn.svg` may stay for empty states or sign-in.
   *Later the same day the founder asked to keep the landscape, whole and clearly visible, as decoration:* the band
   is about 140 px. The full illustration (sun included) sits at the band's right end; the text column holds the
   date, headline and one row with the partner line, the primary action and See week. On phones the landscape is a
   full-width strip at the bottom of the band. Manage side-nav group headings are darker and underlined so they
   don't read as links. The small sun mark was removed: the landscape carries the sun.
4. **Wording: "on duty / backup" everywhere.** Replaces "merge master / secondary" and "primary" in the UI, messages,
   templates, help text and docs. Config keys and API fields keep their names (no migration), the UI maps them.

Built on 14 Dec (DW-6 to DW-8 in the PRD): routes are `/manage/people`, `/manage/managers`, `/manage/repositories`,
`/manage/owners`, `/manage/templates`, `/manage/delivery`, `/manage/chat`, `/manage/fields`, `/manage/areas`,
`/manage/protected`, `/manage/teams`, `/manage/connections`, `/manage/hours`, `/manage/audit` (and `/manage/setup`,
reached from Connections). `/settings`, `/people` (with `#repos`, `#owners`), `/templates`,
`/connections`, `/audit`, `/managers`, `/owners`, `/setup` and `/team` redirect. `/slack` stays the demo chat for
engineers and opens Manage › Chat preview for managers. Delivery also holds the summary writer and tone switch
("Writing"); Requesting teams also holds the authors table. The nav model is `web/src/components/shell/nav.ts`; the
Manage frame (side nav, breadcrumb, phone section list) is `web/src/components/manage/manage-frame.tsx`.

## What we learned

We inspected the code and exercised isolated FastAPI demo sessions using the sample Monday, 7 December 2026, 08:52 Amsterdam time. The findings are reproducible product walkthroughs. We have no user-interview or production impact data yet.

| Observation before Dawn | Why it mattered | Decision |
|---|---|---|
| Dee, Eli and Ada all got the same first task. My duty counted seven owned by Dee while Today’s filter counted eight. | Helping with a request is different from owning it. | Split ownership, supporting review and team scope. Use the same assignment identity for My duty and Today. |
| A confirmed undeclared production change appeared seventh, then 42nd in a flood. | A short queue could conceal dangerous work or let old reviews starve. | Show one featured change inside the first five. Reserve early space for open escalation and oldest unreviewed work. |
| Recording a check on !301 produced a local merge-ready state with 0/1 approvals. Its plan was from an older push. | A convincing but incorrect answer can cause a missed review. | Separate GitLab approval, evidence quality, risk, question and escalation. A local check only creates an event and audit record. |
| Asking about !919 twice produced two comments and two DMs. The queue still suggested asking. | The system kept interrupting the wrong person. | Suppress duplicate unresolved asks. Retain the risk, switch the clock to the request and return changed evidence to review. |
| Marking Dee out left her assigned to waiting work and an open escalation. Changing a pinned pair hid the new names. | The returning author could have nobody available to respond. | Preview changed dates, pairs, recipients and requests. Cover started work on absence and keep the original history. |
| Nine polls produced eight routine DMs for Eli. Three serious changes arriving at 18:00 waited until morning for an alert. | Routine traffic was loud while urgent traffic was late. | Group arrivals by recipient over ten minutes. Detect serious risk independently of assignment hours. |
| Three watched MRs appeared unassigned, two calendars were unreadable, setup still showed complete, and the backup could receive 44 MRs. | Managers needed to distinguish real gaps from someone else's responsibility. | Join ownership, availability, delivery, capacity and maintenance. Require positive confirmation before changing work. |

## What each role sees

- **On duty** gets the duty pair, Hand over, five upcoming workdays on demand and a five-request preview. The seeded order starts with !919, !624, !906. The feature counts once. Use search and combinable filters for large queues.
- **Backup** gets an explicit owned count and a separate supporting queue. Urgent support and owned follow-ups surface even with zero assigned. An overflow assignment appears under I own.
- **Off duty** gets the next shift and partner, swap and absence access through My duty, pending swaps and any direct work. An engineer outside the rotation gets joining guidance. Authors with access see their missing field or declaration. External authors keep the direct notification flow.
- **Manager** gets decisions, a short team sample and dated maintenance. The seed has two interventions. One is possible deletion on watched !301, with Bo and Fay still the GitLab reviewers. The other covers Hal and Ivy on Thursday and Friday. Acknowledging a watched risk records follow-up against that evidence and reviewer set. A calendar confirmation applies to the listed person, role and day only. It never changes a calendar or pretends the connection recovered.
- **Admin only** lands on Manage › Managers and access. Today remains available as a read-only team queue. Combined manager/admin accounts get Managers and access under Manage. Managers with personal responsibilities can open their own queue.

Dawn combines the compact navigation and review list from Relay with the warmth of Daybreak, now a compact band with the whole landscape (decision 3, as amended). Keep the headline about duty, the strongest colour for the immediate action, and evidence in the drawer. Only the navigation stays fixed. Desktop navigation supports labels or icons. The mobile menu retains all permitted destinations. The default type stacks use local fonts so offline builds need no font download.

## Implementation map

| Area | Source and invariant |
|---|---|
| Personalized priority | `backend/src/mergeduty/domain/queue.py` ranks within responsibility. `services/views.py` assembles evidence and clocks. `GET /api/today` returns the ordered ID lists and rows together. Keep the older group ordering on `/api/queue` for existing consumers. |
| Next actor | `services/facts.py` derives a question from the last request and evidence fingerprint. `services/ops.py` records decisions, updates posts and covers handoffs. `record-approval` is a compatibility route for a local dependency check. It cannot grant approval or resolve an escalation. Resolution takes a nonempty outcome. |
| Time | Show business time since ready, request or escalation. A turnaround breach requires a configured target and no qualifying first review. Long waits remain advisory without a target. |
| Intervention | `services/workday.py` creates manager-only issues. `POST /api/today/confirm` recomputes the proposal under the store lock. It requires the state version and returned issue key. A stale proposal returns 409. Previews run on a copy with outbound webhook delivery disabled. |
| Capacity | `secondary_max_open` defaults to 8 independently of `overflow_max_open`. When both are full, suggest one available person at a time, limited by their remaining capacity. Skip unreadable calendars, authors, committers, started work, approvals, escalations and watched repositories. This is a soft threshold. Confirm each transfer explicitly. |
| Notifications | Morning Slack and email use the viewer’s active work. The app edits its first routine assignment message in the ten-minute window. Non-editable transports get the first delivery and a deferred summary. High and Critical alerts bypass that grouping. Delivery errors retain the retry and dead-letter path. |
| Weekly | Simulated Monday 08:30 sends the manager digest according to channel and user preferences. Compare the two previous full weeks. Report counts, working-time median and p90, still waiting, actual merge elapsed time, the most repeated team/field gap and sustained excess load adjusted for available working days. No public ranking. |
| UI | `web/src/app/page.tsx`, `components/today/review-queue.tsx`, `components/shell/`, `components/manage/`, `components/mr/`, `styles/dawn.css`. With no `tab`, the queue opens on the first non-empty scope. Link scopes use `?tab=mine`, `?tab=support` or `?tab=team`. A drawer adds `mr` and optional `action`. Opening a link never executes a mutation. |

## Reproduce and validate

Use `make dev` and open the dashboard served on port 3000. The HTML audit is standalone. The Next.js dashboard needs its API and assets served over HTTP. Use a disposable demo state for experiments. A reset discards the active demo history.

1. Compare Dee (7 owned, 1 supporting), Eli (0 owned, 7 supporting), Ada (next backup shift 14 December with Ivy) and Nia (outside the rotation). Check the first five requests and open a drawer with j, k and Enter.
2. As Dee, request information on !919. Repeating the API request should leave one comment and one request DM. As Max, open that request and use **Simulate author update**. The declaration changes, High risk remains, and the owner is notified. No real repository changes.
3. Record a dependency check on !301. Expect 0/1, an estimate warning and the original GitLab reviewers. Check !624 separately. Resolution requires a recorded outcome.
4. Preview marking Dee out and confirm coverage for waiting work and the escalation. Pin Ada and Bo on Friday, then preview Ada out. Expect the proposed pair Bo and Cy with the pin marked.
5. On a fresh demo, inspect Max’s two issues. Confirm both, then verify the quiet state and maintenance reminder. Flood to 55 open. The first relief preview proposes eight of Eli’s 44 untouched requests to Ada. Confirming leaves Eli with 36, so more relief may be needed. A second confirmation from an old screen must fail.
6. In a separate fresh demo, advance to 18:00 and inject nine burst requests. Expect three urgent channel alerts immediately, no duplicates at the morning run. Compare a daytime series of nine single polls and verify one edited routine assignment message for Eli.
7. Run `make check` and `make build`. Run `make a11y` with a browser and the dev server available. Check both themes at phone and desktop widths and a long localized name.

## Remaining boundaries and pilot questions

- This repository runs against a persisted demo and simulated time. Real GitLab polling, plan ingestion, calendar verification, live delivery guarantees and concurrent production workers still need adapter-level validation. Recompute facts and evaluate alerts on each relevant inbound update. The included author simulation handles a missing declaration on a trusted plan.
- Approval state is authoritative in GitLab. Historical events are retained. The demo cannot reconstruct previously closed escalations or recall messages that a real provider has already delivered. Preview and undo operate on local state.
- The ten-minute grouping, backup capacity threshold and ranking are product defaults. Measure duplicate contacts, messages per assignment, alert latency, uncovered follow-ups and p90 first review against comparable weekdays during a two-week watching period. Check whether a reviewer can name their next action within ten seconds and a manager can explain uncertain coverage in thirty. These are pilot goals.
- The digest links to the ready-date list and the team overview. The available-day comparison uses the current pool and recorded absences.

## Detail surfaces · 15 December 2026

DW-14 through DW-18 implement the follow-up in [DETAIL-AUDIT-2026-12-15.md](DETAIL-AUDIT-2026-12-15.md). Preserve the distinction between an unreadable calendar and a known absence, a recent bot note and a readable current plan, and a recorded dependency check and a GitLab approval. Preview versions are compared under the runtime lock. Swap acceptance requires the preview revision. The two-week notice limit is independent of which edited dates the preview shows. Keep integration work separate from the sample workflows.

Use the audit's verification section for the remaining browser checks. Run the journey suite against a fresh demo with a separate state file. The rejected-action and hold tests intercept submissions.

## Visual review · 15 December 2026

DW-19 keeps the landscape, illustrated people and serif titles as the recognizable parts of MergeDuty. The queue leads with risk in plain language. Only the environment and MR reference need the red label. On My duty the partner is named in full and yellow marks today. Future shifts are regular rows. The demo clock stays neutral.

Use a page title for the destination and a section title for the thing being edited. Avoid repeating both titles or filling the page with instructions. Keep the primary action near its context. Manage keeps its list scrollable on short screens. See the [laptop layout](LAPTOP-AUDIT-2026-12-16.md) for section picker behaviour. Route changes no longer replay a staggered animation or remount page content to animate it.

The sample render review covered 30 views across three roles. Static markup can verify content and heading hierarchy. Browser verification remains open for layout, focus, contrast and the live trend chart. Run make a11y against the running demo in both themes. Inspect the 1024 px navigation and the template editor with a long message.

## Manager decisions · 15 December 2026

DW-20 separates the two questions behind the Today actions. A manager can take follow-up for a watched risk while the GitLab reviewers and warning stay in place. The dialog shows the evidence quality, the resource, the proposed owner and a link to the MR. The decision carries its own facts even when the ranked queue is capped.

A manager may hear back from one reviewer before the others. Each availability checkbox refers to one person, day and role. All start clear. The client sends only the selected keys and previews the same selection it saves. The server validates them against the current version and pending checks, records only those shifts in the audit log and leaves the rest on Today. Omitting shift_keys preserves the earlier whole-group API. An explicit empty list is rejected. Neither action contacts anyone.

See test_dw20_manager_decision_details and the manager steps in web/scripts/journeys.mjs. Browser checks for these dialogs remain open because Chrome aborted at launch in the development sandbox.

## Rotation planning · 15 December 2026

DW-21 starts with the 7–8 December manager example. Moving Dee’s on-duty assignment promotes Eli on Monday. Fay fills the vacant backup role. A whole-day swap also changes Tuesday’s backup, which used to change the starting reviewer for every subsequent automatic day. The demo then changed 75 dates and 64 fell outside the two-week notification window.

- The manager starts on a week. Week, two weeks, month and calendar quarter share one date selection and a separate Timeline/List preference. The displayed range is clipped to 90 days back and 120 days ahead. Historical working days with no record are excluded. Open reviews are live counts. Duty, backup and absence totals are for the displayed period.
- Date edits preserve the automatic rotation unless the manager explicitly chooses recalculation. A local pin overrides the displayed pair while the underlying sequence still advances normally. A pre-existing pin keeps its original successor. Absences still affect availability and can change the calculated rotation. The absence preview includes those additional dates.
- The manager can stage independent edits in this browser tab, inspect a combined preview and publish once. The server validates all dates and roles before writing, rejects overlapping dates and checks the preview version under the state lock. The preview separates individual recipients from channels, shows the notification cutoff, and distinguishes direct changes from subsequent changes. Assignments, escalation follow-up and high-risk work are shown together.
- Suggestions use the displayed period, verified calendar access, current workload and the configured capacity limits. Known absences are disabled. A manager can ask for a reply in My duty or record a confirmation after direct verification. Declining flags the shift for cover and preserves the assignment until a replacement is chosen. Requests are scoped to one person, date and role. Changing the assignment invalidates the response. No production delivery adapters were added.
- See domain/rotation.py, services/planning.py, services/facts.py, tests matching dw21 and the Rotation components. Run make check, make build and make smoke. Browser regression scenarios in web/scripts/journeys.mjs and web/scripts/a11y.mjs still need an environment where Chrome launches. The sample preview is an offline review aid, separate from the live workflow.

## Persona follow-up · 15 December 2026

The [persona walkthrough](PERSONA-AUDIT-2026-12-15.md) is the baseline. This pass implements the retained PX requirements in [the PRD](PRD.md). The developer who worked on a file is useful context for a reviewer. We deliberately kept this within MR detail and retained the existing three access roles.

- **PX-1.** The MR detail response and the escalation write share the actor-aware owner rule. The backup escalating sends follow-up to the on-duty reviewer. An outdated confirmation is rejected. Today shows who actually follows up. Handover now uses the structured rotation preview, including started reviews that stay behind. It preserves the next automatic assignment. The Monday example previously shifted 74 later dates. Test with and without a question on !919.
- **PX-2.** An author can see their change request and return for the updated state without joining the rotation. The backup sees urgent work first. On !624, Dee follows up even though Eli opened the escalation. Today carries its filters into MR links and the full page links back to the originating list. Insights preserves the selected period, repository and team section during navigation.
- **PX-3.** History uses merged MRs in the same project touching the exact path. It skips the current author and repeated contributors. On !918, Sam is the author, Lou authored !908 and Gus owns the shared workers path. No new notifications, assignments, lookups or permission grants. The demo has workspace-wide MR visibility. Any future per-repository access controls must also govern historical matches.
- **PX-7.** Current open work is grouped by the next step. The drill-down shows the responsible person and elapsed time. Weekly arrivals and remaining open items use the local ready date. Resolutions use the local date of the first recorded decision, including escalations. Backup decisions are a subset, based on the recorded duty pair for that date. These counts do not imply GitLab approval or merge. The weekly CSV follows the selected period and repository. Existing trend charts retain their 12-week context.
- **Checks.** Run make check, make build and make smoke. Regression tests are in backend/tests/test_api.py under test_px. Browser journeys and accessibility scenarios include the author, backup, handover, history and weekly drill-down. The local sandbox could not start a browser or bind a listening socket. Repeat make journeys and make a11y against a running demo before claiming browser validation. All data and delivery in this review were simulated.

## Insights · 15 December 2026

[Decision audit](INSIGHTS-AUDIT-2026-12-15.md) · [Requirements IN-1 through IN-5](PRD.md#insights--15-december-2026)

- **Scope.** The portal opens on the last completed Monday–Sunday week. Filters for 1, 4 and 12 weeks, repository and clock travel between tabs and into MR detail. The context chart always shows 12 weeks. Working targets disappear in clock hours. A comparison needs a covered period and at least five measured waits in each window. Five is a presentation choice, not a significance test. Launch comparison has its own dates.
- **Overview.** Wait is measured from ready until the first human approval or request for information. Pending reviews use current age. Closed items without review are excluded from wait statistics. Completed-only median and p90 explain how unresolved work affects the distribution. Weekly CSV uses the selected dates. First decisions, backup decisions and finishes use event dates. Arrivals, waits, risk and still-open arrivals use ready dates. A finish needs a merge timestamp or recorded close event. Open now uses the current stage regardless of arrival date.
- **Bottlenecks.** Measure whole-journey medians independently from stage medians. Information request through approval can involve several people. Checklist gaps reflect the available description and rules. They suggest examples for coaching without claiming causation. The author filter applies to submissions. Notification timing now lives beside the message time in Manage › Rotation and hours.
- **Team & capacity.** Managers can sort requesting teams and inspect the records behind counts. Team gaps use information-request-first arrivals. Load counts first reviews by review date for the rotation pool. Per day uses only first reviews during primary shifts. Weekly concentration uses the larger of ±25% or two reviews around the pool mean, rounded to whole reviews. Two high weeks in the selected window are highlighted. Leave and duty context are visible because counts alone cannot determine fairness.
- **Risk & quality.** All reviewers can inspect the three first-decision groups and subsequent merge status. Each severity counts distinct MRs at their highest risk. Managers also see live risk by repository across all dates, separate from the selected arrival history. Both lists group resources by MR and show the plan source, responsibility and reasons.
- **Validation.** See test_in1 through test_in5 in backend/tests/test_api.py, plus web/scripts/journeys.mjs and web/scripts/a11y.mjs. Run make check, make build and make smoke. Browser checks require a running demo with Chrome. The offline preview uses simulated data and cannot validate interaction, keyboard focus or contrast.
