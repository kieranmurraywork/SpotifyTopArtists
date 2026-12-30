import re
from unittest.mock import MagicMock

import pandas as pd

import dashboard_stats
import room
import spotify_lookup
from SpotifyStreamingHistory import STREAM_COLUMNS


def no_spotify(kind, keys):
    return None


def test_records_are_the_top_albums_with_plays_and_first_play(fake_history):
    records = room.box_records(fake_history, "albums", look_up=no_spotify)
    assert [(r["rank"], r["title"], r["artist"], r["plays"]) for r in records] == [
        (1, "Album X", "Artist 1", 4), (2, "Album Y", "Artist 2", 2), (3, "Album Z", "artist 3", 1)]
    assert records[0]["first_played"] == "1 May 2023"
    assert records[0]["cover"] is None and records[0]["link"] is None


def test_first_play_is_the_uk_date():
    history = pd.DataFrame([("2023-06-30T23:30:00Z", "S", "A", "B", None, 200_000)], columns=STREAM_COLUMNS)
    assert room.box_records(history, "albums", look_up=no_spotify)[0]["first_played"] == "1 July 2023"


def test_only_unsaved_covers_are_looked_up(fake_history, monkeypatch):
    saved = {"spotify:track:a": {"cover": "x.jpg", "album_uri": "spotify:album:x", "release": ["album", 12]}}
    monkeypatch.setattr(spotify_lookup, "_cache", {"tracks": saved, "artists": {}})
    asked = []

    def look_up(kind, keys):
        asked.append((kind, keys))
        return {"spotify:track:c": "y.jpg"} if kind == "tracks" else None

    records = room.box_records(fake_history, "albums", look_up=look_up)
    assert asked == [("releases", ["spotify:track:c", "spotify:track:d"]), ("tracks", ["spotify:track:c", "spotify:track:d"])]
    assert [r["cover"] for r in records] == ["x.jpg", "y.jpg", None]
    assert records[0]["link"] == "https://open.spotify.com/album/x"
    assert records[0]["uri"] == "spotify:album:x" and records[1]["uri"] is None


def releases(monkeypatch, **saved):
    monkeypatch.setattr(spotify_lookup, "_cache", {"artists": {}, "tracks": {
        f"spotify:track:{uri}": {"cover": "x.jpg", "album_uri": "spotify:album:x", "release": release} for uri, release in saved.items()}})


def test_singles_are_left_out_of_the_albums(fake_history, monkeypatch):
    releases(monkeypatch, a=["single", 1], c=["single", 6], d=["compilation", 20])  # X a single, Y an EP
    records = room.box_records(fake_history, "albums", look_up=no_spotify)
    assert [(r["rank"], r["title"]) for r in records] == [(1, "Album Y"), (2, "Album Z")]
    assert room.achievements(fake_history, look_up=no_spotify)["top"][1]["title"] == "Album Y"  # the award agrees
    songs = room.box_records(fake_history, "songs", look_up=no_spotify)
    assert songs[0]["title"] == "Song A"  # its song is still in the songs box
    releases(monkeypatch, a=["single", 1], c=["single", 3], d=None)  # d: no longer on Spotify
    assert [r["title"] for r in room.box_records(fake_history, "albums", look_up=no_spotify)] == ["Album Z"]


def test_an_album_named_after_its_single_stays(monkeypatch):
    songs = [("Lover", "one")] * 5 + [("Paper Rings", "two"), ("Daylight", "three"), ("Afterglow", "four")]
    history = pd.DataFrame([("2024-01-01T10:00:00Z", song, "Lover", "Artist", f"spotify:track:{uri}", 200_000) for song, uri in songs],
                           columns=STREAM_COLUMNS)
    releases(monkeypatch, one=["single", 1], two=["album", 18])
    assert [r["title"] for r in room.box_records(history, "albums", look_up=no_spotify)] == ["Lover"]
    releases(monkeypatch, one=["single", 1], two=["single", 1], three=["single", 7], four=["single", 2])  # only remixes
    assert room.box_records(history, "albums", look_up=no_spotify) == []


