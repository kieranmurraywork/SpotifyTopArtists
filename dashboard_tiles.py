"""Dashboard sections built from tiles: top lists and records.

Each render_* function builds its UI inside the current NiceGUI container. The
dashboard clears the container and calls it again when the year changes. It may be a
plain function or async (the dashboard awaits it if needed). Slow work must use
run.io_bound so the page stays responsive.
"""
import asyncio

from nicegui import app, background_tasks, run, ui

import dashboard_stats
import missing_covers
import now_playing
import spotify_lookup
from albums import albums_only

GREEN = "#1DB954"
TOP_KINDS = [("artists", "Artists", "Artists"), ("songs", "Songs", "Songs"),
             ("albums", "Albums", "Albums")]  # (stats kind, heading, top-list form type)
TOP_LENGTHS = [10, 25, 50]
MAX_WAITS, MAX_WAIT_SECONDS = 3, 120  # when Spotify can't answer the picture lookups
_filling = asyncio.Lock()  # one cover lookup at a time, so changing the period fast can't pile them up


def see_more(form_type, year):
    """Open /top-list pre-filled with this type and year (nothing ignored, all artists)."""
    app.storage.user["form"] = {"type": form_type, "year": year, "range": 10,
                                "ignore": [], "artist": None}
    ui.navigate.to("/top-list")


def _top_rows(history, year, n):
    """[(heading, form type, items, [image url or None per item])] with up to n items each,
    using only cached covers/photos. Albums leave out singles and count their plays towards
    the album, as the record room does (albums.py): which ones are is asked of Spotify the first time (up to a second or so), then saved."""
    rows = []
    for kind, heading, form_type in TOP_KINDS:
        items = albums_only(history, year, n) if kind == "albums" else dashboard_stats.top_items(history, kind, year, n)
        if kind == "artists":
            images = spotify_lookup.cached_artist_images([item["title"] for item in items])
            pictures = [images.get(item["title"]) for item in items]
        else:
            covers = spotify_lookup.cached_track_covers([item["uri"] for item in items])
            pictures = [covers.get(item["uri"]) for item in items]
        rows.append((heading, form_type, items, pictures))
    return rows


def top_length(saved):
    """The remembered list length if it's still offered, else the shortest."""
    return saved if saved in TOP_LENGTHS else TOP_LENGTHS[0]


def _picture(url, rounded):
    if url:
        ui.image(url).classes(f"w-9 h-9 {rounded}")
    else:
        ui.element("div").classes(f"w-9 h-9 bg-[#282828] {rounded}")


def _top_row(rank, item, picture, rounded):
    """Draws the row; returns the element holding its picture, so it can be filled in later."""
    with ui.row().classes("w-full items-center no-wrap gap-2"):
        ui.label(str(rank)).classes("w-5 text-sm opacity-60 text-right flex-none")
        with ui.element("div").classes("w-9 h-9 flex-none") as holder:
            _picture(picture, rounded)
        with ui.column().classes("gap-0 min-w-0 grow"):
            ui.label(item["title"]).classes("text-sm truncate w-full")
            if item["subtitle"]:
                ui.label(item["subtitle"]).classes("text-xs opacity-60 truncate w-full")
        ui.label(f"{item['count']:,}").classes("text-sm font-bold flex-none")
    return holder


