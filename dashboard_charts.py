"""Dashboard sections built from charts: plays per month and the listening clock.

Each render_* function builds its UI inside the current NiceGUI container. The
dashboard clears the container and calls it again when the year changes. It may be a
plain function or async (the dashboard awaits it if needed). Chart options come from
charts.py.
"""
import calendar
from datetime import date

from nicegui import app, run, ui

import charts
import dashboard_stats
from spotify_lookup import uri_to_link

GREEN = "#1DB954"

VIEWS = {"Month": (charts.monthly_counts, charts.months_chart),
         "Day": (charts.daily_counts, charts.days_chart)}


SHORT_RANGE_DAYS = 62  # date ranges up to about two months open on the Day view


def opening_view(year, saved):
    """The view the chart opens on: the remembered one, or Day for a short date range (where
    months would be only one to three bars)."""
    if dashboard_stats.is_range(year):
        start, end = (date.fromisoformat(day) for day in year)
        if (end - start).days < SHORT_RANGE_DAYS:
            return "Day"
    return saved if saved in VIEWS else "Month"


def _chart_options(history, year, view):
    """(options, height, period key per bar): "YYYY-MM" for months, "YYYY-MM-DD" for days."""
    counts, chart = VIEWS[view]
    rows = counts(history, year)
    options, height = chart(rows)
    return options, height, [key for key, _, _ in rows]


def _plays_link(text, uri, classes):
    link = uri_to_link(uri)
    if link != "#":
        ui.link(text, link, new_tab=True).classes(classes + " text-white no-underline hover:underline")
    else:
        ui.label(text).classes(classes)


def _heading(title, streams, hours):
    ui.label(title).classes("text-lg font-bold")
    ui.label(f"{streams:,} stream{'s' if streams != 1 else ''} · {hours:,} hours").classes(
        f"text-sm text-[{GREEN}] -mt-1")


def _day_panel(day):
    _heading(charts.day_label(day["day"]), day["streams"], day["hours"])
    if not day["plays"]:
        ui.label("No plays").classes("opacity-60")
        return
    with ui.element("div").classes("w-full max-h-[60vh] overflow-y-auto overflow-x-hidden pr-2"):
        for play in day["plays"]:
            with ui.row().classes("w-full items-center no-wrap gap-3 py-0.5"):
                ui.label(play["time"]).classes("text-xs opacity-70 w-10 flex-none")
                with ui.column().classes("gap-0 min-w-0 grow"):
                    _plays_link(play["song"], play["uri"], "text-sm truncate w-full")
                    ui.label(play["artist"]).classes("text-xs opacity-60 truncate w-full")


def _month_panel(month):
    stamp = month["month"]
    _heading(f"{calendar.month_name[int(stamp[5:])]} {stamp[:4]}", month["streams"], month["hours"])
    if not month["streams"]:
        ui.label("No plays").classes("opacity-60")
        return
    with ui.element("div").classes("w-full max-h-[60vh] overflow-y-auto overflow-x-hidden pr-2"):
        for heading, items in (("Top songs", month["top_songs"]), ("Top artists", month["top_artists"])):
            ui.label(heading).classes(f"font-bold text-[{GREEN}] mt-2")
            for rank, item in enumerate(items, start=1):
                with ui.row().classes("w-full items-center no-wrap gap-2"):
                    ui.label(str(rank)).classes("w-4 text-sm opacity-60 text-right flex-none")
                    with ui.column().classes("gap-0 min-w-0 grow"):
                        _plays_link(item["title"], item["uri"], "text-sm truncate w-full")
                        if item["subtitle"]:
                            ui.label(item["subtitle"]).classes("text-xs opacity-60 truncate w-full")
                    ui.label(f"{item['count']:,}").classes("text-sm font-bold flex-none")


async def show_period(history, view, key, year="all"):
    """A dialog with what was played on that day (every play) or in that month (top songs and
    artists; only the days inside `year` when that is a date range)."""
    if view == "Day":
        summary = await run.io_bound(dashboard_stats.day_plays, history, key)
    else:
        summary = await run.io_bound(dashboard_stats.month_summary, history, key, year=year)
    with ui.dialog() as dialog, ui.card().classes("w-full max-w-md bg-[#181818] text-white gap-1"):
        (_day_panel if view == "Day" else _month_panel)(summary)
        ui.button("Close", on_click=dialog.close).props(f"flat no-caps color={GREEN}").classes("self-end")
    dialog.on("hide", dialog.delete)  # don't leave closed dialogs on the page
    dialog.open()


def _click_anywhere_in_column(chart):
    """Day bars are a few pixels wide, so a click anywhere in a bar's column (inside the plot
    area) picks it, not only a click on the bar itself. Sends 'bar_pick' with the bar index."""
    ui.run_javascript(f"""
        const hook = () => {{
            const el = getElement({chart.id});
            if (!el || !el.chart) return setTimeout(hook, 50);
            el.chart.getZr().on('click', (p) => {{
                const point = [p.offsetX, p.offsetY];
                if (!el.chart.containPixel('grid', point)) return;
                el.$emit('bar_pick', el.chart.convertFromPixel({{seriesIndex: 0}}, point)[0]);
            }});
        }};
        hook();
    """)


async def render_months(history, year):
    """Streams over time with a Month / Day switch (remembered per browser). Month: a bar
    per month (12 for a year, the whole range for "all"). Day: a bar per UK day, opening
    on the last 3 months. Counting 'all' by day takes a moment, so it runs off the event loop."""
    view = opening_view(year, app.storage.user.get("plays_view"))

    async def draw(chosen):
        options, height, keys = await run.io_bound(_chart_options, history, year, chosen)
        chart_box.clear()
        with chart_box:
            chart = ui.echart(options).classes("w-full").style(f"height: {height}px")
            chart.on("bar_pick", lambda e: show_period(history, chosen, keys[int(e.args)], year)
                     if 0 <= int(e.args) < len(keys) else None)
            _click_anywhere_in_column(chart)
            ui.label("Click a bar to see what you played").classes("text-xs opacity-60 -mt-2")

    def pick_view(event):
        app.storage.user["plays_view"] = event.value  # only a click is remembered
        return draw(event.value)

    ui.toggle(list(VIEWS), value=view, on_change=pick_view).props(
        "dense no-caps toggle-color=green-6 text-color=grey-5").classes("-mt-1")
    chart_box = ui.column().classes("w-full")
    await draw(view)


def render_clock(history, year):
    """Weekday x hour heatmap of streams, in UK local time."""
    options, height = charts.clock_chart(charts.clock_counts(history, year))
    ui.echart(options).classes("w-full").style(f"height: {height}px")
