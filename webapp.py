import os
import secrets
import tempfile
from pathlib import Path

from fastapi.responses import RedirectResponse
from nicegui import app, run, ui

import albums
import export_upload
import mcp_server
import results
import room
import share_image
import SpotifyStreamingHistory
from charts import streams_chart
from dashboard import build_dashboard
from export import results_to_csv
from main import average_image, cover_to_rgb, download_covers, optional_spotify_client
from results import LOOKUP_ERRORS, spotify_error_message
from spotify_lookup import artist_details, track_details, uri_to_link
from SpotifyStreamingHistory import available_years

# Artist names, most played first, for the "Ignore artists" box. Rebuilt only when the
# history changes (load_history returns the same object until then), so an upload
# shows up without a restart and page loads stay fast.
_artists_cache = {"history": None, "names": []}


def current_artists():
    history = SpotifyStreamingHistory.load_history()
    if _artists_cache["history"] is not history:
        _artists_cache["names"] = history["artist"].value_counts().index.tolist()
        _artists_cache["history"] = history
    return _artists_cache["names"]


# Each browser keeps its own results in app.storage.user, so two people using
# the app at once don't overwrite each other's results.
# Spotify API Client initilisation
# None when .env has no Spotify app credentials: the app then works without covers,
# photos and playlists. No login happens here (see optional_spotify_client).
sp = optional_spotify_client()
# Largest top-N list the form allows
MAX_RANGE = 100


# Serve assets/ (logo, style.css) and load the stylesheet on every page
app.add_static_files("/assets", "assets")
mcp_server.attach(app)  # MCP endpoint at /mcp (this machine only)
room.attach(app)  # the 3D record room at /room
app.on_startup(albums.learn_types_in_background)  # which releases are singles; no page waits for it
ui.add_head_html('<link rel="stylesheet" href="/assets/style.css">', shared=True)

# Full width on phones, half width from the md breakpoint (768 px) up
CARD_CLASSES = ("w-full md:w-1/2 bg-[#121212] text-white mb-3 p-3 border border-[#1DB95433] "
                "hover:bg-[#1DB95422] transition")


def result_card(rank, title, streams, link, image=None, subtitle=None, round_image=False):
    """One ranked result: cover/photo, rank, title, optional subtitle (the artist),
    stream count, and a Go To Spotify button. Used for artists, songs and albums."""
    with ui.card().classes(CARD_CLASSES):
        # wrap=False keeps everything on one line; long names truncate instead
        with ui.row(wrap=False).classes("items-center gap-3 md:gap-4 w-full"):
            if image:
                ui.image(image).classes("w-14 h-14 shrink-0 " + ("rounded-full" if round_image else "rounded"))
            ui.label(str(rank)).classes("text-xl font-bold text-[#1DB954] w-8 shrink-0 text-center")
            # title and artist: stacked on phones, side by side from md up
            with ui.element("div").classes("flex flex-col md:flex-row md:items-center md:gap-4 "
                                           "min-w-0 flex-1 md:flex-none"):
                ui.label(title).classes("font-bold text-[#1DB954] truncate w-full md:w-40")
                if subtitle:
                    ui.label(subtitle).classes("opacity-80 truncate w-full md:w-32")
            ui.label(f"{streams} streams").classes("opacity-60 ml-auto shrink-0 whitespace-nowrap")
        if link and link != "#":  # no link (e.g. no Spotify login): no dead button
            with ui.link(target=link, new_tab=True).classes("no-underline").style("color:white"):
                ui.button("Go To Spotify", color="#1DB954")


def get_collage(covers):
    """Average of the given cover URLs, as a PIL image for display in the browser."""
    return average_image([cover_to_rgb(img) for img in download_covers(covers)])


def collage_button(covers, what):
    """A Generate Collage button and its dialog, for the given cover URLs.
    what: "songs" or "albums", for the message when there are no covers."""
    with ui.dialog() as dialog, ui.card().style('width: 600px; max-width: none'):
        ui.label("Generated Collage")
        collage = ui.image().classes("w-full")

    async def show_collage():
        # Built only when asked for, and shown in the browser rather than on the server
        if not covers:
            ui.notify(f"None of these {what} have cover art.", type="warning")
            return
        button.props("loading")
        try:
            # downloading the covers is slow, so it runs in a worker thread
            image = await run.io_bound(get_collage, covers)
        except LOOKUP_ERRORS as error:
            ui.notify(f"Couldn't build the collage: {spotify_error_message(error)}", type="negative", multi_line=True)
            return
        finally:
            button.props(remove="loading")
        collage.set_source(image)
        dialog.open()

    button = ui.button("Generate Collage", on_click=show_collage, color="#1DB954")


