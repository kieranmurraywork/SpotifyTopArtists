from io import BytesIO

from PIL import Image

import share_image


def rows(n=10, name="Artist"):
    return [(i, f"{name} {i}", "Someone" if i % 2 else "", 1000 - i) for i in range(1, n + 1)]


def open_png(data):
    assert data.startswith(b"\x89PNG")
    return Image.open(BytesIO(data))


def test_builds_png_of_fixed_size():
    image = open_png(share_image.build_share_image("My Top 10 Artists · 2024", "2024", rows()))
    assert image.size == (share_image.WIDTH, share_image.HEIGHT)
    assert image.getpixel((5, 600)) == (0x12, 0x12, 0x12)


def test_long_names_and_few_rows_and_covers():
    long_rows = rows(3, name="X" * 300)
    covers = [Image.new("RGB", (50, 50), "red"), None, Image.new("RGB", (640, 640), "blue")]
    data = share_image.build_share_image("T" * 200, "S" * 200, long_rows, covers)
    assert open_png(data).size == (share_image.WIDTH, share_image.HEIGHT)


def test_covers_change_the_image():
    plain = share_image.build_share_image("T", "S", rows(2))
    with_cover = share_image.build_share_image("T", "S", rows(2), [Image.new("RGB", (9, 9), "red")] * 2)
    assert plain != with_cover


def test_empty_rows_and_extra_rows():
    assert open_png(share_image.build_share_image("T", "S", []))
    assert open_png(share_image.build_share_image("T", "S", rows(15)))


def test_fetch_cover_failure_gives_none(monkeypatch):
    def boom(*args, **kwargs):
        raise OSError("offline")
    monkeypatch.setattr(share_image.request, "urlopen", boom)
    assert share_image.fetch_covers(["http://x/a.jpg", None]) == [None, None]
