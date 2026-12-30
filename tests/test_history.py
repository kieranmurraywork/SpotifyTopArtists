import time
from concurrent.futures import ThreadPoolExecutor

import pandas as pd

import SpotifyStreamingHistory
from SpotifyStreamingHistory import (
    first_plays,
    firstTimePlayed,
    most_played_uris,
    readInStreams,
    topAlbum,
    topArtists,
    topSongs,
)


def test_read_all_years(fake_history):
    streams, _, artists, _ = readInStreams("all")
    assert len(streams["song"]) == 7
    assert artists.count("Artist 1") == 4


def test_read_one_year_filters_by_timestamp(fake_history):
    streams, _, _, _ = readInStreams(2024)
    assert len(streams["song"]) == 4
    assert all(date.startswith("2024") for date in streams["date"])


def test_read_ignores_artists_case_insensitively(fake_history):
    _, _, artists, _ = readInStreams("all", ignore=["ARTIST 1"])
    assert "Artist 1" not in artists
    assert len(artists) == 3


def test_missing_uri_stays_none(fake_history):
    streams, _, _, _ = readInStreams("2024")
    assert None in streams["uri"]


def test_top_artists(fake_history):
    _, _, artists, _ = readInStreams("all")
    assert topArtists(artists, 2, plot=False) == [("Artist 1", 4), ("Artist 2", 2)]


def test_top_songs_uses_most_played_uri_and_skips_cover(fake_history):
    _, song_pairs, _, _ = readInStreams("all")
    result, image = topSongs(song_pairs, 2, "all", sp=None, make_cover=False, plot=False)
    assert image is None
    # Song A was played 3 times; its newest URI wins
    assert result[0] == (("Song A", "Artist 1", "spotify:track:a"), 3)
    # Song C's latest stream has no URI, so the earlier one is kept
    assert result[1] == (("Song C", "Artist 2", "spotify:track:c"), 2)


def test_top_albums(fake_history):
    _, _, _, albums = readInStreams("all")
    result = topAlbum(albums, 3, sp=None, plot=False)
    assert [(album, count) for (album, _, _), count in result] == [
        ("Album X", 4), ("Album Y", 2), ("Album Z", 1)]


def test_range_larger_than_data(fake_history):
    _, _, artists, _ = readInStreams("all")
    assert len(topArtists(artists, 100, plot=False)) == 3


def test_only_artist_case_insensitive(fake_history):
    _, song_pairs, artists, albums = readInStreams("all", only_artist="ARTIST 2")
    assert set(artists) == {"Artist 2"}
    assert {artist for _, artist, _ in song_pairs} == {"Artist 2"}
    assert {album for album, _, _ in albums} == {"Album Y"}


def test_only_artist_with_year_and_no_match(fake_history):
    _, _, artists, _ = readInStreams(2023, only_artist="Artist 2")
    assert artists == []


def test_first_time_played(fake_history):
    streams, _, _, _ = readInStreams("all")
    date, song, artist = firstTimePlayed(streams, "song a", "ARTIST 1")
    assert (date.year, date.month, song, artist) == (2023, 5, "Song A", "Artist 1")
    assert firstTimePlayed(streams, "Nope", "Nobody") is None


def test_first_plays_one_word(fake_history):
    results = first_plays("song")
    # most played first: Song A (3), Song C (2), then Song B and Song D (1 each)
    assert [(song, plays) for song, _, _, plays, _ in results] == [
        ("Song A", 3), ("Song C", 2), ("Song B", 1), ("Song D", 1)]
    first = results[0][2]
    assert first.isoformat().startswith("2023-05-01T10:00:00")


def test_first_plays_song_and_artist_words_any_order(fake_history):
    assert [song for song, *_ in first_plays("song d artist 3")] == ["Song D"]
    assert [song for song, *_ in first_plays("ARTIST 2 song")] == ["Song C"]
    assert [song for song, *_ in first_plays("artist 2")] == ["Song C"]
    assert first_plays("song c artist 1") == []  # every word must match


def test_first_plays_returns_newest_uri(fake_history):
    by_song = {song: uri for song, _, _, _, uri in first_plays("song")}
    assert by_song["Song A"] == "spotify:track:a2"  # newest of a, a, a2
    assert by_song["Song C"] == "spotify:track:c"   # newest play has no URI, so the one before


def test_first_plays_limit_and_no_match(fake_history):
    assert len(first_plays("song", limit=2)) == 2
    assert first_plays("zzz") == []
    assert first_plays("   ") == []


def test_the_version_played_most_decides_the_cover_not_the_last_one():
    single, remix, album = ("Freeze", "Kygo", "single"), ("Freeze", "Kygo", "remix"), ("Freeze", "Kygo", "album")
    pick = most_played_uris
    assert pick([single, single, album, remix]) == {("Freeze", "Kygo"): "single"}
    assert pick([single, album]) == {("Freeze", "Kygo"): "album"}  # a tie: the newest
    assert pick([single, ("Freeze", "Kygo", None), ("Freeze", "Kygo", None)]) == {("Freeze", "Kygo"): "single"}
    assert pick([("Local file", "Me", None)]) == {}


def test_two_threads_share_one_load(monkeypatch):
    loads = []

    def slow_parse(files):
        loads.append(files)
        time.sleep(0.1)
        return pd.DataFrame(columns=SpotifyStreamingHistory.STREAM_COLUMNS)

    monkeypatch.setattr(SpotifyStreamingHistory, "_loaded", {"signature": None, "history": None})
    monkeypatch.setattr(SpotifyStreamingHistory, "history_files", lambda: ["x.json"])
    monkeypatch.setattr(SpotifyStreamingHistory, "_history_signature", lambda files: "same")
    monkeypatch.setattr(SpotifyStreamingHistory, "recent_signature", lambda *args: None)
    monkeypatch.setattr(SpotifyStreamingHistory, "_merge_recent", lambda history: history)
    monkeypatch.setattr(SpotifyStreamingHistory, "CACHE_FILE", "/nonexistent/x.parquet")
    monkeypatch.setattr(SpotifyStreamingHistory, "CACHE_INFO_FILE", "/nonexistent/x.json")
    monkeypatch.setattr(SpotifyStreamingHistory, "_parse_history", slow_parse)
    with ThreadPoolExecutor(2) as pool:
        first, second = pool.map(lambda _: SpotifyStreamingHistory.load_history(), range(2))
    assert first is second and len(loads) == 1
