# Insights review, 8 Dec 2026

The Architect checked the metrics, the Creative Director checked the visual story, and a data/product pass combined
them. All numbers below are from the generated sample (seed 42). They prove the charts work, not that the metrics
behave on real MRs.

## What the page gets wrong today

1. **"−79%" covers the first-review wait only.** Ready to merged went 8.5 h → 4.0 h in working hours (−53%), and
   26.5 h → 18.1 h in clock hours (−32%). First review to merged didn't move (2.4 h before and after).
2. **"Waiting on authors" isn't the author's time.** It runs from our request to our final approval, so it includes
   our own re-review. It also got slightly worse after launch (median 2.3 → 2.6 h, p90 5.1 → 9.2 h), and the page
   shows it in amber as if authors were the problem.
3. **"Missing fields 1.9 → 0.50" compares 8 weeks with 1 week**, while the bars under it use 4 weeks. The honest
   figure is about −50%.
4. **The stage bars aren't stages.** "Info requested to fixed" sits inside "first review to merged", and each bar is
   a median over a different set of MRs. "Opened to assigned" is always 0.
5. **Working hours hide the overnight wait.** The clock-hours p90 after launch is 18.7 h, and 7% of MRs wait more than
   a day.
6. **Unreviewed open MRs are left out** of every median, so the worst cases vanish on a bad week.
7. **"First review" is any non-author comment.** A drive-by comment stops the clock.
8. **The real effect isn't shown.** Before launch, one person did 56% of first reviews. After launch, nobody does more
   than 17%.
9. **Code bugs:**
   - With a period other than 12 weeks, the first tile still shows the all-time change.
   - The before/after split uses the raw date, not the team's time zone.
   - The weekly chart renders one bar.
10. **The page says "because of launch".** Four weeks, one team and no comparison group only support "since launch".

## New Insights page

Rule (Creative Director): one tile = one question = one chart below it. Every tile has the same four parts: a
three-word label, the number, its change, and a 12-week sparkline. Colour means only "over target", so with no target
set the numbers stay plain. "4 weeks, 84 MRs since launch" appears next to every before/after claim.

**Tiles**

| Tile | Number | Why |
|---|---|---|
| First review | median, plus "waited over 1 working day: 31% → 0%"; p90 on hover | Speed, with the long tail shown |
| Ready to merged | median and p90 (working; clock hours on the toggle) | The number authors feel |
| Approved first time | 29% → 37% (first decision = approve) | The outcome the checklist exists for |
| Fair load | busiest reviewer's share, 56% → 17%; the tile links to Team overview | The rotation's real effect |

**Charts**

1. **Wait trend:** one line of weekly median wait plus a p90 band, a thin launch line, and a target line once one is
   set. Weekly MR counts are a small grey strip underneath, with no second axis and no legend. About half today's
   height. Fix the one-bar bug.
2. **Where an MR's time goes:** two stacked bars that add up to ready-to-merged.
   - Approved first time: wait for review → approval → merge.
   - Information requested: wait for review → back-and-forth → merge.

   The longest segment is in full blue and the rest faded. This replaces the four stage bars and the "Waiting on
   authors" tile.
3. **Checklist:** title "MRs with nothing missing: 12% → 38%", using the same 8-week vs 4-week windows as the bars.
   - The bars are sorted by the biggest remaining gap, worst first.
   - Only the current value is in bold; the grey bar shows "before".
   - Note in "?": before launch nobody was asked for these fields.
4. **Quality** (new), all from data already read:
   - Undeclared destroys caught before approval per week, and how many were approved anyway.
   - Approved with fields missing: 29 of 156 before, 5 of 88 after.
   - Review-bot High findings still open at merge.
5. **When MRs arrive:** a small GitHub-style square heatmap, last on the page. Each cell is the median per week (a
   typical week), not a 12-week sum, so one spike can't set the peak. The notify time is the only yellow marker.

**Metric definitions to fix**
- **First review** = the first approval or request for information by a human who isn't the author, not any comment.
- **Open, unreviewed MRs** count at their current age ("plus N still waiting").
- **Before/after** splits in the team's time zone. Every delta uses the selected period.
- **Wording:** "since launch", never "because of launch".

**Phase 2 (needs data we don't store yet)**
- Rounds per MR and re-approvals after a push: store every decision, not just the first.
- True author response time, from description-change notes and new commits after our request.
- Wait by arrival hour (clock): shows the late-afternoon MRs that sit overnight.
- Reverts and quick follow-ups as a labelled proxy: "Revert" in the title, or the same paths changed within 48 h.

**Can't be measured from this data:** review quality, incidents (unless Jira links them), whether an author was
blocked or busy, and cause.
