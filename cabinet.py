"""What is hidden in the cabinet under the records in the record room (no NiceGUI, tested):
albums you have forgotten, and what you played on this date in other years.
"""
import hashlib
from datetime import timedelta

import albums
import dashboard_stats
import missing_covers
import periods

FORGOTTEN = 25       # how many records are in the crate
MIN_PLAYS = 100      # an album you once played a lot
DAYS_WITHOUT = 365   # and haven't touched for this long


def _day_text(day):
    return f"{day.day} {day:%B %Y}"


def forgotten(history, today, n=FORGOTTEN, look_up=missing_covers.look_up):
    """(n forgotten albums, the plays they were counted from): each with MIN_PLAYS or more plays and
    none in the last DAYS_WITHOUT days, most played first, as top_items gives them plus "last_played"
    ("3 May 2022"). Counted as the top albums are: a single's plays count towards its album, singles
    are left out. Which ones, out of all that qualify, changes every day."""
    if history.empty:
        return [], history
    everything, plays = albums.top_albums(history, "all", None, look_up, least=MIN_PLAYS)
    last = plays["ts"].groupby([plays["album"], plays["album_artist"]]).max()
    oldest = today - timedelta(days=DAYS_WITHOUT)
    found = []
    for item in everything:
        day = periods.uk_date(last[(item["title"], item["subtitle"])])
        if day < oldest:
            found.append(item | {"last_played": _day_text(day)})

    def lot(item):  # shuffled by the date, so one you play again leaves without changing the rest
        return hashlib.md5(f"{today}|{item['title']}|{item['subtitle']}".encode()).digest()

    return sorted(sorted(found, key=lot)[:n], key=lambda item: -item["count"]), plays


def _uk_day(history, day):
    """The streams of one UK date. `history` is oldest first, so this only looks for the two ends."""
    start, end = (history["ts"].searchsorted(dashboard_stats._uk_midnight(each)) for each in (day, day + timedelta(days=1)))
    return history.iloc[start:end]


def on_this_day(history, today):
    """The song you played most on today's date (UK) in each earlier year with any plays then, the
    newest year first: top_items' items plus "year" and "streams" (all of that day's). "count" is
    that day's plays of the song."""
    found = []
    if history.empty:
        return found
    for year in range(today.year - 1, int(history["ts"].iloc[0][:4]) - 1, -1):
        try:
            rows = _uk_day(history, today.replace(year=year))
        except ValueError:
            continue  # 29 February
        if not rows.empty:
            found.append(dashboard_stats.top_items(rows, "songs", "all", 1)[0] | {"year": year, "streams": len(rows)})
    return found
