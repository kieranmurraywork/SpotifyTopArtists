"""The record room's own Spotify login, which lets this Mac's browser play music.

Separate from the app's main login (main.spotify_auth, .cache): it asks for playback permission
and is saved in its own file, so connecting it never makes the rest of the app log in again.
Everything here answers this machine only, because the token can control the user's Spotify.
"""
import os
import secrets
import threading
import time
from urllib.parse import urlsplit

from dotenv import load_dotenv
from fastapi import HTTPException, Request
from fastapi.responses import JSONResponse, RedirectResponse
from spotipy.exceptions import SpotifyOauthError
from spotipy.oauth2 import CacheFileHandler

import main

# (a login saved with fewer permissions than this counts as disconnected, so the room offers Connect again)
SCOPE = ("streaming user-read-email user-read-private user-modify-playback-state user-read-playback-state "
         "playlist-read-private playlist-read-collaborative")
CACHE_PATH = ".cache-room"
# Spotify only accepts an address registered in its developer dashboard, to the letter, and
# doesn't allow "localhost" there. So connecting works on port 8080 only.
REDIRECT_URI = "http://127.0.0.1:8080/room/callback"
LOOPBACK = {"127.0.0.1", "::1", "::ffff:127.0.0.1"}
LOCAL_NAMES = {"127.0.0.1", "localhost", "::1"}
STATE_SECONDS = 600  # how long an opened approval page stays valid

_lock = threading.Lock()
_waiting = {}  # {state: (the room address to return to, when it expires)}


def auth():
    """The room's login settings. Doesn't log in."""
    return main.spotify_auth(scope=SCOPE, redirect_uri=REDIRECT_URI, open_browser=False,
                             cache_handler=CacheFileHandler(cache_path=CACHE_PATH))


def has_credentials():
    load_dotenv(dotenv_path=".env")
    return bool(os.getenv("SPOTIFY_CLIENT_ID") and os.getenv("SPOTIFY_CLIENT_SECRET"))


def this_machine_only(request: Request):
    """403 unless the request comes from this machine, to a local address. The address check stops
    a website that points its own name at 127.0.0.1 from reading the token."""
    client = request.client.host if request.client else None
    if client not in LOOPBACK or urlsplit(f"//{request.headers.get('host', '')}").hostname not in LOCAL_NAMES:
        raise HTTPException(403, "Playback only works on the computer running the app.")


def token(get_auth=auth):
    """{"status": "connected", "token"} with a token that is valid now (renewed if needed), or
    {"status"}: "disconnected" (offer the button), "unavailable" (no Spotify app set up) or
    "offline" (Spotify didn't answer; the saved login is kept)."""
    if not has_credentials():
        return {"status": "unavailable"}
    with _lock:  # one renewal at a time
        login = get_auth()
        try:
            saved = login.validate_token(login.cache_handler.get_cached_token())
        except SpotifyOauthError as error:
            if error.error != "invalid_grant" and "invalid_grant" not in str(error):
                print(f"Record room: Spotify didn't renew the login: {error}")
                return {"status": "offline"}
            _forget()
            saved = None
        except OSError as error:  # requests' errors are OSErrors
            print(f"Record room: couldn't reach Spotify: {type(error).__name__}")
            return {"status": "offline"}
    return {"status": "connected", "token": saved["access_token"]} if saved else {"status": "disconnected"}


def _forget():
    """Drop the saved login once Spotify has refused it for good."""
    try:
        os.remove(CACHE_PATH)
    except FileNotFoundError:
        pass


def start(host, get_auth=auth, now=time.monotonic):
    """Spotify's approval page for a room opened at `host` (e.g. "localhost:8080")."""
    state = secrets.token_urlsafe(24)
    with _lock:
        for old in [key for key, (_, expires) in _waiting.items() if expires < now()]:
            del _waiting[old]
        _waiting[state] = (f"http://{host}/room", now() + STATE_SECONDS)
    return get_auth().get_authorize_url(state=state)


def finish(state, code=None, error=None, get_auth=auth, now=time.monotonic):
    """Save the login Spotify's approval page sent back; returns the room address to open.
    Each approval works once, and only if this app started it."""
    with _lock:
        room, expires = _waiting.pop(state, ("/room", 0))
    if expires < now():
        return "/room?spotify=expired"
    if error or not code:
        return f"{room}?spotify={'cancelled' if error == 'access_denied' else 'failed'}"
    try:
        get_auth().get_access_token(code, as_dict=False, check_cache=False)
    except (SpotifyOauthError, OSError) as problem:
        print(f"Record room: Spotify login failed: {type(problem).__name__}")
        return f"{room}?spotify=failed"
    return f"{room}?spotify=connected"


def attach(app):
    """Add /room/connect, /room/callback and /room/token to the web app."""
    @app.get("/room/connect")
    def room_connect(request: Request):
        this_machine_only(request)
        host = request.headers["host"]
        if not has_credentials() or urlsplit(f"//{host}").port != urlsplit(REDIRECT_URI).port:
            return RedirectResponse("/room?spotify=port", 303)
        return RedirectResponse(start(host), 303)

    @app.get("/room/callback")
    def room_callback(request: Request, state: str = "", code: str | None = None, error: str | None = None):
        this_machine_only(request)
        return RedirectResponse(finish(state, code, error), 303)

    @app.get("/room/token")
    def room_token(request: Request):
        this_machine_only(request)
        return JSONResponse(token(), headers={"Cache-Control": "no-store"})
