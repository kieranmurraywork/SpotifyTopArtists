"""Read-only questions about the listening history, for Claude (MCP, chat box).

Every function returns plain JSON-serialisable dicts/lists and reads the same history as
the app, reusing dashboard_stats / charts / first_plays for the numbers so the answers
match the screens. A bad argument raises ValueError with a message that says what is
allowed. The docstrings are what Claude sees as the tool descriptions.

Years are UTC calendar years (like the top-list form); dates and the listening clock
are UK local time (Europe/London). "streams" = plays of at least 30 seconds.
"""
import pandas as pd

import charts
import dashboard_stats
import SpotifyStreamingHistory

MAX_N = 50
KINDS = ("artists", "songs", "albums")
WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]


def _history():
    return SpotifyStreamingHistory.load_history()


def _check_year(history, year):
    """The year as "all" or a four-digit string that appears in the history."""
    text = str(year).strip().lower()
    if text == "all":
        return "all"
    years = sorted(set(history["ts"].str[:4]))
    if text not in years:
        raise ValueError(f"No listening history for year {year!r}. Use 'all' or one of: {', '.join(years)}.")
    return text


def _uk_date(timestamp):
    """ISO UK-local date (YYYY-MM-DD) of an ISO UTC timestamp or a datetime."""
    return pd.Timestamp(timestamp).tz_convert(dashboard_stats.UK_TZ).date().isoformat()


def summary(year="all"):
    """Headline numbers: how many streams, hours listened and different artists.

    Answers "how much did I listen in 2019?" or "how many artists have I played?".
    Arguments: year - a year such as "2019" or "all" (default "all").
    Returns {"year", "streams", "hours", "artists"}; hours are whole hours.
    Example: summary("2019")
    """
    history = _history()
    year = _check_year(history, year)
    return {"year": year, **dashboard_stats.headline(history, year)}


def top(kind, year="all", n=10, artist=None):
    """Most-played artists, songs or albums, ranked by number of streams.

    Answers "who was my top artist in 2019?", "my top 5 songs ever", "most played
    albums by Radiohead". Same counts and tie order as the app's top-list form.
    Arguments:
      kind   - "artists", "songs" or "albums".
      year   - a year such as "2019" or "all" (default "all").
      n      - how many to return, 1 to 50 (default 10).
      artist - optional artist name (case-insensitive); only that artist's plays count.
    Returns {"kind", "year", "artist", "items": [{"rank", "title", "artist", "streams"}]};
    for kind "artists" the title is the artist name and "artist" is null.
    Example: top("artists", "2019", 1)
    """
    kind = str(kind).strip().lower()
    if kind not in KINDS:
        raise ValueError(f"Unknown kind {kind!r}. Use one of: {', '.join(KINDS)}.")
    n = int(n)
    if n < 1:
        raise ValueError("n must be at least 1.")
    n = min(n, MAX_N)
    history = _history()
    year = _check_year(history, year)
    if artist:
        history = history[history["artist"].str.casefold() == artist.casefold()]
    items = dashboard_stats.top_items(history, kind, year, n)
    return {"kind": kind, "year": year, "artist": artist or None,
            "items": [{"rank": rank, "title": item["title"], "artist": item["subtitle"],
                       "streams": item["count"]}
                      for rank, item in enumerate(items, start=1)]}


def first_played(query):
    """When songs were first played, found by searching song titles and artist names.

    Answers "when did I first listen to August by Taylor Swift?". Every word of the
    query must appear in the song title or artist name (case-insensitive, any order).
    Arguments: query - words to search for, e.g. "august taylor swift".
    Returns {"query", "matches": [{"song", "artist", "first_played" (UK date YYYY-MM-DD),
    "streams"}]}, most played first, at most 10.
    Example: first_played("august taylor swift")
    """
    query = str(query).strip()
    if not query:
        raise ValueError("query must not be empty. Give part of a song title and/or artist name.")
    return {"query": query,
            "matches": [{"song": song, "artist": by, "first_played": _uk_date(first), "streams": plays}
                        for song, by, first, plays, _ in SpotifyStreamingHistory.first_plays(query, 10)]}


def plays_per_month(year="all"):
    """Streams and hours for each month (UTC months, oldest first).

    Answers "which month did I listen most in 2022?" or "how has my listening changed
    over the years?". A year gives its 12 months; "all" gives every month from the
    first stream to the last.
    Arguments: year - a year such as "2022" or "all" (default "all").
    Returns {"year", "months": [{"month" (YYYY-MM), "streams", "hours" (1 decimal)}]}.
    Example: plays_per_month("2022")
    """
    history = _history()
    year = _check_year(history, year)
    return {"year": year,
            "months": [{"month": month, "streams": streams, "hours": round(hours, 1)}
                       for month, streams, hours in charts.monthly_counts(history, year)]}


