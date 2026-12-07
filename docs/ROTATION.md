# Rotation

Model borrowed from on-call schedulers (layers, overrides, handoff, preview), reduced to what a daily review duty
needs.

## Concepts

- **Base order:** the pool's ordered list. Position = turn.
- **Cursor:** the person who is due next as merge master. Stored, advanced only by the daily job.
- **Day plan:** for a date: master, secondary, source (`auto` | `override` | `handover` | `swap`), pinned flag.
- **Availability:** a person is available on a date if active, in the pool, not out of office (calendar or
  manual), and the date is a working day.
- **Ledger:** per person: days held as master, days as secondary, reviews done, owed days.

## Computing a day (pure function)

```
plan(date, pool, cursor, availability, ledger, pinned) -> { master, secondary, nextCursor }

if date is pinned: return pinned plan, cursor unchanged
candidates = pool rotated so cursor is first, filtered to available on date
  owed people move to the front, in order of most owed
master    = candidates[0]
secondary = first candidate after master that is also available on the NEXT working day if possible,
            else candidates[1]
nextCursor = secondary          # the secondary leads tomorrow (ROT-2)
if fewer than 2 candidates: master = candidates[0] or null, secondary = null, raise "understaffed" alert
```

The "available tomorrow" preference keeps ROT-2 true when someone is off the next day.

## Recompute

Days are planned 30 days ahead. Any change to pool, availability, holidays or an override recomputes from the
first affected date forward. Past days and pinned days never change. Recompute is deterministic: same inputs give
the same plan (tested with property tests).

## Changes during the day

| Event | Effect |
|---|---|
| Master hands over (ROT-5) | Day becomes `handover`, pinned. Secondary → master; next available → secondary. Open MRs of the old master move to the new master unless already reviewed. Ledger: old master owed 0 (they held part of the day), new master +1. |
| Manager reassign (ROT-6) | Day pinned with the chosen pair. Notifications to old and new holders. |
| OOO added for today in calendar | Treated as handover at next sync, with a DM to both. |
| Pool change | Recompute from tomorrow; today stays. |
| Swap request (ROT-9) | After the other person accepts: both days pinned as `swap`. |

## Fairness

Target: over any 4 weeks, days held per person differ by at most 1 among people with the same availability.
Owed days are created when a person is skipped for OOO on a day they were due. Owed days expire after 60 days (a
long leave should not produce a block of duty on return). All numbers are visible on the dashboard.

## Edge cases to test

1. Pool of 2: they alternate; if one is out, the other is master with no secondary and an "understaffed" alert.
2. Everyone out: no master; MRs queue unassigned; manager alerted; the day shows red.
3. Friday → Monday handoff over a holiday Monday.
4. Person added mid-cycle: joins after the current cursor, no reshuffle of the next 3 days (configurable).
5. Time zone change of the rotation: no day is skipped or doubled.
6. DST change week in Europe/Amsterdam: the 08:45 job fires once per day.
7. MR by the master on the day they hand over: re-evaluated against the new pair.
