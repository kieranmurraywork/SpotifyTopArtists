"""What's playing on Spotify right now, for the dashboard's Now playing card.

Uses the saved login only (recent_plays.saved_login_client): the page never opens a login.
One fetch is shared by every open tab and reused for CACHE_SECONDS, so several tabs don't
multiply the calls to Spotify.
"""
import threading
import time

from spotipy.exceptions import SpotifyException

import recent_plays

CACHE_SECONDS = 4
NOT_AVAILABLE = "not available"  # no Spotify set up, no saved login, or no permission yet

_lock = threading.Lock()
_cached = {"at": 0.0, "value": None}


def summarise(playback):
    """Spotify's current-playback JSON → a small dict for the card, or None if nothing is playing.

    {"is_playing", "kind" ("track"/"episode"/"ad"/...), "title", "artist", "cover", "uri",
     "progress_ms", "duration_ms", "device"}. Ads and private sessions have no item: title None."""
    if not playback:
        return None
    item = playback.get("item") or {}
    kind = playback.get("currently_playing_type") or "unknown"
    if kind == "episode":
        artist = (item.get("show") or {}).get("name")
        images = item.get("images") or (item.get("show") or {}).get("images") or []
    else:
        artist = ", ".join(a["name"] for a in item.get("artists", []) if a.get("name")) or None
        images = (item.get("album") or {}).get("images") or []
    return {
        "is_playing": bool(playback.get("is_playing")),
        "kind": kind,
        "title": item.get("name"),
        "artist": artist,
        "cover": images[0]["url"] if images else None,
        "uri": item.get("uri"),
        "progress_ms": playback.get("progress_ms") or 0,
        "duration_ms": item.get("duration_ms") or 0,
        "device": (playback.get("device") or {}).get("name"),
    }


def fetch(get_client=recent_plays.saved_login_client):
    """One call to Spotify: summarise(...), None for nothing playing, or NOT_AVAILABLE."""
    try:
        client = get_client()
    except Exception:  # noqa: BLE001 - e.g. no .env: the card just stays hidden
        return NOT_AVAILABLE
    if client is None:
        return NOT_AVAILABLE
    try:
        return summarise(client.current_playback(additional_types="episode"))
    except SpotifyException as error:
        if error.http_status in (401, 403):  # the saved login lacks the permission
            return NOT_AVAILABLE
        raise


def _aged(value, seconds):
    """A playing song's position moved on by `seconds` (capped at its length)."""
    if not isinstance(value, dict) or not value["is_playing"] or seconds <= 0:
        return value
    progress = value["progress_ms"] + int(seconds * 1000)
    return {**value, "progress_ms": min(progress, value["duration_ms"] or progress)}


def current(get_client=recent_plays.saved_login_client, now=time.monotonic):
    """fetch(), shared between tabs: a result younger than CACHE_SECONDS is reused, with a
    playing song's position moved on by its age. Network errors give the last good result
    (or None) rather than an exception."""
    with _lock:
        age = now() - _cached["at"]
        if age < CACHE_SECONDS:
            return _aged(_cached["value"], age)
        try:
            value = fetch(get_client)
        except Exception:  # noqa: BLE001 - offline or Spotify hiccup: keep showing the last state
            value = _aged(_cached["value"], age)
        _cached.update(at=now(), value=value)
        return value


def progress_text(ms):
    seconds = max(0, int(ms // 1000))
    return f"{seconds // 60}:{seconds % 60:02d}"
