"""The 3D record room at /room: boxes of your top albums and songs to flick through and play.

The page is plain HTML and three.js (assets/room.html, assets/room.js), not NiceGUI: it only
needs one list from the server, and draws everything in the browser. three.js is the copy that
comes with NiceGUI, so there is nothing extra to install.
"""
import re
from pathlib import Path
from typing import Literal

import nicegui
import pandas as pd
from fastapi import HTTPException
from fastapi.responses import HTMLResponse

import cabinet
import dashboard_stats
import missing_covers
import periods
import room_login
import room_playlists
import spotify_lookup
import SpotifyStreamingHistory
from albums import albums_only, top_albums

ASSETS = Path(__file__).parent / "assets"
THREE_FOLDER = Path(nicegui.__file__).parent / "elements" / "scene" / "dist"  # index.js holds three.js


# Each box: how many records, and who an item is listed under (the same rule its count uses)
BOXES = {"albums": (25, "album", SpotifyStreamingHistory.album_artist),
         "songs": (50, "song", SpotifyStreamingHistory.song_artist)}


def _day_text(day):
    return f"{day.day} {day:%B %Y}"


def _first_plays(history, items, column, listed_under):
    """{(name, artist): "1 May 2023"}: the UK date each of these top_items was first played."""
    rows = history[history[column].isin([item["title"] for item in items])]
    first = rows["ts"].groupby([rows[column], listed_under(rows)]).min()
    days = {key: pd.Timestamp(ts).tz_convert(dashboard_stats.UK_TZ) for key, ts in first.items()}
    return {key: _day_text(day) for key, day in days.items()}


def box_records(history, kind, n=None, year="all", look_up=missing_covers.look_up):
    """The records in the "albums" or "songs" box for a year (or "all"), most played first: [{"rank", "title", "artist",
    "plays", "first_played", "cover" (url or None), "link" (Spotify page or None), "uri" (what to
    play: the album's, or the song's; or None)}]. "plays" are that year's, "first_played" is the
    first ever. Singles are left out of the albums, but their plays count towards them (albums.py). Asks Spotify only for what isn't
    saved yet; without Spotify covers stay None."""
    if history.empty:
        return []
    size = BOXES[kind][0]
    if kind == "albums":
        items, plays = top_albums(history, year, n or size, look_up)
    else:
        items, plays = dashboard_stats.top_items(history, kind, year, n or size), history
    return _records(items, plays, kind, look_up)


def _records(items, plays, kind, look_up):
    """These top_items of "albums" or "songs" as records. plays: the streams that count, for the first play."""
    _, column, listed_under = BOXES[kind]
    uris = [item["uri"] for item in items if item["uri"]]
    covers = spotify_lookup.cached_track_covers(uris)
    missing = [uri for uri in uris if uri not in covers]
    if missing:
        covers.update(look_up("tracks", missing) or {})
    playable = spotify_lookup.cached_album_uris(uris) if kind == "albums" else {uri: uri for uri in uris}
    first = _first_plays(plays, items, column, listed_under) if items else {}
    return [{"rank": rank, "title": item["title"], "artist": item["subtitle"], "plays": item["count"],
             "first_played": first[(item["title"], item["subtitle"])],
             "cover": covers.get(item["uri"]),
             "link": spotify_lookup.uri_to_link(playable[item["uri"]]) if item["uri"] in playable else None,
             "uri": playable.get(item["uri"])}
            for rank, item in enumerate(items, start=1)]


def cabinet_records(history, door, today, look_up=missing_covers.look_up):
    """What is behind a door of the cabinet, as box_records: "forgotten" (albums, plus "last_played") or
    "today" (songs, plus "year" and "streams"; "plays" are that day's)."""
    if door == "forgotten":
        items, plays = cabinet.forgotten(history, today, look_up=look_up)
        records = _records(items, plays, "albums", look_up)
    else:
        items = cabinet.on_this_day(history, today)
        records = _records(items, history, "songs", look_up)
    extra = ("last_played",) if door == "forgotten" else ("year", "streams")
    return [record | {name: item[name] for name in extra} for record, item in zip(records, items, strict=True)]


def cards(query, limit=8):
    """Cards of the songs that match, most played first (first_plays, as the "When did I first play...?" page):
    [{"title", "artist", "plays", "first_played" (UK date), "uri", "link"}]."""
    return [{"title": song, "artist": artist, "plays": plays, "uri": uri, "link": spotify_lookup.uri_to_link(uri),
             "first_played": _day_text(pd.Timestamp(first).tz_convert(dashboard_stats.UK_TZ))}
            for song, artist, first, plays, uri in SpotifyStreamingHistory.first_plays(query[:200], limit)]


def song_cover(uri, look_up=missing_covers.look_up):
    """The cover of a song, or None. Asks Spotify if it isn't saved yet."""
    if not re.fullmatch(r"spotify:track:[A-Za-z0-9]+", uri):
        return None
    return (spotify_lookup.cached_track_covers([uri]) or look_up("tracks", [uri]) or {}).get(uri)


