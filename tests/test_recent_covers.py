import json
import os
from unittest.mock import MagicMock

import pandas as pd

import recent_plays
import spotify_lookup
from recent_plays import RECENT_COLUMNS


def save_recent(path, uris):
    rows = [(f"2026-12-14T1{i}:00:00Z", f"Song {i}", "Album", "Artist", uri, 200_000.0)
            for i, uri in enumerate(uris)]
    pd.DataFrame.from_records(rows, columns=RECENT_COLUMNS).to_parquet(path, index=False)


def fake_sp():
    sp = MagicMock()
    sp.tracks.side_effect = lambda batch: {"tracks": [
        {"album": {"images": [{"url": f"http://cover/{uri}"}], "uri": "spotify:album:x"}} for uri in batch]}
    return sp


def test_covers_are_looked_up_once_for_the_latest_plays(tmp_path):
    path = tmp_path / "recent.parquet"
    save_recent(path, ["spotify:track:a", "spotify:track:b", "spotify:track:a", None])
    sp = fake_sp()
    assert recent_plays.add_recent_covers(sp, path) == 2
    assert spotify_lookup.cached_track_covers(["spotify:track:a", "spotify:track:b"]) == {
        "spotify:track:a": "http://cover/spotify:track:a", "spotify:track:b": "http://cover/spotify:track:b"}
    assert recent_plays.add_recent_covers(sp, path) == 0  # already cached: no Spotify call
    assert sp.tracks.call_count == 1


def test_only_the_latest_n_are_looked_up(tmp_path):
    path = tmp_path / "recent.parquet"
    save_recent(path, ["spotify:track:old", "spotify:track:new"])
    sp = fake_sp()
    assert recent_plays.add_recent_covers(sp, path, n=1) == 1
    sp.tracks.assert_called_once_with(["spotify:track:new"])


def test_no_recent_plays_means_no_lookup(tmp_path):
    sp = fake_sp()
    assert recent_plays.add_recent_covers(sp, tmp_path / "none.parquet") == 0
    sp.tracks.assert_not_called()


def test_app_sees_covers_another_process_saved():
    # The web app has the cache in memory...
    assert spotify_lookup.cached_track_covers(["spotify:track:z"]) == {}
    # ...then the hourly import (another process) writes a new cover to the file
    with open(spotify_lookup.LOOKUP_CACHE_FILE, "w", encoding="utf-8") as f:
        json.dump({"tracks": {"spotify:track:z": {"cover": "http://z", "album_uri": None}}, "artists": {},
                   "artists_version": spotify_lookup.ARTIST_CACHE_VERSION}, f)
    stamp = os.stat(spotify_lookup.LOOKUP_CACHE_FILE).st_mtime + 5
    os.utime(spotify_lookup.LOOKUP_CACHE_FILE, (stamp, stamp))  # a clearly newer write
    assert spotify_lookup.cached_track_covers(["spotify:track:z"]) == {"spotify:track:z": "http://z"}


def test_scheduled_run_logs_covers(tmp_path, capsys):
    path = tmp_path / "recent.parquet"
    save_recent(path, ["spotify:track:a"])
    sp = fake_sp()
    sp.current_user_recently_played.return_value = {"items": []}
    assert recent_plays.run_scheduled(get_client=lambda: sp, path=path) == 0
    assert "Looked up 1 covers." in capsys.readouterr().out


def test_cover_failure_does_not_fail_the_import(tmp_path, capsys):
    path = tmp_path / "recent.parquet"
    save_recent(path, ["spotify:track:a"])
    sp = fake_sp()
    sp.current_user_recently_played.return_value = {"items": []}
    sp.tracks.side_effect = OSError("offline")
    assert recent_plays.run_scheduled(get_client=lambda: sp, path=path) == 0
    assert "Cover lookup failed: OSError: offline" in capsys.readouterr().out


def test_scheduled_run_learns_release_types_and_survives_a_failure(tmp_path, monkeypatch, capsys):
    path = tmp_path / "recent.parquet"
    save_recent(path, ["spotify:track:a"])
    sp = fake_sp()
    sp.current_user_recently_played.return_value = {"items": []}
    monkeypatch.setattr(recent_plays, "learn_release_types", lambda: 7)
    assert recent_plays.run_scheduled(get_client=lambda: sp, path=path) == 0
    assert "Looked up the release of 7 tracks." in capsys.readouterr().out

    def fail():
        raise OSError("offline")

    monkeypatch.setattr(recent_plays, "learn_release_types", fail)
    assert recent_plays.run_scheduled(get_client=lambda: sp, path=path) == 0
    assert "Release lookup failed: OSError: offline" in capsys.readouterr().out
