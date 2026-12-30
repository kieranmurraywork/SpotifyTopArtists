"""Which releases count as albums: albums, EPs and compilations, but not singles (no NiceGUI, tested).

The record room's albums box and album award, and the dashboard's top albums, all use albums_only().
"""
import dashboard_stats
import missing_covers
import spotify_lookup
import SpotifyStreamingHistory

EP_TRACKS = 4  # Spotify calls EPs singles too: from this many tracks on it counts as an EP


def _releases(uris, look_up):
    """{track uri: [type, how many tracks] of the release it is on}, asking Spotify for the unsaved ones."""
    found = spotify_lookup.cached_releases(uris)
    unknown = [uri for uri in uris if uri not in found]
    if unknown:
        found.update(look_up("releases", unknown) or {})
    return {uri: release for uri, release in found.items() if release}


def albums_only(history, year, n, look_up=missing_covers.look_up):
    """The top n albums (as top_items gives them) with singles left out: only albums, EPs and
    compilations. What counts is the release its most played track is on. An album can share its
    name with its first single, so a single stays if you also played it from an album of that name.
    One whose type isn't known (no Spotify, a local file) stays too."""
    items = dashboard_stats.top_items(history, "albums", year, 1000)
    kept = []
    for start in range(0, len(items), spotify_lookup.TRACKS_PER_REQUEST):
        batch = items[start:start + spotify_lookup.TRACKS_PER_REQUEST]
        releases = _releases([item["uri"] for item in batch if item["uri"]], look_up)
        short = {uri for uri, (kind, tracks) in releases.items() if kind == "single" and tracks < EP_TRACKS}
        names = {(item["title"], item["subtitle"]) for item in batch if item["uri"] in short}
        rows = history[history["album"].isin([title for title, _ in names])]
        rows = rows.assign(under=SpotifyStreamingHistory.album_artist(rows))[["album", "under", "uri"]].dropna().drop_duplicates()
        tracks = [(uri, (album, under)) for album, under, uri in rows.itertuples(index=False) if (album, under) in names and uri not in short]
        others = _releases([uri for uri, _ in tracks], look_up)
        on_album = {name for uri, name in tracks if others.get(uri, ["single"])[0] != "single"}
        kept += [item for item in batch if item["uri"] not in short or (item["title"], item["subtitle"]) in on_album]
        if len(kept) >= n:
            break
    return kept[:n]