async def render_top(history, year):
    """Top artists, songs and albums side by side, with a 10 / 25 / 50 switch (remembered per
    browser) and 'See more' for each. Longer lists scroll inside the card. Counting all years
    takes over a second, so it runs off the event loop, once for the longest list; the switch
    only redraws. Missing pictures are looked up afterwards and appear as they arrive."""
    rows = await run.io_bound(_top_rows, history, year, TOP_LENGTHS[-1])
    shown = {"length": 0, "holders": {}, "filling": False}  # holders: {(list, position): (element, shape)}
    tried = set()

    def draw(length):
        lists.clear()
        shown.update(length=length, holders={})
        with lists:
            for list_index, (heading, form_type, items, pictures) in enumerate(rows):
                with ui.column().classes("w-full min-w-0 gap-1"):
                    with ui.row().classes("w-full items-center justify-between"):
                        ui.label(heading).classes(f"font-bold text-[{GREEN}]")
                        if not dashboard_stats.is_range(year):  # the top-list form only knows years
                            ui.button("See more", on_click=lambda t=form_type: see_more(t, year)
                                      ).props(f"flat dense no-caps size=sm color={GREEN}")
                    if not items:
                        ui.label("No plays in this period").classes("opacity-60 text-sm")
                    rounded = "rounded-full" if heading == "Artists" else "rounded"
                    with ui.element("div").classes(
                            "w-full flex flex-col flex-nowrap gap-1 max-h-[420px] overflow-y-auto overflow-x-hidden pr-2"):
                        for rank, (item, picture) in enumerate(zip(items[:length], pictures), start=1):
                            shown["holders"][list_index, rank - 1] = (_top_row(rank, item, picture, rounded), rounded)
        if not shown["filling"]:
            background_tasks.create(fill_pictures(), name="fill top-list pictures")

    def put_pictures(found):
        for list_index, (heading, _, items, pictures) in enumerate(rows):
            for position, item in enumerate(items):
                url = found.get(item["title"] if heading == "Artists" else item["uri"])
                if not url or pictures[position]:
                    continue
                pictures[position] = url
                if (list_index, position) in shown["holders"]:
                    holder, rounded = shown["holders"][list_index, position]
                    holder.clear()
                    with holder:
                        _picture(url, rounded)

    async def fill_pictures():
        """Look up the missing pictures of the rows on show, until there are none left or the
        lists are gone (another period was picked, or the page closed). After a failure it
        waits as long as Spotify needs and carries on, up to MAX_WAITS times."""
        shown["filling"] = True
        waits = 0
        try:
            while True:
                async with _filling:
                    batch = None if lists.is_deleted else missing_covers.next_batch(rows, shown["length"], tried)
                    if batch is None:
                        return
                    found = await run.io_bound(missing_covers.look_up, *batch)
                    if lists.is_deleted:
                        return
                    if found is not None:
                        tried.update(batch[1])
                        put_pictures(found)
                        if batch[0] == "artists":
                            await asyncio.sleep(missing_covers.SECONDS_BETWEEN_ARTIST_BATCHES)
                        continue
                wait = missing_covers.pause_left()
                waits += 1
                if not 0 < wait <= MAX_WAIT_SECONDS or waits > MAX_WAITS:
                    return  # no Spotify login, or it asked for a long break: keep the grey squares
                await asyncio.sleep(wait)
        finally:
            shown["filling"] = False

    def pick_length(event):
        app.storage.user["top_length"] = event.value
        draw(event.value)

    length = top_length(app.storage.user.get("top_length"))
    ui.toggle(TOP_LENGTHS, value=length, on_change=pick_length).props(
        "dense no-caps toggle-color=green-6 text-color=grey-5").classes("-mt-1")
    lists = ui.element("div").classes("grid grid-cols-1 md:grid-cols-3 gap-6 w-full")
    draw(length)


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
        ui.label("No plays in this period").classes("opacity-60")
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

# Browser-side ticker: between updates it moves the time and bar on by itself every 250 ms
# (no extra Spotify calls); each update re-syncs it. Defined once per page.
_TICKER_JS = """
window.nowPlayingSync = window.nowPlayingSync || (() => {
    const cards = {};
    const show = (ms) => { const s = Math.floor(ms / 1000); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
    setInterval(() => {
        for (const key in cards) {
            const c = cards[key];
            const fill = document.getElementById('c' + c.fill), time = document.getElementById('c' + c.time);
            if (!fill || !time) {  // not drawn yet, or replaced: give it a few seconds, then drop it
                if (Date.now() - c.at > 3000) delete cards[key];
                continue;
            }
            const ms = Math.min(c.progress + (c.playing ? Date.now() - c.at : 0), c.duration || 0);
            fill.style.width = (c.duration ? 100 * ms / c.duration : 0) + '%';
            time.textContent = show(ms);
        }
    }, 250);
    return (key, state) => { cards[key] = {...state, at: Date.now()}; };
})();
"""


async def render_now_playing(card):
    """Fill `card` with what's playing now and refresh it every few seconds. The card is
    hidden when Spotify isn't set up or the saved login lacks the permission."""
    card.set_visibility(False)
    body = ui.row().classes("w-full items-center no-wrap gap-3")
    last = {"key": None}
    parts = {}  # the time label and bar fill of the current song, for the ticker

    def _sync(state):
        if state and state["title"] and parts:
            ui.run_javascript(_TICKER_JS + f"window.nowPlayingSync({card.id}, {{fill: {parts['fill'].id}, "
                              f"time: {parts['time'].id}, progress: {int(state['progress_ms'])}, "
                              f"duration: {int(state['duration_ms'])}, playing: {str(state['is_playing']).lower()}}});")

    async def refresh():
        state = await run.io_bound(now_playing.current)
        card.set_visibility(state != now_playing.NOT_AVAILABLE)
        if state == now_playing.NOT_AVAILABLE:
            return
        key = None if state is None else (state["uri"], state["is_playing"], bool(state["title"]))
        if key == last["key"]:
            _sync(state)  # same song and state: just re-sync the ticker's position
            return
        last["key"] = key
        parts.clear()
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
                    parts["time"] = ui.label(now_playing.progress_text(state["progress_ms"])).classes(
                        "text-xs opacity-60 w-9 text-right")
                    with ui.element("div").classes("grow h-1 rounded bg-[#404040] overflow-hidden"):
                        parts["fill"] = ui.element("div").classes(f"h-full rounded bg-[{GREEN}]").style(
                            f"width: {100 * min(fraction, 1):.2f}%")
                    ui.label(now_playing.progress_text(state["duration_ms"])).classes("text-xs opacity-60")
            with ui.column().classes("items-end gap-0 flex-none"):
                ui.label("Playing" if state["is_playing"] else "Paused").classes(
                    f"text-xs font-bold {'text-[' + GREEN + ']' if state['is_playing'] else 'opacity-60'}")
                if state["device"]:
                    ui.label(state["device"]).classes("text-xs opacity-60")
        _sync(state)

    ui.timer(NOW_PLAYING_SECONDS, refresh)
    await refresh()
