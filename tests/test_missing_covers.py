from unittest.mock import MagicMock

import pytest
from spotipy.exceptions import SpotifyException

import missing_covers
import spotify_lookup
from missing_covers import look_up, next_batch


@pytest.fixture(autouse=True)
def not_paused(monkeypatch):
    monkeypatch.setattr(missing_covers, "_paused_until", 0.0)


def row(heading, names, pictures):
    return heading, heading, [{"title": n, "uri": None if heading == "Artists" else n} for n in names], pictures


ROWS = [row("Artists", ["a1", "a2", "a3"], ["pic", None, None]),
        row("Songs", ["t1", "t2", None], [None, "pic", None]),
        row("Albums", ["t1", "t3"], [None, None])]


def test_batches_are_tracks_then_artists_and_only_missing_ones():
    tried = set()
    assert next_batch(ROWS, 3, tried) == ("tracks", ["t1", "t3"])  # shared uri once, no uri skipped
    tried |= {"t1", "t3"}
    assert next_batch(ROWS, 3, tried) == ("artists", ["a2", "a3"])
    tried |= {"a2", "a3"}
    assert next_batch(ROWS, 3, tried) is None  # nothing is asked for twice


def test_only_rows_on_show_are_looked_up():
    assert next_batch(ROWS, 1, set()) == ("tracks", ["t1"])
    assert next_batch(ROWS, 1, {"t1"}) is None


def test_artists_come_in_small_batches():
    rows = [row("Artists", [f"a{i}" for i in range(50)], [None] * 50)]
    assert len(next_batch(rows, 50, set())[1]) == missing_covers.ARTISTS_PER_BATCH


def spotify():
    sp = MagicMock()
    sp.tracks.side_effect = lambda uris: {"tracks": [
        {"album": {"images": [{"url": "cover " + u}] if u != "bare" else [], "uri": "al"}} for u in uris]}
    sp.search.side_effect = lambda q, **_: {"artists": {"items": [
        {"name": q.removeprefix("artist:"), "images": [{"url": "photo"}], "uri": "ar"}]}}
    return sp


def test_look_up_returns_pictures_and_asks_once():
    sp = spotify()
    assert look_up("tracks", ["t1", "bare"], lambda: sp) == {"t1": "cover t1"}
    assert look_up("artists", ["a1"], lambda: sp) == {"a1": "photo"}
    look_up("tracks", ["t1", "bare"], lambda: sp)
    look_up("artists", ["a1"], lambda: sp)
    assert sp.tracks.call_count == sp.search.call_count == 1


def test_no_login_gives_none():
    assert look_up("tracks", ["t1"], lambda: None) is None


@pytest.mark.parametrize("error, pause", [
    (OSError("offline"), 60),
    (SpotifyException(429, -1, "slow down", headers={"Retry-After": "3600"}), 3600),
    (SpotifyException(429, -1, "slow down", headers=None), 60),
])
def test_failure_pauses_lookups_then_tries_again(error, pause):
    sp, clock = spotify(), [1000.0]
    failing = MagicMock()
    failing.tracks.side_effect = error
    now = lambda: clock[0]
    assert look_up("tracks", ["t1"], lambda: failing, now) is None
    assert missing_covers.pause_left(now) == pause
    clock[0] += pause - 1
    assert look_up("tracks", ["t1"], lambda: sp, now) is None and sp.tracks.call_count == 0
    clock[0] += 2
    assert look_up("tracks", ["t1"], lambda: sp, now) == {"t1": "cover t1"}


def test_client_never_waits_out_a_rate_limit(monkeypatch):
    seen = {}
    monkeypatch.setattr(missing_covers.recent_plays, "saved_login_client", lambda **options: seen.update(options))
    missing_covers.quick_client()
    assert seen["retries"] == 0 and seen["status_retries"] == 0


def test_a_release_is_asked_for_when_the_saved_cover_lacks_it(monkeypatch):
    old = {"cover": "saved", "album_uri": "a"}
    monkeypatch.setattr(spotify_lookup, "_cache", {"tracks": {"t1": dict(old)}, "artists": {}})
    sp = MagicMock()
    sp.tracks.return_value = {"tracks": [{"album": {"images": [], "uri": "a", "album_type": "single", "total_tracks": 2}}]}
    assert look_up("tracks", ["t1"], lambda: sp) == {"t1": "saved"} and sp.tracks.call_count == 0
    assert look_up("releases", ["t1"], lambda: sp) == {"t1": ["single", 2]}
    assert spotify_lookup.cached_releases(["t1", "t2"]) == {"t1": ["single", 2]}
    spotify_lookup._cache["tracks"]["t1"] = dict(old)  # another copy of the app, from before
    spotify_lookup._merge_from_disk()
    assert spotify_lookup.cached_releases(["t1"]) == {"t1": ["single", 2]}
