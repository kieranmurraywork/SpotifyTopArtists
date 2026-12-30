"""The 3D record room at /room: a crate of your top albums to flick through.

The page is plain HTML and three.js (assets/room.html, assets/room.js), not NiceGUI: it only
needs one list from the server, and draws everything in the browser. three.js is the copy that
comes with NiceGUI, so there is nothing extra to install.
"""
import re
from pathlib import Path

import nicegui
import pandas as pd
from fastapi.responses import HTMLResponse

import dashboard_stats
import missing_covers
import room_login
import spotify_lookup
import SpotifyStreamingHistory

CRATE_SIZE = 25
ASSETS = Path(__file__).parent / "assets"
THREE_FOLDER = Path(nicegui.__file__).parent / "elements" / "scene" / "dist"  # index.js holds three.js


def _first_plays(history, albums):
    """{(album, artist): "1 May 2023"}: the UK date each of these top_items albums was first played."""
    rows = history[history["album"].isin([item["title"] for item in albums])]
    first = rows["ts"].groupby([rows["album"], SpotifyStreamingHistory.album_artist(rows)]).min()
    days = {key: pd.Timestamp(ts).tz_convert(dashboard_stats.UK_TZ) for key, ts in first.items()}
    return {key: f"{day.day} {day:%B %Y}" for key, day in days.items()}


def crate_albums(history, n=CRATE_SIZE, look_up=missing_covers.look_up):
    """The records in the crate, most played first: [{"rank", "title", "artist", "plays",
    "first_played", "cover" (url or None), "link" (Spotify page or None), "uri" (the album's, or
    None)}]. Asks Spotify only
    for covers that aren't saved yet; without Spotify those stay None."""
    if history.empty:
        return []
    albums = dashboard_stats.top_items(history, "albums", "all", n)
    uris = [item["uri"] for item in albums if item["uri"]]
    covers = spotify_lookup.cached_track_covers(uris)
    missing = [uri for uri in uris if uri not in covers]
    if missing:
        covers.update(look_up("tracks", missing) or {})
    album_uris = spotify_lookup.cached_album_uris(uris)
    first = _first_plays(history, albums)
    return [{"rank": rank, "title": item["title"], "artist": item["subtitle"], "plays": item["count"],
             "first_played": first[(item["title"], item["subtitle"])],
             "cover": covers.get(item["uri"]),
             "link": spotify_lookup.uri_to_link(album_uris[item["uri"]]) if item["uri"] in album_uris else None,
             "uri": album_uris.get(item["uri"])}
            for rank, item in enumerate(albums, start=1)]


def tracklist(album_uri, get_client=missing_covers.quick_client):
    """An album's tracks (spotify_lookup.album_tracks), or [] when Spotify can't say: the record
    still plays, the arm just can't tell how far through the album it is."""
    if not re.fullmatch(r"spotify:album:[A-Za-z0-9]+", album_uri):
        return []
    try:
        return spotify_lookup.album_tracks(get_client(), album_uri)
    except Exception as error:  # noqa: BLE001 - never worth stopping the music for
        print(f"Couldn't look up an album's tracks: {type(error).__name__}: {error}")
        return []


def attach(app):
    """Add /room and what it loads to the web app."""
    app.add_static_files("/room-lib", THREE_FOLDER)
    room_login.attach(app)

    @app.get("/room", response_class=HTMLResponse)
    def room_page():
        # browsers keep /assets files for an hour, so the scripts' address changes when they do
        version = str(int(max(script.stat().st_mtime for script in ASSETS.glob("room*.js"))))
        return (ASSETS / "room.html").read_text(encoding="utf-8").replace("{{version}}", version)

    @app.get("/room/crate.json")
    def room_crate():  # not async: FastAPI runs it in a worker thread, so other pages stay responsive
        if not SpotifyStreamingHistory.has_history():
            return []
        return crate_albums(SpotifyStreamingHistory.load_history())

    @app.get("/room/tracks.json")
    def room_tracks(album: str):
        return tracklist(album)
