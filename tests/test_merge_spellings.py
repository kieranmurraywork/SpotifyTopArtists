import pandas as pd

import dashboard_stats
from SpotifyStreamingHistory import STREAM_COLUMNS, _merge_spellings


def history_of(*rows):
    """rows: (song, album, artist), one a day from 1 January, oldest first."""
    return pd.DataFrame([(f"2024-01-{day:02d}T10:00:00Z", *names, "u", 200_000)
                         for day, names in enumerate(rows, 1)], columns=STREAM_COLUMNS)


def test_capital_letter_variants_become_the_newest_spelling():
    history = history_of(("Dream of You", "Dream of You", "Garrix"), ("Other", "Else", "Garrix"),
                         ("Dream Of You", "Dream Of You", "Garrix"))
    merged = _merge_spellings(history)
    assert merged["song"].tolist() == merged["album"].tolist()[:1] + ["Other", "Dream Of You"]
    top = dashboard_stats.top_items(merged, "songs", "all")
    assert [(item["title"], item["count"]) for item in top] == [("Dream Of You", 2), ("Other", 1)]


def test_going_back_to_an_old_spelling_uses_the_last_one_played():
    merged = _merge_spellings(history_of(("a b", "x", "Y"), ("A B", "x", "Y"), ("a b", "x", "Y")))
    assert merged["song"].tolist() == ["a b"] * 3


def test_other_artists_keep_their_own_spelling():
    merged = _merge_spellings(history_of(("HOME", "HOME", "One"), ("Home", "Home", "Two")))
    assert merged["song"].tolist() == merged["album"].tolist() == ["HOME", "Home"]


def test_artist_variants_merge_and_so_do_their_songs():
    merged = _merge_spellings(history_of(("Song", "Al", "ZAYN"), ("SONG", "AL", "Zayn")))
    assert merged[["song", "album", "artist"]].values.tolist() == [["SONG", "AL", "Zayn"]] * 2


def test_names_differing_by_more_than_capitals_stay_apart():
    history = history_of(("Song", "A", "B"), ("Song - Live", "A", "B"), ("S\u00f3ng", "A", "B"))
    assert _merge_spellings(history).equals(history)


def test_input_is_not_changed_and_empty_works():
    history = history_of(("a", "a", "a"), ("A", "A", "A"))
    before = history.copy()
    _merge_spellings(history)
    assert history.equals(before)
    assert _merge_spellings(history.iloc[:0]).empty
