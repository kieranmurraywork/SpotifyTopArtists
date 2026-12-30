"""The /dashboard page: a year picker and a date-range calendar, then the chosen period's
headline numbers and four sections (top lists, plays over time, listening clock, records).

webapp.py registers the route and passes in its upload control, so this module never
imports webapp (which starts the server on import).
"""
import asyncio
import inspect
import os

from nicegui import app, run, ui

import dashboard_charts
import dashboard_stats
import dashboard_tiles
import mcp_server
import periods
import SpotifyStreamingHistory
from SpotifyStreamingHistory import available_years

GREEN = "#1DB954"
SECTION_CLASSES = "w-full bg-[#121212] text-white p-4 border border-[#1DB95433]"

# (title, render function, full width?); each is called as render(history, year) inside its card
SECTIONS = [
    ("Top lists", dashboard_tiles.render_top, True),
    ("Plays over time", dashboard_charts.render_months, True),
    ("Listening clock", dashboard_charts.render_clock, False),
    ("Records", dashboard_tiles.render_records, False),
]


def default_year(years, saved=None):
    """The year picked last time in this browser if still offered, else the latest year."""
    if saved in years:
        return saved
    numeric = [year for year in years if year != "all"]
    return max(numeric) if numeric else "all"


def claude_panel():
    """Collapsed 'Use with Claude' panel: setup for Claude Code and Claude Desktop on this machine."""
    claude_code, desktop = mcp_server.setup_snippets(port=int(os.getenv("PORT", "8080")))
    with ui.expansion("Use with Claude", icon="smart_toy").classes("w-full max-w-2xl"):
        ui.label("Claude Code (while this app is running): run in a terminal").classes("text-sm")
        ui.code(claude_code, language="bash").classes("w-full")
        ui.label("Claude Desktop (works without this app running): add to "
                 "~/Library/Application Support/Claude/claude_desktop_config.json, "
                 "then restart Claude Desktop").classes("text-sm mt-2")
        ui.code(desktop, language="json").classes("w-full")
        ui.label("Then ask things like \"Who was my top artist in 2019?\"").classes("text-sm mt-2 opacity-70")


