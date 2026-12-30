"""Fast, cached Spotify lookups for tracks and artists.

Looking things up one at a time was the slow part of every request: each call is a
round trip of ~100-200 ms. Here:
  * tracks are fetched up to 50 per request with sp.tracks(),
  * artist searches (which can't be batched) run in parallel,
  * every answer is remembered in memory and in spotify_lookup_cache.json,
    so a song or artist is only ever looked up once.
"""
import json
import os
import threading
from concurrent.futures import ThreadPoolExecutor

LOOKUP_CACHE_FILE = "spotify_lookup_cache.json"
TRACKS_PER_REQUEST = 50  # Spotify's limit for GET /tracks
SEARCH_WORKERS = 8

SEARCH_RESULTS = 5  # artist search looks at this many results for an exact name match
# Bump when the artist matching rules change, so entries found the old way are looked up again.
ARTIST_CACHE_VERSION = 2

_lock = threading.Lock()
_cache = None  # {"tracks": {uri: {...}}, "artists": {name: {...}}, "artists_version": int}
_cache_mtime = None  # the file's mtime when this process last read or wrote it


def _file_mtime():
    try:
        return os.stat(LOOKUP_CACHE_FILE).st_mtime
    except OSError:
        return None


def _load_cache():
    global _cache, _cache_mtime
    if _cache is None:
        _cache_mtime = _file_mtime()
        try:
            with open(LOOKUP_CACHE_FILE, encoding="utf-8") as f:
                _cache = json.load(f)
        except (OSError, ValueError):
            _cache = {}
        _cache.setdefault("tracks", {})
        _cache.setdefault("albums", {})
        if _cache.get("artists_version") != ARTIST_CACHE_VERSION:
            _cache["artists"] = {}  # made by older matching rules: look them up again
            _cache["artists_version"] = ARTIST_CACHE_VERSION
        _cache.setdefault("artists", {})
    return _cache


def _merge_from_disk():
    """Add entries another process saved (e.g. the hourly import while the web app is
    running) to the in-memory cache; ours win where both have one."""
    try:
        with open(LOOKUP_CACHE_FILE, encoding="utf-8") as f:
            on_disk = json.load(f)
    except (OSError, ValueError):
        return  # nothing saved yet, or unreadable
    sections = ["tracks", "albums"]
    if on_disk.get("artists_version") == ARTIST_CACHE_VERSION:
        sections.append("artists")  # don't bring back artists matched the old way
    for section in sections:
        for key, value in on_disk.get(section, {}).items():
            ours = _cache.setdefault(section, {}).setdefault(key, value)
            if section == "tracks" and "release" in value and "release" not in ours:
                _cache[section][key] = value  # ours is from before releases were saved


def _pick_up_other_writes():
    """Reload new entries if another process changed the cache file since we last read it
    (a cheap stat when nothing changed). Call with _lock held."""
    global _cache_mtime
    _load_cache()
    mtime = _file_mtime()
    if mtime is not None and mtime != _cache_mtime:
        _merge_from_disk()
        _cache_mtime = mtime


def _save_cache():
    """Write the cache, keeping entries another process (e.g. the CLI while the web
    app is running) saved since we loaded it, so neither overwrites the other."""
    global _cache_mtime
    _merge_from_disk()
    try:
        with open(LOOKUP_CACHE_FILE, "w", encoding="utf-8") as f:
            json.dump(_cache, f)
        _cache_mtime = _file_mtime()
    except OSError as error:
        print(f"Couldn't save {LOOKUP_CACHE_FILE}: {error}")


def track_details(sp, uris, with_release=False):
    """{track uri: {"cover": url or None, "album_uri": uri, "release": [type, how many tracks]}}
    for the given track URIs. A release's type is Spotify's: "album", "single" (EPs too) or
    "compilation"; entries saved before it was kept lack it, unless with_release asks for it.

    Unknown URIs are fetched in batches of 50; missing/None URIs are left out.
    """
    wanted = [uri for uri in dict.fromkeys(uris) if uri]  # unique, keeps order
    with _lock:
        cache = _load_cache()["tracks"]
        missing = [uri for uri in wanted if uri not in cache or with_release and "release" not in cache[uri]]
    if missing:
        found = {}
        for start in range(0, len(missing), TRACKS_PER_REQUEST):
            batch = missing[start:start + TRACKS_PER_REQUEST]
            for uri, track in zip(batch, sp.tracks(batch)["tracks"]):
                if track is None:  # track no longer on Spotify
                    found[uri] = {"cover": None, "album_uri": None, "release": None}
                    continue
                images = track["album"]["images"]
                found[uri] = {
                    "cover": images[0]["url"] if images else None,  # highest resolution
                    "album_uri": track["album"]["uri"],
                    "release": [track["album"].get("album_type"), track["album"].get("total_tracks")],
                }
        with _lock:
            cache.update(found)
            _save_cache()
    return {uri: cache[uri] for uri in wanted}


