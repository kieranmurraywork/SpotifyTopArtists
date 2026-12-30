from unittest.mock import MagicMock

import pandas as pd
import pytest

import albums
import dashboard_stats
import dashboard_tiles
import missing_covers
import room
import spotify_lookup
from SpotifyStreamingHistory import STREAM_COLUMNS


def test_the_dashboard_and_the_record_room_show_the_same_albums(fake_history, monkeypatch):
    monkeypatch.setattr(spotify_lookup, "_cache", {"artists": {}, "tracks": {
        f"spotify:track:{uri}": {"cover": "x.jpg", "album_uri": "spotify:album:x", "release": release}
        for uri, release in {"a": ["single", 1], "b": ["single", 1], "a2": ["single", 1], "c": ["single", 5], "d": ["album", 9]}.items()}})
    monkeypatch.setattr(missing_covers, "quick_client", lambda: None)
    rows = {heading: items for heading, _, items, _ in dashboard_tiles._top_rows(fake_history, "all", 10)}
    shown = [(item["title"], item["count"]) for item in rows["Albums"]]
    assert shown == [("Album Y", 2), ("Album Z", 1)]
    assert shown == [(r["title"], r["plays"]) for r in room.box_records(fake_history, "albums", look_up=lambda kind, uris: None)]
    assert rows["Songs"][0]["title"] == "Song A"


def test_albums_for_a_date_range(fake_history):
    found = albums.albums_only(fake_history, ("2024-01-15", "2024-12-31"), 10, look_up=lambda kind, uris: None)
    assert [item["title"] for item in found] == ["Album Y", "Album Z"]  # unknown types stay


def no_spotify(kind, uris):
    return None


def plays_of(*plays):
    """A history from (year, song, album, uri) plays, all by one artist, in the order given."""
    return pd.DataFrame([(f"{year}-01-01T10:{at:02}:00Z", song, album, "Artist", uri and f"spotify:track:{uri}", 200_000)
                         for at, (year, song, album, uri) in enumerate(plays)], columns=STREAM_COLUMNS)


def saved(monkeypatch, **releases):
    monkeypatch.setattr(spotify_lookup, "_cache", {"artists": {}, "tracks": {
        f"spotify:track:{uri}": {"cover": f"{uri}.jpg", "album_uri": f"spotify:album:{uri}", "release": release}
        for uri, release in releases.items()}})


def shown(history, year="all"):
    return [(i["title"], i["count"]) for i in albums.albums_only(history, year, 25, look_up=no_spotify)]


SINGLE, EP, ALBUM, COMPILATION = ["single", 1], ["single", 5], ["album", 12], ["compilation", 30]
CHASE = plays_of(("2021", "Freeze", "Freeze", "s"), ("2021", "Freeze", "Freeze", "s"), ("2021", "Freeze", "Freeze", "s"),
                 ("2022", "Freeze", "Chase", "f"), ("2022", "Undeniable", "Chase", "u"),
                 ("2022", "Freeze - Remix", "Freeze (Remix)", "r"))


def test_a_singles_plays_count_towards_its_album(monkeypatch):
    saved(monkeypatch, s=SINGLE, r=SINGLE, f=ALBUM, u=ALBUM)
    before = CHASE.copy()
    assert shown(CHASE) == [("Chase", 5)]  # not the remix: another song, never played on an album
    pd.testing.assert_frame_equal(CHASE, before)
    items, plays = albums.top_albums(CHASE, "all", 25, no_spotify)
    assert len(plays) == len(CHASE)  # each play counts once
    assert items[0]["uri"] == "spotify:track:u"  # the newest of the album's own, not the single's
    assert dashboard_stats.top_items(CHASE, "albums", "all")[0]["title"] == "Freeze"  # the form's count is as it was


def test_a_year_counts_singles_of_an_album_played_in_another_year(monkeypatch):
    saved(monkeypatch, s=SINGLE, r=SINGLE, f=ALBUM, u=ALBUM)
    assert shown(CHASE, "2021") == [("Chase", 3)] and shown(CHASE, "2022") == [("Chase", 2)]
    record = room.box_records(CHASE, "albums", year="2021", look_up=no_spotify)[0]
    assert (record["cover"], record["uri"]) == ("u.jpg", "spotify:album:u")  # its own, though not played that year
    assert record["first_played"] == "1 January 2021"  # the single's plays are the album's


