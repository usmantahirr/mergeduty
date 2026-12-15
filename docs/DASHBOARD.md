# Dashboard

**14 December update.** [Dawn](DAWN.md) supersedes the older navigation, Today and approval instructions below. Keep the older sections as historical context for the other screens.

**Navigation (14 Dec, DW-6).** A top nav for everyone: Today · My duty · Rotation · All MRs · Insights (Team overview is
Insights › Team). After a divider, Manage (managers and admins) opens the Manage area with a side nav grouped by job:
Team (People and pool, Managers and access), Repositories (Repositories, Owners), Messages (Templates, Delivery, Chat
preview), Rules (Required fields, Areas and environments, Protected resources, Requesting teams), System
(Connections, Rotation and hours, Audit log). A breadcrumb ("Manage › Team") sits above each title; the only status
in the side nav is a dot on Connections. The [laptop layout](LAPTOP-AUDIT-2026-12-16.md) shows navigation labels
from 1080 px by default, icons from 800 to 1079 px and a menu below 800 px. Manage uses the breadcrumb to switch
sections below 1120 px and throughout Templates. Sections 6 to 9 below now live in Manage.

Visual design (four core screens, clickable, built on the sample data): https://claude.ai/artifact/9Evgi4Bu7CnxSYUS86Uiv5
Look: Inter, neutral grey ground, white cards, one indigo accent (#4F46E5); red only for undeclared destroys and
escalations, amber for missing information and long waits, green for healthy.

MergeDuty is an internal tool for daily review and duty planning. Keep frequent actions close to the evidence,
preserve work when the window changes size and make current data easy to scan.

## Look and feel

- Clean neutral palette with one accent colour; light and dark mode (follows the system, with a toggle).
- Inter for text, a mono font for MR numbers and resource addresses.
- Avatars (initials) for people everywhere; status colours used sparingly: green healthy, amber waiting long,
  red undeclared destroy or escalation.
- Live: the queue, the pair and counters update through Server-Sent Events, with a subtle highlight on change.
- Command palette (Cmd+K): jump to an MR, a person, a day; actions like "Hand over today" or "Mark Gus out".
- Keyboard shortcuts on lists (j/k, enter, g t for Today, g c for Calendar).
- Empty, loading and error states designed, not default.
- Every manager action shows a confirmation with who will be notified, then a toast with Undo (30 s).

## Screens

### 1. Today (home)
- **Duty card:** who is on duty and who is backup today, with avatars, since when, and "Hand over" (on duty) or
  "Reassign" (manager). Below it, tomorrow's pair.
- **Queue health:** open MRs, oldest waiting (with a ring that fills toward the turnaround target), MRs waiting
  past target, MRs flagged.
- **Live queue:** table of open MRs: number, title, repo, area chips, env chips, age bar, assignee avatar,
  flags (undeclared destroy, missing info, escalated, similar hint), last action. Sorted by "needs attention".
  Click opens the MR drawer.
- **Escalations strip:** open escalations with owner and age.
- **Activity feed:** assignments, decisions, handovers, in real time.

### 2. MR drawer (opens over any screen)
- The 5-line summary exactly as posted on the MR.
- Plan changes table: address, action; destroys and replacements highlighted, declared vs actual marked.
- Checklist with ticks.
- Review bot findings by severity.
- Similar past MR hint with a link and its outcome.
- Timeline: opened, assigned (with reason), commented, decision, merged.
- Actions: Take, Request info, Escalate, Open in GitLab.

### 3. Rotation calendar
- Month and week views. Each day shows on-duty and backup avatars; holidays greyed; out-of-office shown as a
  striped band on the person; pinned (manual) days marked with a pin.
- **Drag and drop** (manager): drag a person onto a day to reassign, drag between days to swap; preview of who
  will be notified before saving.
- Side panel: the next 30 days per person (how many days each holds) so fairness is visible.

### 4. Insights (metrics)
- Period picker (week, month, 12 weeks) and repo filter.
- **Time to first review** line chart (median and worst), with a vertical "MergeDuty launched" marker and the
  before/after numbers called out. This is the headline chart for the demo.
- Waiting past target (bar per week; off until a target is set).
- Arrived vs resolved per day, with resolved-by-backup stacked.
- Arrival heatmap by weekday and hour (shows when MRs land, helps pick the notify time).
- Reviews per engineer per week (bars) and days on duty.
- Missing-information warnings per MR, trend by week, with the most-missed fields.
- Most complete MRs by team (positive framing, no shaming).

### 5. My duty (personal page)
- My next duty days, my open assigned MRs, my reviews this month, "request a swap".

### 6. People and pool
- Pool order with drag to reorder; active toggle; Okta-linked identity (email), GitLab username, Slack user,
  calendar; manual out-of-office ranges.

### 7. Owners
- Per repo: pattern → owners table, source badge (CODEOWNERS file or portal), add, edit, override.
- "Test a path" box: type a path, see who owns it and which rule matched.

### 8. Settings (now split across Manage, 14 Dec)
- Repos (add with token reference; "test connection"), required fields, area and environment rules with a live
  preview against the last 20 MRs, notify time and time zone, overflow threshold, turnaround target, channels on
  or off, LLM on or off, shadow mode.

### 9. Audit log
- Who changed what and when, with before and after, filterable.

### 10. Wallboard (optional, `/wall`)
- Full-screen, read-only: today's pair, queue count, oldest wait, a live ticker. For a team TV. Signed in with a
  engineer role.

## Demo controls (only when DEMO_MODE=true)
A small floating panel: simulated clock (jump to 08:45, play a day), inject an MR scenario, mark someone out,
reset data. Plus links to the fake Slack view (each person's DMs and the channel, with working buttons), the fake
GitLab MR page (renders the sticky comment) and Mailpit.
