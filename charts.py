"""ECharts options for the results-page chart (rendered with ui.echart)."""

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