def years(history):
    """Every year with streams in it, newest first, as the dashboard counts them (UTC)."""
    return sorted(history["ts"].str[:4].unique().tolist(), reverse=True)


def shelves(history, year="all", saved_only=False):
    """What the room shows for a year: {"years", "albums", "songs", "complete"}. saved_only answers
    at once, without what would have to be fetched; then complete is False, and asking again without it
    may give covers, links and other albums (once Spotify says which are singles). None for an unknown year."""
    known = years(history)
    if year != "all" and year not in known:
        return None
    not_saved = []
    look_up = (lambda kind, uris: not_saved.append(kind)) if saved_only else missing_covers.look_up
    boxes = {kind: box_records(history, kind, year=year, look_up=look_up) for kind in BOXES}
    return {"years": known, "complete": not not_saved} | boxes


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


def achievements(history, year="all", look_up=missing_covers.look_up):
    """What hangs in the frames by the bar for a year or "all", counted by the dashboard's own functions:
    {"top": [{"kind" ("artist", "album", "song"), "title", "by" (None for the artist), "plays",
    "picture" (url or None)}], "facts": [{"label", "value", "detail"}]}, or None with no streams then.
    Asks Spotify only for pictures that aren't saved yet; without Spotify those stay None."""
    if history.empty or year != "all" and year not in years(history):
        return None
    top = []
    for kind, saved, group in (("artists", spotify_lookup.cached_artist_images, "artists"),
                               ("albums", spotify_lookup.cached_track_covers, "tracks"),
                               ("songs", spotify_lookup.cached_track_covers, "tracks")):
        items = albums_only(history, year, 1, look_up) if kind == "albums" else []  # the first in the albums box
        item = (items or dashboard_stats.top_items(history, kind, year, 1))[0]
        key = item["title"] if kind == "artists" else item["uri"]
        pictures = {}
        if key:
            pictures = saved([key]) or look_up(group, [key]) or {}
        top.append({"kind": kind[:-1], "title": item["title"], "by": item["subtitle"], "plays": item["count"],
                    "picture": pictures.get(key)})
    found = dashboard_stats.records(history, year)
    (busiest, streams), (start, end, length) = found["busiest_day"], found["streak"]

    def date_text(day):
        return f"{day:%a} {day.day} {day:%b %Y}"

    since = f"since {date_text(pd.Timestamp(history['ts'].min()).tz_convert(dashboard_stats.UK_TZ))}"
    return {"top": top, "facts": [
        {"label": "Hours listened", "value": f"{dashboard_stats.headline(history, year)['hours']:,}",
         "detail": since if year == "all" else f"in {year}"},
        {"label": "Busiest day", "value": f"{streams:,} streams", "detail": date_text(busiest)},
        {"label": "Longest streak", "value": f"{length:,} day{'s' if length != 1 else ''}",
         "detail": f"{date_text(start)} to {date_text(end)}" if length > 1 else date_text(start)}]}


def attach(app):
    """Add /room and what it loads to the web app."""
    app.add_static_files("/room-lib", THREE_FOLDER)
    room_login.attach(app)
    room_playlists.attach(app)

    @app.get("/room", response_class=HTMLResponse)
    def room_page():
        # browsers keep /assets files for an hour, so the scripts' address changes when they do
        version = str(int(max(script.stat().st_mtime for script in ASSETS.glob("room*.js"))))
        return (ASSETS / "room.html").read_text(encoding="utf-8").replace("{{version}}", version)

    @app.get("/room/crate.json")
    def room_crate(year: str = "all", saved_only: bool = False):  # not async: FastAPI runs it in a worker thread, so other pages stay responsive
        if not SpotifyStreamingHistory.has_history():
            return {"years": []} | {kind: [] for kind in BOXES}
        found = shelves(SpotifyStreamingHistory.load_history(), year, saved_only)
        if found is None:
            raise HTTPException(404, "No streams that year.")
        return found

    @app.get("/room/achievements.json")
    def room_achievements(year: str = "all"):  # its own request, so the room never waits for it
        if not SpotifyStreamingHistory.has_history():
            return None
        found = achievements(SpotifyStreamingHistory.load_history(), year)
        if found is None:
            raise HTTPException(404, "No streams that year.")
        return found

    @app.get("/room/cabinet.json")
    def room_cabinet(door: Literal["forgotten", "today"]):
        today = periods.uk_today()
        records = cabinet_records(SpotifyStreamingHistory.load_history(), door, today) if SpotifyStreamingHistory.has_history() else []
        return {"day": today.isoformat(), "records": records}

    @app.get("/room/cards.json")
    def room_cards(q: str = ""):
        return cards(q) if SpotifyStreamingHistory.has_history() else []

    @app.get("/room/cover.json")
    def room_cover(uri: str):
        return {"cover": song_cover(uri)}

    @app.get("/room/tracks.json")
    def room_tracks(album: str):
        return tracklist(album)
