"""Shareable top-10 image card, drawn with Pillow."""
from concurrent.futures import ThreadPoolExecutor
from io import BytesIO
from urllib import request

from PIL import Image, ImageDraw, ImageFont

WIDTH, HEIGHT = 1080, 1350  # portrait, suits social posts
BG = "#121212"
GREEN = "#1DB954"
WHITE = "#FFFFFF"
GREY = "#B3B3B3"
ROW_BG = "#1E1E1E"
MARGIN = 60
HEADER_H = 250
FOOTER_H = 90
MAX_ROWS = 10
COVER_SIZE = 96

FONT_REGULAR = ["/System/Library/Fonts/Supplemental/Arial.ttf",
                "/System/Library/Fonts/Helvetica.ttc",
                "/Library/Fonts/Arial.ttf"]
FONT_BOLD = ["/System/Library/Fonts/Supplemental/Arial Bold.ttf",
             "/System/Library/Fonts/Helvetica.ttc",
             "/Library/Fonts/Arial Bold.ttf"]


def _font(bold, size):
    """A TrueType font at this size, or Pillow's built-in font if none is found."""
    for path in (FONT_BOLD if bold else FONT_REGULAR):
        try:
            return ImageFont.truetype(path, size)
        except OSError:
            continue
    return ImageFont.load_default(size=size)


def _fit(draw, text, font, max_width):
    """text, cut short with an ellipsis if it is wider than max_width."""
    text = str(text)
    if draw.textlength(text, font=font) <= max_width:
        return text
    while text and draw.textlength(text + "…", font=font) > max_width:
        text = text[:-1]
    return text.rstrip() + "…"


def fetch_cover(url, timeout=8):
    """Download one cover as a PIL image; None if it can't be fetched (best effort)."""
    if not url:
        return None
    try:
        with request.urlopen(url, timeout=timeout) as response:
            return Image.open(BytesIO(response.read())).convert("RGB")
    except (OSError, ValueError):  # any failure just means no cover for this row
        return None


def fetch_covers(urls, workers=8):
    """fetch_cover for each url, in parallel, keeping the order."""
    with ThreadPoolExecutor(max_workers=workers) as pool:
        return list(pool.map(fetch_cover, urls))


def build_share_image(title, subtitle, rows, covers=None, round_covers=False):
    """PNG bytes of a top-10 card.

    rows: (rank, name, secondary text, streams), at most the first 10 are drawn.
    covers: optional list of PIL images (or None) matching rows; missing ones are skipped.
    """
    rows = list(rows)[:MAX_ROWS]
    covers = list(covers or [])
    any_cover = any(cover is not None for cover in covers[:MAX_ROWS])
    image = Image.new("RGB", (WIDTH, HEIGHT), BG)
    draw = ImageDraw.Draw(image)
    inner = WIDTH - 2 * MARGIN

    # header
    draw.rectangle([0, 0, WIDTH, 14], fill=GREEN)
    draw.text((MARGIN, 70), _fit(draw, title, _font(True, 64), inner), font=_font(True, 64), fill=WHITE)
    draw.text((MARGIN, 160), _fit(draw, subtitle, _font(False, 38), inner), font=_font(False, 38), fill=GREEN)

    # rows
    row_h = (HEIGHT - HEADER_H - FOOTER_H) / MAX_ROWS
    name_font, small_font = _font(True, 34), _font(False, 26)
    rank_font, count_font = _font(True, 42), _font(True, 30)
    for i, (rank, name, secondary, streams) in enumerate(rows):
        top = HEADER_H + i * row_h
        box = [MARGIN, top + 4, WIDTH - MARGIN, top + row_h - 4]
        draw.rounded_rectangle(box, radius=14, fill=ROW_BG)
        mid = (box[1] + box[3]) / 2
        draw.text((MARGIN + 28, mid), str(rank), font=rank_font, fill=GREEN, anchor="lm")
        x = MARGIN + 120
        cover = covers[i] if i < len(covers) else None
        size = min(COVER_SIZE, int(row_h - 16))
        if cover is not None:
            thumb = cover.convert("RGB").resize((size, size))
            mask = Image.new("L", (size, size), 0)
            ImageDraw.Draw(mask).rounded_rectangle(
                [0, 0, size - 1, size - 1], radius=size // 2 if round_covers else 8, fill=255)
            image.paste(thumb, (x, int(mid - size / 2)), mask)
        if any_cover:  # keep names lined up even when one row has no cover
            x += size + 24
        count_text = f"{streams:,} streams"
        count_w = draw.textlength(count_text, font=count_font)
        draw.text((box[2] - 24, mid), count_text, font=count_font, fill=WHITE, anchor="rm")
        text_w = box[2] - 24 - count_w - 24 - x
        if secondary:
            draw.text((x, mid - 4), _fit(draw, name, name_font, text_w), font=name_font, fill=WHITE, anchor="ls")
            draw.text((x, mid + 10), _fit(draw, secondary, small_font, text_w), font=small_font, fill=GREY, anchor="lt")
        else:
            draw.text((x, mid), _fit(draw, name, name_font, text_w), font=name_font, fill=WHITE, anchor="lm")

    # footer
    draw.text((WIDTH / 2, HEIGHT - FOOTER_H / 2), "Spotify Streaming History", font=_font(False, 26),
              fill=GREY, anchor="mm")
    out = BytesIO()
    image.save(out, format="PNG")
    return out.getvalue()
