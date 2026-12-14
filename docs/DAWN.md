# Dawn · Today and the daily review workflow

**14 December 2026 · Implementation handoff · DW-1 through DW-5**

Read the [original usefulness audit](../design/usefulness/MergeDuty-Audit.html) for the walkthrough, initial measurements and rationale. It opens offline with its illustrations embedded. The engineer and manager reference images and the direction board (Relay, Signal, Daybreak, Dawn) were moved out of the repository on 14 December to keep it small; they are in git history before that date. The running app uses the API, local SVG art and live session permissions.

Start with [PRD acceptance criteria](PRD.md#dawn-workflow-milestone--14-december-2026), then the tests named `test_dw` in [test_api.py](../backend/tests/test_api.py). These notes take precedence over earlier descriptions of Today, its sidebar and its local approval action. Keep the existing rules in [CLAUDE.md](../CLAUDE.md), particularly the boundary around GitLab approvals and watched repositories.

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
reached from Connections and Rotation and hours). `/settings`, `/people` (with `#repos`, `#owners`), `/templates`,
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
- The digest links to a weekly list and team overview. The list filter uses opening date, while the review cohort uses ready date. A dedicated ready-date drill-down would make draft-heavy weeks easier to reconcile. The available-day comparison uses the current pool and recorded absences.
