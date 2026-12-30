"""Looks up covers and artist photos the dashboard's top lists don't have yet (no NiceGUI, tested).

Uses the saved login only, so the page never opens a login. Answers go into the
spotify_lookup cache, so each song or artist is only ever asked for once.
"""
import threading
import time

from spotipy.exceptions import SpotifyException

import recent_plays
import spotify_lookup

# Each artist is its own search. Spotify refused after about 90 searches in 7 s (measured
# 2026-12-23), so go at about 2 a second: the 50 longest-list artists take about 20 s.
ARTISTS_PER_BATCH = 5
SECONDS_BETWEEN_ARTIST_BATCHES = 2
PAUSE_SECONDS = 60      # after a failure, leave Spotify alone for this long (or as long as it asks)

_lock = threading.Lock()
_paused_until = 0.0


def quick_client():
    """The saved login, without spotipy's retries: when Spotify says "wait" (429), spotipy
    would otherwise sleep for as long as it asks, which can be hours."""
    return recent_plays.saved_login_client(retries=0, status_retries=0, status_forcelist=(599,))


def next_batch(rows, length, tried):
    """The next pictures to look up among the first `length` of each list, or None when there
    are none left: ("tracks", [uri]) for songs and albums (one request), then ("artists",
    [name]) a few at a time. `rows` are dashboard_tiles._top_rows; `tried` holds the uris and
    names already asked for."""
    tracks, artists = [], []
    for heading, _, items, pictures in rows:
        for item, picture in zip(items[:length], pictures):
            key = item["title"] if heading == "Artists" else item["uri"]
            if not picture and key and key not in tried:
                (artists if heading == "Artists" else tracks).append(key)
    if tracks:
        return "tracks", list(dict.fromkeys(tracks))[:spotify_lookup.TRACKS_PER_REQUEST]
    if artists:
        return "artists", artists[:ARTISTS_PER_BATCH]
    return None


def look_up(kind, keys, get_client=quick_client, now=time.monotonic):
    """{uri or name: picture url} for a next_batch() batch, or {track uri: [type, how many tracks]}
    for "releases"; ones without are left out. None when Spotify can't be asked: no login, offline, an error, or still pausing
    after one. One batch at a time across all tabs."""
    global _paused_until
    with _lock:
        if now() < _paused_until:
            return None
        try:
            client = get_client()
            if client is None:
                return None
            if kind == "tracks":
                found = {uri: d["cover"] for uri, d in spotify_lookup.track_details(client, keys).items()}
            elif kind == "releases":
                found = {uri: d["release"] for uri, d in spotify_lookup.track_details(client, keys, with_release=True).items()}
            else:
                found = {name: d["image"] for name, d in spotify_lookup.artist_details(client, keys).items()}
        except Exception as error:  # noqa: BLE001 - a missing picture is never worth an error on the page
            _paused_until = now() + _pause_after(error)
            print(f"Couldn't look up covers: {type(error).__name__}: {error}")
            return None
    return {key: url for key, url in found.items() if url}


def pause_left(now=time.monotonic):
    """Seconds until Spotify may be asked again after a failure (0 = now)."""
    return max(0.0, _paused_until - now())


def _pause_after(error):
    if isinstance(error, SpotifyException) and error.http_status == 429:
        try:
            return max(PAUSE_SECONDS, int((error.headers or {}).get("Retry-After", 0)))
        except ValueError:
            pass
    return PAUSE_SECONDS
