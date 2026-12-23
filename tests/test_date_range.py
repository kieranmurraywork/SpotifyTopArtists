import pandas as pd
import pytest

from charts import clock_counts, daily_counts, monthly_counts
from dashboard_charts import opening_view
from dashboard_stats import headline, month_summary, records, top_items, year_slice


def history_of(*rows):
    return pd.DataFrame([(ts, song, "al", "ar", "u", 1_800_000) for ts, song in rows],
                        columns=["ts", "song", "album", "artist", "uri", "ms_played"])


HISTORY = history_of(
    ("2023-12-31T23:59:59Z", "old"),
    ("2024-01-01T00:00:00Z", "new year"),
    ("2024-06-30T22:59:59Z", "june"),
    ("2024-06-30T23:30:00Z", "july"),       # 00:30 on 1 July in the UK
    ("2024-07-15T12:00:00Z", "july"),
    ("2024-07-31T22:59:59Z", "july"),   # 23:59 on 31 July in the UK
    ("2024-07-31T23:00:00Z", "august"),  # midnight, 1 August in the UK
    ("2024-12-31T23:59:59Z", "nye"),
    ("2025-01-01T00:00:00Z", "later"),
)
JULY = ("2024-07-01", "2024-07-31")
RANGES = [JULY, ("2024-01-01", "2024-12-31"), ("2024-06-30", "2024-08-01"),
          ("2024-07-01", "2024-07-01"), ("2023-01-01", "2025-12-31"), ("2024-02-01", "2024-03-01")]


def test_range_uses_uk_dates_with_both_ends_included():
    assert year_slice(HISTORY, JULY)["song"].tolist() == ["july"] * 3
    assert year_slice(HISTORY, ["2024-07-01", "2024-07-01"])["song"].tolist() == ["july"]
    assert top_items(HISTORY, "songs", JULY)[0]["count"] == 3


@pytest.mark.parametrize("period", RANGES)
def test_every_section_adds_up_to_the_headline(period):
    streams = headline(HISTORY, period)["streams"]
    assert sum(n for _, n, _ in monthly_counts(HISTORY, period)) == streams
    assert sum(n for _, n, _ in daily_counts(HISTORY, period)) == streams
    assert sum(map(sum, clock_counts(HISTORY, period))) == streams


def test_charts_cover_exactly_the_range():
    assert [m for m, _, _ in monthly_counts(HISTORY, JULY)] == ["2024-07"]
    days = daily_counts(HISTORY, JULY)
    assert (len(days), days[0][:2], days[-1][:2]) == (31, ("2024-07-01", 1), ("2024-07-31", 1))


def test_full_year_range_matches_the_year():
    period = ("2024-01-01", "2024-12-31")
    assert year_slice(HISTORY, period).equals(year_slice(HISTORY, 2024))
    assert records(HISTORY, period) == records(HISTORY, 2024)
    assert daily_counts(HISTORY, period) == daily_counts(HISTORY, 2024)


def test_empty_range():
    period = ("2024-02-01", "2024-03-01")
    assert headline(HISTORY, period)["streams"] == 0
    assert records(HISTORY, period)["busiest_day"] is None
    assert [n for _, n, _ in monthly_counts(HISTORY, period)] == [0, 0]


def test_month_drilldown_stays_inside_the_range():
    assert month_summary(HISTORY, "2024-07", year=JULY)["streams"] == 3
    assert month_summary(HISTORY, "2024-07", year=("2024-07-10", "2024-08-05"))["streams"] == 2
    for period in RANGES:
        for month, streams, _ in monthly_counts(HISTORY, period):
            assert month_summary(HISTORY, month, year=period)["streams"] == streams


def test_short_ranges_open_on_days():
    assert opening_view(JULY, "Month") == "Day"
    assert opening_view(("2024-01-01", "2024-12-31"), "Month") == "Month"
    assert opening_view(("2024-01-01", "2024-12-31"), "Day") == "Day"
    assert opening_view(2024, None) == "Month"
