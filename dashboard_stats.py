"""Numbers for the dashboard, worked out from the history DataFrame (no NiceGUI, tested).

`history` is the load_history() DataFrame (ts, song, album, artist, uri, ms_played).
`year` is an int, a year string, "all", or a date range: a (start, end) pair of UK dates
("YYYY-MM-DD"), both included.
"""
from collections import Counter
from datetime import timedelta

import pandas as pd

import SpotifyStreamingHistory

UK_TZ = "Europe/London"


def is_range(year):
    """True for a (start, end) date range, False for a year or "all"."""
    return isinstance(year, (tuple, list))


def _uk_midnight(day):
    """The UTC time a UK date starts, in the export's text format without the "Z", so it
    sorts before every timestamp in that second (with or without milliseconds)."""
    return f"{pd.Timestamp(day).tz_localize(UK_TZ).tz_convert('UTC'):%Y-%m-%dT%H:%M:%S}"


def year_slice(history, year):
    """The streams of one year, all of them for "all", or those of a date range. A year
    uses each stream's UTC timestamp year, the same rule as the top-list form
    (readInStreams), so the dashboard's counts match the form's. A range uses UK dates;
    UK time equals UTC at New Year, so 1 Jan to 31 Dec gives the same streams as the year."""
    if is_range(year):
        start, end = year
        after_end = pd.Timestamp(end) + timedelta(days=1)
        return history[(history["ts"] >= _uk_midnight(start)) & (history["ts"] < _uk_midnight(after_end))]
    year = str(year)
    if year == "all":
        return history
    return history[history["ts"].str.startswith(year)]


def headline(history, year):
    """{"streams", "hours", "artists"} for the year (or everything for "all")."""
    stats = SpotifyStreamingHistory.summary_stats(year_slice(history, year))
    return {"streams": stats["streams"], "hours": stats["hours"], "artists": stats["artists"]}


def _latest_uri_map(history, column, artists):
    """{(name, artist): the most recent track uri} (skipping missing uris), like topSongs.
    `column` is "song" or "album"."""
    uri_map = {}
    for name, artist, uri in zip(history[column], artists, history["uri"]):
        if isinstance(uri, str) and uri:
            uri_map[(name, artist)] = uri
    return uri_map


def top_items(history, kind, year, n=5):
    """The top n of "artists", "songs" or "albums" for the year, counted exactly like the
    top-list form (topArtists/topSongs/topAlbum): artists by name, songs by (song, artist),
    albums by (album, artist). Ties keep the order each item first appeared (oldest first),
    as the form does. Returns [{"title", "subtitle", "count", "uri"}], uri = the most
    recent track uri seen for it (None for artists or when there is none)."""
    data = year_slice(history, year)
    if kind == "artists":
        counts = Counter(data["artist"].tolist()).most_common(n)
        return [{"title": artist, "subtitle": None, "count": count, "uri": None}
                for artist, count in counts]
    column = {"songs": "song", "albums": "album"}[kind]
    # a renamed song or album has one artist to be listed under, whoever each play was credited to
    listed_under = {"songs": SpotifyStreamingHistory.song_artist, "albums": SpotifyStreamingHistory.album_artist}
    artists = listed_under[kind](data).tolist()
    uri_map = _latest_uri_map(data, column, artists)
    counts = Counter(zip(data[column].tolist(), artists)).most_common(n)
    return [{"title": title, "subtitle": artist, "count": count, "uri": uri_map.get((title, artist))}
            for (title, artist), count in counts]


def _uk_days(data):
    """The streams' UK local dates (BST in summer), as a Series of datetime.date."""
    stamps = pd.to_datetime(data["ts"], utc=True).dt.tz_convert(UK_TZ)
    return stamps.dt.date


def longest_streak(days):
    """(start, end, length) of the longest run of consecutive dates in `days` (any
    iterable of dates, repeats allowed), or None. The earliest run wins a tie."""
    ordered = sorted(set(days))
    best = None
    run_start = previous = None
    for day in ordered:
        if previous is not None and day - previous == timedelta(days=1):
            length = (day - run_start).days + 1
        else:
            run_start, length = day, 1
        if best is None or length > best[2]:
            best = (run_start, day, length)
        previous = day
    return best