def uri_to_link(uri):
    """Open-in-browser link for a Spotify URI, e.g. spotify:track:ID ->
    https://open.spotify.com/track/ID. Returns "#" for a missing or malformed URI."""
    if not uri:
        return "#"
    parts = uri.split(":")  # ['spotify', 'track', '4pvb0WLRcMtbPGmtejJJ6y']
    if len(parts) != 3:
        return "#"
    _, kind, id_ = parts
    return f"https://open.spotify.com/{kind}/{id_}"


def _search_artist(sp, name):
    """Photo and URI for an artist name. Prefers a result whose name matches exactly
    (ignoring case), so a common name doesn't get some other artist's photo;
    otherwise falls back to Spotify's top result."""
    results = sp.search(q=f"artist:{name}", type="artist", limit=SEARCH_RESULTS)
    items = [item for item in results["artists"]["items"] if item]
    if not items:
        return {"image": None, "uri": None}
    wanted = name.casefold()
    best = next((item for item in items if item["name"].casefold() == wanted), items[0])
    images = best["images"]
    return {"image": images[0]["url"] if images else None, "uri": best["uri"]}


def artist_details(sp, names):
    """{artist name: {"image": url or None, "uri": uri or None}}, searching in parallel."""
    wanted = list(dict.fromkeys(names))
    with _lock:
        cache = _load_cache()["artists"]
        missing = [name for name in wanted if name not in cache]
    if missing:
        with ThreadPoolExecutor(max_workers=SEARCH_WORKERS) as pool:
            found = dict(zip(missing, pool.map(lambda name: _search_artist(sp, name), missing)))
        with _lock:
            cache.update(found)
            _save_cache()
    return {name: cache[name] for name in wanted}


def cached_track_covers(uris):
    """{track uri: cover url} for the URIs already in the cache (never calls Spotify;
    URIs not cached, or without a cover, are left out)."""
    with _lock:
        _pick_up_other_writes()
        cache = _load_cache()["tracks"]
        return {uri: cache[uri]["cover"] for uri in uris
                if uri in cache and cache[uri].get("cover")}


def cached_artist_images(names):
    """{artist name: photo url} for the artists already in the cache (never calls Spotify)."""
    with _lock:
        _pick_up_other_writes()
        cache = _load_cache()["artists"]
        return {name: cache[name]["image"] for name in names
                if name in cache and cache[name].get("image")}


def cached_album_uris(uris):
    """{track uri: its album's uri} for the URIs already in the cache (never calls Spotify)."""
    with _lock:
        _pick_up_other_writes()
        cache = _load_cache()["tracks"]
        return {uri: cache[uri]["album_uri"] for uri in uris
                if uri in cache and cache[uri].get("album_uri")}


def cached_releases(uris):
    """{track uri: [type, how many tracks] of its release, or None if Spotify no longer has it}
    for the URIs whose release is saved (never calls Spotify)."""
    with _lock:
        _pick_up_other_writes()
        cache = _load_cache()["tracks"]
        return {uri: cache[uri]["release"] for uri in uris if "release" in cache.get(uri, {})}


def album_tracks(sp, album_uri):
    """[{"uri", "name", "ms"}], an album's tracks in playing order. Asked for once, then saved."""
    with _lock:
        _pick_up_other_writes()
        saved = _load_cache().setdefault("albums", {}).get(album_uri)
    if saved is not None:
        return saved
    tracks, page = [], sp.album_tracks(album_uri, limit=50)
    while page:
        tracks += [{"uri": track["uri"], "name": track["name"], "ms": track["duration_ms"]}
                   for track in page["items"] if track]
        page = sp.next(page) if page["next"] else None
    with _lock:
        _load_cache().setdefault("albums", {})[album_uri] = tracks
        _save_cache()
    return tracks
