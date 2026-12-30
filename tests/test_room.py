import re

import pandas as pd

import room
import spotify_lookup
from SpotifyStreamingHistory import STREAM_COLUMNS


def no_spotify(kind, keys):
    return None


def test_records_are_the_top_albums_with_plays_and_first_play(fake_history):
    records = room.crate_albums(fake_history, look_up=no_spotify)
    assert [(r["rank"], r["title"], r["artist"], r["plays"]) for r in records] == [
        (1, "Album X", "Artist 1", 4), (2, "Album Y", "Artist 2", 2), (3, "Album Z", "artist 3", 1)]
    assert records[0]["first_played"] == "1 May 2023"
    assert records[0]["cover"] is None and records[0]["link"] is None


def test_first_play_is_the_uk_date():
    history = pd.DataFrame([("2023-06-30T23:30:00Z", "S", "A", "B", None, 200_000)], columns=STREAM_COLUMNS)
    assert room.crate_albums(history, look_up=no_spotify)[0]["first_played"] == "1 July 2023"


def test_only_unsaved_covers_are_looked_up(fake_history, monkeypatch):
    saved = {"spotify:track:a2": {"cover": "x.jpg", "album_uri": "spotify:album:x"}}
    monkeypatch.setattr(spotify_lookup, "_cache", {"tracks": saved, "artists": {}})
    asked = []

    def look_up(kind, keys):
        asked.append((kind, keys))
        return {"spotify:track:c": "y.jpg"}

    records = room.crate_albums(fake_history, look_up=look_up)
    assert asked == [("tracks", ["spotify:track:c", "spotify:track:d"])]
    assert [r["cover"] for r in records] == ["x.jpg", "y.jpg", None]
    assert records[0]["link"] == "https://open.spotify.com/album/x"


def test_crate_size_and_empty_history(fake_history):
    assert len(room.crate_albums(fake_history, n=2, look_up=no_spotify)) == 2
    assert room.crate_albums(fake_history.iloc[:0]) == []


def test_nicegui_still_ships_three_js_where_the_page_loads_it():
    """A NiceGUI upgrade could move it; the room would then be blank."""
    bundle = (room.THREE_FOLDER / "index.js").read_text(encoding="utf-8")
    assert re.search(r"THREE:\w+", bundle[-500:]) and "as default" in bundle[-500:]
