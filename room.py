"""The 3D record room at /room: boxes of your top albums and songs to flick through and play.

The page is plain HTML and three.js (assets/room.html, assets/room.js), not NiceGUI: it only
needs one list from the server, and draws everything in the browser. three.js is the copy that
comes with NiceGUI, so there is nothing extra to install.
"""
import re
from pathlib import Path

import nicegui
import pandas as pd
from fastapi import HTTPException
from fastapi.responses import HTMLResponse

import dashboard_stats
import missing_covers
import room_login
import room_playlists
import spotify_lookup
import SpotifyStreamingHistory

ASSETS = Path(__file__).parent / "assets"
THREE_FOLDER = Path(nicegui.__file__).parent / "elements" / "scene" / "dist"  # index.js holds three.js


# Each box: how many records, and who an item is listed under (the same rule its count uses)
BOXES = {"albums": (25, "album", SpotifyStreamingHistory.album_artist),
         "songs": (50, "song", SpotifyStreamingHistory.song_artist)}


EP_TRACKS = 4  # Spotify calls EPs singles too: from this many tracks on it counts as an EP


def _releases(uris, look_up):
    """{track uri: [type, how many tracks] of the release it is on}, asking Spotify for the unsaved ones."""
    found = spotify_lookup.cached_releases(uris)
    unknown = [uri for uri in uris if uri not in found]
    if unknown:
        found.update(look_up("releases", unknown) or {})
    return {uri: release for uri, release in found.items() if release}


def albums_only(history, year, n, look_up=missing_covers.look_up):
    """The top n albums (as top_items gives them) with singles left out: only albums, EPs and
    compilations. What counts is the release its most played track is on. An album can share its
    name with its first single, so a single stays if you also played it from an album of that name.
    One whose type isn't known (no Spotify, a local file) stays too."""
    items = dashboard_stats.top_items(history, "albums", year, 1000)
    kept = []
    for start in range(0, len(items), spotify_lookup.TRACKS_PER_REQUEST):
        batch = items[start:start + spotify_lookup.TRACKS_PER_REQUEST]
        releases = _releases([item["uri"] for item in batch if item["uri"]], look_up)
        short = {uri for uri, (kind, tracks) in releases.items() if kind == "single" and tracks < EP_TRACKS}
        names = {(item["title"], item["subtitle"]) for item in batch if item["uri"] in short}
        rows = history[history["album"].isin([title for title, _ in names])]
        rows = rows.assign(under=SpotifyStreamingHistory.album_artist(rows))[["album", "under", "uri"]].dropna().drop_duplicates()
        tracks = [(uri, (album, under)) for album, under, uri in rows.itertuples(index=False) if (album, under) in names and uri not in short]
        others = _releases([uri for uri, _ in tracks], look_up)
        on_album = {name for uri, name in tracks if others.get(uri, ["single"])[0] != "single"}
        kept += [item for item in batch if item["uri"] not in short or (item["title"], item["subtitle"]) in on_album]
        if len(kept) >= n:
            break
    return kept[:n]


def _first_plays(history, items, column, listed_under):
    """{(name, artist): "1 May 2023"}: the UK date each of these top_items was first played."""
    rows = history[history[column].isin([item["title"] for item in items])]
    first = rows["ts"].groupby([rows[column], listed_under(rows)]).min()
    days = {key: pd.Timestamp(ts).tz_convert(dashboard_stats.UK_TZ) for key, ts in first.items()}
    return {key: f"{day.day} {day:%B %Y}" for key, day in days.items()}


def box_records(history, kind, n=None, year="all", look_up=missing_covers.look_up):
    """The records in the "albums" or "songs" box for a year (or "all"), most played first: [{"rank", "title", "artist",
    "plays", "first_played", "cover" (url or None), "link" (Spotify page or None), "uri" (what to
    play: the album's, or the song's; or None)}]. "plays" are that year's, "first_played" is the
    first ever. Singles are left out of the albums. Asks Spotify only for what isn't
    saved yet; without Spotify covers stay None."""
    if history.empty:
        return []
    size, column, listed_under = BOXES[kind]
    if kind == "albums":
        items = albums_only(history, year, n or size, look_up)
    else:
        items = dashboard_stats.top_items(history, kind, year, n or size)
    uris = [item["uri"] for item in items if item["uri"]]
    covers = spotify_lookup.cached_track_covers(uris)
    missing = [uri for uri in uris if uri not in covers]
    if missing:
        covers.update(look_up("tracks", missing) or {})
    playable = spotify_lookup.cached_album_uris(uris) if kind == "albums" else {uri: uri for uri in uris}
    first = _first_plays(history, items, column, listed_under)
    return [{"rank": rank, "title": item["title"], "artist": item["subtitle"], "plays": item["count"],
             "first_played": first[(item["title"], item["subtitle"])],
             "cover": covers.get(item["uri"]),
             "link": spotify_lookup.uri_to_link(playable[item["uri"]]) if item["uri"] in playable else None,
             "uri": playable.get(item["uri"])}
            for rank, item in enumerate(items, start=1)]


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

    @app.get("/room/tracks.json")
    def room_tracks(album: str):
        return tracklist(album)
