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


def expired_login():
    from spotipy.exceptions import SpotifyOauthError
    return SpotifyOauthError("error: invalid_grant", error="invalid_grant")


def test_expired_login_is_a_lookup_error_with_a_relogin_message():
    error = expired_login()
    assert isinstance(error, results.LOOKUP_ERRORS)
    assert "recent_plays.py" in results.spotify_error_message(error)
    assert results.spotify_error_message(OSError("no network")) == "no network"


def test_playlist_with_expired_login_still_returns_results(fake_history, monkeypatch):
    monkeypatch.setattr("SpotifyStreamingHistory.track_details", lambda sp, uris: {})
    sp = fake_spotify()
    sp.me.side_effect = expired_login()  # first Spotify call of the playlist
    data, kind, playlist = results.build_results(sp, "Songs", "all", 5, True)
    assert kind == "songs" and data
    assert playlist["error"] == results.RELOGIN_HINT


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


@pytest.mark.parametrize("type_, kind", [("Artists", "artists"), ("Songs", "songs"), ("Albums", "albums")])
def test_works_without_spotify(fake_history, type_, kind):
    data, result_kind, playlist = results.build_results(None, type_, "all", 10, True)
    assert result_kind == kind and data and playlist is None  # playlist asked for, but skipped


def test_no_client_without_credentials(monkeypatch):
    import main
    monkeypatch.setattr(main, "load_dotenv", lambda **kwargs: None)  # ignore the real .env
    for name in ("SPOTIFY_CLIENT_ID", "SPOTIFY_CLIENT_SECRET", "SPOTIFY_REDIRECT_URI"):
        monkeypatch.delenv(name, raising=False)
    assert main.optional_spotify_client() is None


def test_client_with_credentials_does_not_log_in(monkeypatch):
    import main
    monkeypatch.setattr(main, "load_dotenv", lambda **kwargs: None)
    monkeypatch.setenv("SPOTIFY_CLIENT_ID", "id")
    monkeypatch.setenv("SPOTIFY_CLIENT_SECRET", "secret")
    monkeypatch.setenv("SPOTIFY_REDIRECT_URI", "https://127.0.0.1:8080")
    opened = []
    monkeypatch.setattr("webbrowser.open", lambda *args, **kwargs: opened.append(args))
    assert main.optional_spotify_client() is not None
    assert opened == []
