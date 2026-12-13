from unittest.mock import MagicMock

from PIL import Image

from main import create_playlist

LINK = "https://open.spotify.com/playlist/p1"


def fake_spotify():
    sp = MagicMock()
    sp.me.return_value = {"id": "me"}
    sp.user_playlist_create.return_value = {"id": "p1", "external_urls": {"spotify": LINK}}
    return sp


def test_returns_link_without_cover():
    sp = fake_spotify()
    assert create_playlist(sp, ["spotify:track:a"], None, 10, "2024") == LINK
    sp.playlist_upload_cover_image.assert_not_called()


def test_returns_link_with_cover():
    sp = fake_spotify()
    cover = Image.new("RGB", (8, 8))
    assert create_playlist(sp, ["spotify:track:a"], cover, 10, "all") == LINK
    sp.playlist_upload_cover_image.assert_called_once()
    assert sp.user_playlist_create.call_args.kwargs["name"] == "me's Top 10 Songs of All Time"


def test_adds_tracks_in_batches_of_100():
    sp = fake_spotify()
    create_playlist(sp, [f"spotify:track:{i}" for i in range(250)], None, 250, "2024")
    assert [len(call.args[1]) for call in sp.playlist_add_items.call_args_list] == [100, 100, 50]
