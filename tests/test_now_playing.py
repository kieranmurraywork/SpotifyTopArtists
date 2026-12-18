from unittest.mock import MagicMock

import pytest
from spotipy.exceptions import SpotifyException

import now_playing

TRACK = {
    "is_playing": True, "progress_ms": 61_000, "currently_playing_type": "track",
    "device": {"name": "My MacBook"},
    "item": {"name": "Freeze", "uri": "spotify:track:f", "duration_ms": 200_000,
             "artists": [{"name": "Kygo"}, {"name": "Guest"}],
             "album": {"images": [{"url": "http://big"}, {"url": "http://small"}]}},
}


@pytest.fixture(autouse=True)
def fresh_cache(monkeypatch):
    monkeypatch.setattr(now_playing, "_cached", {"at": -1e9, "value": None})


def client_returning(value=None, error=None):
    sp = MagicMock()
    if error:
        sp.current_playback.side_effect = error
    else:
        sp.current_playback.return_value = value
    return lambda: sp


def test_track_is_summarised():
    assert now_playing.summarise(TRACK) == {
        "is_playing": True, "kind": "track", "title": "Freeze", "artist": "Kygo, Guest",
        "cover": "http://big", "uri": "spotify:track:f", "progress_ms": 61_000,
        "duration_ms": 200_000, "device": "My MacBook"}


def test_nothing_playing_episode_and_ad():
    assert now_playing.summarise(None) is None
    episode = {"is_playing": False, "currently_playing_type": "episode", "item": {
        "name": "Ep 1", "duration_ms": 1000, "show": {"name": "Pod", "images": [{"url": "http://pod"}]}}}
    summary = now_playing.summarise(episode)
    assert (summary["title"], summary["artist"], summary["cover"], summary["is_playing"]) == (
        "Ep 1", "Pod", "http://pod", False)
    ad = now_playing.summarise({"is_playing": True, "currently_playing_type": "ad", "item": None})
    assert ad["kind"] == "ad" and ad["title"] is None


def test_not_available_without_login_or_permission():
    assert now_playing.fetch(lambda: None) == now_playing.NOT_AVAILABLE
    missing = SpotifyException(403, -1, "Permissions missing")
    assert now_playing.fetch(client_returning(error=missing)) == now_playing.NOT_AVAILABLE

    def broken():
        raise RuntimeError("no .env")
    assert now_playing.fetch(broken) == now_playing.NOT_AVAILABLE


def test_one_fetch_is_shared_for_a_few_seconds():
    clock = [100.0]
    get = client_returning(TRACK)
    sp = get()
    first = now_playing.current(get, now=lambda: clock[0])
    clock[0] += 1
    assert now_playing.current(get, now=lambda: clock[0])["uri"] == first["uri"]
    assert sp.current_playback.call_count == 1
    clock[0] += now_playing.CACHE_SECONDS
    now_playing.current(get, now=lambda: clock[0])
    assert sp.current_playback.call_count == 2


def test_network_error_keeps_the_last_state():
    clock = [100.0]
    now_playing.current(client_returning(TRACK), now=lambda: clock[0])
    clock[0] += 10
    still = now_playing.current(client_returning(error=OSError("offline")), now=lambda: clock[0])
    assert still["title"] == "Freeze"


def test_progress_text():
    assert now_playing.progress_text(61_000) == "1:01"
    assert now_playing.progress_text(0) == "0:00"


def test_shared_result_moves_on_with_its_age():
    clock = [100.0]
    get = client_returning(TRACK)
    assert now_playing.current(get, now=lambda: clock[0])["progress_ms"] == 61_000
    clock[0] += 2.5
    assert now_playing.current(get, now=lambda: clock[0])["progress_ms"] == 63_500
    paused = {**TRACK, "is_playing": False}
    now_playing._cached.update(at=clock[0], value=now_playing.summarise(paused))
    clock[0] += 2
    assert now_playing.current(get, now=lambda: clock[0])["progress_ms"] == 61_000  # paused: still
    near_end = now_playing.summarise({**TRACK, "progress_ms": 199_000})
    now_playing._cached.update(at=clock[0], value=near_end)
    clock[0] += 3
    assert now_playing.current(get, now=lambda: clock[0])["progress_ms"] == 200_000  # capped
