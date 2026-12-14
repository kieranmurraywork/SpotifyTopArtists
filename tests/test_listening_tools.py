import contextlib
import io
import json

import pytest

import listening_tools as tools
import SpotifyStreamingHistory as history_module


def test_every_result_is_json_serialisable(fake_history):
    calls = [tools.summary("2024"), tools.top("songs", "all", 3), tools.first_played("song a"),
             tools.plays_per_month("all"), tools.listening_clock("2023"), tools.records("all"),
             tools.find("artist")]
    json.dumps(calls)


def test_every_tool_has_a_docstring_with_an_example():
    for tool in tools.TOOLS:
        assert tool.__doc__ and "Example:" in tool.__doc__, tool.__name__


def test_summary(fake_history):
    assert tools.summary("2023") == {"year": "2023", "streams": 3, "hours": 0, "artists": 1}
    assert tools.summary()["streams"] == 7


def test_top_matches_the_top_list_form(fake_history):
    with contextlib.redirect_stdout(io.StringIO()):
        _, songs, artists, albums = history_module.readInStreams("all")
        form_artists = history_module.topArtists(artists, 10, plot=False)
        form_songs, _ = history_module.topSongs(songs, 10, "all", None, make_cover=False, plot=False)
        form_albums = history_module.topAlbum(albums, 10, None, plot=False)
    got = tools.top("artists", "all")["items"]
    assert [(i["title"], i["streams"]) for i in got] == form_artists
    got = tools.top("songs", "all")["items"]
    assert [(i["title"], i["artist"], i["streams"]) for i in got] == [(s, a, c) for (s, a, _), c in form_songs]
    got = tools.top("albums", "all")["items"]
    assert [(i["title"], i["artist"], i["streams"]) for i in got] == [(s, a, c) for (s, a, _), c in form_albums]


def test_top_year_rank_and_artist_filter(fake_history):
    first = tools.top("artists", 2024, 1)
    assert first["items"] == [{"rank": 1, "title": "Artist 2", "artist": None, "streams": 2}]
    only = tools.top("songs", "all", 10, artist="ARTIST 1")
    assert [(i["title"], i["streams"]) for i in only["items"]] == [("Song A", 3), ("Song B", 1)]
    assert only["artist"] == "ARTIST 1"


def test_top_caps_n_and_validates(fake_history):
    assert len(tools.top("songs", "all", 500)["items"]) == 4  # capped at 50, only 4 songs exist
    assert tools._check_year(history_module.load_history(), "all") == "all"
    with pytest.raises(ValueError, match="Use one of: artists, songs, albums"):
        tools.top("tracks")
    with pytest.raises(ValueError, match="n must be at least 1"):
        tools.top("songs", n=0)
    with pytest.raises(ValueError, match="No listening history for year '1999'.*2023, 2024"):
        tools.top("songs", "1999")


def test_cap_is_fifty(fake_history, monkeypatch):
    seen = {}
    monkeypatch.setattr(tools.dashboard_stats, "top_items", lambda h, k, y, n: seen.setdefault("n", n) and [])
    tools.top("songs", "all", 999)
    assert seen["n"] == 50


def test_first_played_uses_uk_dates(fake_history):
    result = tools.first_played("song a")
    assert result["matches"][0] == {"song": "Song A", "artist": "Artist 1",
                                    "first_played": "2023-05-01", "streams": 3}
    assert tools.first_played("nothing like this")["matches"] == []
    with pytest.raises(ValueError, match="must not be empty"):
        tools.first_played("  ")


def test_plays_per_month(fake_history):
    months = tools.plays_per_month("2024")["months"]
    assert len(months) == 12
    assert months[0] == {"month": "2024-01", "streams": 1, "hours": 0.1}
    assert sum(m["streams"] for m in months) == 4
    assert tools.plays_per_month("all")["months"][0]["month"] == "2023-05"


def test_listening_clock(fake_history):
    clock = tools.listening_clock("2023")
    assert sum(clock["by_hour"]) == 3 == sum(clock["by_weekday"].values())
    assert len(clock["grid"]) == 7 and len(clock["grid"][0]) == 24
    assert clock["busiest"]["streams"] >= 1
    # 2023-05-01 10:00Z is Monday 11:00 UK time (BST)
    assert clock["grid"][0][11] == 1


def test_records(fake_history):
    found = tools.records("2024")
    assert found["busiest_day"] == {"date": "2024-01-01", "streams": 1}
    assert found["longest_streak"]["days"] == 1
    assert found["song_in_a_day"]["plays"] == 1


def test_find(fake_history):
    found = tools.find("artist 2")
    assert found["artists"] == [{"name": "Artist 2", "streams": 2}]
    assert found["songs"] == [{"song": "Song C", "artist": "Artist 2", "streams": 2}]
    assert tools.find("album y")["albums"] == [{"album": "Album Y", "artist": "Artist 2", "streams": 2}]
    assert tools.find("zzz") == {"query": "zzz", "artists": [], "songs": [], "albums": []}
    with pytest.raises(ValueError):
        tools.find("")
