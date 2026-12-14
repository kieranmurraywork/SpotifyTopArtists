import pandas as pd

from charts import (
    ROW_HEIGHT,
    clock_chart,
    clock_counts,
    monthly_counts,
    months_chart,
    streams_chart,
)
from dashboard_stats import headline


def test_categories_ranked_and_unique():
    # two songs with the same title stay separate bars
    options, _ = streams_chart([("Hello", "Adele", 9), ("Hello", "Lionel Richie", 4)])
    assert options["yAxis"]["data"] == ["1. Hello", "2. Hello"]
    assert options["yAxis"]["inverse"] is True


def test_tooltip_names_and_values():
    options, _ = streams_chart([("Freeze", "Kygo", 30), ("Kygo", "", 20)])
    data = options["series"][0]["data"]
    assert [d["value"] for d in data] == [30, 20]
    assert [d["full"] for d in data] == ["Freeze — Kygo", "Kygo"]


def test_only_top_bar_labelled():
    options, _ = streams_chart([("A", "", 3), ("B", "", 2), ("C", "", 1)])
    data = options["series"][0]["data"]
    assert data[0]["label"]["show"] is True
    assert all("label" not in d for d in data[1:])


def test_height_grows_with_rows_and_empty_is_safe():
    _, height = streams_chart([("A", "", 1)] * 10)
    assert height == ROW_HEIGHT * 10 + 40
    options, _ = streams_chart([])
    assert options["series"][0]["data"] == []


# ---- dashboard charts ----
def history_of(*rows):
    """rows: (ts, ms_played) -> a history DataFrame with the standard columns."""
    return pd.DataFrame([(ts, "s", "a", "ar", "u", ms) for ts, ms in rows],
                        columns=["ts", "song", "album", "artist", "uri", "ms_played"])


MIXED = history_of(
    ("2023-12-31T23:30:00Z", 3_600_000),
    ("2024-01-05T10:00:00Z", 1_800_000),
    ("2024-01-06T10:00:00Z", 1_800_000),
    ("2024-03-01T10:00:00Z", None),       # missing duration counts as 0 hours
    ("2024-12-31T23:59:59Z", 7_200_000),
    ("2025-02-01T00:00:00Z", 3_600_000),
)


def test_year_has_twelve_months_with_zeros():
    counts = monthly_counts(MIXED, 2024)
    assert [m for m, _, _ in counts] == [f"2024-{i:02d}" for i in range(1, 13)]
    assert [n for _, n, _ in counts] == [2, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 1]
    assert counts[0][2] == 1.0 and counts[2][2] == 0.0 and counts[11][2] == 2.0


def test_all_spans_first_to_last_month_with_gaps():
    counts = monthly_counts(MIXED, "all")
    assert counts[0][0] == "2023-12" and counts[-1][0] == "2025-02"
    assert len(counts) == 15
    assert {m: n for m, n, _ in counts}["2024-02"] == 0


def test_months_add_up_to_headline_streams():
    for year in (2023, 2024, 2025, "all"):
        assert sum(n for _, n, _ in monthly_counts(MIXED, year)) == headline(MIXED, year)["streams"]


def test_empty_history_and_empty_year():
    empty = history_of()
    assert monthly_counts(empty, "all") == []
    assert [n for _, n, _ in monthly_counts(empty, 2024)] == [0] * 12
    options, _ = months_chart([])
    assert options["series"][0]["data"] == []


def test_months_chart_year_vs_all_zoom():
    options, _ = months_chart(monthly_counts(MIXED, 2024))
    assert len(options["xAxis"]["data"]) == 12 and "dataZoom" not in options
    assert options["xAxis"]["data"][0] == "Jan 2024"
    assert options["series"][0]["data"][0] == {"value": 2, "hours": 1.0}
    long = history_of(("2015-01-01T10:00:00Z", 1), ("2024-01-01T10:00:00Z", 1))
    options, _ = months_chart(monthly_counts(long, "all"))
    # opens on the whole history, not just the latest months
    assert all(zoom["start"] == 0 and zoom["end"] == 100 for zoom in options["dataZoom"])


def test_clock_winter_has_no_shift():
    # Monday 2024-01-08 10:30 UTC = 10:30 GMT
    grid = clock_counts(history_of(("2024-01-08T10:30:00Z", 1)), 2024)
    assert grid[0][10] == 1 and sum(map(sum, grid)) == 1


def test_clock_summer_shifts_one_hour():
    # Monday 2024-07-01 10:30 UTC = 11:30 BST
    grid = clock_counts(history_of(("2024-07-01T10:30:00Z", 1)), 2024)
    assert grid[0][11] == 1 and grid[0][10] == 0


def test_clock_shift_can_change_the_weekday():
    # Sunday 2024-06-30 23:30 UTC = Monday 00:30 BST (year still by UTC)
    grid = clock_counts(history_of(("2024-06-30T23:30:00Z", 1)), 2024)
    assert grid[0][0] == 1 and grid[6][23] == 0


def test_clock_counts_per_year_and_empty():
    assert sum(map(sum, clock_counts(MIXED, 2024))) == 4
    assert sum(map(sum, clock_counts(MIXED, "all"))) == 6
    assert sum(map(sum, clock_counts(history_of(), "all"))) == 0


def test_clock_chart_shape():
    grid = clock_counts(history_of(("2024-01-08T10:30:00Z", 1)), 2024)
    options, _ = clock_chart(grid)
    data = options["series"][0]["data"]
    assert len(data) == 168
    assert options["yAxis"]["data"][0] == "Mon" and options["yAxis"]["inverse"] is True
    assert [d["value"] for d in data if d["value"][2]] == [[10, 0, 1]]
    assert options["visualMap"]["max"] == 1