async def build_dashboard(upload_control):
    year_options = available_years() + ["all"]
    year = default_year(year_options, app.storage.user.get("dashboard_year"))

    period = {"now": None, "changes": 0}  # what the page shows; changes counts every new choice
    drawing = asyncio.Lock()

    with ui.column().classes("items-center w-full max-w-6xl mx-auto p-4 gap-4"):
        with ui.row().classes("items-center justify-center gap-3"):
            ui.image("assets/Spotify Logo.png").classes("w-12")
            ui.label("Your listening").classes("text-2xl font-bold")
        with ui.row().classes("items-center justify-center gap-3"):
            year_select = ui.select(year_options, label="Year", value=year).classes("w-40")
            dates_button = ui.button("Pick dates", icon="date_range", color=GREEN).props("outline no-caps")
            with dates_button, ui.menu() as calendar_menu:
                calendar = ui.date().props("range no-unset minimal first-day-of-week=1 color=green-6")
        shortcut_row = ui.row().classes("justify-center gap-1")
        period_text = ui.label().classes("text-sm opacity-80")
        for control in (year_select, dates_button):
            control.disable()  # until the history is loaded
        headline_row = ui.row().classes("justify-center gap-4")
        with ui.row().classes("justify-center gap-2"):
            ui.button("Top lists", icon="leaderboard", on_click=lambda: ui.navigate.to("/top-list"),
                      color=GREEN)
            ui.button("When did I first play…?", on_click=lambda: ui.navigate.to("/first-played"),
                      color=GREEN).props("flat")
            ui.button("Record room", icon="album", on_click=lambda: ui.navigate.to("/room"),
                      color=GREEN).props("flat")
        containers = []
        with ui.element("div").classes("grid grid-cols-1 md:grid-cols-2 gap-4 w-full"):
            with ui.card().classes(SECTION_CLASSES + " md:col-span-2") as now_card:
                ui.label("Now playing").classes("text-lg font-bold")
                now_container = ui.column().classes("w-full")
            with ui.card().classes(SECTION_CLASSES + " md:col-span-2"):
                ui.label("Recently played").classes("text-lg font-bold")
                recent_container = ui.column().classes("w-full")
            for title, render, full_width in SECTIONS:
                with ui.card().classes(SECTION_CLASSES + (" md:col-span-2" if full_width else "")):
                    ui.label(title).classes("text-lg font-bold")
                    containers.append((ui.column().classes("w-full"), render))
        with ui.expansion("Upload a new export", icon="upload_file").classes("w-64 mt-2"):
            upload_control("/dashboard")
        claude_panel()

    spinner = None
    with headline_row:
        spinner = ui.spinner(size="lg", color=GREEN)
    # Parsing the export can take seconds on first load: keep it off the event loop
    history = await run.io_bound(SpotifyStreamingHistory.load_history)
    spinner.delete()
    today = periods.uk_today()
    first_day = periods.uk_date(history["ts"].min()) if len(history) else today
    # Quasar's calendar compares dates written like 2024/07/01
    calendar.props(f""":options="day => day >= '{first_day:%Y/%m/%d}' && day <= '{today:%Y/%m/%d}'" """
                   f"navigation-min-year-month={first_day:%Y/%m} navigation-max-year-month={today:%Y/%m}")

    async def show(year):
        """Show a year, "all" or a date range everywhere on the page. One refresh draws at a
        time, and one that has been overtaken by a newer choice stops at the next card."""
        period["now"] = year
        period["changes"] += 1
        this_change = period["changes"]
        if dashboard_stats.is_range(year):
            app.storage.user["dashboard_range"] = list(year)
        else:
            app.storage.user["dashboard_year"] = year
            app.storage.user["dashboard_range"] = None
        # Keep the two pickers in step; their change handlers ignore the period already shown
        year_select.value = None if dashboard_stats.is_range(year) else year
        calendar.value = periods.calendar_value(year)
        period_text.text = f"Showing {periods.period_label(year)}"
        async with drawing:
            await draw(year, this_change)

    async def draw(year, this_change):
        if this_change != period["changes"]:
            return
        stats = dashboard_stats.headline(history, year)
        headline_row.clear()
        with headline_row:
            for value, label in [(f"{stats['streams']:,}", "streams"),
                                 (f"{stats['hours']:,}", "hours listened"),
                                 (f"{stats['artists']:,}", "artists")]:
                with ui.column().classes("items-center gap-0 min-w-[7rem]"):
                    ui.label(value).classes(f"text-2xl font-bold text-[{GREEN}]")
                    ui.label(label).classes("text-sm opacity-80")
        for container, render in containers:
            if this_change != period["changes"]:
                return
            container.clear()
            with container:
                result = render(history, year)
                if inspect.isawaitable(result):
                    await result

    def pick_year(event):
        if event.value is not None and event.value != period["now"]:
            return show(event.value)

    def pick_dates(event):
        chosen = periods.read_range(event.value, first_day, today)
        if chosen and chosen != period["now"]:
            calendar_menu.close()
            return show(chosen)

    def pick_shortcut(name):
        start, end = periods.shortcut_range(name, periods.uk_today())
        return show((max(start, first_day.isoformat()), end))

    year_select.on_value_change(pick_year)
    calendar.on_value_change(pick_dates)
    with shortcut_row:
        for name in periods.SHORTCUTS:
            ui.button(name, on_click=lambda name=name: pick_shortcut(name)).props(
                f"flat dense no-caps size=sm color={GREEN}").classes("px-2")
    for control in (year_select, dates_button):
        control.enable()
    with now_container:  # refreshes itself; hidden without Spotify or the permission
        await dashboard_tiles.render_now_playing(now_card)
    with recent_container:  # not tied to the year, so built once
        await dashboard_tiles.render_recent(history)
    await show(periods.read_range(app.storage.user.get("dashboard_range"), first_day, today) or year)
