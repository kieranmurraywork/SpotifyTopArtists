import json
from unittest.mock import MagicMock

import pytest

import spotify_lookup
from spotify_lookup import _search_artist, artist_details


def artist(name, uri, image=None):
    return {"name": name, "uri": uri, "images": [{"url": image}] if image else []}


def fake_spotify(items):
    sp = MagicMock()
    sp.search.return_value = {"artists": {"items": items}}
    return sp


def test_prefers_exact_name_match():
    sp = fake_spotify([artist("Freeze Corleone", "spotify:artist:1", "a.jpg"),
                       artist("FREEZE", "spotify:artist:2", "b.jpg")])
    assert _search_artist(sp, "Freeze") == {"image": "b.jpg", "uri": "spotify:artist:2"}
    assert sp.search.call_args.kwargs["limit"] == 5


def test_falls_back_to_first_result():
    sp = fake_spotify([artist("Someone Else", "spotify:artist:1", "a.jpg"),
                       artist("Another", "spotify:artist:2")])
    assert _search_artist(sp, "Freeze") == {"image": "a.jpg", "uri": "spotify:artist:1"}


def test_no_results():
    assert _search_artist(fake_spotify([]), "Nobody") == {"image": None, "uri": None}


def test_exact_match_without_photo():
    sp = fake_spotify([artist("Lorde", "spotify:artist:9")])
    assert _search_artist(sp, "lorde") == {"image": None, "uri": "spotify:artist:9"}


@pytest.fixture
def temp_cache(tmp_path, monkeypatch):
    """Point the lookup cache at a temp file and start with nothing in memory."""
    path = tmp_path / "cache.json"
    monkeypatch.setattr(spotify_lookup, "LOOKUP_CACHE_FILE", str(path))
    monkeypatch.setattr(spotify_lookup, "_cache", None)
    return path


def test_old_artist_entries_are_looked_up_again(temp_cache):
    # A cache written by the old rules (no artists_version): its artist entry is dropped,
    # but track entries are kept.
    temp_cache.write_text(json.dumps({
        "tracks": {"spotify:track:t": {"cover": "c.jpg", "album_uri": "spotify:album:a"}},
        "artists": {"Freeze": {"image": "wrong.jpg", "uri": "spotify:artist:wrong"}},
    }))
    sp = fake_spotify([artist("Freeze", "spotify:artist:right", "right.jpg")])
    assert artist_details(sp, ["Freeze"]) == {
        "Freeze": {"image": "right.jpg", "uri": "spotify:artist:right"}}

    saved = json.loads(temp_cache.read_text())
    assert saved["artists_version"] == spotify_lookup.ARTIST_CACHE_VERSION
    assert saved["artists"]["Freeze"]["uri"] == "spotify:artist:right"
    assert "spotify:track:t" in saved["tracks"]


def test_new_entries_come_from_cache(temp_cache):
    sp = fake_spotify([artist("Lorde", "spotify:artist:9", "l.jpg")])
    artist_details(sp, ["Lorde"])
    spotify_lookup._cache = None  # as if the app restarted
    artist_details(sp, ["Lorde"])
    assert sp.search.call_count == 1
