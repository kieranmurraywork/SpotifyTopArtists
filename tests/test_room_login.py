from pathlib import Path
from unittest.mock import MagicMock

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from spotipy.exceptions import SpotifyOauthError

import main
import room_login


@pytest.fixture(autouse=True)
def fake_setup(tmp_path, monkeypatch):
    monkeypatch.setattr(room_login, "CACHE_PATH", str(tmp_path / ".cache-room"))
    monkeypatch.setattr(room_login, "_waiting", {})
    monkeypatch.setattr(room_login, "load_dotenv", lambda **_: None)
    monkeypatch.setattr(main, "load_dotenv", lambda **_: None)
    monkeypatch.setenv("SPOTIFY_CLIENT_ID", "id")
    monkeypatch.setenv("SPOTIFY_CLIENT_SECRET", "secret")
    monkeypatch.setenv("SPOTIFY_REDIRECT_URI", "https://127.0.0.1:8080")


def login(token=None, problem=None):
    auth = MagicMock()
    auth.validate_token.return_value = token
    auth.validate_token.side_effect = problem
    return lambda: auth


def browser(address="127.0.0.1", host="localhost:8080"):
    app = FastAPI()
    room_login.attach(app)
    return TestClient(app, base_url=f"http://{host}", client=(address, 5000), follow_redirects=False)


def test_own_scope_address_and_file_and_the_main_login_is_unchanged():
    room = room_login.auth()
    assert "streaming" in room.scope and room.redirect_uri == "http://127.0.0.1:8080/room/callback"
    assert room.cache_handler.cache_path == room_login.CACHE_PATH
    usual = main.spotify_auth()
    assert "streaming" not in usual.scope and usual.cache_handler.cache_path == main.CACHE_PATH


def test_token_states(monkeypatch):
    assert room_login.token(login({"access_token": "abc"})) == {"status": "connected", "token": "abc"}
    assert room_login.token(login(None)) == {"status": "disconnected"}
    assert room_login.token(login(problem=ConnectionError())) == {"status": "offline"}
    monkeypatch.delenv("SPOTIFY_CLIENT_ID")
    assert room_login.token(login({"access_token": "abc"})) == {"status": "unavailable"}


def test_only_a_refused_login_is_forgotten():
    saved = Path(room_login.CACHE_PATH)
    saved.write_text("{}")
    assert room_login.token(login(problem=SpotifyOauthError("x", error="server_error")))["status"] == "offline"
    assert saved.exists()
    assert room_login.token(login(problem=SpotifyOauthError("x", error="invalid_grant")))["status"] == "disconnected"
    assert not saved.exists()


def approve(get_auth, **answer):
    room_login.start("localhost:8080", get_auth)
    return room_login.finish(next(iter(room_login._waiting)), get_auth=get_auth, **answer)


def test_approval_saves_the_login_and_returns_to_the_same_address():
    get_auth = login()
    assert approve(get_auth, code="c") == "http://localhost:8080/room?spotify=connected"
    get_auth().get_access_token.assert_called_once_with("c", as_dict=False, check_cache=False)


def test_cancelled_and_failed_approvals():
    get_auth = login()
    assert approve(get_auth, error="access_denied").endswith("spotify=cancelled")
    get_auth().get_access_token.assert_not_called()
    get_auth().get_access_token.side_effect = SpotifyOauthError("bad")
    assert approve(get_auth, code="c").endswith("spotify=failed")


def test_an_approval_works_once_and_must_be_ours_and_recent():
    get_auth = login()
    assert room_login.finish("made-up", code="c", get_auth=get_auth) == "/room?spotify=expired"
    room_login.start("localhost:8080", get_auth, now=lambda: 0)
    state = next(iter(room_login._waiting))
    assert room_login.finish(state, code="c", get_auth=get_auth, now=lambda: 601) == "/room?spotify=expired"
    assert room_login.finish(state, code="c", get_auth=get_auth, now=lambda: 1) == "/room?spotify=expired"
    get_auth().get_access_token.assert_not_called()


@pytest.mark.parametrize("path", ["/room/token", "/room/connect", "/room/callback?state=x&code=y"])
def test_other_machines_and_other_names_are_refused(path):
    assert browser(address="192.168.1.20").get(path).status_code == 403
    assert browser(host="evil.example:8080").get(path).status_code == 403


def test_token_is_never_cached_and_connect_opens_spotify():
    reply = browser().get("/room/token")
    assert reply.json() == {"status": "disconnected"} and reply.headers["cache-control"] == "no-store"
    opened = browser().get("/room/connect")
    assert opened.status_code == 303
    assert opened.headers["location"].startswith("https://accounts.spotify.com/authorize")
    assert browser(host="localhost:8091").get("/room/connect").headers["location"] == "/room?spotify=port"
