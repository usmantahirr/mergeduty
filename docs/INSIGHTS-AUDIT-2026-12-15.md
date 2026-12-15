# Insights audit · 15 December 2026

**Implementation update.** IN-1 through IN-5 are implemented in the demo portal. The findings below describe the earlier design. See [the implementation notes](DAWN.md#insights--15-december-2026) and [acceptance criteria](PRD.md#insights--15-december-2026). Browser and usability validation remain open.

**Recommendation.** Keep the wait trend as the main chart. Give it a list of the reviews behind the delay. Put workload and coaching in Team. Keep a direct path to risky changes. Move delivery timing to settings and remove the team flow diagram. Fix the numbers before rearranging the page.

This is an audit of the portal after PX-7. The findings below use disposable demo state on Monday 7 December 2026, Europe/Amsterdam. They are examples of what the product can and cannot tell a user. They do not measure production performance.

## What a manager should learn in ten seconds

> **Eight of last week’s 22 MRs still need a first review.** The oldest is !906 at 21 working hours. The median moved from 1.4 to 1.5 hours while the 90th percentile rose from 3 to 13 hours.

That is a reason to inspect the eight requests. Open the list sorted by age, show who owns each next step, and distinguish managed reviews from watched repositories. Let the manager inspect an MR before considering redistribution. No target is set in the sample, so none of these numbers alone establishes a missed commitment.

The current headline compares 6.3 hours before launch with 1.5 hours in the last week. It makes a strong case for adoption while drawing attention away from the latest deterioration. Keep the launch comparison as an optional view.

## Who needs what?

| Person | Decision | Best view |
|---|---|---|
| Manager on Monday | Should I intervene, and where? | Change from the previous comparable week, unresolved cases, review owners and escalation follow-up. |
| Manager planning capacity | Should I move work or change the rotation? | Reviews per staffed duty day, backup contribution, absences and current work. Link to the relevant dates in Rotation. |
| Manager configuring review standards | Which recurring omission should we fix? | A ranked list of gaps by team and repository, examples, and a link to Required fields. |
| Reviewer or backup | Does a recurring delay need my attention? | Keep immediate work on Today. In Insights, offer the waiting list filtered to my responsibilities and an explanation of how time is counted. |
| Developer authoring an MR | How can I avoid another round of questions? | Common omissions in this repository and an example of a complete MR. Keep current requests on Today. |
| Access administrator | Who has manager access? | Keep this in Managers and access. No additional Insights access needed. |

## Trust issues to fix first

| Finding | Evidence | Acceptance check |
|---|---|---|
| Two definitions of last week | Review speed counts 22 arrivals for 30 Nov–6 Dec. Team counts 24 because it also includes Monday’s !920 and !412. Four weeks similarly gives 89 versus 91. | Both views use the same local start and exclusive end for completed periods. Live open work remains explicitly separate. Show the effective date range and repository on each tab. |
| Several timeframes under one selector | The 12-week trend covers 245 arrivals. The headline tiles use only the 89 after launch, as they do for four weeks. Checklist always uses four recent weeks. The risk headline still says “last 4 weeks” on the week view. | Default to the selected period against the previous equal period. Label any fixed context and highlight the selected weeks. Suppress comparisons with insufficient data. |
| The target changes meaning with the clock | A test target of four working hours stayed at 4 in clock mode. Last week’s tile switched from neutral at 1.5 working hours to red at 9 elapsed hours. | Evaluate the commitment in working hours. Hide the target line in wall-clock mode or render a separate working-hours result. |
| Load contradicts its own bars | Team reports “Everyone is within the fair share (0–4 first reviews)” while Cy and Ivy each have five. The message conflates being outside the range with meeting a multiweek alert threshold. | State the observation and persistence separately. Show duty days beside reviews. Avoid judgments about fairness when staffing, complexity or volume differ. |
| The risk list loses its filter | “See all 26” in the since-launch watch opens 52 MRs across all history. The watch counts resources while the list counts MRs. “Open now” is also limited to arrivals within the selected period. | Link to those exact distinct MRs. Label resource and MR counts. Include older unresolved risks in the live queue. |
| “Resolved” suggests work is finished | Last week had 22 arrivals, 17 first decisions and eight arrivals still open. Three decisions came from earlier arrivals. !624 was escalated, so it counts as resolved while still open and waiting for first review. | Name the measures “Arrived”, “First decisions”, “By backup” and “Still open from this week”. Add merged or closed counts if measuring completed throughput. Preserve the underlying MR links. |

## Chart-by-chart verdict

| Current element | Decision | Why |
|---|---|---|
| First review trend, median, p90 and volume | **Keep as the main chart** | The long waits are the useful signal. Include the number still waiting in the headline. Give each week a visible, keyboard-accessible link to the unresolved subset. Leave gaps where data is missing. |
| Four headline sparklines | **Reduce** | The first repeats the main plot. Retain time to merge as secondary context. Move first-pass approval to coaching. Rename “Fair load” to “Busiest reviewer’s share” and link managers to Load. The current link opens Destroys for managers and returns engineers to Review speed. |
| Open now and weekly activity | **Keep** | These are the strongest paths from a number to a real MR. Distinguish current stage from first-review status. An escalation may still lack its first review. |
| Time breakdown | **Rework** | Four-week information-request bars sum stage medians to 6.2 hours. The median end-to-end for those same 50 MRs is 6.4 hours. Show the measured total separately. “Back and forth” spans the question through approval, so avoid assigning that entire wait to the author. |
| Missing fields | **Keep for coaching** | Show the leading gaps, base counts and examples. In the since-launch Team sample, six of 13 Payments MRs that received an information request had a rollback-plan gap. This suggests checking the template. The data cannot establish the reason for every question. |
| “Do risky MRs get stopped?” | **Replace with outcomes** | Of 14 MRs with undeclared changes across four completed weeks, 11 received a question or escalation first, one was approved first and two had no decision. All 11 queried or escalated MRs eventually merged. The sample establishes intervention, not prevention. Show the three groups and link to their evidence. |
| Arrival heatmap | **Move to Rotation and hours** | Useful when choosing a notification time. The busiest sample slot over 12 weeks averages only one MR per week. Avoid staffing recommendations from a single peak. |
| Destroy watch and severity trend | **Keep watch, condense trend** | Lead with open risk, confidence in the evidence and responsible person. Show high-risk MRs as a count and share of arrivals. Include low risk or clearly state what the chart omits. |
| Team flow diagram and team table | **Remove diagram, improve table** | Only 82 outcome counts appear for 91 MRs in the since-launch sample. The diagram omits undecided work and favors high-volume teams. Use one sortable table with counts, rates, unresolved work, common gaps and accessible drill-down buttons. |
| Reviewer workload bars | **Keep for managers** | First reviews show concentration. Add days on duty and backup, time off and current load. Separate repeated concentration from an isolated busy shift. Avoid a performance leaderboard. |

## Measurement and validation

Last week, 14 MRs with a completed first review had a median of 1.19 working hours and p90 of 1.8 hours. Including the eight pending MRs at their age on Monday gives 1.5 and 13 hours. Both perspectives are useful. Label the mixed series explicitly and show outstanding age separately so users understand why historical values can change. Keep waiting work visible even when the completed median looks healthy.

For a pilot, ask a manager to identify the oldest waiting review, explain who follows up on !624 and find one concrete change to improve author submissions. Ask an engineer to find a relevant example without opening admin settings. Check the same tasks with one repository, a week with no arrivals, both clocks and an older unresolved risk. Each number should lead to the same set of MRs as its export or clearly explain a difference in units.

Reviewed [Review speed](../web/src/app/insights/page.tsx), [Team](../web/src/components/team/team-overview.tsx), [charts](../web/src/components/charts/wait-trend.tsx), [supporting visuals](../web/src/components/charts/insight-charts.tsx), [view models](../backend/src/mergeduty/services/views.py), [metrics](../backend/src/mergeduty/domain/metrics.py) and [time calculations](../backend/src/mergeduty/domain/insights.py). Checked sample API responses for both roles, all period choices, repository filters, sparse results and a temporary target. This is a decision and data audit. Live browser behavior and user testing remain unverified.
