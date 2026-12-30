from datetime import date

import pandas as pd

import dashboard_stats
import SpotifyStreamingHistory


def make(rows):
    """rows: (ts, song, album, artist, uri)."""
    return pd.DataFrame([row + (200_000,) for row in rows],
                        columns=SpotifyStreamingHistory.STREAM_COLUMNS)


def test_top_items_match_form_counting(fake_history):
    artists = dashboard_stats.top_items(fake_history, "artists", 2023)
    assert artists == [{"title": "Artist 1", "subtitle": None, "count": 3, "uri": None}]
    songs = dashboard_stats.top_items(fake_history, "songs", 2023)
    assert [(s["title"], s["count"]) for s in songs] == [("Song A", 2), ("Song B", 1)]
    # the same song by the same artist under a changed uri is one song; the most played uri wins
    songs = dashboard_stats.top_items(fake_history, "songs", "all")
    assert songs[0] == {"title": "Song A", "subtitle": "Artist 1", "count": 3,
                        "uri": "spotify:track:a"}
    albums = dashboard_stats.top_items(fake_history, "albums", "all")
    assert (albums[0]["title"], albums[0]["subtitle"], albums[0]["count"]) == ("Album X", "Artist 1", 4)


def test_top_items_ties_and_limit_and_missing_uri(fake_history):
    # all-year ties keep first-seen order: Song C (2) beats nothing; Song B/D tie at 1
    songs = dashboard_stats.top_items(fake_history, "songs", "all", n=3)
    assert [s["title"] for s in songs] == ["Song A", "Song C", "Song B"]
    assert songs[1]["uri"] == "spotify:track:c"  # the None uri doesn't replace the real one
    assert len(dashboard_stats.top_items(fake_history, "artists", "all", n=2)) == 2
    assert dashboard_stats.top_items(fake_history, "songs", 2019) == []


def test_top_items_agree_with_top_functions(fake_history):
    _streams, _songs, artists, albums = SpotifyStreamingHistory.readInStreams("all")
    ours = [(a["title"], a["count"]) for a in dashboard_stats.top_items(fake_history, "artists", "all")]
    assert ours == SpotifyStreamingHistory.topArtists(artists, 5, plot=False)
    ours = [((a["title"], a["subtitle"], a["uri"]), a["count"])
            for a in dashboard_stats.top_items(fake_history, "albums", "all")]
    assert ours == SpotifyStreamingHistory.topAlbum(albums, 5, None, plot=False)


def test_streak_gap_of_one_day():
    days = [date(2024, 3, 1), date(2024, 3, 2), date(2024, 3, 4), date(2024, 3, 5), date(2024, 3, 6)]
    assert dashboard_stats.longest_streak(days) == (date(2024, 3, 4), date(2024, 3, 6), 3)
    assert dashboard_stats.longest_streak([date(2024, 3, 1), date(2024, 3, 1)]) == (
        date(2024, 3, 1), date(2024, 3, 1), 1)
    assert dashboard_stats.longest_streak([]) is None


def test_streak_tie_earliest_wins():
    days = [date(2024, 1, 1), date(2024, 1, 2), date(2024, 5, 1), date(2024, 5, 2)]
    assert dashboard_stats.longest_streak(days)[:2] == (date(2024, 1, 1), date(2024, 1, 2))


def test_records_streak_crosses_year_boundary_for_all():
    history = make([
        ("2023-12-30T12:00:00Z", "S", "A", "X", "u1"),
        ("2023-12-31T12:00:00Z", "S", "A", "X", "u1"),
        ("2024-01-01T12:00:00Z", "S", "A", "X", "u1"),
        ("2024-01-03T12:00:00Z", "S", "A", "X", "u1"),
    ])
    assert dashboard_stats.records(history, "all")["streak"] == (
        date(2023, 12, 30), date(2024, 1, 1), 3)
    assert dashboard_stats.records(history, 2024)["streak"] == (date(2024, 1, 1), date(2024, 1, 1), 1)


def test_records_use_uk_dates_across_bst():
    # 23:30 UTC in July is 00:30 next day in London (BST); in winter it is the same day
    history = make([
        ("2024-07-01T23:30:00Z", "S", "A", "X", "u1"),
        ("2024-07-02T10:00:00Z", "S", "A", "X", "u1"),
        ("2024-07-02T11:00:00Z", "T", "A", "X", "u2"),
        ("2024-12-01T23:30:00Z", "S", "A", "X", "u1"),
    ])
    found = dashboard_stats.records(history, 2024)
    assert found["busiest_day"] == (date(2024, 7, 2), 3)
    assert found["song_day"] == ("S", "X", date(2024, 7, 2), 2)
    assert found["streak"] == (date(2024, 7, 2), date(2024, 7, 2), 1)
    winter = dashboard_stats.records(history.tail(1), 2024)
    assert winter["busiest_day"] == (date(2024, 12, 1), 1)


def test_records_empty_year(fake_history):
    assert dashboard_stats.records(fake_history, 2019) == {
        "busiest_day": None, "streak": None, "song_day": None}


def test_cached_readers_never_call_spotify(monkeypatch):
    import spotify_lookup
    monkeypatch.setattr(spotify_lookup, "_cache", {
        "tracks": {"u1": {"cover": "http://c", "album_uri": "x"}, "u2": {"cover": None, "album_uri": None}},
        "artists": {"A": {"image": "http://p", "uri": "x"}, "B": {"image": None, "uri": None}}})
    assert spotify_lookup.cached_track_covers(["u1", "u2", "u3", None]) == {"u1": "http://c"}
    assert spotify_lookup.cached_artist_images(["A", "B", "C"]) == {"A": "http://p"}
