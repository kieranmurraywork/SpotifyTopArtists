"""Import recent plays from the Spotify API so they show up between data exports.

Run `uv run python recent_plays.py` (ideally hourly): Spotify only returns the last 50 plays
and no backfill is possible. New plays are appended to recent_plays.parquet.
"""
import os
from datetime import datetime, timezone

import pandas as pd
from requests import RequestException
from spotipy import SpotifyException

RECENT_FILE = "recent_plays.parquet"
RECENT_COLUMNS = ["ts", "song", "album", "artist", "uri", "ms_played"]
LOOKUP_ERRORS = (SpotifyException, RequestException, OSError, ValueError)


def _normalise_ts(played_at):
    """'2026-12-13T10:00:00.123Z' -> '2026-12-13T10:00:00Z' (the export's format)."""
    moment = datetime.fromisoformat(played_at.replace("Z", "+00:00"))
    return moment.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _ts_to_ms(ts):
    moment = datetime.strptime(ts, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc)
    return int(moment.timestamp() * 1000)


def read_recent(path=RECENT_FILE):
    """The saved recent plays as a DataFrame (empty, with the right columns, if none)."""
    try:
        return pd.read_parquet(path)
    except (OSError, ValueError):
        return pd.DataFrame(columns=RECENT_COLUMNS)


def recent_signature(path=RECENT_FILE):
    """Size and modified time of the file, or None; changes whenever new plays are saved."""
    try:
        info = os.stat(path)
    except OSError:
        return None
    return (info.st_size, info.st_mtime_ns)


def recent_years(path=RECENT_FILE):
    """Years present in the recent plays file."""
    recent = read_recent(path)
    return sorted({int(ts[:4]) for ts in recent["ts"]})


def fetch_recent(sp, after_ms=None):
    """Plays from Spotify after `after_ms` (epoch ms; None = the latest 50), as rows
    (ts, song, album, artist, uri, ms_played). The API doesn't say how much of a track was
    played, so ms_played is the track's length: an estimate for the listening hours."""
    kwargs = {"limit": 50}
    if after_ms is not None:
        kwargs["after"] = after_ms
    response = sp.current_user_recently_played(**kwargs)
    rows = []
    for item in (response or {}).get("items", []):
        track = item.get("track") or {}
        artists = track.get("artists") or []
        if not track.get("name") or not artists or not item.get("played_at"):
            continue  # podcasts / unknown tracks
        rows.append((_normalise_ts(item["played_at"]), track["name"],
                     (track.get("album") or {}).get("name"), artists[0]["name"],
                     track.get("uri"), track.get("duration_ms")))
    return rows


TRACKS_PER_LOOKUP = 50  # Spotify's limit for one tracks call


def fill_missing_durations(sp, plays):
    """Fill missing ms_played (plays saved before durations were kept) with each track's
    length, in place. One tracks call per 50 tracks. On an API error the rest stay missing.
    Returns how many rows were filled."""
    missing = plays["ms_played"].isna() & plays["uri"].notna()
    uris = list(dict.fromkeys(plays.loc[missing, "uri"]))
    lengths = {}
    try:
        for start in range(0, len(uris), TRACKS_PER_LOOKUP):
            chunk = uris[start:start + TRACKS_PER_LOOKUP]
            response = sp.tracks(chunk)
            tracks = response.get("tracks", []) if isinstance(response, dict) else []
            for uri, track in zip(chunk, tracks):  # same order as asked
                if track and track.get("duration_ms"):
                    lengths[uri] = float(track["duration_ms"])
    except LOOKUP_ERRORS:
        pass  # keep what was found; the rest are tried again next run
    fill = missing & plays["uri"].isin(list(lengths))
    if fill.any():
        plays.loc[fill, "ms_played"] = plays.loc[fill, "uri"].map(lengths).astype("float64")
    return int(fill.sum())


