"""Dashboard sections built from charts: plays per month and the listening clock.

Each render_* function builds its UI inside the current NiceGUI container. The
dashboard clears the container and calls it again when the year changes. It may be a
plain function or async (the dashboard awaits it if needed). Chart options come from
charts.py.
"""
from nicegui import ui

import charts


def render_months(history, year):
    """Streams per month: a bar per month (12 for a year, the whole range for "all")."""
    options, height = charts.months_chart(charts.monthly_counts(history, year))
    ui.echart(options).classes("w-full").style(f"height: {height}px")


def render_clock(history, year):
    """Weekday x hour heatmap of streams, in UK local time."""
    options, height = charts.clock_chart(charts.clock_counts(history, year))
    ui.echart(options).classes("w-full").style(f"height: {height}px")