def upload_control(go_to):
    """A zip upload box for the Spotify export. On success the history is rebuilt (in a
    worker thread) and the browser goes to `go_to`, so years and artists are fresh."""
    async def handle_upload(event):
        notice = ui.notification("Unpacking your export…", spinner=True, timeout=None, type="ongoing")
        handle, zip_path = tempfile.mkstemp(suffix=".zip")
        os.close(handle)
        try:
            await event.file.save(zip_path)  # to disk: exports can be hundreds of MB
            count = await run.io_bound(export_upload.extract_history_zip, zip_path,
                                       SpotifyStreamingHistory.HISTORY_BASE_DIR)
            notice.message = "Reading your history…"
            await run.io_bound(SpotifyStreamingHistory.load_history)  # builds the cache now
        except (ValueError, OSError) as error:  # not a zip, no history files, or unreadable JSON
            notice.dismiss()
            ui.notify(f"Upload failed: {error}", type="negative", multi_line=True)
            return
        finally:
            os.unlink(zip_path)
            upload.reset()
        notice.dismiss()
        # Shown by the page we go to (a notify here would vanish with the navigation)
        app.storage.user["flash"] = f"Export loaded: {count} history file{'s' if count != 1 else ''}."
        ui.navigate.to(go_to)

    upload = ui.upload(label="Upload your Spotify export (.zip)", auto_upload=True, max_files=1,
                       max_file_size=1_000_000_000, on_upload=handle_upload
                       ).props('accept=".zip"').classes("w-72")
    return upload


def show_flash():
    """Show (once) a message left for this page, e.g. after an upload."""
    message = app.storage.user.pop("flash", None)
    if message:
        ui.notify(message, type="positive", timeout=6000)


def upload_screen():
    """First run: no export yet, so offer the upload instead of the app."""
    with ui.column().classes("items-center justify-center w-full mt-16 gap-4"):
        ui.label("Welcome to Spotify Streaming History").classes("text-3xl font-bold text-center")
        ui.label("Upload your Spotify data export to get started.").classes("opacity-80")
        upload_control("/")
        with ui.column().classes("items-center gap-0 opacity-70 text-sm text-center max-w-md"):
            ui.label("Don't have it yet? On spotify.com open Account > Privacy settings, "
                     "tick 'Extended streaming history' and request the data.")
            ui.label("Spotify emails a zip link in a few days; upload that zip here.")


# Welcome screen; Start opens the dashboard
@ui.page('/')
def home_page(start: bool = False):
    """Old /?start=true links (Back from results before the dashboard) go to the dashboard."""
    if start:
        return RedirectResponse("/dashboard")
    show_flash()
    if not SpotifyStreamingHistory.has_history():
        upload_screen()
        return
    welcome = ui.column().classes(
        "items-center justify-center w-full h-full absolute top-0 left-0 "
        "transition-all duration-700 opacity-0"
    )
    with welcome:
        ui.label("Welcome to Spotify Streaming History").classes("text-3xl font-bold text-center")
        stats = SpotifyStreamingHistory.summary_stats()
        years = (f"{stats['first_year']}–{stats['last_year']}"
                 if stats["first_year"] != stats["last_year"] else str(stats["first_year"]))
        with ui.row().classes("justify-center gap-4 my-4"):
            for value, label in [(f"{stats['streams']:,}", "streams"),
                                 (f"{stats['hours']:,}", "hours listened"),
                                 (years, "years"),
                                 (f"{stats['artists']:,}", "artists")]:
                with ui.column().classes("items-center gap-0 min-w-[7rem]"):
                    ui.label(value).classes("text-2xl font-bold text-[#1DB954]")
                    ui.label(label).classes("text-sm opacity-80")
        ui.button("Start", on_click=lambda: ui.navigate.to('/dashboard'), color="#1DB954")
    welcome.classes(remove="opacity-0")


@ui.page('/dashboard')
async def dashboard_page():
    show_flash()
    if not SpotifyStreamingHistory.has_history():
        upload_screen()
        return
    await build_dashboard(upload_control)


