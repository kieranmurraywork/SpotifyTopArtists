"""ECharts options for the results-page chart and the dashboard charts (rendered with ui.echart)."""
import calendar

import pandas as pd

from dashboard_stats import is_range, year_slice

BAR_COLOR = "#1DB954"   # Spotify green; passes the dark-surface colour checks
TEXT_COLOR = "#B3B3B3"  # axis text: a text ink, never the bar colour
GRID_COLOR = "#2A2A2A"  # hairline gridlines, one step off the #121212 surface
LABEL_CHARS = 22        # longer names are cut on the axis; the tooltip shows them in full
ROW_HEIGHT = 28         # px per bar row (bars themselves are at most 18 px thick)


def streams_chart(entries):
    """Horizontal bar chart of stream counts, rank 1 at the top.

    entries: [(name, detail, streams)] in rank order. detail is the artist for
    songs/albums ("" for artists) and is shown in the tooltip.
    Returns (echarts options, chart height in px).
    """
    categories = [f"{rank}. {name}" for rank, (name, _, _) in enumerate(entries, start=1)]
    data = [{"value": streams, "full": f"{name} — {detail}" if detail else name}
            for name, detail, streams in entries]
    options = {
        "backgroundColor": "transparent",
        "grid": {"left": 8, "right": 56, "top": 8, "bottom": 24, "containLabel": True},
        "tooltip": {
            "trigger": "axis",
            "axisPointer": {"type": "shadow"},
            # ':' makes NiceGUI pass this as a JavaScript function
            ":formatter": "p => `${p[0].data.full}<br/><b>${p[0].value.toLocaleString()}</b> streams`",
        },
        "xAxis": {
            "type": "value",
            "axisLabel": {"color": TEXT_COLOR},
            "splitLine": {"lineStyle": {"color": GRID_COLOR, "width": 1, "type": "solid"}},
        },
        "yAxis": {
            "type": "category",
            "inverse": True,  # rank 1 at the top
            "data": categories,
            "axisLabel": {
                "color": TEXT_COLOR,
                ":formatter": f"v => v.length > {LABEL_CHARS} ? v.slice(0, {LABEL_CHARS - 1}) + '…' : v",
            },
            "axisTick": {"show": False},
            "axisLine": {"lineStyle": {"color": GRID_COLOR}},
        },
        "series": [{
            "type": "bar",
            "data": data,
            "barMaxWidth": 18,
            "itemStyle": {"color": BAR_COLOR, "borderRadius": [0, 4, 4, 0]},  # round end, square base
            # one label only, on the top bar; the tooltip carries the rest
            "label": {"show": False},
        }],
    }
    if data:
        data[0]["label"] = {"show": True, "position": "right", "color": TEXT_COLOR}
    return options, ROW_HEIGHT * len(entries) + 40


# ---- Dashboard: plays per month (TKT-035) and listening clock (TKT-036) ----

MONTH_CHART_HEIGHT = 300
CLOCK_CHART_HEIGHT = 300
CLOCK_TIMEZONE = "Europe/London"  # export timestamps are UTC; shown in UK local time
WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
ZOOM_AFTER_MONTHS = 24            # 'all' gets a zoom slider beyond this many bars


def monthly_counts(history, year):
    """[(month "YYYY-MM", streams, hours)] by each stream's UTC month.

    A year gives all 12 months (zeros for empty ones); "all" gives every month from
    the first to the last stream, gaps included. Uses year_slice, so the streams add
    up to the dashboard's headline count. Missing ms_played counts as 0 hours.
    A date range uses UK months, from the range's first month to its last.
    """
    rows = year_slice(history, year)
    key = rows["ts"].str[:7]
    if is_range(year):
        months = [str(p) for p in pd.period_range(year[0], year[1], freq="M")]
        if not rows.empty:
            key = pd.to_datetime(rows["ts"], utc=True).dt.tz_convert(CLOCK_TIMEZONE).dt.strftime("%Y-%m")
    elif str(year) != "all":
        months = [f"{int(year):04d}-{m:02d}" for m in range(1, 13)]
    elif rows.empty:
        return []
    else:
        months = [str(p) for p in pd.period_range(rows["ts"].str[:7].min(), rows["ts"].str[:7].max(), freq="M")]
    streams = key.value_counts()
    hours = rows["ms_played"].fillna(0).groupby(key).sum() / 3_600_000
    return [(m, int(streams.get(m, 0)), float(hours.get(m, 0.0))) for m in months]


