import pandas as pd

from charts import DAY_CHART_OPEN_DAYS, daily_counts, day_label, days_chart
from dashboard_stats import headline


def history_of(*rows):
    return pd.DataFrame([(ts, "s", "a", "ar", "u", ms) for ts, ms in rows],
                        columns=["ts", "song", "album", "artist", "uri", "ms_played"])


MIXED = history_of(
    ("2023-12-31T23:30:00Z", 3_600_000),
    ("2024-01-05T10:00:00Z", 1_800_000),
    ("2024-01-05T11:00:00Z", 1_800_000),
    ("2024-03-01T10:00:00Z", None),        # missing duration counts as 0 hours
    ("2024-07-01T23:30:00Z", 3_600_000),   # BST: already 2 July in the UK
    ("2024-12-31T23:59:59Z", 7_200_000),
    ("2025-02-01T00:00:00Z", 3_600_000),
)


def test_a_year_has_every_day_on_uk_dates():
    counts = daily_counts(MIXED, 2024)
    assert len(counts) == 366 and counts[0][0] == "2024-01-01" and counts[-1][0] == "2024-12-31"
    by_day = {d: (n, h) for d, n, h in counts}
    assert by_day["2024-01-05"] == (2, 1.0)
    assert by_day["2024-03-01"] == (1, 0.0)
    assert by_day["2024-07-01"][0] == 0 and by_day["2024-07-02"][0] == 1
    assert by_day["2024-12-31"] == (1, 2.0)


def test_days_add_up_to_the_headline():
    for year in (2023, 2024, 2025, "all"):
        assert sum(n for _, n, _ in daily_counts(MIXED, year)) == headline(MIXED, year)["streams"]


def test_all_runs_first_to_last_day_with_gaps():
    counts = daily_counts(MIXED, "all")
    assert counts[0][0] == "2023-12-31" and counts[-1][0] == "2025-02-01"
    assert len(counts) == (pd.Timestamp("2025-02-01") - pd.Timestamp("2023-12-31")).days + 1


def test_empty_history():
    empty = MIXED.iloc[0:0]
    assert daily_counts(empty, "all") == []
    counts = daily_counts(empty, 2024)
    assert len(counts) == 366 and all(n == 0 for _, n, _ in counts)
    options, _ = days_chart([])
    assert "dataZoom" not in options


def test_day_chart_labels_and_opening_window():
    assert day_label("2026-12-12") == "Sat 12 Dec 2026"
    counts = daily_counts(MIXED, 2024)
    options, _ = days_chart(counts)
    assert options["xAxis"]["data"][4] == "Fri 5 Jan 2024"
    zoom = options["dataZoom"][1]
    assert zoom["endValue"] == 365 and zoom["startValue"] == 366 - DAY_CHART_OPEN_DAYS
    short, _ = days_chart(counts[:10])
    assert short["dataZoom"][0]["startValue"] == 0