# The top-list form
@ui.page('/top-list')
def top_list_page():
    show_flash()
    if not SpotifyStreamingHistory.has_history():
        upload_screen()
        return
    # Choices from the last run in this browser, so Back keeps them. Values no longer
    # offered (e.g. a year gone from the export) are dropped.
    saved = app.storage.user.get("form", {})
    data_types = ["Albums", "Artists", "Songs"]
    year_options = available_years() + ["all"]
    ARTISTS = current_artists()
    #Stream ingestion code
    async def streamsSetup():
        type_ = dataOption.value
        year = yearOption.value
        playlist = playlistOption.value
        ignore = ignoreOption.value or []
        only_artist = artistOption.value or None
        # ui.number gives a float, or None when the box is empty
        range_ = int(rangeOption.value) if rangeOption.value is not None else 0
        if not type_ or year is None or not 1 <= range_ <= MAX_RANGE:
            ui.notify(f"Choose a data type and year, and a range from 1 to {MAX_RANGE}.", type="warning")
            return

        read_button.props("loading")  # spinner on the button, and it can't be clicked again
        try:
            # runs in a worker thread, so other tabs and this page keep working meanwhile
            result_data, result_type, playlist_info = await run.io_bound(
                results.build_results, sp, type_, year, range_, playlist, ignore, only_artist)
        except LOOKUP_ERRORS as error:  # tell the user instead of failing silently
            ui.notify(f"Couldn't get your results: {spotify_error_message(error)}", type="negative", multi_line=True)
            return
        finally:
            read_button.props(remove="loading")

        app.storage.user["result_data"] = result_data
        app.storage.user["result_type"] = result_type
        app.storage.user["playlist_info"] = playlist_info
        # Playlist is left out on purpose: rerunning with it still ticked would make a duplicate.
        app.storage.user["form"] = {"type": type_, "year": year, "range": range_, "ignore": ignore,
                                    "artist": only_artist}
        ui.navigate.to('/results')


    with ui.column().classes("items-center justify-center w-full mt-8"):
        ui.image("assets/Spotify Logo.png").classes("w-24 mb-2")
        ui.label("Spotify Streaming History").classes("text-xl font-bold mb-4")

        with ui.column().classes("items-center w-full"):
            dataOption = ui.select(data_types, label="Data Type",
                                   value=saved.get("type") if saved.get("type") in data_types else None
                                   ).classes("w-64")
            yearOption = ui.select(year_options, label="Year",
                                   value=saved.get("year") if saved.get("year") in year_options else None
                                   ).classes("w-64")
            # precision=0 keeps it a whole number; min/max clamp it when the box loses focus
            rangeOption = ui.number(label="Range", value=saved.get("range", 10), min=1, max=MAX_RANGE, step=1,
                                    precision=0).classes("w-64")
            # optional: top songs/albums of just this artist (type to search)
            artistOption = ui.select(ARTISTS, label="Only this artist (songs/albums)", with_input=True,
                                     clearable=True,
                                     value=saved.get("artist") if saved.get("artist") in ARTISTS else None
                                     ).classes("w-64")
            # type to search; picked artists show as chips
            ignoreOption = ui.select(ARTISTS, label="Ignore artists", multiple=True, with_input=True,
                                     clearable=True,
                                     value=[name for name in saved.get("ignore", []) if name in ARTISTS]
                                     ).props("use-chips").classes("w-64")
            playlistOption = ui.checkbox("Create a Playlist?",value=False).classes("w-64")
            if sp is None:
                playlistOption.disable()
                ui.label("Playlists need a Spotify app in .env (see README).").classes(
                    "w-64 text-xs opacity-70 -mt-2")

            read_button = ui.button("Read in Streams", on_click=streamsSetup, color="#1DB954")
            ui.button("When did I first play…?", on_click=lambda: ui.navigate.to('/first-played'),
                      color="#1DB954").props("flat")
            ui.button("Back", on_click=lambda: ui.navigate.to('/dashboard'), color="#1DB954").props("flat")


