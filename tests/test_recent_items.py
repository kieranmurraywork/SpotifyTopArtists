import pandas as pd

import dashboard_stats
from SpotifyStreamingHistory import STREAM_COLUMNS


def test_recent_items_newest_first_and_limited(fake_history):
    items = dashboard_stats.recent_items(fake_history, n=3)
    assert [item["song"] for item in items] == ["Song D", "Song C", "Song C"]
    assert items[0] == {"song": "Song D", "artist": "artist 3", "uri": "spotify:track:d",
                        "ts": "2024-04-01T10:00:00Z"}
    assert items[1]["uri"] is None  # the stream with no uri
    assert len(dashboard_stats.recent_items(fake_history)) == len(fake_history)  # fewer than 10


def test_recent_items_handles_unsorted_history_and_empty():
    rows = [("2024-01-02T00:00:00Z", "Old", "A", "X", "spotify:track:o", 1),
            ("2024-12-14T19:47:15Z", "New", "A", "X", "spotify:track:n", 1),
            ("2024-06-01T00:00:00Z", "Mid", "A", "X", "spotify:track:m", 1)]
    history = pd.DataFrame.from_records(rows, columns=STREAM_COLUMNS)
    assert [i["song"] for i in dashboard_stats.recent_items(history)] == ["New", "Mid", "Old"]
    assert dashboard_stats.recent_items(history.iloc[0:0]) == []


def test_when_label_uses_uk_time():
    now = "2026-12-14T21:00:00Z"
    assert dashboard_stats.when_label("2026-12-14T19:47:15Z", now) == "Today 19:47"
    assert dashboard_stats.when_label("2026-12-13T08:10:00Z", now) == "Yesterday 08:10"
    assert dashboard_stats.when_label("2026-12-12T14:03:00Z", now) == "Sat 12 Dec 14:03"
    assert dashboard_stats.when_label("2025-12-12T14:03:00Z", now) == "Fri 12 Dec 2025 14:03"
    # Summer: BST is UTC+1, and 23:30 UTC is already the next UK day
    assert dashboard_stats.when_label("2026-07-01T23:30:00Z", "2026-07-02T12:00:00Z") == "Today 00:30"