def records(history, year):
    """Records for the year (UK local dates; the year itself is the UTC year, like the
    form): {"busiest_day": (date, streams), "streak": (start, end, days),
    "song_day": (song, artist, date, plays)}. Each is None when there are no streams.
    Ties go to the earliest date."""
    data = year_slice(history, year)
    if data.empty:
        return {"busiest_day": None, "streak": None, "song_day": None}
    days = _uk_days(data)
    per_day = days.value_counts().sort_index()
    busiest = per_day.idxmax()  # first (earliest) maximum
    keyed = pd.DataFrame({"day": days.values, "song": data["song"].values,
                          "artist": SpotifyStreamingHistory.song_artist(data).values})
    per_song = keyed.groupby(["day", "song", "artist"]).size()  # sorted by day
    (day, song, artist), plays = per_song.idxmax(), int(per_song.max())
    return {"busiest_day": (busiest, int(per_day.max())),
            "streak": longest_streak(per_day.index),
            "song_day": (song, artist, day, plays)}


def recent_items(history, n=10):
    """The n most recent streams, newest first, over the whole history (export plus recent
    plays; the year picker doesn't apply). Returns [{"song", "artist", "uri", "ts"}]."""
    if history.empty:
        return []
    latest = history.loc[history["ts"].sort_values(kind="stable").index[-n:][::-1]]
    return [{"song": song, "artist": artist, "uri": uri if isinstance(uri, str) and uri else None, "ts": ts}
            for song, artist, uri, ts in zip(latest["song"], latest["artist"], latest["uri"], latest["ts"])]


def when_label(ts, now=None):
    """When a stream was played, in UK time: "Today 19:47", "Yesterday 08:10", else
    "Sat 12 Dec 14:03" (with the year added when it isn't the current one)."""
    played = pd.Timestamp(ts).tz_convert(UK_TZ) if pd.Timestamp(ts).tzinfo else \
        pd.Timestamp(ts).tz_localize("UTC").tz_convert(UK_TZ)
    now = (pd.Timestamp.now(tz="UTC") if now is None else pd.Timestamp(now)).tz_convert(UK_TZ)
    clock = f"{played:%H:%M}"
    if played.date() == now.date():
        return f"Today {clock}"
    if played.date() == (now - timedelta(days=1)).date():
        return f"Yesterday {clock}"
    year = "" if played.year == now.year else f" {played.year}"
    return f"{played:%a} {played.day} {played:%b}{year} {clock}"


def _hours(rows):
    return round(float(rows["ms_played"].fillna(0).sum()) / 3_600_000, 1)


def day_plays(history, day):
    """Every stream on one UK date ("YYYY-MM-DD"), oldest first, as on the Day chart.
    Returns {"day", "streams", "hours", "plays": [{"time" (UK "HH:MM"), "song", "artist", "uri"}]}."""
    date = pd.Timestamp(day)
    # A UK date lies within the UTC dates either side of it: cut down cheaply by string first
    low, high = f"{date - timedelta(days=1):%Y-%m-%d}", f"{date + timedelta(days=2):%Y-%m-%d}"
    near = history[(history["ts"] >= low) & (history["ts"] < high)]
    stamps = pd.to_datetime(near["ts"], utc=True).dt.tz_convert(UK_TZ)
    rows = near[(stamps.dt.strftime("%Y-%m-%d") == f"{date:%Y-%m-%d}").values]
    rows = rows.assign(_uk=stamps[rows.index]).sort_values("ts", kind="stable")
    plays = [{"time": f"{uk:%H:%M}", "song": song, "artist": artist,
              "uri": uri if isinstance(uri, str) and uri else None}
             for uk, song, artist, uri in zip(rows["_uk"], rows["song"], rows["artist"], rows["uri"])]
    return {"day": f"{date:%Y-%m-%d}", "streams": len(rows), "hours": _hours(rows), "plays": plays}


def month_summary(history, month, songs=10, artists=5, year="all"):
    """One month ("YYYY-MM"), as on the Month chart: {"month", "streams", "hours",
    "top_songs", "top_artists"} with top_items' item dicts (counted like the form).
    A UTC month, or for a date range (`year`) the part of the UK month inside the range."""
    if is_range(year):
        first = pd.Timestamp(f"{month}-01")
        start = max(first, pd.Timestamp(year[0]))
        end = min(first + pd.offsets.MonthEnd(0), pd.Timestamp(year[1]))
        rows = year_slice(history, (start, end))
    else:
        rows = history[history["ts"].str.startswith(month)]
    return {"month": month, "streams": len(rows), "hours": _hours(rows),
            "top_songs": top_items(rows, "songs", "all", songs),
            "top_artists": top_items(rows, "artists", "all", artists)}