# Results page initialisation
@ui.page('/results')
async def results_page():
    RESULT_DATA = app.storage.user.get("result_data", [])
    RESULT_TYPE = app.storage.user.get("result_type", "")

    # Nothing to show: opened directly, after a restart, or a year with no streams
    if not RESULT_DATA:
        with ui.column().classes("items-center w-full mt-16 gap-4"):
            ui.label("No results yet").classes("text-2xl font-bold")
            ui.label("Pick a data type, year and range to see your top list.").classes("opacity-70")
            ui.button("Back", on_click=lambda: ui.navigate.to('/dashboard'), color="#1DB954")
        return

    # Send the page first with a spinner, then do the Spotify lookups in a worker thread.
    loading = ui.spinner(size="lg", color="#1DB954")
    await ui.context.client.connected()
    # All Spotify lookups for the page happen up front: tracks in batches of 50, artists in
    # parallel, and anything looked up before comes straight from the cache.
    try:
        tracks = {}
        artist_info = {artist: {"image": None, "uri": None} for (artist, _) in RESULT_DATA
                       } if RESULT_TYPE == "artists" else {}
        if sp is None:
            pass  # no Spotify: cards without covers or photos
        elif RESULT_TYPE in ("songs", "albums"):
            tracks = await run.io_bound(track_details, sp, [uri for ((_, _, uri), _) in RESULT_DATA])
        elif RESULT_TYPE == "artists":
            artist_info = await run.io_bound(artist_details, sp, [artist for (artist, _) in RESULT_DATA])
    except LOOKUP_ERRORS as error:  # still show the list, just without covers or photos
        tracks = {}
        artist_info = {artist: {"image": None, "uri": None} for (artist, _) in RESULT_DATA
                       } if RESULT_TYPE == "artists" else {}
        ui.notify(f"Couldn't load covers from Spotify: {spotify_error_message(error)}",
                  type="warning", multi_line=True, timeout=0, close_button=True)
    loading.delete()

    # Playlist made (or failed) on the form page: say so, with a link to open it
    playlist_info = app.storage.user.pop("playlist_info", None)
    if playlist_info and playlist_info.get("url"):
        with ui.row().classes("items-center gap-2 p-3 rounded bg-[#1DB95422] mb-3"):
            ui.label("Playlist created.")
            ui.link("Open it on Spotify", playlist_info["url"], new_tab=True).classes("text-[#1DB954] font-bold")
    elif playlist_info:
        ui.notify(f"Couldn't create the playlist: {playlist_info['error']}", type="negative", multi_line=True)

    # Album cover for a track, from the batched lookup
    def get_album_cover(track_uri):
        return tracks.get(track_uri, {}).get("cover")
    # Returns the album uri when given a spotify track uri
    def get_album_uri_from_track(track_uri):
        return tracks.get(track_uri, {}).get("album_uri")

    # Chart of stream counts above the cards; the expansion lets the user hide it
    if RESULT_TYPE == "artists":
        entries = [(artist, "", streams) for artist, streams in RESULT_DATA]
    else:
        entries = [(name, artist, streams) for (name, artist, _), streams in RESULT_DATA]
    options, height = streams_chart(entries)
    with ui.expansion("Chart", icon="bar_chart", value=True).classes("w-full md:w-3/4 mb-3"):
        ui.echart(options).classes("w-full").style(f"height: {height}px")

    links = []  # each entry's Spotify link, for the CSV download
    cover_urls = []  # each entry's cover/photo URL (or None), for the share image
    # --- ARTISTS MODE ---
    if RESULT_TYPE == "artists":
        ui.label("Top Artists")
        with ui.row().classes("flex-wrap gap-0 justify-center"):
            for i, (artist, streams) in enumerate(RESULT_DATA, start=1):
                info = artist_info[artist]
                links.append(uri_to_link(info["uri"]))
                cover_urls.append(info["image"])
                result_card(i, artist, streams, links[-1], image=info["image"], round_image=True)
    # --- SONGS MODE ---
    elif RESULT_TYPE == "songs":
        album_covers = []
        for i, ((song, artist, uri), streams) in enumerate(RESULT_DATA, start=1):
            cover_url = get_album_cover(uri)
            link = uri_to_link(uri)
            if cover_url:
                album_covers.append(cover_url)
            links.append(link)
            cover_urls.append(cover_url)
            result_card(i, song, streams, link, image=cover_url, subtitle=artist)
        if sp is not None:
            collage_button(album_covers, "songs")
    # --- ALBUMS MODE ---
    elif RESULT_TYPE == "albums":
        album_covers = []
        for i, ((album, artist, uri), streams) in enumerate(RESULT_DATA, start=1):
            album_link = uri_to_link(get_album_uri_from_track(uri))
            links.append(album_link)
            cover_url = get_album_cover(uri)
            cover_urls.append(cover_url)
            if cover_url:
                album_covers.append(cover_url)
            result_card(i, album, streams, album_link, image=cover_url, subtitle=artist)
        if sp is not None:
            collage_button(album_covers, "albums")
    def download_csv():
        year = app.storage.user.get("form", {}).get("year", "")
        ui.download.content(results_to_csv(RESULT_TYPE, RESULT_DATA, links),
                            f"top_{len(RESULT_DATA)}_{RESULT_TYPE}_{year}.csv", "text/csv")

    async def download_share_image():
        year = app.storage.user.get("form", {}).get("year", "")
        top = RESULT_DATA[:10]
        if RESULT_TYPE == "artists":
            rows = [(i, artist, "", streams) for i, (artist, streams) in enumerate(top, start=1)]
        else:
            rows = [(i, name, artist, streams) for i, ((name, artist, _), streams) in enumerate(top, start=1)]
        when = "All Time" if year == "all" else str(year)
        title = f"My Top {len(top)} {RESULT_TYPE.capitalize()} · {when}"
        share_button.props("loading")
        try:
            # downloading covers and drawing are slow, so they run in a worker thread
            def build():
                covers = share_image.fetch_covers(cover_urls[:10])
                return share_image.build_share_image(title, "My Spotify listening", rows, covers,
                                                     round_covers=RESULT_TYPE == "artists")
            data = await run.io_bound(build)
        finally:
            share_button.props(remove="loading")
        ui.download.content(data, f"top_{len(top)}_{RESULT_TYPE}_{year}.png", "image/png")

    with ui.row().classes("gap-2"):
        ui.button("Download CSV", on_click=download_csv, color="#1DB954")
        share_button = ui.button("Share image", on_click=download_share_image, color="#1DB954")
        ui.button("Back", on_click=lambda: ui.navigate.to('/dashboard'), color="#1DB954")


