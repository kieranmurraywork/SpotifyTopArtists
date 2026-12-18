"""Dashboard sections built from tiles: top lists and records.

Each render_* function builds its UI inside the current NiceGUI container. The
dashboard clears the container and calls it again when the year changes. It may be a
plain function or async (the dashboard awaits it if needed). Slow work must use
run.io_bound so the page stays responsive.
"""
from nicegui import app, run, ui

import dashboard_stats
import now_playing
import spotify_lookup

GREEN = "#1DB954"
TOP_KINDS = [("artists", "Artists", "Artists"), ("songs", "Songs", "Songs"),
             ("albums", "Albums", "Albums")]  # (stats kind, heading, top-list form type)


def see_more(form_type, year):
    """Open /top-list pre-filled with this type and year (nothing ignored, all artists)."""
    app.storage.user["form"] = {"type": form_type, "year": year, "range": 10,
                                "ignore": [], "artist": None}
    ui.navigate.to("/top-list")


def _top_rows(history, year):
    """[(heading, form type, items, [image url or None per item])] using only cached covers/photos."""
    rows = []
    for kind, heading, form_type in TOP_KINDS:
        items = dashboard_stats.top_items(history, kind, year)
        if kind == "artists":
            images = spotify_lookup.cached_artist_images([item["title"] for item in items])
            pictures = [images.get(item["title"]) for item in items]
        else:
            covers = spotify_lookup.cached_track_covers([item["uri"] for item in items])
            pictures = [covers.get(item["uri"]) for item in items]
        rows.append((heading, form_type, items, pictures))
    return rows


async def render_top(history, year):
    """Top 5 artists, songs and albums for the year, with 'See more' for each.
    Counting all years takes over a second, so it runs off the event loop."""
    for heading, form_type, items, pictures in await run.io_bound(_top_rows, history, year):
        with ui.column().classes("w-full gap-1"):
            with ui.row().classes("w-full items-center justify-between"):
                ui.label(heading).classes(f"font-bold text-[{GREEN}]")
                ui.button("See more", on_click=lambda t=form_type: see_more(t, year)
                          ).props(f"flat dense no-caps size=sm color={GREEN}")
            if not items:
                ui.label("No streams this year").classes("opacity-60 text-sm")
            for rank, item in enumerate(items, start=1):
                with ui.row().classes("w-full items-center no-wrap gap-2"):
                    ui.label(str(rank)).classes("w-4 text-sm opacity-60 text-right")
                    picture = pictures[rank - 1]
                    rounded = "rounded-full" if heading == "Artists" else "rounded"
                    if picture:
                        ui.image(picture).classes(f"w-9 h-9 flex-none {rounded}")
                    else:
                        ui.element("div").classes(f"w-9 h-9 flex-none bg-[#282828] {rounded}")
                    with ui.column().classes("gap-0 min-w-0 grow"):
                        ui.label(item["title"]).classes("text-sm truncate w-full")
                        if item["subtitle"]:
                            ui.label(item["subtitle"]).classes("text-xs opacity-60 truncate w-full")
                    ui.label(f"{item['count']:,}").classes("text-sm font-bold flex-none")


def _date_text(day):
    return f"{day:%a} {day.day} {day:%b %Y}"


def _record_tile(label, value, detail):
    with ui.column().classes("w-full gap-0 py-1"):
        ui.label(label).classes("text-xs opacity-70 uppercase")
        ui.label(value).classes(f"text-lg font-bold text-[{GREEN}]")
        ui.label(detail).classes("text-sm opacity-80")


async def render_records(history, year):
    """Busiest day, longest streak and most-played song in a day (UK local dates)."""
    found = await run.io_bound(dashboard_stats.records, history, year)
    if found["busiest_day"] is None:
        ui.label("No streams this year").classes("opacity-60")
        return
    day, streams = found["busiest_day"]
    _record_tile("Busiest day", f"{streams:,} streams", _date_text(day))
    start, end, length = found["streak"]
    _record_tile("Longest streak", f"{length:,} day{'s' if length != 1 else ''} in a row",
                 f"{_date_text(start)} to {_date_text(end)}" if length > 1 else _date_text(start))
    song, artist, day, plays = found["song_day"]
    _record_tile("Most-played song in a day", f"{plays:,} plays",
                 f"{song} by {artist}, {_date_text(day)}")


