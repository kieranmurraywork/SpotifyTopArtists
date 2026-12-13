"""Import recent plays from the Spotify API so they show up between data exports.

Run `uv run python recent_plays.py` (ideally hourly): Spotify only returns the last 50 plays
and no backfill is possible. New plays are appended to recent_plays.parquet.
"""
import os
from datetime import datetime, timezone

import pandas as pd

RECENT_FILE = "recent_plays.parquet"
RECENT_COLUMNS = ["ts", "song", "album", "artist", "uri", "ms_played"]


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
    (ts, song, album, artist, uri, ms_played). ms_played is None: the API has no duration."""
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
                     track.get("uri"), None))
    return rows


def update_recent_plays(sp, path=RECENT_FILE):
    """Fetch plays newer than the newest saved one and save them. Returns how many were added."""
    saved = read_recent(path)
    after_ms = _ts_to_ms(saved["ts"].max()) if not saved.empty else None
    rows = [row for row in fetch_recent(sp, after_ms) if row[0] not in set(saved["ts"])]
    new = pd.DataFrame.from_records(rows, columns=RECENT_COLUMNS).drop_duplicates("ts")
    if new.empty:
        return 0
    new["ms_played"] = new["ms_played"].astype("float64")  # missing, not a faked duration
    combined = new if saved.empty else pd.concat([saved, new], ignore_index=True)
    combined["ms_played"] = combined["ms_played"].astype("float64")
    combined.sort_values("ts", kind="stable").to_parquet(path, index=False)
    return len(new)


def saved_login_client():
    """A Spotify client from the saved login (.cache), or None if there is no valid one.

    Never opens a browser or asks for input, so it is safe to run unattended (launchd)."""
    from dotenv import load_dotenv
    from spotipy import Spotify
    from spotipy.oauth2 import SpotifyOAuth

    from main import SCOPE

    load_dotenv(dotenv_path=".env")
    auth = SpotifyOAuth(client_id=os.getenv("SPOTIFY_CLIENT_ID"),
                        client_secret=os.getenv("SPOTIFY_CLIENT_SECRET"),
                        redirect_uri=os.getenv("SPOTIFY_REDIRECT_URI"),
                        scope=SCOPE, cache_path=".cache", open_browser=False)
    if auth.validate_token(auth.cache_handler.get_cached_token()) is None:
        return None  # no login yet, or it lacks the recently-played scope
    return Spotify(auth_manager=auth)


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
    return 0


if __name__ == "__main__":
    import sys

    if "--scheduled" in sys.argv:  # from launchd: never prompt for a login
        sys.exit(run_scheduled())
    from main import create_spotify_client

    print(f"Added {update_recent_plays(create_spotify_client())} new plays.")
