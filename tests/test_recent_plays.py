from unittest.mock import MagicMock

import pandas as pd
import pytest

import recent_plays
import SpotifyStreamingHistory as history_module
from recent_plays import update_recent_plays


def play(played_at, name="Song R", artist="Artist R", album="Album R", uri="spotify:track:r",
         duration_ms=None):
    track = {"name": name, "uri": uri, "album": {"name": album},
             "artists": [{"name": artist}, {"name": "Guest"}]}
    if duration_ms is not None:
        track["duration_ms"] = duration_ms
    return {"played_at": played_at, "track": track}


def fake_sp(*items):
    sp = MagicMock()
    sp.current_user_recently_played.return_value = {"items": list(items)}
    return sp


def test_first_run_saves_plays_in_export_format(tmp_path):
    path = str(tmp_path / "recent.parquet")
    sp = fake_sp(play("2026-12-13T10:00:00.123Z"), play("2026-12-13T09:00:00.999Z", name="Song S"))
    assert update_recent_plays(sp, path) == 2
    sp.current_user_recently_played.assert_called_once_with(limit=50)
    saved = pd.read_parquet(path)
    assert list(saved.columns) == recent_plays.RECENT_COLUMNS
    assert saved["ts"].tolist() == ["2026-12-13T09:00:00Z", "2026-12-13T10:00:00Z"]
    assert saved["artist"].iloc[0] == "Artist R"  # first artist only
    assert saved["ms_played"].isna().all()


def test_incremental_run_uses_after_cursor(tmp_path):
    path = str(tmp_path / "recent.parquet")
    update_recent_plays(fake_sp(play("2026-12-13T10:00:00.500Z")), path)
    sp = fake_sp(play("2026-12-13T11:00:00.000Z", name="Song T"))
    assert update_recent_plays(sp, path) == 1
    expected_after = 1_797_156_000_000  # 2026-12-13T10:00:00Z in ms
    sp.current_user_recently_played.assert_called_once_with(limit=50, after=expected_after)
    assert len(pd.read_parquet(path)) == 2


def test_running_twice_adds_no_duplicates(tmp_path):
    path = str(tmp_path / "recent.parquet")
    items = [play("2026-12-13T10:00:00.123Z"), play("2026-12-13T10:00:00.900Z")]  # same second
    assert update_recent_plays(fake_sp(*items), path) == 1
    assert update_recent_plays(fake_sp(*items), path) == 0
    assert len(pd.read_parquet(path)) == 1


def test_new_plays_save_the_track_length(tmp_path):
    path = str(tmp_path / "recent.parquet")
    sp = fake_sp(play("2026-12-13T10:00:00Z", duration_ms=200_000))
    assert update_recent_plays(sp, path) == 1
    assert pd.read_parquet(path)["ms_played"].tolist() == [200_000.0]


def saved_without_lengths(path):
    """Two plays saved by the old version (no lengths), one with no URI."""
    update_recent_plays(fake_sp(play("2026-12-13T09:00:00Z", uri="spotify:track:a"),
                                play("2026-12-13T10:00:00Z", uri="spotify:track:b"),
                                play("2026-12-13T10:30:00Z", uri=None)), path)
    assert pd.read_parquet(path)["ms_played"].isna().all()


def test_saved_plays_without_length_are_filled_once(tmp_path):
    path = str(tmp_path / "recent.parquet")
    saved_without_lengths(path)
    sp = fake_sp()  # nothing new
    sp.tracks.return_value = {"tracks": [{"duration_ms": 180_000}, {"duration_ms": 240_000}]}
    assert update_recent_plays(sp, path) == 0
    sp.tracks.assert_called_once_with(["spotify:track:a", "spotify:track:b"])
    saved = pd.read_parquet(path)
    assert saved["ms_played"].tolist()[:2] == [180_000.0, 240_000.0]
    assert pd.isna(saved["ms_played"].iloc[2])  # no URI: stays missing

    sp_again = fake_sp()
    update_recent_plays(sp_again, path)
    sp_again.tracks.assert_not_called()  # filled ones aren't looked up again


