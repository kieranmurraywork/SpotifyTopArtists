import json

import pandas as pd

import SpotifyStreamingHistory
from SpotifyStreamingHistory import STREAM_COLUMNS, _parse_history, summary_stats


def test_stats_from_fake_history(fake_history):
    stats = summary_stats()
    assert stats == {"streams": 7, "hours": 0, "first_year": 2023, "last_year": 2024, "artists": 3}


def test_hours_round_and_skip_missing_durations():
    history = pd.DataFrame.from_records([
        ("2020-01-01T00:00:00Z", "S", "A", "X", None, 1_800_000),
        ("2021-01-01T00:00:00Z", "S", "A", "X", None, 1_800_000),
        ("2022-01-01T00:00:00Z", "S", "A", "Y", None, None),  # e.g. a recent play with no duration
    ], columns=STREAM_COLUMNS)
    assert summary_stats(history) == {"streams": 3, "hours": 1, "first_year": 2020,
                                      "last_year": 2022, "artists": 2}


def test_empty_history():
    assert summary_stats(pd.DataFrame(columns=STREAM_COLUMNS))["streams"] == 0


def test_parse_keeps_ms_played(tmp_path):
    path = tmp_path / "Streaming_History_Audio_2024.json"
    path.write_text(json.dumps([
        {"ts": "2024-01-01T00:00:00Z", "ms_played": 90_000, "master_metadata_track_name": "S",
         "master_metadata_album_artist_name": "X", "master_metadata_album_album_name": "A",
         "spotify_track_uri": "spotify:track:s"},
        {"ts": "2024-01-02T00:00:00Z", "ms_played": 5_000, "master_metadata_track_name": "S",
         "master_metadata_album_artist_name": "X", "master_metadata_album_album_name": "A"},
    ]))
    history = _parse_history([str(path)])
    assert history["ms_played"].tolist() == [90_000]


def test_cache_version_bumped():
    assert SpotifyStreamingHistory.CACHE_VERSION >= 2
