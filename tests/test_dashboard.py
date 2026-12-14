import dashboard_stats
from dashboard import default_year


def test_year_slice_one_year_and_all(fake_history):
    assert len(dashboard_stats.year_slice(fake_history, 2023)) == 3
    assert len(dashboard_stats.year_slice(fake_history, "2024")) == 4
    assert len(dashboard_stats.year_slice(fake_history, "all")) == 7


def test_headline_counts(fake_history):
    assert dashboard_stats.headline(fake_history, 2024) == {"streams": 4, "hours": 0, "artists": 3}
    assert dashboard_stats.headline(fake_history, 2022)["streams"] == 0


def test_default_year_prefers_saved_then_latest():
    years = [2022, 2023, 2024, "all"]
    assert default_year(years) == 2024
    assert default_year(years, "all") == "all"
    assert default_year(years, 2019) == 2024
    assert default_year(["all"]) == "all"