def test_shelves_say_when_something_is_not_saved_yet(fake_history, monkeypatch):
    assert room.shelves(fake_history, "2023", saved_only=True)["complete"] is False
    releases(monkeypatch, a=["album", 12], b=["album", 12])
    assert room.shelves(fake_history, "2023", saved_only=True)["complete"] is True


def test_crate_size_and_empty_history(fake_history):
    assert len(room.box_records(fake_history, "albums", n=2, look_up=no_spotify)) == 2
    assert room.box_records(fake_history.iloc[:0], "albums") == []


def test_nicegui_still_ships_three_js_where_the_page_loads_it():
    """A NiceGUI upgrade could move it; the room would then be blank."""
    bundle = (room.THREE_FOLDER / "index.js").read_text(encoding="utf-8")
    assert re.search(r"THREE:\w+", bundle[-500:]) and "as default" in bundle[-500:]


def test_songs_box_matches_the_dashboard_and_plays_the_song(fake_history):
    records = room.box_records(fake_history, "songs", look_up=no_spotify)
    top = dashboard_stats.top_items(fake_history, "songs", "all", 50)
    assert [(r["title"], r["artist"], r["plays"]) for r in records] == [
        (item["title"], item["subtitle"], item["count"]) for item in top]
    assert records[0]["uri"] == "spotify:track:a"  # the most played one, like the dashboard
    assert records[0]["link"] == "https://open.spotify.com/track/a"
    assert records[0]["first_played"] == "1 May 2023"


def test_a_year_has_its_own_counts_but_the_first_play_ever(fake_history):
    records = room.box_records(fake_history, "albums", year="2024", look_up=no_spotify)
    top = dashboard_stats.top_items(fake_history, "albums", "2024", 25)
    assert [(r["title"], r["plays"]) for r in records] == [(item["title"], item["count"]) for item in top]
    album_x = next(r for r in records if r["title"] == "Album X")
    assert album_x["plays"] == 1 and album_x["first_played"] == "1 May 2023"


def test_shelves_by_year(fake_history, monkeypatch):
    asked = []
    monkeypatch.setattr(room.missing_covers, "look_up", lambda kind, uris: asked.append(uris))
    assert room.shelves(fake_history, "all", saved_only=True)["years"] == ["2024", "2023"]
    assert asked == []  # saved_only never waits for Spotify
    assert [r["title"] for r in room.shelves(fake_history, "2023")["songs"]] == ["Song A", "Song B"]
    assert asked
    assert room.shelves(fake_history, "1999") is None and room.shelves(fake_history, "20") is None


def track(number):
    return {"uri": f"spotify:track:{number}", "name": f"Song {number}", "duration_ms": 1000 * number, "other": 1}


def test_tracklist_reads_every_page_once_then_uses_the_saved_copy():
    client = MagicMock()
    client.album_tracks.return_value = {"items": [track(1), None], "next": "more"}
    client.next.return_value = {"items": [track(2)], "next": None}
    expected = [{"uri": "spotify:track:1", "name": "Song 1", "ms": 1000},
                {"uri": "spotify:track:2", "name": "Song 2", "ms": 2000}]
    assert room.tracklist("spotify:album:x", lambda: client) == expected
    assert room.tracklist("spotify:album:x", lambda: client) == expected
    client.album_tracks.assert_called_once()


def test_tracklist_is_empty_without_spotify_or_with_a_bad_address():
    client = MagicMock()
    client.album_tracks.side_effect = OSError("offline")
    assert room.tracklist("spotify:album:x", lambda: client) == []
    assert room.tracklist("spotify:album:x", lambda: None) == []  # no saved login
    client.reset_mock()
    assert room.tracklist("https://evil.example/x", lambda: client) == []
    client.album_tracks.assert_not_called()


