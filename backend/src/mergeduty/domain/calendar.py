"""Working days and business time. Pure: the caller passes holidays and the time zone."""

from __future__ import annotations

from collections.abc import Collection, Iterator
from datetime import date, datetime, time, timedelta
from zoneinfo import ZoneInfo

WORK_START = time(9, 0)
WORK_END = time(18, 0)
DEFAULT_WORKING_DAYS = (1, 2, 3, 4, 5)  # ISO weekdays, Monday = 1


def is_workday(d: date, holidays: Collection[date], working_days: Collection[int] = DEFAULT_WORKING_DAYS) -> bool:
    return d.isoweekday() in working_days and d not in holidays


def next_workday(d: date, holidays: Collection[date], working_days: Collection[int] = DEFAULT_WORKING_DAYS) -> date:
    """The first working day strictly after `d`."""
    n = d + timedelta(days=1)
    for _ in range(400):
        if is_workday(n, holidays, working_days):
            return n
        n += timedelta(days=1)
    raise ValueError("no working day within 400 days")


def prev_workday(d: date, holidays: Collection[date], working_days: Collection[int] = DEFAULT_WORKING_DAYS) -> date:
    n = d - timedelta(days=1)
    for _ in range(400):
        if is_workday(n, holidays, working_days):
            return n
        n -= timedelta(days=1)
    raise ValueError("no working day within 400 days")


def workdays(start: date, end: date, holidays: Collection[date],
             working_days: Collection[int] = DEFAULT_WORKING_DAYS) -> list[date]:
    """Working days from `start` to `end`, both included."""
    out: list[date] = []
    d = start
    while d <= end:
        if is_workday(d, holidays, working_days):
            out.append(d)
        d += timedelta(days=1)
    return out


def date_range(start: date, end: date) -> Iterator[date]:
    d = start
    while d <= end:
        yield d
        d += timedelta(days=1)


def business_minutes(start: datetime, end: datetime, holidays: Collection[date], tz: ZoneInfo,
                     working_days: Collection[int] = DEFAULT_WORKING_DAYS) -> int:
    """Minutes between two moments that fall inside working hours (09:00-18:00 local) on working days."""
    if end <= start:
        return 0
    s, e = start.astimezone(tz), end.astimezone(tz)
    total = 0.0
    for d in date_range(s.date(), e.date()):
        if not is_workday(d, holidays, working_days):
            continue
        day_start = datetime.combine(d, WORK_START, tz)
        day_end = datetime.combine(d, WORK_END, tz)
        lo, hi = max(s, day_start), min(e, day_end)
        if hi > lo:
            total += (hi - lo).total_seconds() / 60
    return int(total)


def week_start(d: date) -> date:
    """Monday of the week holding `d`."""
    return d - timedelta(days=d.weekday())
