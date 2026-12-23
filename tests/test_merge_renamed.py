import pandas as pd
import pytest

import dashboard_stats
import SpotifyStreamingHistory
from SpotifyStreamingHistory import (
    STREAM_COLUMNS,
    _merge_renamed,
    first_plays,
    readInStreams,
    topSongs,
)


def history_of(*rows):
    """rows: (song, artist, uri), one a day from 1 January, oldest first."""
    return pd.DataFrame([(f"2024-01-{day:02d}T10:00:00Z", song, "Album", artist, uri, 200_000)
                         for day, (song, artist, uri) in enumerate(rows, 1)], columns=STREAM_COLUMNS)


def top(history, kind="songs"):
    return [(i["title"], i["subtitle"], i["count"]) for i in dashboard_stats.top_items(history, kind, "all")]


def test_same_id_new_title_is_one_song_with_the_newest_name():
    merged = _merge_renamed(history_of(("JOYRIDE", "Kesha", "id1"), ("JOYRIDE.", "Kesha", "id1")))
    assert top(merged) == [("JOYRIDE.", "Kesha", 2)]


def test_plays_of_the_old_name_under_other_ids_come_along():
    merged = _merge_renamed(history_of(("Years", "Alesso", "album"), ("Years", "Alesso", "single"),
                                       ("Years - Edit", "Alesso", "single")))
    assert top(merged) == [("Years - Edit", "Alesso", 3)]


def test_one_song_with_several_ids_is_not_split():
    merged = _merge_renamed(history_of(("Freeze", "Kygo", "id1"), ("Freeze", "Kygo", "id2")))
    assert top(merged) == [("Freeze", "Kygo", 2)]


def test_different_ids_and_names_stay_apart():
    history = history_of(("Song", "A", "id1"), ("Song - Acoustic", "A", "id2"), ("Song", "B", "id3"))
    merged = _merge_renamed(history)
    assert merged[STREAM_COLUMNS].equals(history) and len(top(merged)) == 3


def test_names_joined_through_different_ids_are_one_song():
    merged = _merge_renamed(history_of(("A", "X", "id1"), ("B", "X", "id1"), ("C", "X", "id2"), ("B", "X", "id2")))
    assert top(merged) == [("B", "X", 4)]


def test_artist_change_joins_the_song_but_not_the_artist_totals():
    merged = _merge_renamed(history_of(("Lucky", "Daft Punk", "id1"), ("Lucky", "Daft Punk", "id1"),
                                       ("Lucky", "Pharrell", "id1")))
    assert top(merged) == [("Lucky", "Pharrell", 3)]
    assert top(merged, "artists") == [("Daft Punk", None, 2), ("Pharrell", None, 1)]
    assert dashboard_stats.records(merged, "all")["song_day"][:2] == ("Lucky", "Pharrell")


@pytest.mark.parametrize("missing", [None, ""])
def test_missing_ids_never_join_songs(missing):
    merged = _merge_renamed(history_of(("A", "X", missing), ("B", "Y", missing)))
    assert len(top(merged)) == 2


def test_form_and_search_agree_and_old_names_are_found(monkeypatch):
    merged = _merge_renamed(history_of(("1, 2 Step", "Ciara", "id1"), ("One, Two Step", "Ciara", "id1"),
                                       ("Lucky", "Daft Punk", "id2"), ("Lucky", "Pharrell", "id2")))
    monkeypatch.setattr(SpotifyStreamingHistory, "load_history", lambda: merged)
    _, pairs, _, _ = readInStreams("all")
    form, _ = topSongs(pairs, 5, "all", sp=None, make_cover=False, plot=False)
    assert [(song, artist, n) for (song, artist, _), n in form] == top(merged)
    for query, song in (("1, 2 step", "One, Two Step"), ("one, two", "One, Two Step"),
                        ("daft lucky", "Lucky"), ("pharrell lucky", "Lucky")):
        [(name, _, _, plays, _)] = first_plays(query)
        assert (name, plays) == (song, 2)


def test_input_is_not_changed_and_empty_works():
    history = history_of(("A", "X", "id1"), ("B", "X", "id1"))
    before = history.copy()
    _merge_renamed(history)
    assert history.equals(before)
    assert _merge_renamed(history.iloc[:0]).empty