def test_achievements_match_the_dashboard(fake_history):
    found = room.achievements(fake_history, look_up=no_spotify)
    for shown, kind in zip(found["top"], ("artists", "albums", "songs"), strict=True):
        top = dashboard_stats.top_items(fake_history, kind, "all", 5)[0]
        assert (shown["kind"], shown["title"], shown["by"], shown["plays"]) == (kind[:-1], top["title"], top["subtitle"], top["count"])
        assert shown["picture"] is None
    hours = dashboard_stats.headline(fake_history, "all")["hours"]
    assert found["facts"] == [
        {"label": "Hours listened", "value": f"{hours:,}", "detail": "since Mon 1 May 2023"},
        {"label": "Busiest day", "value": "1 streams", "detail": "Mon 1 May 2023"},
        {"label": "Longest streak", "value": "1 day", "detail": "Mon 1 May 2023"}]


def test_achievements_of_one_year_match_the_dashboard(fake_history):
    found = room.achievements(fake_history, "2024", look_up=no_spotify)
    for shown, kind in zip(found["top"], ("artists", "albums", "songs"), strict=True):
        top = dashboard_stats.top_items(fake_history, kind, "2024", 1)[0]
        assert (shown["title"], shown["plays"]) == (top["title"], top["count"])
    records = dashboard_stats.records(fake_history, "2024")
    hours, busiest, streak = found["facts"]
    assert hours["value"] == f"{dashboard_stats.headline(fake_history, '2024')['hours']:,}" and hours["detail"] == "in 2024"
    assert busiest["value"] == f"{records['busiest_day'][1]:,} streams" and "2024" in busiest["detail"]
    assert streak["value"].split()[0] == f"{records['streak'][2]:,}"
    assert room.achievements(fake_history, "1999", look_up=no_spotify) is None
    assert room.achievements(fake_history, "20", look_up=no_spotify) is None


def test_achievements_ask_spotify_only_for_unsaved_pictures(fake_history, monkeypatch):
    saved = {uri: {"cover": "x.jpg", "album_uri": "spotify:album:x", "release": ["album", 12]}
             for uri in ("spotify:track:a", "spotify:track:c", "spotify:track:d")}
    monkeypatch.setattr(spotify_lookup, "_cache", {"tracks": saved, "artists": {}})
    asked = []

    def look_up(kind, keys):
        asked.append((kind, keys))
        return {"Artist 1": "face.jpg"}

    found = room.achievements(fake_history, look_up=look_up)
    assert asked == [("artists", ["Artist 1"])]
    assert [item["picture"] for item in found["top"]] == ["face.jpg", "x.jpg", "x.jpg"]


def test_no_achievements_without_streams(fake_history):
    assert room.achievements(fake_history.iloc[:0]) is None


def test_cards_match_the_first_played_page(fake_history):
    found = room.cards("artist song")
    assert [(c["title"], c["artist"], c["plays"], c["first_played"]) for c in found] == [
        ("Song A", "Artist 1", 3, "1 May 2023"), ("Song C", "Artist 2", 2, "1 February 2024"),
        ("Song B", "Artist 1", 1, "1 July 2023"), ("Song D", "artist 3", 1, "1 April 2024")]
    assert found[0]["link"] == "https://open.spotify.com/track/a2" and found[0]["uri"] == "spotify:track:a2"
    assert len(room.cards("song", limit=2)) == 2
    assert room.cards("  ") == room.cards("nothing like it") == []


def test_a_cards_cover_is_saved_or_asked_for_once(monkeypatch):
    releases(monkeypatch, a=["album", 9])
    asked = []

    def look_up(kind, uris):
        asked.append(uris)
        return {"spotify:track:b": "b.jpg"}

    assert room.song_cover("spotify:track:a", look_up) == "x.jpg" and asked == []
    assert room.song_cover("spotify:track:b", look_up) == "b.jpg"
    assert room.song_cover("spotify:track:b", no_spotify) is None
    assert room.song_cover("https://evil.example/x", look_up) is None and len(asked) == 1
