from unittest.mock import MagicMock

import pytest
from spotipy.exceptions import SpotifyOauthError

import main


def expired():
    return SpotifyOauthError("error: invalid_grant, error_description: Refresh token revoked",
                             error="invalid_grant", error_description="Refresh token revoked")


@pytest.fixture
def saved_login(tmp_path, monkeypatch):
    cache = tmp_path / ".cache"
    cache.write_text("{}")
    monkeypatch.setattr(main, "CACHE_PATH", str(cache))
    return cache


def test_expired_login_deletes_cache_and_logs_in_again(saved_login, monkeypatch, capsys):
    old_auth, new_auth = MagicMock(), MagicMock()
    old_auth.get_access_token.side_effect = expired()
    monkeypatch.setattr(main, "spotify_auth", MagicMock(side_effect=[old_auth, new_auth]))
    client = main.create_spotify_client()
    assert "Refresh token expired" in capsys.readouterr().out
    assert not saved_login.exists()
    new_auth.get_access_token.assert_called_once()  # the new login
    assert client.auth_manager is new_auth


def test_other_login_errors_are_not_swallowed(saved_login, monkeypatch):
    auth = MagicMock()
    auth.get_access_token.side_effect = SpotifyOauthError("error: invalid_client",
                                                          error="invalid_client")
    monkeypatch.setattr(main, "spotify_auth", MagicMock(return_value=auth))
    with pytest.raises(SpotifyOauthError):
        main.create_spotify_client()
    assert saved_login.exists()


def test_valid_login_is_used_as_is(saved_login, monkeypatch):
    auth = MagicMock()
    monkeypatch.setattr(main, "spotify_auth", MagicMock(return_value=auth))
    assert main.create_spotify_client().auth_manager is auth
    assert saved_login.exists()
