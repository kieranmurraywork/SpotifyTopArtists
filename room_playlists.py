"""What the jukebox in the record room holds: every playlist in the user's Spotify library.

Uses the room's own login (room_login), which has permission to see private playlists.
"""
import threading
import time

import spotipy
from fastapi import Request
from fastapi.responses import JSONResponse
from spotipy.exceptions import SpotifyException

import room_login
import spotify_lookup

PAGE = 50  # the most Spotify gives at once
FRESH_SECONDS = 60  # reloading the room within this doesn't ask Spotify again

_lock = threading.Lock()
_saved = {}  # {"token", "until", "playlists"}: the last answer, for the login it was given to


def _client(token):
    return spotipy.Spotify(auth=token, retries=0, status_retries=0, requests_timeout=10)


def _cover(images):
    """The address of the biggest picture (Spotify leaves out the size of ones people uploaded), or None."""
    return max(images, key=lambda image: image.get("width") or 0)["url"] if images else None


def _playlist(item):
    songs = item.get("items") or item.get("tracks") or {}  # "tracks" is Spotify's older name for it
    return {"name": (item.get("name") or "").strip() or "Untitled playlist",
            "owner": (item.get("owner") or {}).get("display_name") or "",
            "songs": songs.get("total"),
            "cover": _cover(item.get("images")),
            "link": spotify_lookup.uri_to_link(item["uri"]),
            "uri": item["uri"]}


def _fetch(client):
    found, start = {}, 0
    while True:
        page = client.current_user_playlists(limit=PAGE, offset=start)
        for item in page["items"]:
            if item:  # Spotify leaves gaps for playlists it no longer shows
                found.setdefault(item["uri"], _playlist(item))
        start += PAGE
        if not page.get("next"):
            return list(found.values())


def playlists(get_token=room_login.token, get_client=_client, now=time.monotonic):
    """{"status": "connected", "playlists": [{"name", "owner", "songs" (how many, or None), "cover"
    (url or None), "link", "uri"}]} in Spotify's own order, or {"status"}: as room_login.token, or
    "refused" (Spotify said no). An empty playlist is listed too, with 0 songs."""
    login = get_token()
    if login["status"] != "connected":
        return {"status": login["status"]}
    with _lock:
        if _saved.get("token") != login["token"] or _saved["until"] < now():
            try:
                found = _fetch(get_client(login["token"]))
            except SpotifyException as error:
                print(f"Jukebox: Spotify didn't list the playlists: {error.http_status}")
                return {"status": "refused" if error.http_status in (401, 403) else "offline"}
            except OSError as error:  # requests' errors are OSErrors
                print(f"Jukebox: couldn't reach Spotify: {type(error).__name__}")
                return {"status": "offline"}
            _saved.update(token=login["token"], until=now() + FRESH_SECONDS, playlists=found)
        return {"status": "connected", "playlists": _saved["playlists"]}


def attach(app):
    """Add /room/playlists.json to the web app."""
    @app.get("/room/playlists.json")
    def room_playlists(request: Request):  # not async: runs in a worker thread
        room_login.this_machine_only(request)
        return JSONResponse(playlists(), headers={"Cache-Control": "no-store"})
