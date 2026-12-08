# Text audit, 8 Dec 2026: making the screens calmer

The founder said the screens feel daunting and full of text. This audit counts what each screen puts in front of you
today and lists what to cut, what to turn into a shape, and what to move into the "?" tip. Measured in the running
app at 1440×900, signed in as Max (manager), light theme.

## The rules (apply on every screen)

1. **Answer first.** One computed sentence under the page title says what matters now ("6 MRs need attention. Start
   with !624: escalated, waiting 1 d 7 h."). It replaces the descriptive subtitle.
2. **Show the exception, hide the normal.** Healthy, default or empty things shrink to one line, a dot or nothing.
   Problems get the space.
3. **Shapes over words.** Dots, bars, avatars and numbers instead of sentences. The words are in a tooltip.
4. **A word budget.** A card gets a title (2–5 words), its content, and at most one sentence. Explanations, legends,
   footnotes and "Use it:" advice move into the card's "?" tip.
5. **Finding as the title.** A chart's title is what it shows ("Median wait fell from 5.6 h to 1.2 h"). The
   question becomes a small label above it, if it is kept at all.
6. **Six text styles per screen at most** (title, card title, label, body, helper, meta). Today some screens use 15.
7. **Tables show 5 rows and "Show all".** Long cells become a short tag with the full text on hover.

## What each screen shows today

| Screen | Words | Text styles | Labels and pills | Sentences of 10+ words | Target words |
|---|---|---|---|---|---|
| Today | 380 | 15 | 39 | 1 | 150 |
| Insights | 511 | 14 | 52 | 9 | 200 |
| Team overview | 568 | 11 | 10 | 9 (page is 2,560 px tall) | 250 |
| Connections | 484 | 9 | 20 | 14 | 180 |
| Templates | 393 | 14 | 17 | 6 | 220 |
| Rotation | 321 | 13 | 37 | 1 | 180 |
| MR detail | 279 | 11 | 7 | 6 | 160 |
| People | 265 | 10 | 39 | 4 | 140 |
| Settings | 99 (Advanced closed) | 11 | 10 | 14 | 70 |
| Chat demo, My duty, Audit log | small | | | | no change |

## Cut list per screen

### Today (380 → 150)
- **Answer line** replaces "Monday 7 December · 08:52 Amsterdam · next run 08:45 tomorrow". The date and clock are
  already in the top bar; "next run" goes in the "?" tip.
- **On duty** becomes one strip: two avatars with the role chips, "Gus out", "Next: Eli, Fay" and Reassign. Remove
  "5 assigned · 0 reviewed" and "covers above 8 open MRs"; they are on hover.
- **Tiles** keep the number and label. Drop the sublines except on "Oldest waiting" (the MR number).
- **Queue:**
  - Move the group explainers ("· something is blocking or risky") into the "?" tip.
  - Approvals: dots only; "0 / 1" goes in the tooltip.
  - Bots: show "CM 2/5" only, with effort in the tooltip.
  - Reviewers: avatars only, names on hover. "Picked by the older bot" becomes a small bot icon with a tooltip.
  - Env: mark only prod; other environments are plain grey text, no pill.
- **Latest** collapses to one line: "3 changes since 08:45 · Show".

### Insights (511 → 200)
- Headline tiles: the number plus a delta ("1.2 h · −79%"). The comparison sentence goes in the tooltip.
- Every chart: the finding becomes the title, the question shrinks to a label, and the "Use it:" line and the
  footnotes move into the "?" tip (4 "Use it" lines and 3 footnotes today).
- Arrival heatmap: colour only, with the count on hover. Today it prints 50 numbers.
- Checklist chart: show the 4 fields that moved most, the rest under "Show all".
- "Are we meeting the target? No turnaround target yet…" becomes one "Set a target" button in the header.
- The closing paragraph that points to Team overview becomes a small link.

### Team overview (568 → 250, and shorter than 2,560 px)
- Add tabs or anchors at the top: Destroys · Teams · Load. One section shows at a time.
- Destroy watch: 5 rows and "Show all 25".
  - "Why it matters" becomes a tag (Protected, Stateful, Replaced, Removed), with the sentence on hover.
  - Outcome becomes short ("Info requested → approved").
- Move the "Use it" lines, the fairness legend ("Outlined band: fair share…") and the team-source footnote into "?".

### Connections (484 → 180)
- Move the subtitle into "?".
- The banner says "4 need attention" and those rows sort first. Don't list their names again.
- **Healthy rows are one line:** dot, name, last check, action. Remove the description ("Reads MRs, approvals…")
  from healthy rows; it lives in the tooltip.
- **Rows that need attention:** one sentence with the fix ("Token expires in 11 days. Renew it"). Other details
  open on click.
- Remove the "Claude reviewer, last 20 MRs" panel. It repeats the row (19 / 20, 6 min, 19 / 19); fold it into the
  row's detail.
- Scheduled runs: one line each, with details on hover.

### Templates (393 → 220)
Mostly covered by the new design round. In addition:
- Remove the page subtitle (it moves into "?").
- Show the "Sent … to … by" sentence and the parts. Move the helper lines ("Click a part…", "Buttons come from a
  fixed list…", "Example data from today…") into the "?" tips.
- The template list's "when" lines become meta text (12 px, text-3).

### Rotation (321 → 180)
- Calendar cells: the master's avatar and name; the secondary as a small second avatar with no "2nd" text.
- Out days: a small "out" dot with names on hover. Today they are written in each cell.
- Move the legend line and the side panel's "On save: …" paragraph into "?". Keep the Save button's reason line.
- Next 30 days: bars only, with a number only for people outside the fair share.

### MR detail (279 → 160)
- Keep the red headline at the top ("Undeclared destroy: request information. …") as the one answer. Remove the
  same sentence from the Approver summary.
- **Merge Claude review, Bots and Minimum information into one "Checks" card**, one line per check with a dot:
  - Plan (1 destroy, undeclared)
  - Code review (No findings, covers the latest commit)
  - Change management (CM 5/5)
  - Information (7 of 8)
  - Approvals (0 / 1)
  - Pipeline (passed)

  Each line opens to show its detail. Today the review count appears three times (summary line 4, the Claude review
  card and the Bots block).
- The CM checklist collapses to "4 of 4 ticked".
- Move "Warns only, never blocks the merge. Pia got a DM…" into "?".

### People (265 → 140)
- Move the subtitle, the Okta access sentence and the "Order is the order people take duty in…" paragraph into "?".
- Fold the Problems column into Status as an amber icon with a tooltip; today it is empty on most rows.
- Emails go on hover. Clicking a row opens Edit, so the per-row "Edit" text goes.

### Settings (99 → 70)
- Keep the hints only for the non-obvious fields (Overflow threshold, Turnaround target). The other hints go into
  each field's "?".

## How to check it
- Add a test that counts the words in `main` per route against the target above, so the counts can't creep back.
- Re-run this audit after the build and update the table.
