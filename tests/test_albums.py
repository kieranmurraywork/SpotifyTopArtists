import albums
import dashboard_tiles
import missing_covers
import room
import spotify_lookup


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
