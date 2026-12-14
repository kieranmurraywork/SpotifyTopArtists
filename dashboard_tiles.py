"""Dashboard sections built from tiles: top lists and records.

Each render_* function builds its UI inside the current NiceGUI container. The
dashboard clears the container and calls it again when the year changes. It may be a
plain function or async (the dashboard awaits it if needed). Slow work must use
run.io_bound so the page stays responsive.
"""
from nicegui import ui


def render_top(history, year):
    """Top 5 artists, songs and albums for the year (TKT-034)."""
    ui.label("Coming soon").classes("opacity-60")


def render_records(history, year):
    """Busiest day, longest streak, most-played song in a day (TKT-037)."""
    ui.label("Coming soon").classes("opacity-60")
