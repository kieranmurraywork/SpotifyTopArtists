import csv
import io

from export import results_to_csv


def rows(text):
    return list(csv.reader(io.StringIO(text)))


def test_artists_csv():
    text = results_to_csv("artists", [("Kygo", 30), ("Zedd", 20)],
                          ["https://open.spotify.com/artist/k", "#"])
    assert rows(text) == [
        ["rank", "name", "artist", "streams", "spotify_link"],
        ["1", "Kygo", "", "30", "https://open.spotify.com/artist/k"],
        ["2", "Zedd", "", "20", ""],
    ]


def test_songs_csv_quotes_commas():
    data = [(("Hello, World", "Artist, The", "spotify:track:a"), 5)]
    text = results_to_csv("songs", data, ["https://open.spotify.com/track/a"])
    assert rows(text)[1] == ["1", "Hello, World", "Artist, The", "5", "https://open.spotify.com/track/a"]


def test_albums_csv_missing_link():
    text = results_to_csv("albums", [(("Album X", "Artist 1", None), 4)], [None])
    assert rows(text)[1] == ["1", "Album X", "Artist 1", "4", ""]


def test_empty_list_has_header_only():
    assert rows(results_to_csv("songs", [], [])) == [["rank", "name", "artist", "streams", "spotify_link"]]