def test_nothing_moves_until_the_type_is_known(monkeypatch):
    saved(monkeypatch, f=ALBUM, u=ALBUM)
    assert shown(CHASE) == [("Freeze", 3), ("Chase", 2), ("Freeze (Remix)", 1)]
    saved(monkeypatch, s=SINGLE, r=SINGLE)  # it's the album's that isn't known
    assert shown(CHASE) == [("Chase", 2)]


def test_types_learnt_on_the_way_count_at_once(monkeypatch):
    saved(monkeypatch)
    types = {"s": SINGLE, "r": SINGLE, "f": ALBUM, "u": ALBUM}
    items = albums.albums_only(CHASE, "all", 25, lambda kind, uris: {uri: types[uri.split(":")[2]] for uri in uris})
    assert [(i["title"], i["count"]) for i in items] == [("Chase", 5)]


@pytest.mark.parametrize("types, home", [
    ({"one": ALBUM, "two": ALBUM}, "Two"),         # the one the song was played from most
    ({"one": ALBUM, "two": EP}, "One"),            # an album before an EP
    ({"one": EP, "two": COMPILATION}, "One"),      # an EP before a compilation
    ({"one": COMPILATION, "two": ALBUM}, "Two")])
def test_which_of_several_albums(monkeypatch, types, home):
    saved(monkeypatch, s=SINGLE, **types)
    history = plays_of(("2024", "Song", "Song", "s"), ("2024", "Song", "One", "one"),
                       ("2024", "Song", "Two", "two"), ("2024", "Song", "Two", "two"))
    assert dict(shown(history)) == {"One": 1, "Two": 2} | {home: {"One": 2, "Two": 3}[home]}  # the others keep theirs


def test_only_the_same_artists_song_moves(monkeypatch):
    saved(monkeypatch, s=SINGLE, a=ALBUM)
    history = plays_of(("2024", "Home", "Home", "s"), ("2024", "Home", "Album", "a"))
    history.loc[0, "artist"] = "Someone else"
    assert shown(history) == [("Album", 1)]


def spotify(types):
    client = MagicMock()
    client.tracks.side_effect = lambda batch: {"tracks": [
        None if types.get(uri) is None else {"album": {"images": [], "uri": "spotify:album:x", "album_type": types[uri][0],
                                                       "total_tracks": types[uri][1]}} for uri in batch]}
    return client


def test_learning_types_asks_once_for_releases_that_share_a_song(monkeypatch):
    client = spotify({"spotify:track:s": SINGLE, "spotify:track:u": ALBUM})
    monkeypatch.setattr(missing_covers, "_paused_until", 0.0)
    sleeps = []

    def look_up(kind, uris):
        return missing_covers.look_up(kind, uris, get_client=lambda: client)

    assert albums.learn_types(CHASE, look_up, sleeps.append) == 2
    client.tracks.assert_called_once_with(["spotify:track:s", "spotify:track:u"])  # not the remix: nothing shares it
    assert sleeps == [albums.SECONDS_BETWEEN_REQUESTS]
    assert albums.learn_types(CHASE, look_up, sleeps.append) == 0
    assert client.tracks.call_count == 1 and shown(CHASE)[0] == ("Chase", 5)


def test_learning_stops_without_spotify_and_waits_after_a_refusal(monkeypatch):
    monkeypatch.setattr(missing_covers, "pause_left", lambda: 0.0)
    assert albums.learn_types(CHASE, no_spotify, sleep=None) == 0  # no login: no waiting
    monkeypatch.setattr(missing_covers, "pause_left", lambda: 60.0)
    sleeps = []
    assert albums.learn_types(CHASE, no_spotify, sleeps.append) == 0
    assert sleeps == [60.0] * albums.MAX_WAITS
    monkeypatch.setattr(missing_covers, "pause_left", lambda: 3600.0)
    assert albums.learn_types(CHASE, no_spotify, sleep=None) == 0  # asked to wait an hour: the next run carries on


def test_learning_does_not_repeat_an_answer_that_was_not_saved(monkeypatch):
    asked = []
    albums.learn_types(CHASE, lambda kind, uris: asked.append(uris) or {}, sleep=lambda seconds: None)
    assert len(asked) == 1