def test_failed_length_lookup_leaves_plays_missing(tmp_path):
    from spotipy import SpotifyException

    path = str(tmp_path / "recent.parquet")
    saved_without_lengths(path)
    sp = fake_sp(play("2026-12-13T11:00:00Z", uri="spotify:track:c", duration_ms=100_000))
    sp.tracks.side_effect = SpotifyException(500, -1, "server error")
    assert update_recent_plays(sp, path) == 1  # new play still saved
    assert pd.read_parquet(path)["ms_played"].isna().tolist() == [True, True, True, False]


def test_lengths_are_looked_up_50_at_a_time(tmp_path):
    plays = pd.DataFrame({"uri": [f"spotify:track:{i}" for i in range(120)],
                          "ms_played": [float("nan")] * 120})
    sp = MagicMock()
    sp.tracks.side_effect = lambda ids: {"tracks": [{"duration_ms": 1000}] * len(ids)}
    assert recent_plays.fill_missing_durations(sp, plays) == 120
    assert [len(call.args[0]) for call in sp.tracks.call_args_list] == [50, 50, 20]


def test_nothing_new_writes_no_file(tmp_path):
    path = tmp_path / "recent.parquet"
    assert update_recent_plays(fake_sp(), str(path)) == 0
    assert not path.exists()


@pytest.fixture
def merged(tmp_path, monkeypatch):
    """load_history with a tiny fake export (newest 2024-04-01) and a recent plays file."""
    export = pd.DataFrame.from_records(
        [("2024-03-01T10:00:00Z", "Old", "Al", "Ar", "u1", 200_000),
         ("2024-04-01T10:00:00Z", "Newest", "Al", "Ar", "u2", 200_000)],
        columns=history_module.STREAM_COLUMNS)
    recent_path = str(tmp_path / "recent.parquet")
    for name in ("read_recent", "recent_signature", "recent_years"):
        original = getattr(recent_plays, name)
        monkeypatch.setattr(history_module, name, lambda original=original: original(recent_path))
    monkeypatch.setattr(history_module, "_history_signature", lambda files: {"fake": 1})
    monkeypatch.setattr(history_module, "_parse_history", lambda files: export)
    monkeypatch.setattr(history_module, "CACHE_FILE", str(tmp_path / "cache.parquet"))
    monkeypatch.setattr(history_module, "CACHE_INFO_FILE", str(tmp_path / "cache.json"))
    monkeypatch.setitem(history_module._loaded, "signature", None)
    return recent_path


def _load(monkeypatch):
    # load_history refuses an empty file list, so give it one fake file name
    monkeypatch.setattr(history_module, "history_files", lambda: ["fake.json"])
    return history_module.load_history()


def test_merge_drops_overlap_sorts_and_keeps_ms_missing(merged, monkeypatch):
    sp = fake_sp(play("2026-12-13T10:00:00Z"),
                 play("2024-04-01T10:00:00Z", name="Dup"),   # same ts as the export
                 play("2024-03-15T10:00:00Z", name="Early"))  # older than the export's newest
    update_recent_plays(sp, merged)
    history = _load(monkeypatch)
    assert history["song"].tolist() == ["Old", "Newest", "Song R"]
    assert history["ts"].is_monotonic_increasing
    assert history["ms_played"].isna().tolist() == [False, False, True]


def test_load_history_sees_new_plays_and_years(merged, monkeypatch):
    assert _load(monkeypatch)["song"].tolist() == ["Old", "Newest"]  # no recent file yet
    update_recent_plays(fake_sp(play("2026-12-13T10:00:00Z")), merged)
    assert len(_load(monkeypatch)) == 3
    assert 2026 in history_module.available_years()


def test_scheduled_run_without_login_does_not_prompt(tmp_path, capsys):
    assert recent_plays.run_scheduled(lambda: None, str(tmp_path / "r.parquet")) == 1
    assert "login needed" in capsys.readouterr().out


def test_scheduled_run_logs_count(tmp_path, capsys):
    sp = fake_sp(play("2026-12-13T10:00:00Z"))
    assert recent_plays.run_scheduled(lambda: sp, str(tmp_path / "r.parquet")) == 0
    assert "Added 1 new plays." in capsys.readouterr().out


def test_scheduled_run_logs_errors(tmp_path, capsys):
    sp = MagicMock()
    sp.current_user_recently_played.side_effect = OSError("offline")
    assert recent_plays.run_scheduled(lambda: sp, str(tmp_path / "r.parquet")) == 1
    assert "Import failed: OSError: offline" in capsys.readouterr().out