# "When did I first play this?" search
@ui.page('/first-played')
def first_played_page():
    searches = {"latest": 0}  # ignore answers to searches the user has already typed past

    async def search():
        searches["latest"] += 1
        this_search = searches["latest"]
        query = (search_box.value or "").strip()
        if not query:
            results_box.clear()
            return
        matches = await run.io_bound(SpotifyStreamingHistory.first_plays, query)
        if this_search != searches["latest"]:
            return
        results_box.clear()
        with results_box:
            if not matches:
                ui.label(f"Never played anything matching “{query}”.").classes("opacity-70")
            for name, by, first, plays, uri in matches:
                # the whole card opens the song on Spotify (when its URI is known)
                link = uri_to_link(uri)
                holder = (ui.link(target=link, new_tab=True).classes("no-underline text-white block")
                          if link != "#" else ui.element("div"))
                with holder, ui.card().classes(CARD_CLASSES.replace("md:w-1/2", "") +
                                               (" cursor-pointer" if link != "#" else "")):
                    with ui.row(wrap=False).classes("items-center w-full"):
                        with ui.column().classes("gap-0 min-w-0"):
                            ui.label(name).classes("font-bold text-[#1DB954]")
                            ui.label(by).classes("opacity-80")
                        if link != "#":
                            ui.icon("open_in_new").classes("ml-auto opacity-60")
                    # export timestamps are UTC
                    ui.label(f"First played {first:%d %b %Y, %H:%M} UTC · {plays} streams in total"
                             ).classes("opacity-70")

    with ui.column().classes("items-center w-full gap-4 mt-8"):
        ui.label("When did I first play…?").classes("text-2xl font-bold")
        # song and artist words in any order, e.g. "august taylor swift";
        # searches once typing pauses for 300 ms, not on every key
        search_box = ui.input(label="Song and/or artist", placeholder="e.g. august taylor swift",
                              on_change=search).props("debounce=300 clearable autofocus"
                                                      ).classes("w-full md:w-1/2")
        results_box = ui.column().classes("w-full md:w-1/2 gap-0")
        ui.button("Back", on_click=lambda: ui.navigate.to('/dashboard'), color="#1DB954")


# storage_secret signs the per-browser storage cookie. Set NICEGUI_STORAGE_SECRET in .env
# to keep sessions across restarts; otherwise a new random secret is used each run.
# PORT lets a second copy run alongside (e.g. for testing); default 8080.
# show=False: starting the app (or a reload on save) never opens a browser tab.
ui.run(title="Spotify Streaming History", favicon=Path(__file__).parent / "assets" / "Spotify Logo.png",
       dark=True, show=False, port=int(os.getenv("PORT", "8080")), storage_secret=os.getenv("NICEGUI_STORAGE_SECRET") or secrets.token_hex(32))