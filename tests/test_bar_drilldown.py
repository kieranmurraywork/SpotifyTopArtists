import pandas as pd

import dashboard_stats
from charts import daily_counts, monthly_counts
from SpotifyStreamingHistory import STREAM_COLUMNS

ROWS = [
    ("2024-07-01T22:30:00Z", "Late", "Al", "B", "spotify:track:late", 3_600_000),   # 23:30 BST, 1 July
    ("2024-07-01T23:30:00Z", "Next", "Al", "A", "spotify:track:next", 1_800_000),   # 00:30 BST, 2 July
    ("2024-07-02T08:00:00Z", "Song", "Al", "A", None, 1_800_000),
    ("2024-07-02T09:00:00Z", "Song", "Al", "A", "spotify:track:s", None),
    ("2024-07-15T09:00:00Z", "Other", "Al", "C", "spotify:track:o", 600_000),
    ("2024-08-01T09:00:00Z", "Aug", "Al", "A", "spotify:track:a", 600_000),
]
HISTORY = pd.DataFrame.from_records(ROWS, columns=STREAM_COLUMNS)


def test_day_plays_use_uk_dates_in_time_order():
    day = dashboard_stats.day_plays(HISTORY, "2024-07-02")
    assert day["streams"] == 3 and day["hours"] == 1.0
    assert [(p["time"], p["song"]) for p in day["plays"]] == [("00:30", "Next"), ("09:00", "Song"), ("10:00", "Song")]
    assert day["plays"][1]["uri"] is None
    assert dashboard_stats.day_plays(HISTORY, "2024-07-01")["plays"][0]["time"] == "23:30"
    assert dashboard_stats.day_plays(HISTORY, "2024-07-03") == {"day": "2024-07-03", "streams": 0, "hours": 0.0, "plays": []}


def test_day_plays_match_the_day_bars():
    for day, streams, _ in daily_counts(HISTORY, 2024):
        assert dashboard_stats.day_plays(HISTORY, day)["streams"] == streams


def test_month_summary_matches_the_month_bars_and_ranks():
    for month, streams, _ in monthly_counts(HISTORY, 2024):
        assert dashboard_stats.month_summary(HISTORY, month)["streams"] == streams
    july = dashboard_stats.month_summary(HISTORY, "2024-07")
    assert july["hours"] == 2.2  # 1 + 0.5 + 0.5 + 0 + 0.17
    assert [(s["title"], s["count"]) for s in july["top_songs"]] == [("Song", 2), ("Late", 1), ("Next", 1), ("Other", 1)]
    assert [(a["title"], a["count"]) for a in july["top_artists"]] == [("A", 3), ("B", 1), ("C", 1)]
    assert dashboard_stats.month_summary(HISTORY, "2023-01")["streams"] == 0
