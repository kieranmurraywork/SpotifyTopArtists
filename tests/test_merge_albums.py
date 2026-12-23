import pandas as pd
import pytest

import dashboard_stats
import listening_tools
import SpotifyStreamingHistory
from SpotifyStreamingHistory import (
    STREAM_COLUMNS,
    _merge_albums,
    readInStreams,
    topAlbum,
)


def history_of(*rows):
    """rows: (album, artist, uris), one play per uri, one a day from 1 January, oldest first."""
    plays = [(album, artist, uri) for album, artist, uris in rows for uri in uris]
    return pd.DataFrame([(f"2024-01-{day:02d}T10:00:00Z", f"song {uri}", album, artist, uri, 200_000)
                         for day, (album, artist, uri) in enumerate(plays, 1)], columns=STREAM_COLUMNS)


def top(history, kind="albums"):
    return [(i["title"], i["subtitle"], i["count"]) for i in dashboard_stats.top_items(history, kind, "all")]


def test_renamed_album_is_one_under_its_most_played_name():
    merged = _merge_albums(history_of(("True", "Avicii", "abcc"), ("True - Bonus", "Avicii", "ab")))
    assert top(merged) == [("True", "Avicii", 6)]


def test_newer_name_wins_a_tie():
    assert top(_merge_albums(history_of(("Old", "X", "a"), ("New", "X", "a")))) == [("New", "X", 2)]


@pytest.mark.parametrize("uris, albums", [("axy", 1), ("axyz", 2)])  # shares 1 of 3, then 1 of 4
def test_at_least_a_third_of_the_smaller_album_must_be_shared(uris, albums):
    assert len(top(_merge_albums(history_of(("Big", "X", "abcdef"), ("Other", "X", uris))))) == albums


def test_albums_without_a_shared_id_stay_apart():
    history = history_of(("Clarity", "Zedd", "ab"), ("Clarity - Deluxe", "Zedd", "cd"), ("Clarity", "Jimmy", "e"))
    merged = _merge_albums(history)
    assert merged[STREAM_COLUMNS].equals(history) and len(top(merged)) == 3


def test_missing_ids_never_join_albums():
    assert len(top(_merge_albums(history_of(("A", "X", [None, ""]), ("B", "Y", [None, ""]))))) == 2


def test_artist_change_joins_the_album_but_not_artist_or_song_totals():
    history = history_of(("Heist", "Macklemore", "a"), ("Heist", "Macklemore & Ryan Lewis", "ab"))
    merged = _merge_albums(history)
    assert top(merged) == [("Heist", "Macklemore & Ryan Lewis", 3)]
    assert top(merged, "artists") == top(history, "artists")
    assert top(merged, "songs") == top(history, "songs")


def test_form_and_claude_search_agree(monkeypatch):
    merged = _merge_albums(history_of(("True", "Avicii", "abc"), ("True - Bonus", "Avicii", "ab"),
                                      ("Heist", "Mack", "x"), ("Heist", "Mack & Ryan", "xy")))
    monkeypatch.setattr(SpotifyStreamingHistory, "load_history", lambda: merged)
    _, _, _, pairs = readInStreams("all")
    assert [(album, artist, n) for (album, artist, _), n in topAlbum(pairs, 5, sp=None, plot=False)] == top(merged)
    assert listening_tools.find("bonus")["albums"] == [{"album": "True", "artist": "Avicii", "streams": 5}]
    assert listening_tools.find("heist")["albums"] == [{"album": "Heist", "artist": "Mack & Ryan", "streams": 3}]


def test_input_is_not_changed_and_empty_works():
    history = history_of(("A", "X", "a"), ("B", "X", "a"))
    before = history.copy()
    _merge_albums(history)
    assert history.equals(before)
    assert _merge_albums(history.iloc[:0]).empty
