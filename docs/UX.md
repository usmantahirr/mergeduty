# UX

Principle: the bot speaks rarely, briefly and with a next action. Every message answers "what do I do now?"

## Morning DM (N-1, N-2), at most 8 lines

```
You're today's merge master for Platform infra (secondary: Bo).
4 open MRs · oldest !812, waiting 2 h 10 m
Needs attention first:
  ⚠ !815 undeclared destroy (1 resource), request information
  ⚠ !809 escalated yesterday, still open
[Open queue]  [I'm out today → hand to Bo]
```
The secondary gets the same with "You're today's secondary. Bo… covers if the queue grows past 8 or the master
hands over."

## Channel post

```
Merge duty today: @Ada (master) · @Bo (secondary). 4 open, oldest 2 h.
```

## New MR DM (N-5), batched

```
New MR for you: !816 "Add queue for billing" · billing · prod · 0 destroys · 2 findings (1 medium)
[Open]  [Take]  [Request info]  [Escalate]
```

## Author coaching DM (N-6)

```
Your MR !816 is missing: rollback plan, test evidence.
Add them to the description (template: <link>). The reviewer can't decide without them.
```

## Sticky MR comment (S-1 to S-8)

```markdown
<!-- mergeduty:summary v1 -->
**Undeclared destroy: request information.** The plan deletes `aws_sqs_queue.legacy`; the description lists none.

1. Adds a billing queue and moves after-hours jobs to it.
2. Areas: billing · Envs: prod, staging
3. Plan: 2 created, 1 updated, **1 destroyed** (`aws_sqs_queue.legacy`), 0 replaced (source: plan artifact)
4. Review bot: 0 high, 1 medium, 2 low
5. Ticket: ABC-123 "After-hours jobs" · In Progress

<details><summary>Checklist (6/8)</summary>

- [x] Summary  - [x] Ticket  - [x] Areas  - [x] Environments
- [ ] Expected destroys/replacements  - [ ] Rollback plan
- [x] Test evidence  - [x] Dependent MRs
</details>

<details><summary>Changes (4)</summary> … table of address · action … </details>

Similar to !1234: a new security profile was approved after the owner confirmed the permission change.

<sub>Merge master today: @ada · updated 09:12 · MergeDuty</sub>
```

## Dashboard screens

1. **Today** (home): one card per rotation with the pair and the hand-over button; the queue table (MR, repo,
   age, assignee, flags, last action); escalations strip.
2. **Calendar**: month grid, master/secondary per day, pinned days marked, OOO shaded; click a day → reassign or
   swap (manager).
3. **Metrics**: week selector; tiles for median and worst time to first review, waiting past target, arrived /
   resolved / by secondary; bar chart of reviews per engineer; line of warnings per MR per week; baseline line.
4. **MR detail**: timeline of assignments, reviews, decisions; the sticky comment preview; hint and feedback.
5. **People & pool**: drag to reorder pool, active toggle, identity fields, ledger numbers.
6. **Owners**: per repo, table of pattern → owners with source (CODEOWNERS / portal), add/edit/override, a "test a
   path" box that shows who owns it.
7. **Repos & settings**: add repo (validates token and webhook), rules editors with live preview against the last
   20 MRs.
8. **Audit log**: filterable.

Design notes: dense tables, keyboard-friendly, dark mode, no charts library heavier than needed (a small SVG chart
component is enough). Every manager action shows who gets notified before confirming.
