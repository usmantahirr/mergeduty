# Browser audit of the running app (8 Dec 2026)

Checked at localhost:3000 (master aa9c9d5) as manager+admin (Max), engineer (Dee), in light and dark, at 1440 px
and 375 px. No console errors. Fixes are proposals for the founder's approval; the polish pass
(docs/POLISH-RESEARCH.md, docs/COMPONENT-MAP.md) runs together with them.

## 1. Bugs and wrong information (fix first)

| # | Where | Problem | Fix |
|---|---|---|---|
| B1 | Insights, "Are MRs waiting too long" | The arrival bars don't render; only the wait line shows, though the legend lists bars | Render the bars (left axis) |
| B2 | MR detail !919 | "Minimum information 8 of 8 present, everything is there" while the banner says the destroy isn't declared | When the plan destroys something the description doesn't list, the "Expected destroys" field fails ("says none, plan destroys 1") |
| B3 | My duty as Max (manager, not in a rotation) | "Ask a manager to add you to a project" shown to a manager | Managers see "You're not in a rotation. Add yourself in People" with a link; engineers keep the current line |
| B4 | Team overview, sankey "Use it" | "Talk to that team's lead and share their read-only page": that page and role no longer exist | "Talk to the team that sends them; their numbers are in the table below" |
| B5 | Team overview, "Is the load fair?" | 7 of 9 people show orange "outside the band" because the band is ±1 review | Band = within 25% of the average (min ±2); orange only when outside for 2+ weeks |
| B6 | Every page, bottom right | The floating "Demo" button covers the last row's Edit/Remove buttons | Move demo access into the top bar's demo pill; remove the floating button |
| B7 | Today, new MR | "0 m" waiting | Show "New" until 5 working minutes |

## 2. Repetition (one home per fact and control)

| Fact or control | Shown in | Keep it in | Remove from |
|---|---|---|---|
| Who you are | top bar person menu, sidebar footer (name, role, Sign out) | sidebar footer (name, role, Sign out) | top bar person menu (demo switcher moves into the demo pill) |
| Demo tools | top bar "Demo clock", sidebar "Demo" section (Chat, Demo controls), floating Demo button | one "Demo" pill in the top bar opening a menu: clock, chat, controls, reset | sidebar Demo section, floating button |
| "Gus out today" | duty card note, Latest feed | duty card | Latest feed (out-of-office isn't an event) |
| !919 undeclared destroy | header chip, red banner, summary line 3, plan table "Not declared", risk "High" | banner (with the table showing the row) | header chip (keep "Waiting…" only) |
| Claude findings | summary line 4 and a "Claude review" card saying 0/0/0 | summary line 4 | the card when there are no open high/medium findings |
| Needs attention on Connections | banner lists 3 issues; each row repeats the same sentence | rows (with the orange text) | banner becomes "3 need attention" with jump links |
| Risk counts | Team overview tiles and the sentence under "How risky…" | tiles | the repeated sentence ("24 destroyed…, 13 undeclared") |
| Your assigned MRs (engineer) | Today "Assigned to you", Today "Mine" tab, My duty "Assigned to me" table | Today queue with the "Mine" tab | My duty table (My duty = your days, swaps and settings) and the "Assigned to you" figure becomes a link to the Mine tab |
| Problems / Open MRs "None" in every People row | People table | | show an empty cell, not "None" |

## 3. Too complex for a first visit

| # | Where | Problem | Fix |
|---|---|---|---|
| C1 | Message templates | The editor shows raw template code (`{% if %}`, `{{ … | default(…) }}`) to managers | Default view: the message as text with field pills and simple "show only when…" toggles; "Edit code" behind an Advanced switch, for whoever maintains them |
| C2 | Rotation header | "Platform infra · Europe/Amsterdam · notify 08:45 · 9 in the pool · 90 days back, 30 ahead" | "Platform infra · morning message 08:45"; the rest lives in Settings |
| C3 | Rotation, next 30 days | "2 (5)": brackets for out-of-office days are unexplained | "2 days · 5 out" |
| C4 | Sidebar for managers | 11 items + 2 demo | Fine once the Demo section goes; Owners could move into People and repos as a fourth tab |
| C5 | Settings | One long form mixing daily rotation settings and rare admin ones | Two groups with headings: "Rotation" (time, days, target, overflow) and "Advanced" (channels, summary writer, shadow mode, digest), Advanced collapsed |
| C6 | Insights heatmap | Columns 07, 18, 19 are always empty | Show 08–17 only |

## 4. Harmony (one design system)

| # | Problem | Fix |
|---|---|---|
| H1 | The help "?" sits in a different place on almost every panel (before a note, after a link, on its own line, wrapped under the title) | One panel header component: title left, meta text, actions, "?" always last and right-aligned on the title row |
| H2 | Panel titles mix a bold title plus a grey "· explanation" on some panels and not others | Title only; explanation moves into the "?" |
| H3 | Orange means "warning" on the stage bars, "outside fair band" on the load chart, "spike week" on arrivals, and "expected destroys" on fields | Orange = needs attention only; spike week becomes a darker neutral; other highlights use the action blue |
| H4 | Sidebar footer wraps "Manager and admin · Okta" over 3 lines and "Sign out" over 2 | Name on one line, role on one line, Sign out as an icon button with a label in its tooltip |
| H5 | Long resource addresses break mid-word in Destroy watch | Single line with ellipsis, full address on hover and in the MR |
| H6 | Card heights in Today's top row force empty space in the duty card | Duty card content-height; figures column matches it |
| H7 | Buttons: primary blue, outlined, and text buttons with different heights (34 / 38 / 40 px) | Two sizes only (36 and 40), one radius, one outline colour |
| H8 | Dark mode: the merge master's avatar (navy on near-black) and the sidebar (navy on near-black) lose their edges | Avatar uses the action blue in dark; sidebar gets a 1 px border and a slightly lighter navy |

## 5. Phone (375 px)

| # | Problem | Fix |
|---|---|---|
| M1 | Top bar overflows: the theme toggle is cut off | Search becomes an icon; demo pill and theme go into the menu |
| M2 | Queue table scrolls sideways, hiding waiting time and flags | Below 640 px each MR is a card: title, waiting, flag, assignee |

## 6. What already works well

- The approver summary and the undeclared-destroy banner read clearly and are the strongest part of the product.
- Owners with the path tester, and the Connections list, are easy to understand.
- Setup reads as a calm checklist.
- Speed: Today 72 ms, MR detail 17 ms, Insights 45 ms on 5,502 MRs (warm).
