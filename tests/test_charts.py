from charts import ROW_HEIGHT, streams_chart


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
