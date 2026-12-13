"""Turn a top list into files the user can download."""
import csv
import io


def results_to_csv(result_type, data, links):
    """CSV text for a top list.

    result_type: "artists", "songs" or "albums" (as stored by the web app).
    data: the stored list: [(artist, count)] for artists,
          [((name, artist, uri), count)] for songs and albums.
    links: open.spotify.com link for each entry, in the same order ("#" or None if unknown).
    Columns: rank, name, artist (empty for artists), streams, spotify_link.
    """
    out = io.StringIO()
    writer = csv.writer(out)
    writer.writerow(["rank", "name", "artist", "streams", "spotify_link"])
    for rank, (entry, link) in enumerate(zip(data, links), start=1):
        if result_type == "artists":
            name, streams = entry
            artist = ""
        else:
            (name, artist, _uri), streams = entry
        writer.writerow([rank, name, artist, streams, "" if link in (None, "#") else link])
    return out.getvalue()
