# MergeDuty detail surfaces · 15 December 2026

**Recommendation** — Keep the Dawn shell, the shareable MR drawer and the rotation day panel. Fix decision accuracy and assignment eligibility first. The most useful improvements remove contradictory signals and make the consequences of a click visible.

Reviewed the working tree after DW-13. This is a proposed backlog. No runtime changes accompanied the audit.

## Evidence and limits

- Rendered the React drawer for all ten open sample MRs with Dee’s API responses. Rechecked 23 server-rendered page and drawer scenarios across on-duty, backup, off-duty, outside-pool, manager and admin accounts. These checks use mocked routing and query hooks with real sample response data.
- Exercised actions with isolated FastAPI test clients on the sample Monday, 7 December 2026. All changes used disposable local state. The API and MR table suites passed 73 tests. The findings below include cases outside those tests.
- Inspected component hierarchy, CSS, dialog behavior, copy and state management. Local HTTP binding was denied and Chrome exited on launch. Visual observations concern structure and styling. Phone rendering, contrast, keyboard focus and actual in-browser scrolling still require verification. These are expert walkthroughs with sample data, with no measured user outcomes.

## Fix first

| Priority and surface | Evidence | What should happen |
|---|---|---|
| 1 · MR checks | On !919 the header shows 0/1 GitLab approvals while the green group says “4 checks pass”. The approval is one of those four. This also happens on !624, !906, !301, !918 and !907. The component groups neutral and good results together. | Give pending, unknown, failed and passed distinct labels. On !919 show “3 passed · 1 awaiting approval” alongside the two problem rows. Only successful checks count as passed. |
| 2 · Assignments | In People, moving Dee’s seven MRs to the default on-duty person returned “7 MRs moved to Dee.” All seven stayed with Dee. Moving them to Gus succeeded while he was out. The single-MR endpoint rejected Gus. My duty also offers Gus and out-of-pool Nia where the MR drawer excludes both. | Use the same backend eligibility rule for every entry point. Exclude the current owner, author and unavailable reviewers. Preview a bulk move with eligible, skipped and remaining counts, then revalidate. Report actual changes. Suppress no-op notifications. |
| 3 · Swap request and acceptance | Eli offered his Monday backup shift for Gus’s Thursday on-duty shift. Accept succeeded. Monday now listed Gus as both absent and backup. Tuesday and Wednesday also changed. The request names dates but gives no preview of the resulting pairs. | Label both roles, calculate all changed pairs and affected MRs, block known conflicts, and require a fresh preview if the schedule changed before acceptance. Keep unreadable calendars distinct from known absence. |
| 4 · Mark out | Code inspection. Rotation keeps MarkOutDialog mounted. Its date fields read the initial default only once. Opening from a different day can retain today or a cancelled range. The selected person can persist as well. | Start every opening with the selected date and intended person. Test opening Friday from the day panel, cancelling, then opening Monday. The form and preview must both match Monday. |
| 5 · Rotation confirmations | With demo time on 7 Dec, changing 30 Dec from Dee/Eli to Ada/Bo returned an empty change list and zero recipients in preview and on save. The date changed. The dialog promises DMs, while the service compares only the next 14 days. | Always show the edited dates and exact before/after pairs. State which notices will go out now. If the policy limits notices to two weeks, explain that boundary before save. Avoid promising later delivery without a scheduled job. |

## Engineer workflow

**What should I do about this request?** Keep the title, assignment, first actionable issue, evidence source and GitLab approval count together. Use a single strong button. Keep supporting checks, raw comments and history available on demand.

- **!919** — The risk, resource and next step are useful. The resource appears again in the table, and the request dialog adds a third explanation. Use the top summary to explain impact, link the address to the relevant change, and preview the actual author comment including automatically inserted checklist items. The demo generated both a generic missing-field bullet and a specific request about the same deletion.
- **!301 and !906** — Separate source freshness from coverage. On !301 an older plan reports no destroys while the diff suggests a possible critical deletion. Lead with “Current plan unavailable · possible deletion in diff”. Put the older result under previous evidence. On !906 the latest bot note could not read production. Show “Production plan unreadable” beside the main action. A recent note alone cannot establish production coverage.
- **Watched repositories** — On !301, !150 and !412, GitLab reviewers exist but the empty assignment history promises the next 08:45 run. Name the GitLab reviewers in text and explain who controls assignment. Show a follow-up owner separately when present.
- **!624 and !301 after a decision** — Resolving !624 leaves the original waiting note in the escalation box. The outcome is inside the collapsed timeline. Recording a dependency check on !301 also leaves its note in history. Surface the latest outcome, actor and time near the action. Keep GitLab approval independent.
- **Navigation** — The close control pushes a new history entry. Back can reopen a dismissed drawer. Opening from the chart uses a bare MR query and loses chart state. Preserve the originating filters, scroll position and keyboard focus. Direct links need a safe fallback destination.
- **Shortcuts** — The queue’s T shortcut takes immediately while the drawer asks for confirmation. The command palette offers handover to engineers outside today’s lead role, where the destination does not open it. Make both paths follow the same eligibility and confirmation rules.

## Manager and admin workflow

**What changes if I confirm this?** Keep real recipients, scoped confirmations and the ability to inspect supporting evidence. The manager’s risk confirmation already identifies the resource and preserves the watched reviewers. The calendar confirmation identifies specific shifts.

