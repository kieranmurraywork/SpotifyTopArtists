from datetime import date

import pytest

import periods

FIRST, LAST = date(2013, 9, 8), date(2024, 3, 1)


@pytest.mark.parametrize("name, start", [("Last 7 days", "2024-02-24"), ("Last 30 days", "2024-02-01"),
                                         ("Last 90 days", "2023-12-03"), ("This year", "2024-01-01")])
def test_shortcuts_end_today(name, start):
    assert periods.shortcut_range(name, LAST) == (start, "2024-03-01")


def test_uk_date_follows_summer_time():
    assert periods.uk_date("2024-07-01T23:30:00Z") == date(2024, 7, 2)
    assert periods.uk_date("2024-01-01T23:30:00Z") == date(2024, 1, 1)


def test_read_range_from_calendar_and_storage():
    expected = ("2024-01-02", "2024-02-03")
    assert periods.read_range({"from": "2024-01-02", "to": "2024-02-03"}, FIRST, LAST) == expected
    assert periods.read_range(["2024-01-02", "2024-02-03"], FIRST, LAST) == expected
    assert periods.read_range("2024-01-02", FIRST, LAST) == ("2024-01-02", "2024-01-02")


@pytest.mark.parametrize("value", [None, "", {}, [], ["2024-01-01"], ["x", "y"], [None, None], 2024,
                                   ["2013-09-07", "2024-01-01"], ["2024-01-01", "2024-03-02"]])
def test_read_range_rejects_bad_or_out_of_bounds(value):
    assert periods.read_range(value, FIRST, LAST) is None


@pytest.mark.parametrize("period", [("2024-01-02", "2024-02-03"), ("2024-01-02", "2024-01-02")])
def test_calendar_value_reads_back(period):
    assert periods.read_range(periods.calendar_value(period), FIRST, LAST) == period


def test_labels():
    assert periods.calendar_value(2024) is None
    assert periods.period_label(2024) == "2024"
    assert periods.period_label("all") == "all time"
    assert periods.period_label(("2024-07-05", "2024-07-05")) == "5 Jul 2024"
    assert periods.period_label(("2024-07-01", "2024-07-31")) == "1 Jul to 31 Jul 2024"
    assert periods.period_label(("2023-12-20", "2024-01-05")) == "20 Dec 2023 to 5 Jan 2024"
