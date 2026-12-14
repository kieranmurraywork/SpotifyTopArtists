"""Dashboard sections built from charts: plays per month and the listening clock.

Each render_* function builds its UI inside the current NiceGUI container. The
dashboard clears the container and calls it again when the year changes. It may be a
plain function or async (the dashboard awaits it if needed). Chart options come from
charts.py.
"""
from nicegui import ui


def render_months(history, year):
    """Streams per month (TKT-035)."""
    ui.label("Coming soon").classes("opacity-60")


def render_clock(history, year):
    """Weekday x hour heatmap in UK time (TKT-036)."""
    ui.label("Coming soon").classes("opacity-60")
