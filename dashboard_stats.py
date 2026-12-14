"""Numbers for the dashboard, worked out from the history DataFrame (no NiceGUI, tested).

`history` is the load_history() DataFrame (ts, song, album, artist, uri, ms_played).
`year` is an int, a year string, or "all".
"""
import SpotifyStreamingHistory


def year_slice(history, year):
    """The streams of one year, or all of them for "all". Uses each stream's UTC
    timestamp year, the same rule as the top-list form (readInStreams), so the
    dashboard's counts match the form's."""
    year = str(year)
    if year == "all":
        return history
    return history[history["ts"].str.startswith(year)]


def headline(history, year):
    """{"streams", "hours", "artists"} for the year (or everything for "all")."""
    stats = SpotifyStreamingHistory.summary_stats(year_slice(history, year))
    return {"streams": stats["streams"], "hours": stats["hours"], "artists": stats["artists"]}