def _recent_rows(history):
    """[(item, cover url or None, when label)] for the 10 latest streams, cached covers only."""
    items = dashboard_stats.recent_items(history)
    covers = spotify_lookup.cached_track_covers([item["uri"] for item in items if item["uri"]])
    return [(item, covers.get(item["uri"]), dashboard_stats.when_label(item["ts"])) for item in items]


async def render_recent(history):
    """The 10 most recently played songs, newest first (ignores the year picker)."""
    rows = await run.io_bound(_recent_rows, history)
    ui.label("Updates hourly from Spotify").classes("text-xs opacity-60 -mt-2")
    if not rows:
        ui.label("No streams yet").classes("opacity-60 text-sm")
    with ui.element("div").classes("grid grid-cols-1 md:grid-cols-2 md:grid-flow-col md:grid-rows-5 gap-x-6 gap-y-1 w-full"):
        for item, cover, when in rows:
            with ui.row().classes("w-full items-center no-wrap gap-2"):
                if cover:
                    ui.image(cover).classes("w-9 h-9 flex-none rounded")
                else:
                    ui.element("div").classes("w-9 h-9 flex-none bg-[#282828] rounded")
                with ui.column().classes("gap-0 min-w-0 grow"):
                    link = spotify_lookup.uri_to_link(item["uri"])
                    if link != "#":
                        ui.link(item["song"], link, new_tab=True).classes(
                            "text-sm truncate w-full text-white no-underline hover:underline")
                    else:
                        ui.label(item["song"]).classes("text-sm truncate w-full")
                    ui.label(item["artist"]).classes("text-xs opacity-60 truncate w-full")
                ui.label(when).classes("text-xs opacity-80 flex-none")


NOW_PLAYING_SECONDS = 5  # how often the card asks for the current song (shared between tabs)


async def render_now_playing(card):
    """Fill `card` with what's playing now and refresh it every few seconds. The card is
    hidden when Spotify isn't set up or the saved login lacks the permission."""
    card.set_visibility(False)
    body = ui.row().classes("w-full items-center no-wrap gap-3")
    last = {"key": None}

    async def refresh():
        state = await run.io_bound(now_playing.current)
        card.set_visibility(state != now_playing.NOT_AVAILABLE)
        if state == now_playing.NOT_AVAILABLE:
            return
        key = None if state is None else (state["uri"], state["is_playing"], state["progress_ms"] // 1000)
        if key == last["key"]:
            return
        last["key"] = key
        body.clear()
        with body:
            if state is None or not state["title"]:
                ui.element("div").classes("w-14 h-14 flex-none bg-[#282828] rounded")
                text = "Nothing playing" if state is None else "Advert or private session"
                ui.label(text).classes("opacity-60")
                return
            if state["cover"]:
                ui.image(state["cover"]).classes("w-14 h-14 flex-none rounded")
            else:
                ui.element("div").classes("w-14 h-14 flex-none bg-[#282828] rounded")
            with ui.column().classes("gap-0 min-w-0 grow"):
                link = spotify_lookup.uri_to_link(state["uri"])
                if link != "#":
                    ui.link(state["title"], link, new_tab=True).classes(
                        "font-bold truncate w-full text-white no-underline hover:underline")
                else:
                    ui.label(state["title"]).classes("font-bold truncate w-full")
                ui.label(state["artist"] or "").classes("text-sm opacity-70 truncate w-full")
                fraction = state["progress_ms"] / state["duration_ms"] if state["duration_ms"] else 0
                with ui.row().classes("w-full items-center no-wrap gap-2"):
                    ui.label(now_playing.progress_text(state["progress_ms"])).classes("text-xs opacity-60")
                    ui.linear_progress(value=min(fraction, 1), show_value=False, color="green-6"
                                       ).props("rounded track-color=grey-9").classes("grow")
                    ui.label(now_playing.progress_text(state["duration_ms"])).classes("text-xs opacity-60")
            with ui.column().classes("items-end gap-0 flex-none"):
                ui.label("Playing" if state["is_playing"] else "Paused").classes(
                    f"text-xs font-bold {'text-[' + GREEN + ']' if state['is_playing'] else 'opacity-60'}")
                if state["device"]:
                    ui.label(state["device"]).classes("text-xs opacity-60")

    ui.timer(NOW_PLAYING_SECONDS, refresh)
    await refresh()