- **Handover and absence** — Dee’s handover preview had 19 detail lines and ten destinations including the channel. Lead with “Eli on duty · Fay backup”, followed by seven MRs, one escalation follow-up and eleven changed duty dates. Group by impact and let the manager expand each group. Show the recipient list separately. Keep the existing stale-version rejection from Today when applying this pattern elsewhere.
- **People** — Searching disables the same flag that enables opening the person drawer. Disable dragging alone. Fetch the selected row by ID after updates. Pausing Dee notified four people and left her on duty with seven MRs. State what remains assigned and offer a separate handover. Put availability, current role, next shift and workload before identity edits. Keep account deactivation separate from rotation removal.
- **Insights** — The weekly drill-down lists repository and MR number only. Give it a reason to exist by showing title, time to first review or current wait, and reviewer. Offer the existing ready-date view in All MRs with the repository and dates preserved.
- **Repositories and access** — The repository test returns a fixed six rules and twenty recent MRs when the sample check succeeds. Label it as simulated inside the sheet. Invalidate outdated test results after edits. Invite and reset dialogs should distinguish a generated link from confirmed delivery. Keep account expiry and deactivation consequences visible.
- **Templates, rules and audit** — Keep the channel and scenario preview. Show a comparison before replacing an unsaved draft with a historical version. Preview which paths an owner rule changes. In audit detail, prefer changed values and readable names, with raw fields behind a disclosure. Stack long before/after values on narrow screens.

## Visual pass and release checks

The serif MR title and soft surface establish hierarchy. Small chips, status dots, repeated section titles and multiple bordered panels compete with it. Keep the Dawn treatment in the header, use simple dividers below, and reserve strong color for the decision. In confirmations use a short action title and an impact summary. Keep large illustrations out of working dialogs.

1. At 320, 390, 768 and 1440 px, test both themes and long names. The shared dialog currently has no viewport height cap or scrolling body. The People and repository sheets inherit a three-quarter-width side selector. Confirm the footer remains reachable at 200% zoom and with the phone keyboard open.
2. Open the MR from a filtered list, open Request information, cancel, then close the drawer. Escape should dismiss one layer at a time. Focus should return to each trigger and Back should preserve the original list. Repeat with the mobile rotation sheet and a confirmation.
3. Exercise stale data, slow previews, rejected actions, date changes, double submission and reopening after cancellation. Associate visible labels with custom select triggers. Announce loading and inline errors. Test the hold control with keyboard and touch.
4. Run the existing browser journeys and contrast checks, then extend them to cover the cases above. A passing page-level contrast check alone does not cover opened dialogs.

## Implementation references

| Area | Starting points |
|---|---|
| MR trust and navigation | `web/src/components/mr/mr-detail.tsx`, `mr-actions.tsx`, `mr-drawer.tsx`, `backend/src/mergeduty/services/views.py` |
| Assignment and coverage | `web/src/components/manage/people-parts.tsx`, `web/src/components/people/self-service.tsx`, `web/src/components/rotation/mark-out.tsx`, `backend/src/mergeduty/services/ops.py` |
| Confirmations and responsive layout | `web/src/components/md/confirm.tsx`, `web/src/components/ui/dialog.tsx`, `web/src/components/ui/sheet.tsx` |
| Drill-down and previews | `web/src/components/charts/chart-panel.tsx`, `web/src/components/templates/templates-page.tsx`, `web/src/app/manage/audit/page.tsx` |

## Implementation follow-up · DW-14 through DW-18

The walkthrough above records the baseline. The changes below are in the working tree.

| Area | Implemented behavior | Regression check |
| --- | --- | --- |
| Review assignment | Pass, Take and bulk moves use active rotation membership, today's availability and authorship. Bulk changes exclude watched assignments and report remaining work. | Self, out-of-pool, absent and repeated transfers fail without a second notification. A version from an older preview returns 409. |
| Coverage | Swap proposals run against a disposable schedule. Acceptance rechecks the offered roles and requires a preview version. The schedule can show shifts beyond the 14-day notification window. | On 30 December Bo is out. The original Ada/Bo case now fails. Ada/Fay shows Dee/Eli changing to Ada/Fay with no immediate notices. |
| MR detail | Checks separate pending, unknown, failed and successful results. The header calls out incomplete evidence and the latest recorded outcome. Watched assignments remain with GitLab. Request information previews the author comment. | !919 shows three passes, one pending approval and one specific deletion request. !301 shows the estimate before previous evidence. !906 names the unreadable production plan. !624 resolution leaves approvals unchanged. |
| Management | People opens during search and follows the selected ID. Pause and removal disclose retained work. Coverage, assignment, account and simulated chat confirmations use grouped impact and recipients. Link creation and sample repository checks have explicit delivery and simulation language. | Review handover from Dee, inspect affected dates separately and cancel. Check a pause before handing over. Changing any repository input invalidates the previous result. |
| Evidence | Insights shows the review clock and reviewer per MR, with a matching ready-week link. Rule previews use the actual rule resolver over recorded paths. History compares draft text before replacement. Audit shows changed values with raw fields on demand. | Compare both clocks. Preview a network rule and its removal without changing the saved rules. Keep the current template draft after comparison. |
| Interaction | Shared dialogs account for the visual viewport, long text and return focus. MR drawers return to the originating list and use a replace fallback for direct links. T now opens confirmation. | Browser scripts cover 320, 390, 768 and 1440 px, keyboard and touch, rejected and stale form submissions, long names, enlarged text, layered dismissal, previews and contrast in both themes. |

### Verification limits

The local check suite passed 276 tests. The build generated 40 pages. In-process smoke checks covered 12 dashboard URLs and 42 local assets. Server-rendered checks covered 23 role and route scenarios and ten open MR drawers. The browser scripts passed syntax checks. The host denied server binding and Chrome terminated on startup. Actual keyboard focus, touch, scroll, phone keyboard layout, 200% browser zoom and contrast need a browser run. No production services were connected. The sample project remains the source of all demo facts.
