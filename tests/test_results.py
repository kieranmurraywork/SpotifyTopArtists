from unittest.mock import MagicMock

import pytest
from spotipy import SpotifyException

import results

LINK = "https://open.spotify.com/playlist/p1"


def fake_spotify():
    sp = MagicMock()
    sp.me.return_value = {"id": "me"}
    sp.user_playlist_create.return_value = {"id": "p1", "external_urls": {"spotify": LINK}}
    return sp


def test_artists(fake_history):
    data, kind, playlist = results.build_results(fake_spotify(), "Artists", "all", 10, False)
    assert kind == "artists" and playlist is None
    assert data[0] == ("Artist 1", 4)


def test_artists_ignores_only_artist(fake_history):
    data, _, _ = results.build_results(fake_spotify(), "Artists", "all", 10, False,
                                       only_artist="Artist 2")
    assert len(data) == 3


def test_songs_without_playlist(fake_history):
    sp = fake_spotify()
    data, kind, playlist = results.build_results(sp, "Songs", "all", 10, False)
    assert kind == "songs" and playlist is None
    assert data[0][0][:2] == ("Song A", "Artist 1") and data[0][1] == 3
    sp.user_playlist_create.assert_not_called()


def test_songs_with_playlist(fake_history, monkeypatch):
    monkeypatch.setattr("SpotifyStreamingHistory.track_details", lambda sp, uris: {})  # no covers
    sp = fake_spotify()
    _, _, playlist = results.build_results(sp, "Songs", "2024", 5, True)
    assert playlist == {"url": LINK}
    sp.user_playlist_create.assert_called_once()


def test_playlist_failure_still_returns_results(fake_history, monkeypatch):
    monkeypatch.setattr("SpotifyStreamingHistory.track_details", lambda sp, uris: {})  # no covers
    sp = fake_spotify()
    sp.user_playlist_create.side_effect = SpotifyException(403, -1, "Forbidden")
    data, kind, playlist = results.build_results(sp, "Songs", "all", 5, True)
    assert kind == "songs" and data
    assert "Forbidden" in playlist["error"]


def test_albums(fake_history):
    sp = fake_spotify()
    data, kind, playlist = results.build_results(sp, "Albums", "all", 10, False)
    assert kind == "albums" and playlist is None
    assert data[0][0][:2] == ("Album X", "Artist 1") and data[0][1] == 4


def test_ignore_list(fake_history):
    data, _, _ = results.build_results(fake_spotify(), "Artists", "all", 10, False,
                                       ignore=["Artist 1"])
    assert "Artist 1" not in [name for name, _ in data]


def test_unknown_type(fake_history):
    with pytest.raises(ValueError):
        results.build_results(fake_spotify(), "Podcasts", "all", 10, False)
