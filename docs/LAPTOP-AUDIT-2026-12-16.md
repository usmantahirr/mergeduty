# Internal dashboard · 16 December 2026

MergeDuty users review requests alongside GitLab, calendars and chat. The layout prioritises full laptop windows and split views. The workspace name remains a label. Widths below are CSS pixels, so the layout also responds to browser zoom.

| Area | Behaviour |
| --- | --- |
| Navigation · DW-6, DW-19 | Show labels from 1080 px by default, icons with accessible names from 800–1079 px and a menu below 800 px. At 760 px tall or less, the header takes 56 px. |
| Manage · DW-6 | Use a section picker below 1120 px. Templates always uses the picker to leave room for editing. |
| All MRs · DW-10, DW-18 | Keep the request visible while comparing columns. Pin status alongside it when the table has at least 960 px. Below 768 px use a list. Closing a drawer after resizing returns focus to the same request if available. |
| Rotation · DW-21 | Keep the selected swap date and assignment edits when crossing 1024 px between the side panel and bottom sheet. |
| Templates · T-1 through T-4 | Show the library from 1280 px. Below 960 px switch between editor and preview. Use independent editor scrolling only from 960 × 700 px. Preserve drafts and wait for validation before enabling Save or Send a test. Offer Retry after a failed check. |
| Insights · IN-4 | Keep row labels visible while comparing team and capacity figures across columns. |

Navigation preloads the manager’s week or the engineer’s month using the same cache key as Rotation. All MRs preloads the default query. The local browser test prints click-to-content times to the terminal. It sends no results to an external service.

## Verification

Lint, type checks, 297 backend tests, 14 template checks and the 40-page production build passed. The isolated demo verified 12 URLs, 43 local assets, role permissions, a featured review and state separation across restarts. Sample renders had one main heading on each of 30 views across three roles. The manager and engineer prefetch ranges were checked with sample data.

Chrome exited during startup in the test environment. Visual fit, keyboard focus, contrast and interaction timings remain unverified in a live browser.

With a fresh local demo at `http://127.0.0.1:8000`, run the following checks from the repository root.

- `make laptop` resizes the window during a shift swap, template edit and MR review. It simulates a failed template check without saving or sending anything.
- `A11Y_BASE=http://127.0.0.1:8000 make a11y` checks both themes at ten window sizes, including 1280 × 720, 1024 × 640 and 640 × 480.
- `make journeys` exercises the role-specific workflows. Also check browser zoom at 125% and 150% with a long template open.
