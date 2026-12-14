"""Work out a top list for the web app. Kept apart from webapp.py so tests can import it
without starting NiceGUI or a Spotify client."""
from spotipy import SpotifyException
from spotipy.exceptions import SpotifyOauthError

import SpotifyStreamingHistory
from main import create_playlist
from SpotifyStreamingHistory import topAlbum, topArtists, topSongs

# What a Spotify/network call can raise: API errors, an expired or revoked login
# (SpotifyOauthError is not a SpotifyException), and connection or download problems
# (requests and urllib errors are OSErrors).
LOOKUP_ERRORS = (SpotifyException, SpotifyOauthError, OSError, ValueError)

RELOGIN_HINT = ("Your Spotify login has expired. Log in again by running "
                "`uv run python recent_plays.py` in a terminal.")


def spotify_error_message(error):
    """What to tell the user about a failed Spotify call."""
    if isinstance(error, SpotifyOauthError):
        return RELOGIN_HINT
    return str(error)


def build_results(sp, type_, year, range_, playlist, ignore=(), only_artist=None):
    """Read the streams and work out the top list. Slow (Spotify calls, image downloads),
    so the web app runs it with run.io_bound to keep the page responsive.
    sp: the Spotify client (pass a mock in tests), or None to work without Spotify.
    Returns (result_data, result_type, playlist_info). playlist_info is None when no
    playlist was asked for, else {"url": link} or {"error": message}.
    ignore: artist names to leave out of the results.
    only_artist: top songs/albums of just this artist (not used for the artists list)."""
    if sp is None:
        playlist = False  # no Spotify client: no playlist (and no cover downloads for one)
    if type_ == "Artists":
        only_artist = None  # a top-artists list of one artist isn't useful
    _streams, song_pairs, artists, albums = SpotifyStreamingHistory.readInStreams(
        year, ignore=ignore, only_artist=only_artist)
    # plot=False: the web app doesn't show the matplotlib charts, so don't draw them
    match type_:
        case "Artists":
            return topArtists(artists, range_, plot=False), "artists", None
        case "Songs":
            # covers are only downloaded when they're needed for the playlist image
            result_data, outputImage = topSongs(song_pairs, range_, year, sp,
                                                make_cover=playlist, plot=False)
            playlist_info = None
            if playlist:
                songuri = [uri for ((song, artist, uri), count) in result_data if uri]
                try:
                    playlist_info = {"url": create_playlist(sp, songuri, outputImage, range_, year)}
                except LOOKUP_ERRORS as error:  # still show the results if the playlist fails
                    playlist_info = {"error": spotify_error_message(error)}
            return result_data, "songs", playlist_info
        case "Albums":
            return topAlbum(albums, range_, sp, plot=False), "albums", None
    raise ValueError(f"Unknown data type: {type_}")
