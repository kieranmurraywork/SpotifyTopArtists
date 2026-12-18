"""The /dashboard page: a year picker, the year's headline numbers and four sections
(top lists, plays per month, listening clock, records).

webapp.py registers the route and passes in its upload control, so this module never
imports webapp (which starts the server on import).
"""
import inspect
import os

from nicegui import app, run, ui

import dashboard_charts
import dashboard_stats
import dashboard_tiles
import mcp_server
import SpotifyStreamingHistory
from SpotifyStreamingHistory import available_years

GREEN = "#1DB954"
SECTION_CLASSES = "w-full bg-[#121212] text-white p-4 border border-[#1DB95433]"

# (title, render function); each is called as render(history, year) inside its card
SECTIONS = [
    ("Top 5", dashboard_tiles.render_top),
    ("Plays over time", dashboard_charts.render_months),
    ("Listening clock", dashboard_charts.render_clock),
    ("Records", dashboard_tiles.render_records),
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

    with ui.column().classes("items-center w-full max-w-6xl mx-auto p-4 gap-4"):
        with ui.row().classes("items-center justify-center gap-3"):
            ui.image("assets/Spotify Logo.png").classes("w-12")
            ui.label("Your listening").classes("text-2xl font-bold")
        year_select = ui.select(year_options, label="Year", value=year).classes("w-40")
        headline_row = ui.row().classes("justify-center gap-4")
        with ui.row().classes("justify-center gap-2"):
            ui.button("Top lists", icon="leaderboard", on_click=lambda: ui.navigate.to("/top-list"),
                      color=GREEN)
            ui.button("When did I first play…?", on_click=lambda: ui.navigate.to("/first-played"),
                      color=GREEN).props("flat")
        containers = []
        with ui.element("div").classes("grid grid-cols-1 md:grid-cols-2 gap-4 w-full"):
            with ui.card().classes(SECTION_CLASSES + " md:col-span-2") as now_card:
                ui.label("Now playing").classes("text-lg font-bold")
                now_container = ui.column().classes("w-full")
            with ui.card().classes(SECTION_CLASSES + " md:col-span-2"):
                ui.label("Recently played").classes("text-lg font-bold")
                recent_container = ui.column().classes("w-full")
            for title, render in SECTIONS:
                with ui.card().classes(SECTION_CLASSES):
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

    async def show(year):
        app.storage.user["dashboard_year"] = year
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
            container.clear()
            with container:
                result = render(history, year)
                if inspect.isawaitable(result):
                    await result

    year_select.on_value_change(lambda event: show(event.value))
    with now_container:  # refreshes itself; hidden without Spotify or the permission
        await dashboard_tiles.render_now_playing(now_card)
    with recent_container:  # not tied to the year, so built once
        await dashboard_tiles.render_recent(history)
    await show(year)