def listening_clock(year="all"):
    """Streams by weekday and hour of day, in UK local time.

    Answers "what time of day do I listen most?" or "do I listen more at weekends?".
    Arguments: year - a year such as "2022" or "all" (default "all").
    Returns {"year", "by_weekday": {"Monday": streams, ...}, "by_hour": [24 streams,
    hour 0 to 23], "grid": 7 rows (Monday first) of 24 hourly stream counts, "busiest":
    {"weekday", "hour", "streams"} (null when there are no streams)}.
    Example: listening_clock("2022")
    """
    history = _history()
    year = _check_year(history, year)
    grid = charts.clock_counts(history, year)
    by_hour = [sum(row[hour] for row in grid) for hour in range(24)]
    best = max(((grid[d][h], d, h) for d in range(7) for h in range(24)), key=lambda t: (t[0], -t[1], -t[2]))
    return {"year": year,
            "by_weekday": {WEEKDAYS[d]: sum(grid[d]) for d in range(7)},
            "by_hour": by_hour, "grid": grid,
            "busiest": {"weekday": WEEKDAYS[best[1]], "hour": best[2], "streams": best[0]} if best[0] else None}


def records(year="all"):
    """Listening records: busiest day, longest streak of days with listening, and the
    song played most in a single day. Dates are UK local dates (YYYY-MM-DD).

    Answers "what was my biggest listening day?" or "what is my longest streak?".
    Arguments: year - a year such as "2022" or "all" (default "all").
    Returns {"year", "busiest_day": {"date", "streams"}, "longest_streak": {"start",
    "end", "days"}, "song_in_a_day": {"song", "artist", "date", "plays"}}; each is null
    when there are no streams.
    Example: records("all")
    """
    history = _history()
    year = _check_year(history, year)
    found = dashboard_stats.records(history, year)
    busiest, streak, song_day = found["busiest_day"], found["streak"], found["song_day"]
    return {"year": year,
            "busiest_day": busiest and {"date": busiest[0].isoformat(), "streams": busiest[1]},
            "longest_streak": streak and {"start": streak[0].isoformat(), "end": streak[1].isoformat(),
                                          "days": streak[2]},
            "song_in_a_day": song_day and {"song": song_day[0], "artist": song_day[1],
                                           "date": song_day[2].isoformat(), "plays": song_day[3]}}


def _matching(history, column, words, by_artist):
    """[(name, artist or None, streams)] for names containing every word, most played first."""
    text = history[column]
    if f"{column}_names" in history:
        text = text + " " + history[f"{column}_names"]  # a renamed album is found by its old names too
    text = text.str.casefold()
    mask = pd.Series(True, index=history.index)
    for word in words:
        mask &= text.str.contains(word, regex=False)
    rows = history[mask]
    if column == "album":
        rows = rows.assign(artist=SpotifyStreamingHistory.album_artist(rows))
    keys = [column, "artist"] if by_artist else [column]
    counts = rows.groupby(keys, sort=False).size().sort_values(ascending=False, kind="stable").head(10)
    if by_artist:
        return [(name, artist, int(n)) for (name, artist), n in counts.items()]
    return [(name, None, int(n)) for name, n in counts.items()]


def find(query):
    """Look up artists, songs and albums whose name matches, with their stream counts.

    Answers "how do I spell that artist?", "do I have anything called Midnights?" or
    "how many times did I play X?". Every word of the query must appear in the name
    (case-insensitive, any order). Songs also match on the artist name.
    Arguments: query - words to search for, e.g. "taylor swift" or "midnights".
    Returns {"query", "artists": [{"name", "streams"}], "songs": [{"song", "artist",
    "streams"}], "albums": [{"album", "artist", "streams"}]}, each most played first,
    at most 10.
    Example: find("taylor swift")
    """
    query = str(query).strip()
    if not query:
        raise ValueError("query must not be empty. Give part of an artist, song or album name.")
    words = query.casefold().split()
    history = _history()
    return {"query": query,
            "artists": [{"name": name, "streams": n} for name, _, n in _matching(history, "artist", words, False)],
            "songs": [{"song": song, "artist": by, "streams": plays}
                      for song, by, _, plays, _ in SpotifyStreamingHistory.first_plays(query, 10)],
            "albums": [{"album": name, "artist": by, "streams": n}
                       for name, by, n in _matching(history, "album", words, True)]}


TOOLS = (summary, top, first_played, plays_per_month, listening_clock, records, find)