def update_recent_plays(sp, path=RECENT_FILE):
    """Fetch plays newer than the newest saved one and save them. Returns how many were added."""
    saved = read_recent(path)
    saved["ms_played"] = saved["ms_played"].astype("float64")
    filled = fill_missing_durations(sp, saved) if not saved.empty else 0
    after_ms = _ts_to_ms(saved["ts"].max()) if not saved.empty else None
    rows = [row for row in fetch_recent(sp, after_ms) if row[0] not in set(saved["ts"])]
    new = pd.DataFrame.from_records(rows, columns=RECENT_COLUMNS).drop_duplicates("ts")
    if new.empty and not filled:
        return 0
    new["ms_played"] = new["ms_played"].astype("float64")  # None (no length) -> missing
    combined = pd.concat([frame for frame in (saved, new) if not frame.empty],
                         ignore_index=True)
    combined["ms_played"] = combined["ms_played"].astype("float64")
    combined.sort_values("ts", kind="stable").to_parquet(path, index=False)
    return len(new)


RECENT_COVERS = 50  # look up covers for this many of the latest plays


def add_recent_covers(sp, path=RECENT_FILE, n=RECENT_COVERS):
    """Look up (and cache) the covers of the latest n recent plays, so the dashboard's
    Recently played card can show them without calling Spotify. Songs already cached
    cost nothing. Returns how many songs were looked up."""
    import spotify_lookup

    saved = read_recent(path)
    if saved.empty:
        return 0
    uris = [uri for uri in saved.sort_values("ts")["uri"].tail(n) if isinstance(uri, str) and uri]
    missing = [uri for uri in dict.fromkeys(uris) if uri not in spotify_lookup.cached_track_covers(uris)]
    if missing:
        spotify_lookup.track_details(sp, missing)
    return len(missing)


def learn_release_types():
    """Ask Spotify which of the releases played are singles (albums.learn_types), so a new
    single's plays can count towards its album. Returns how many tracks were looked up."""
    import albums
    import SpotifyStreamingHistory

    return albums.learn_types(SpotifyStreamingHistory.load_history())


def saved_login_client(**options):
    """A Spotify client from the saved login (.cache), or None if there is no valid one.

    Never opens a browser or asks for input, so it is safe to run unattended (launchd).
    `options` go to spotipy.Spotify (e.g. retries=0)."""
    from spotipy import Spotify

    from main import spotify_auth

    auth = spotify_auth(open_browser=False)
    if auth.validate_token(auth.cache_handler.get_cached_token()) is None:
        return None  # no login yet, or it lacks the recently-played scope
    return Spotify(auth_manager=auth, **options)


def log(message):
    print(f"{datetime.now().strftime('%Y-%m-%d %H:%M:%S')} {message}", flush=True)


def run_scheduled(get_client=saved_login_client, path=RECENT_FILE):
    """One unattended import (what the hourly job runs). Returns the exit code."""
    try:
        client = get_client()
        if client is None:
            log("Spotify login needed: run `uv run python recent_plays.py` in a terminal once.")
            return 1
        log(f"Added {update_recent_plays(client, path)} new plays.")
    except Exception as error:  # noqa: BLE001 - keep the job alive and leave the reason in the log
        log(f"Import failed: {type(error).__name__}: {error}")
        return 1
    try:  # the plays are saved; a cover problem only means grey squares until next time
        log(f"Looked up {add_recent_covers(client, path)} covers.")
    except Exception as error:  # noqa: BLE001
        log(f"Cover lookup failed: {type(error).__name__}: {error}")
    try:  # until a new single's type is known, its plays just don't count towards its album
        log(f"Looked up the release of {learn_release_types()} tracks.")
    except Exception as error:  # noqa: BLE001
        log(f"Release lookup failed: {type(error).__name__}: {error}")
    return 0


if __name__ == "__main__":
    import sys

    if "--scheduled" in sys.argv:  # from launchd: never prompt for a login
        sys.exit(run_scheduled())
    from main import create_spotify_client

    client = create_spotify_client()
    print(f"Added {update_recent_plays(client)} new plays.")
    print(f"Looked up {add_recent_covers(client)} covers.")
    print(f"Looked up the release of {learn_release_types()} tracks.")
