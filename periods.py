"""The dashboard's chosen period: a year, "all", or a (start, end) date range of UK dates
("YYYY-MM-DD", both included). No NiceGUI, tested."""
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

from dashboard_stats import UK_TZ, is_range

SHORTCUTS = {"Last 7 days": 7, "Last 30 days": 30, "Last 90 days": 90, "This year": None}


def uk_today():
    return datetime.now(ZoneInfo(UK_TZ)).date()


def uk_date(ts):
    """The UK date of an export timestamp ("2024-07-01T23:30:00Z" -> 2 July 2024)."""
    return datetime.fromisoformat(ts.replace("Z", "+00:00")).astimezone(ZoneInfo(UK_TZ)).date()


def shortcut_range(name, today):
    """The date range of a shortcut button. "Last 7 days" is today and the 6 days before it."""
    days = SHORTCUTS[name]
    start = today.replace(month=1, day=1) if days is None else today - timedelta(days=days - 1)
    return start.isoformat(), today.isoformat()


def read_range(value, first, last):
    """(start, end) from a calendar value ({"from", "to"}, or one date string for a single
    day) or a saved [start, end]; None when it isn't a range of real dates between the dates
    `first` and `last`."""
    if isinstance(value, dict):
        value = (value.get("from"), value.get("to"))
    elif isinstance(value, str):
        value = (value, value)
    if not is_range(value) or len(value) != 2:
        return None
    try:
        start, end = sorted(date.fromisoformat(day) for day in value)
    except (TypeError, ValueError):
        return None
    if start < first or end > last:
        return None
    return start.isoformat(), end.isoformat()


def calendar_value(period):
    """The calendar's value for a period: nothing selected for a year or "all"."""
    if not is_range(period):
        return None
    start, end = period
    return start if start == end else {"from": start, "to": end}


def period_label(period):
    """"2024", "all time", "5 Jul 2024", "1 Jul to 31 Jul 2024" or "20 Dec 2023 to 5 Jan 2024"."""
    if not is_range(period):
        return "all time" if period == "all" else str(period)
    start, end = (date.fromisoformat(day) for day in period)
    last = f"{end.day} {end:%b %Y}"
    if start == end:
        return last
    return f"{start.day} {start:%b}{'' if start.year == end.year else f' {start.year}'} to {last}"
