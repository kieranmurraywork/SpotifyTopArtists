import pytest

from spotify_lookup import uri_to_link


@pytest.mark.parametrize(("uri", "link"), [
    ("spotify:track:4pvb0WLRcMtbPGmtejJJ6y", "https://open.spotify.com/track/4pvb0WLRcMtbPGmtejJJ6y"),
    ("spotify:album:abc", "https://open.spotify.com/album/abc"),
    ("spotify:artist:xyz", "https://open.spotify.com/artist/xyz"),
    (None, "#"),
    ("", "#"),
    ("not-a-uri", "#"),
    ("spotify:user:me:playlist:1", "#"),
])
def test_uri_to_link(uri, link):
    assert uri_to_link(uri) == link
