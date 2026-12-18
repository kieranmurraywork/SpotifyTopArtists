"""Dashboard sections built from charts: plays per month and the listening clock.

Each render_* function builds its UI inside the current NiceGUI container. The
dashboard clears the container and calls it again when the year changes. It may be a
plain function or async (the dashboard awaits it if needed). Chart options come from
charts.py.
"""
from nicegui import app, run, ui

import charts

VIEWS = {"Month": (charts.monthly_counts, charts.months_chart),
         "Day": (charts.daily_counts, charts.days_chart)}


def _chart_options(history, year, view):
    counts, chart = VIEWS[view]
    return chart(counts(history, year))


async def render_months(history, year):
    """Streams over time with a Month / Day switch (remembered per browser). Month: a bar
    per month (12 for a year, the whole range for "all"). Day: a bar per UK day, opening
    on the last 3 months. Counting 'all' by day takes a moment, so it runs off the event loop."""
    view = app.storage.user.get("plays_view", "Month")
    if view not in VIEWS:
        view = "Month"
    async def draw(chosen):
        app.storage.user["plays_view"] = chosen
        options, height = await run.io_bound(_chart_options, history, year, chosen)
        chart_box.clear()
        with chart_box:
            ui.echart(options).classes("w-full").style(f"height: {height}px")

    ui.toggle(list(VIEWS), value=view, on_change=lambda e: draw(e.value)).props(
        "dense no-caps toggle-color=green-6 text-color=grey-5").classes("-mt-1")
    chart_box = ui.column().classes("w-full")
    await draw(view)


def render_clock(history, year):
    """Weekday x hour heatmap of streams, in UK local time."""
    options, height = charts.clock_chart(charts.clock_counts(history, year))
    ui.echart(options).classes("w-full").style(f"height: {height}px")
