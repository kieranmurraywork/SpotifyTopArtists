import os
import sys

import pandas as pd
import pytest

# Tests import the project's modules from the repo root.
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import SpotifyStreamingHistory

# A tiny fake history (already cleaned, oldest first) so tests never read the real export.
FAKE_STREAMS = [
    ("2023-05-01T10:00:00Z", "Song A", "Album X", "Artist 1", "spotify:track:a", 200_000),
    ("2023-06-01T10:00:00Z", "Song A", "Album X", "Artist 1", "spotify:track:a", 200_000),
    ("2023-07-01T10:00:00Z", "Song B", "Album X", "Artist 1", "spotify:track:b", 200_000),
    ("2024-01-01T10:00:00Z", "Song A", "Album X", "Artist 1", "spotify:track:a2", 200_000),
    ("2024-02-01T10:00:00Z", "Song C", "Album Y", "Artist 2", "spotify:track:c", 200_000),
    ("2024-03-01T10:00:00Z", "Song C", "Album Y", "Artist 2", None, 200_000),
    ("2024-04-01T10:00:00Z", "Song D", "Album Z", "artist 3", "spotify:track:d", 200_000),
]


@pytest.fixture
def fake_history(monkeypatch):
    """Make readInStreams use FAKE_STREAMS instead of the export on disk."""
    history = pd.DataFrame.from_records(FAKE_STREAMS, columns=SpotifyStreamingHistory.STREAM_COLUMNS)
    monkeypatch.setattr(SpotifyStreamingHistory, "load_history", lambda: history)
    return history


@pytest.fixture(autouse=True)
def isolated_lookup_cache(tmp_path, monkeypatch):
    """No test reads or writes the real spotify_lookup_cache.json."""
    import spotify_lookup
    monkeypatch.setattr(spotify_lookup, "LOOKUP_CACHE_FILE", str(tmp_path / "lookup_cache.json"))
    monkeypatch.setattr(spotify_lookup, "_cache", None)
    monkeypatch.setattr(spotify_lookup, "_cache_mtime", None)


@pytest.fixture(autouse=True)
def no_release_lookups(monkeypatch):
    """The hourly import's last step reads the whole real history and asks Spotify: never in a test."""
    import recent_plays
    monkeypatch.setattr(recent_plays, "learn_release_types", lambda: 0)
