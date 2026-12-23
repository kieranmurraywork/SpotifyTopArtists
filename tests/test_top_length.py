import dashboard_tiles
from dashboard_tiles import _top_rows, top_length


def test_length_is_remembered_only_when_offered():
    assert top_length(None) == 10
    assert top_length(50) == 50
    assert top_length(7) == 10


def test_rows_stop_at_the_length_or_what_there_is(fake_history):
    for n in (1, 50):
        for (kind, heading, _), (row_heading, _, items, pictures) in zip(
                dashboard_tiles.TOP_KINDS, _top_rows(fake_history, "all", n)):
            assert row_heading == heading and len(items) == len(pictures)
            assert len(items) == 1 if n == 1 else 1 <= len(items) < 50


def test_rows_for_a_date_range(fake_history):
    day = fake_history["ts"].min()[:10]
    assert sum(item["count"] for item in _top_rows(fake_history, (day, day), 50)[0][2]) >= 1
    assert _top_rows(fake_history, ("1999-01-01", "1999-01-02"), 50)[0][2] == []
