from datetime import date

import pandas as pd
import pytest

import cabinet
import room
import spotify_lookup
from SpotifyStreamingHistory import STREAM_COLUMNS

TODAY = date(2026, 12, 30)


def no_spotify(kind, uris):
    return None


def plays_of(*plays):
    """A history from (timestamp, song, album, uri, how many times) plays."""
    rows = [(ts, song, album, "Artist", f"spotify:track:{uri}", 200_000) for ts, song, album, uri, times in plays for _ in range(times)]
    return pd.DataFrame(sorted(rows), columns=STREAM_COLUMNS)


@pytest.fixture
def types(monkeypatch):
    def save(**releases):
        monkeypatch.setattr(spotify_lookup, "_cache", {"artists": {}, "tracks": {
            f"spotify:track:{uri}": {"cover": f"{uri}.jpg", "album_uri": f"spotify:album:{uri}", "release": release}
            for uri, release in releases.items()}})
    return save


def titles(history, **options):
    return [item["title"] for item in cabinet.forgotten(history, TODAY, look_up=no_spotify, **options)[0]]


def test_forgotten_albums_were_played_a_lot_but_not_for_a_year(types):
    types(a=["album", 9], b=["album", 9], c=["album", 9], d=["album", 9], s=["single", 1])
    history = plays_of(("2020-05-03T10:00:00Z", "A", "Old love", "a", 100), ("2020-05-03T10:00:00Z", "B", "Hardly played", "b", 99),
                       ("2020-05-03T10:00:00Z", "C", "Still played", "c", 300), ("2026-01-02T10:00:00Z", "C", "Still played", "c", 1),
                       ("2025-12-29T10:00:00Z", "D", "Just over a year", "d", 120), ("2020-05-03T10:00:00Z", "S", "A single", "s", 200))
    items, _ = cabinet.forgotten(history, TODAY, look_up=no_spotify)
    assert [(item["title"], item["count"], item["last_played"]) for item in items] == [
        ("Just over a year", 120, "29 December 2025"), ("Old love", 100, "3 May 2020")]


def test_playing_its_single_counts_as_playing_the_album(types):
    types(a=["album", 9], s=["single", 1])
    old = ("2020-05-03T10:00:00Z", "A", "Album", "a", 60)
    assert titles(plays_of(old, ("2021-05-03T10:00:00Z", "A", "A", "s", 60))) == ["Album"]
    assert titles(plays_of(old, ("2026-12-01T10:00:00Z", "A", "A", "s", 60))) == []


def test_another_choice_every_day_the_same_all_day(types):
    types(**{f"t{i}": ["album", 9] for i in range(60)})
    history = plays_of(*((f"2020-01-01T10:{i:02}:00Z", f"S{i}", f"Album {i}", f"t{i}", 100 + i) for i in range(60)))
    first = titles(history)
    assert len(first) == 25 and first == titles(history)
    counts = [item["count"] for item in cabinet.forgotten(history, TODAY, look_up=no_spotify)[0]]
    assert counts == sorted(counts, reverse=True)
    assert set(first) != {item["title"] for item in cabinet.forgotten(history, date(2026, 12, 31), look_up=no_spotify)[0]}
    played = plays_of(("2026-12-30T08:00:00Z", "S", first[0], "t0", 1))  # one of them again: only that one is swapped
    assert len(set(first) - set(titles(pd.concat([history, played], ignore_index=True)))) == 1


def test_on_this_day_is_each_years_top_song_newest_first():
    history = plays_of(("2022-12-30T09:00:00Z", "Once", "X", "a", 1), ("2022-12-30T10:00:00Z", "Twice", "X", "b", 2),
                       ("2024-12-29T10:00:00Z", "Day before", "X", "c", 5), ("2025-12-30T10:00:00Z", "Last year", "X", "d", 3),
                       ("2026-12-30T10:00:00Z", "Today", "X", "e", 9))
    assert [(i["year"], i["title"], i["count"], i["streams"]) for i in cabinet.on_this_day(history, TODAY)] == [
        (2025, "Last year", 3, 3), (2022, "Twice", 2, 3)]


def test_on_this_day_uses_uk_dates_and_leap_years():
    history = plays_of(("2023-07-01T23:30:00Z", "After midnight in summer", "X", "a", 1), ("2024-02-29T10:00:00Z", "Leap", "X", "b", 1),
                       ("2025-02-28T10:00:00Z", "Not a leap year", "X", "c", 1))
    assert [i["title"] for i in cabinet.on_this_day(history, date(2026, 7, 2))] == ["After midnight in summer"]
    assert cabinet.on_this_day(history, date(2026, 7, 1)) == []
    assert [i["title"] for i in cabinet.on_this_day(history, date(2028, 2, 29))] == ["Leap"]


def test_cabinet_records_can_be_shown_and_played(types):
    types(a=["album", 9], s=["single", 1])
    history = plays_of(("2020-05-03T10:00:00Z", "A", "A", "s", 40), ("2021-12-30T10:00:00Z", "A", "Album", "a", 70))
    [album] = room.cabinet_records(history, "forgotten", TODAY, no_spotify)
    assert (album["title"], album["plays"], album["first_played"], album["last_played"], album["cover"], album["uri"]) == (
        "Album", 110, "3 May 2020", "30 December 2021", "a.jpg", "spotify:album:a")
    [song] = room.cabinet_records(history, "today", TODAY, no_spotify)
    assert (song["title"], song["plays"], song["year"], song["streams"], song["first_played"], song["uri"]) == (
        "A", 70, 2021, 70, "3 May 2020", "spotify:track:a")


def test_an_empty_history_has_an_empty_cabinet():
    empty = plays_of()
    assert room.cabinet_records(empty, "forgotten", TODAY, no_spotify) == room.cabinet_records(empty, "today", TODAY, no_spotify) == []
