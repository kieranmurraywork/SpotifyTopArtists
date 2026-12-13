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


if __name__ == "__main__":
    from main import create_spotify_client

    print(f"Added {update_recent_plays(create_spotify_client())} new plays.")