def months_chart(counts):
    """Bar chart of streams per month. counts: monthly_counts(...). Returns (options, height)."""
    labels = [f"{calendar.month_abbr[int(m[5:])]} {m[:4]}" for m, _, _ in counts]
    data = [{"value": streams, "hours": round(hours, 1)} for _, streams, hours in counts]
    axis_label = {"color": TEXT_COLOR, "hideOverlap": True, ":formatter": "v => v.slice(0, 3)"}  # phones drop alternate labels
    if len(counts) > 12:  # long ranges: keep "Jan 2021" and let ECharts drop overlapping labels
        axis_label = {"color": TEXT_COLOR, "hideOverlap": True}
    options = {
        "backgroundColor": "transparent",
        "grid": {"left": 8, "right": 12, "top": 16, "bottom": 64 if len(counts) > ZOOM_AFTER_MONTHS else 24,
                 "containLabel": True},
        "tooltip": {
            "trigger": "axis",
            "axisPointer": {"type": "shadow"},
            ":formatter": "p => `${p[0].name}<br/><b>${p[0].value.toLocaleString()}</b> streams"
                          "<br/>${p[0].data.hours.toLocaleString()} hours`",
        },
        "xAxis": {
            "type": "category",
            "data": labels,
            # a year shows short month names (Jan..Dec), long ranges thin out the labels
            "axisLabel": axis_label,
            "axisTick": {"show": False},
            "axisLine": {"lineStyle": {"color": GRID_COLOR}},
        },
        "yAxis": {
            "type": "value",
            "axisLabel": {"color": TEXT_COLOR},
            "splitLine": {"lineStyle": {"color": GRID_COLOR, "width": 1, "type": "solid"}},
        },
        "series": [{
            "type": "bar",
            "data": data,
            "barMaxWidth": 24,
            "itemStyle": {"color": BAR_COLOR, "borderRadius": [4, 4, 0, 0]},  # round top, square base
        }],
    }
    if len(counts) > ZOOM_AFTER_MONTHS:
        # open on the whole history (so 'all' visibly differs from one year); the slider
        # and mouse wheel zoom in on a stretch
        options["dataZoom"] = [
            {"type": "inside", "start": 0, "end": 100},
            {"type": "slider", "start": 0, "end": 100, "height": 20, "bottom": 8,
             "borderColor": GRID_COLOR, "textStyle": {"color": TEXT_COLOR},
             "fillerColor": "rgba(29,185,84,0.25)"},
        ]
    return options, MONTH_CHART_HEIGHT


DAY_CHART_OPEN_DAYS = 90  # the day view opens on the last ~3 months


def daily_counts(history, year):
    """[(UK date "YYYY-MM-DD", streams, hours)] per day.

    The year is picked by UTC year (year_slice, like the headline), then each stream is
    put on its UK date, like the Records card. UK time equals UTC in Dec/Jan, so no day
    crosses a year boundary and the days add up to the headline count. A year gives
    every day of the year; "all" every day from the first to the last stream (gaps as 0);
    a date range every day in it.
    """
    rows = year_slice(history, year)
    if is_range(year):
        start, end = year
    elif str(year) != "all":
        start, end = f"{int(year):04d}-01-01", f"{int(year):04d}-12-31"
    elif rows.empty:
        return []
    if rows.empty:
        keys = pd.Series([], dtype=object)
    else:
        stamps = pd.to_datetime(rows["ts"], utc=True).dt.tz_convert(CLOCK_TIMEZONE)
        keys = stamps.dt.strftime("%Y-%m-%d")
        if str(year) == "all":
            start, end = keys.min(), keys.max()
    days = pd.date_range(start, end, freq="D").strftime("%Y-%m-%d")
    streams = keys.value_counts()
    hours = rows["ms_played"].fillna(0).groupby(keys.values).sum() / 3_600_000 if not rows.empty else {}
    return [(d, int(streams.get(d, 0)), float(hours.get(d, 0.0))) for d in days]


def day_label(day):
    """'2026-12-12' -> 'Sat 12 Dec 2026'."""
    stamp = pd.Timestamp(day)
    return f"{stamp:%a} {stamp.day} {stamp:%b %Y}"


def days_chart(counts):
    """Bar chart of streams per day. counts: daily_counts(...). Returns (options, height).
    Opens on the last DAY_CHART_OPEN_DAYS days; the slider and mouse wheel scroll or zoom out."""
    labels = [day_label(d) for d, _, _ in counts]
    data = [{"value": streams, "hours": round(hours, 1)} for _, streams, hours in counts]
    options = {
        "backgroundColor": "transparent",
        "grid": {"left": 8, "right": 12, "top": 16, "bottom": 64, "containLabel": True},
        "tooltip": {
            "trigger": "axis",
            "axisPointer": {"type": "shadow"},
            ":formatter": "p => `${p[0].name}<br/><b>${p[0].value.toLocaleString()}</b> streams"
                          "<br/>${p[0].data.hours.toLocaleString()} hours`",
        },
        "xAxis": {
            "type": "category",
            "data": labels,
            # "Sat 12 Dec 2026" -> "12 Dec" on the axis; the tooltip has the full date
            "axisLabel": {"color": TEXT_COLOR, "hideOverlap": True,
                          ":formatter": "v => v.split(' ').slice(1, 3).join(' ')"},
            "axisTick": {"show": False},
            "axisLine": {"lineStyle": {"color": GRID_COLOR}},
        },
        "yAxis": {
            "type": "value",
            "axisLabel": {"color": TEXT_COLOR},
            "splitLine": {"lineStyle": {"color": GRID_COLOR, "width": 1, "type": "solid"}},
        },
        "series": [{
            "type": "bar",
            "data": data,
            "barMaxWidth": 12,
            "itemStyle": {"color": BAR_COLOR, "borderRadius": [2, 2, 0, 0]},
        }],
    }
    if counts:
        start = max(0, len(counts) - DAY_CHART_OPEN_DAYS)
        options["dataZoom"] = [
            {"type": "inside", "startValue": start, "endValue": len(counts) - 1},
            {"type": "slider", "startValue": start, "endValue": len(counts) - 1, "height": 20,
             "bottom": 8, "borderColor": GRID_COLOR, "textStyle": {"color": TEXT_COLOR},
             "fillerColor": "rgba(29,185,84,0.25)"},
        ]
    return options, MONTH_CHART_HEIGHT


def clock_counts(history, year):
    """7 x 24 grid of streams, grid[weekday][hour], weekday 0 = Monday, in UK local time.

    The year is picked by UTC year (year_slice, like the headline), then each
    timestamp is converted to Europe/London so summer time (BST) shifts it +1 hour.
    """
    grid = [[0] * 24 for _ in range(7)]
    rows = year_slice(history, year)
    if rows.empty:
        return grid
    local = pd.to_datetime(rows["ts"], utc=True).dt.tz_convert(CLOCK_TIMEZONE)
    for (weekday, hour), n in local.groupby([local.dt.day_of_week, local.dt.hour]).size().items():
        grid[int(weekday)][int(hour)] = int(n)
    return grid


def clock_chart(grid):
    """Weekday x hour heatmap (Mon at the top). grid: clock_counts(...). Returns (options, height)."""
    data = [[hour, weekday, grid[weekday][hour]] for weekday in range(7) for hour in range(24)]
    top = max((n for row in grid for n in row), default=0)
    options = {
        "backgroundColor": "transparent",
        "grid": {"left": 8, "right": 12, "top": 8, "bottom": 40, "containLabel": True},
        "tooltip": {
            ":formatter": "p => `${p.name}<br/><b>${p.value[2].toLocaleString()}</b> streams`",
        },
        "xAxis": {
            "type": "category",
            "data": [str(h) for h in range(24)],
            "splitArea": {"show": False},
            "axisLabel": {"color": TEXT_COLOR, "interval": 2},  # 0, 3, 6, ... so phones don't overlap
            "axisTick": {"show": False},
            "axisLine": {"lineStyle": {"color": GRID_COLOR}},
        },
        "yAxis": {
            "type": "category",
            "data": WEEKDAYS,
            "inverse": True,  # Monday at the top
            "axisLabel": {"color": TEXT_COLOR},
            "axisTick": {"show": False},
            "axisLine": {"lineStyle": {"color": GRID_COLOR}},
        },
        "visualMap": {
            "min": 0, "max": max(top, 1), "show": False,
            "inRange": {"color": ["#1B2A20", BAR_COLOR]},  # dark surface -> Spotify green
        },
        "series": [{
            "type": "heatmap",
            "data": [{"value": v, "name": f"{WEEKDAYS[v[1]]}, {v[0]:02d}:00-{v[0]:02d}:59"} for v in data],
            "itemStyle": {"borderColor": "#121212", "borderWidth": 1},
        }],
    }
    return options, CLOCK_CHART_HEIGHT
