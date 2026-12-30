import argparse
import glob
import json
import os
import threading
from collections import Counter
from itertools import combinations

try:
    import orjson  # roughly twice as fast as json for the big history files
except ImportError:
    orjson = None

import pandas as pd
from dateutil.parser import parse
from matplotlib import pyplot as plt

from main import (
    average_image,
    cover_to_rgb,
    create_playlist,
    create_spotify_client,
    download_covers,
)
from recent_plays import RECENT_FILE, read_recent, recent_signature, recent_years
from spotify_lookup import track_details

# Every folder whose name starts with this is read, so a second export
# (e.g. "Spotify Extended Streaming History 2") is included automatically.
HISTORY_DIR_PREFIX = "Spotify Extended Streaming History"
# Where the export folders (and the cache) live. SPOTIFY_HISTORY_DIR lets a test copy of
# the app use its own empty folder, with its own cache and no real recent plays.
HISTORY_BASE_DIR = os.getenv("SPOTIFY_HISTORY_DIR", ".")
# Spotify only counts a play as a stream once it passes 30 seconds.
MIN_STREAM_MS = 30_000
# Cleaned streams are saved here after the first load, so later runs skip the JSON.
_USING_DEFAULT_DIR = HISTORY_BASE_DIR == "."
CACHE_FILE = os.path.join(HISTORY_BASE_DIR, "history_cache.parquet")
CACHE_INFO_FILE = os.path.join(HISTORY_BASE_DIR, "history_cache.json")
# Recent API plays are merged only for the real (default) folder.
# (no argument = the default recent_plays.parquet).
RECENT_ARGS = () if _USING_DEFAULT_DIR else (os.path.join(HISTORY_BASE_DIR, RECENT_FILE),)
# Bump this whenever the cleaning rules in _parse_history change, to force a rebuild.
CACHE_VERSION = 3  # 2: keeps ms_played for the listening-hours stat; 3: drops exact duplicates
# Two album names are one album if they share this part of the smaller one's played tracks.
MIN_SHARED_TRACKS = 1 / 3
STREAM_COLUMNS = ["ts", "song", "album", "artist", "uri", "ms_played"]


def history_files():
    """All audio and video streaming-history JSON files, across every export folder."""
    files = glob.glob(os.path.join(glob.escape(HISTORY_BASE_DIR), f"{HISTORY_DIR_PREFIX}*",
                                   "Streaming_History_*.json"))
    return sorted(f for f in files if os.path.basename(f).startswith(("Streaming_History_Audio",
                                                                       "Streaming_History_Video")))


def available_years():
    """Years that appear in the history file names, e.g. [2013, 2014, ..., 2026],
    plus any year only seen in the recent plays."""
    years = set(recent_years(*RECENT_ARGS))
    for path in history_files():
        for part in os.path.basename(path).removesuffix(".json").split("_"):
            # handles both "..._2018.json" and "..._2018-2020_1.json"
            for piece in part.split("-"):
                if len(piece) == 4 and piece.isdigit():
                    years.add(int(piece))
    return sorted(years)


def has_history():
    """True if there is at least one history file to read."""
    return bool(history_files())


def summary_stats(history=None):
    """Headline numbers for the welcome screen: {"streams", "hours", "first_year",
    "last_year", "artists"}. Hours count only plays that have a duration."""
    if history is None:
        history = load_history()
    if history.empty:
        return {"streams": 0, "hours": 0, "first_year": None, "last_year": None, "artists": 0}
    years = history["ts"].str[:4].astype(int)
    return {
        "streams": len(history),
        "hours": round(float(history["ms_played"].fillna(0).sum()) / 3_600_000),
        "first_year": int(years.min()),
        "last_year": int(years.max()),
        "artists": history["artist"].nunique(),
    }


def _read_json(path):
    if orjson is not None:
        with open(path, "rb") as json_file:
            return orjson.loads(json_file.read())
    with open(path, encoding="utf-8") as json_file:
        return json.load(json_file)


def _parse_history(files):
    """Parse the raw export into a DataFrame of counted streams, oldest first.

    Plays shorter than 30 seconds, podcasts, audiobooks and unknown tracks are dropped.
    Exact duplicate records (same ts, song, artist, album and uri) are counted once, so
    two exports covering the same period don't double the streams.
    """
    records = {}
    for path in files:
        for stream in _read_json(path):
            song = stream.get("master_metadata_track_name")
            artist = stream.get("master_metadata_album_artist_name")
            album = stream.get("master_metadata_album_album_name")
            if song is None or artist is None or album is None:
                continue  # podcasts, audiobooks and unknown tracks
            ms_played = stream.get("ms_played") or 0
            if ms_played < MIN_STREAM_MS:
                continue  # skipped before it counted as a stream
            uri = stream.get("spotify_track_uri")
            records.setdefault((stream["ts"], song, album, artist, uri), ms_played)
    records = sorted((*key, ms) for key, ms in records.items())  # timestamps are ISO 8601, so text order is time order
    return pd.DataFrame.from_records(records, columns=STREAM_COLUMNS)


def _history_signature(files):
    """Identifies the current export: each file's name, size and modified time,
    plus the cleaning rules. If any of it changes, the cache is rebuilt."""
    return {
        "version": CACHE_VERSION,
        "min_stream_ms": MIN_STREAM_MS,
        "files": [[path, os.path.getsize(path), os.path.getmtime(path)] for path in files],
    }


# in-memory copy, reused while the export and the recent plays file are unchanged
_loaded = {"signature": None, "history": None}
_loading = threading.Lock()  # so a page and the background work share one load instead of doing it twice


def _merge_recent(history):
    """Add the recent plays (from the API) to the export's streams, oldest first.

    A recent play is dropped if its ts is already in the export, or is not newer than the
    export's newest ts (the two sources overlap for the days the export covers)."""
    recent = read_recent(*RECENT_ARGS)
    if recent.empty:
        return history
    recent = recent[~recent["ts"].isin(history["ts"])]
    if not history.empty:
        recent = recent[recent["ts"] > history["ts"].max()]
    if recent.empty:
        return history
    merged = pd.concat([history, recent[STREAM_COLUMNS]], ignore_index=True)
    return merged.sort_values("ts", kind="stable", ignore_index=True)


def _merge_spellings(history):
    """Give names that differ only by capital letters one spelling, the most recent one, so
    a title Spotify re-capitalised ("Dream of You" -> "Dream Of You") counts as one song.
    Songs and albums are matched within an artist, so another artist's "HOME" stays as it is.
    `history` is oldest first; the rows, their order and everything else stay the same."""
    history = history.copy()
    for column, within in (("artist", []), ("song", ["artist"]), ("album", ["artist"])):
        # the distinct spellings, in the order they were last played
        names = history[[*within, column]].drop_duplicates(keep="last")
        folded = names[column].str.casefold()
        newest = names.groupby([*(names[key] for key in within), folded])[column].transform("last")
        changed = names[column] != newest
        if not changed.any():
            continue
        new_names = dict(zip(names.loc[changed, [*within, column]].itertuples(index=False, name=None),
                             newest[changed]))
        candidates = history[column].isin(names.loc[changed, column])
        rows = history.loc[candidates, [*within, column]]
        history.loc[candidates, column] = [new_names.get(key, key[-1])
                                           for key in rows.itertuples(index=False, name=None)]
    return history


def _join_names(groups):
    """{name: the set of all names it belongs with} for groups of names that belong together.
    Groups that have a name in common become one."""
    joined = {}
    for group in groups:
        names = set()
        for name in group:
            names |= joined.get(name, {name})
        for name in names:
            joined[name] = names
    return joined


def _name_keys(history, column, names):
    """The (column, artist) pair of each play that has one of these pairs, as a Series."""
    rows = history[history[column].isin({name for name, _ in names})]
    keys = pd.Series(list(rows[[column, "artist"]].itertuples(index=False, name=None)),
                     index=rows.index, dtype=object)
    return keys[keys.isin(names)]


def _merge_renamed(history):
    """Count a song whose name changed on Spotify as one song: two names that share a track
    ID are the same recording. IDs only ever join names, never split them, because one song
    often has several IDs (single, album, deluxe).

    Every play of the song gets its newest title. A change of credited artist goes in a new
    "song_artist" column (the artist to list the song under), so artist totals, which use
    "artist", don't move. "song_names" holds all the names of a joined song ("" for the
    rest), so searching for an old name still finds it. `history` is oldest first."""
    history = history.copy()
    history["song_artist"] = history["artist"]
    history["song_names"] = ""
    has_uri = history["uri"].notna() & (history["uri"] != "")
    pairs = history.loc[has_uri, ["uri", "song", "artist"]].drop_duplicates()
    pairs = pairs[pairs.duplicated("uri", keep=False)]  # IDs seen under more than one name
    if pairs.empty:
        return history

    # Join names through the IDs they share (a name can share different IDs with different names)
    joined = _join_names(list(group[["song", "artist"]].itertuples(index=False, name=None))
                         for _, group in pairs.groupby("uri", sort=False))
    keys = _name_keys(history, "song", joined)
    newest = {}  # a later play overwrites an earlier one, so each song ends on its latest name
    for name in keys.drop_duplicates(keep="last"):
        newest[id(joined[name])] = name
    history.loc[keys.index, "song"] = [newest[id(joined[name])][0] for name in keys]
    history.loc[keys.index, "song_artist"] = [newest[id(joined[name])][1] for name in keys]
    history.loc[keys.index, "song_names"] = [" ".join(f"{song} {artist}" for song, artist in sorted(joined[name]))
                                             for name in keys]
    return history


def _merge_albums(history):
    """Count an album whose name changed on Spotify ("True - Bonus Edition" -> "True") as one.

    Two album names are joined when they share at least MIN_SHARED_TRACKS of the track IDs
    played from the smaller one. A single shared ID is not enough: separate releases can have
    a track in common. The album gets the name with the most plays (the newer one in a tie),
    so one play under a new name doesn't rename it. As for songs, a change of credited artist
    goes in "album_artist", and "album_names" holds all the names for searching."""
    history = history.copy()
    history["album_artist"] = history["artist"]
    history["album_names"] = ""
    has_uri = history["uri"].notna() & (history["uri"] != "")
    pairs = history.loc[has_uri, ["uri", "album", "artist"]].drop_duplicates()
    shared = Counter()  # (name, name) -> how many IDs they share
    for _, group in pairs[pairs.duplicated("uri", keep=False)].groupby("uri", sort=False):
        shared.update(combinations(sorted(group[["album", "artist"]].itertuples(index=False, name=None)), 2))
    if not shared:
        return history

    tracks = pairs.groupby(["album", "artist"]).size()
    joined = _join_names(names for names, count in shared.items()
                         if count >= MIN_SHARED_TRACKS * min(tracks[name] for name in names))
    keys = _name_keys(history, "album", joined)
    plays = Counter(keys)
    order = {name: position for position, name in enumerate(keys.drop_duplicates(keep="last"))}
    best = {name: max(names, key=lambda n: (plays[n], order[n])) for name, names in joined.items()}
    history.loc[keys.index, "album"] = [best[name][0] for name in keys]
    history.loc[keys.index, "album_artist"] = [best[name][1] for name in keys]
    history.loc[keys.index, "album_names"] = [" ".join(album for album, _ in sorted(joined[name])) for name in keys]
    return history


def load_history():
    """All counted streams as a DataFrame (columns: ts, song, album, artist, uri), oldest first.

    Order of preference: the copy already in memory, then the Parquet cache on disk,
    then parsing the JSON export (which also refreshes the cache). Any change to the
    export files rebuilds the cache automatically. Names differing only by capital letters
    get one spelling here, and renamed songs and albums become one (all after the
    cache, as a recent play can bring a new name).
    """
    with _loading:
        return _load_history()


def _load_history():
    files = history_files()
    if not files:
        raise FileNotFoundError(
            f"No Streaming_History_*.json files found in a '{HISTORY_DIR_PREFIX}' folder. "
            "Extract your Spotify data export into this directory first."
        )
    signature = _history_signature(files)
    memory_key = (signature, recent_signature(*RECENT_ARGS))  # changes when recent_plays.parquet changes
    if _loaded["signature"] == memory_key:
        return _loaded["history"]

    history = None
    try:
        with open(CACHE_INFO_FILE, encoding="utf-8") as info:
            if json.load(info) == signature:
                history = pd.read_parquet(CACHE_FILE)
    except (OSError, ValueError):
        history = None  # no cache yet, or it's unreadable: rebuild below

    if history is None:
        print("Reading streaming history files (first run or export changed)...")
        history = _parse_history(files)
        try:
            history.to_parquet(CACHE_FILE, index=False)
            with open(CACHE_INFO_FILE, "w", encoding="utf-8") as info:
                json.dump(signature, info)
        except (OSError, ImportError) as error:
            print(f"Couldn't save the history cache ({error}); it will be re-read next time.")

    history = _merge_albums(_merge_renamed(_merge_spellings(_merge_recent(history))))
    _loaded["signature"], _loaded["history"] = memory_key, history
    return history


def song_artist(history):
    """The artist each play's song is listed under: "song_artist" from load_history, or the
    plain artist for a history made without it."""
    return history.get("song_artist", history["artist"])


def album_artist(history):
    """Like song_artist, for the album each play belongs to."""
    return history.get("album_artist", history["artist"])


def readInStreams(year, ignore=None, only_artist=None):
    """Load every stream from the export, optionally for one year only.

    year: a year (int or str) or "all". Filtering uses each stream's own timestamp,
    so it doesn't matter which file a stream happens to be stored in.
    ignore: artist names to leave out (case-insensitive).
    only_artist: if given, keep only this artist's streams (case-insensitive).
    Plays shorter than 30 seconds are skipped, matching how Spotify counts streams.
    Streams are returned oldest first.
    """
    history = load_history()
    year = str(year)
    if year != "all":
        history = history[history["ts"].str.startswith(year)]
    ignored = {name.casefold() for name in (ignore or [])}
    if ignored:
        history = history[~history["artist"].str.casefold().isin(ignored)]
    if only_artist:
        history = history[history["artist"].str.casefold() == only_artist.casefold()]

    uris = history["uri"].astype(object)
    streams = {
        "song": history["song"].tolist(),
        "album": history["album"].tolist(),
        "artist": history["artist"].tolist(),
        "uri": uris.where(uris.notna(), None).tolist(),  # missing URIs stay None
        "date": history["ts"].tolist(),
    }
    song_pairs = list(zip(streams["song"], song_artist(history).tolist(), streams["uri"]))
    album_pairs = list(zip(streams["album"], album_artist(history).tolist(), streams["uri"]))
    return streams, song_pairs, streams["artist"], album_pairs


def most_played_uris(items):
    """Map (name, artist) -> the track URI played most for it, the newest in a tie (skipping missing
    ones). A song or album often has several releases (single, album, remix), and this decides whose
    cover is shown. `items` is (name, artist, uri) for every play, oldest first."""
    plays = Counter(items)
    last = {item: position for position, item in enumerate(items)}
    # least played first, so the most played is what stays
    return {(name, artist): uri for name, artist, uri in sorted(plays, key=lambda item: (plays[item], last[item]))
            if isinstance(uri, str) and uri}


def _bar_chart(rows, columns, x, title, xlabel):
    """Bar chart of stream counts (not shown; call plt.show() to display it)."""
    df = pd.DataFrame(rows, columns=columns)
    df.plot.bar(x=x, y="count", legend=False, figsize=(20, 10))
    plt.title(title)
    plt.xlabel(xlabel)
    plt.ylabel("Streams")
    plt.xticks(rotation=45, ha="right")
    plt.tight_layout()
    #plt.show()


def topArtists(artists, range, plot=True):
    top_list = Counter(artists).most_common(range)
    topArtistsList = []
    for artist, count in top_list:
        print(artist, count)
        topArtistsList.append((artist, count))
    if plot:
        _bar_chart(top_list, ["artist", "count"], "artist", "Top Artists", "Artist")
    return topArtistsList


def topSongs(songs, range, year, sp, make_cover=True, plot=True):
    """Top songs by stream count.

    Returns ([((song, artist, uri), count), ...], average cover image or None).
    make_cover=False skips downloading the covers (the image is only needed for a playlist
    cover), which saves most of the time when you just want the list.
    """
    uri_map = most_played_uris(songs)
    top_list = Counter((song, artist) for song, artist, _ in songs).most_common(range)
    result = [((song, artist, uri_map.get((song, artist))), count) for (song, artist), count in top_list]

    print("---- Top Songs ----")
    for position, ((song, artist), count) in enumerate(top_list, start=1):
        print(position, song, count)

    outputImage = None
    if make_cover:
        details = track_details(sp, [uri for (_, _, uri), _ in result])  # one request per 50 songs
        urls = [details[uri]["cover"] for (_, _, uri), _ in result
                if uri in details and details[uri]["cover"]]
        if urls:
            outputImage = average_image([cover_to_rgb(img) for img in download_covers(urls)])
            outputImage.save("Top Song Average New.jpg")  # save the image as a jpg

    if plot:
        _bar_chart([(song, artist, count) for (song, artist), count in top_list],
                   ["song", "artist", "count"], "song", "Top Songs", "Song")
    return result, outputImage


def topAlbum(albums, range, sp, plot=True):
    """Top albums by stream count. Returns [((album, artist, a track uri), count), ...]."""
    uri_map = most_played_uris(albums)
    top_list = Counter((album, artist) for album, artist, _ in albums).most_common(range)

    print("---- Top Albums ----")
    for position, ((album, artist), count) in enumerate(top_list, start=1):
        print(position, album, count)
    if plot:
        _bar_chart([(album, artist, count) for (album, artist), count in top_list],
                   ["album", "artist", "count"], "album", "Top Albums", "Album")
    return [((album, artist, uri_map.get((album, artist))), count) for (album, artist), count in top_list]


def firstTimePlayed(streams, song, artist):
    """Earliest stream of a song, as (datetime, song, artist), or None if never played.

    Expects streams from readInStreams, which are sorted oldest first.
    """
    song, artist = song.casefold(), artist.casefold()
    for date, s, a in zip(streams["date"], streams["song"], streams["artist"]):
        if s.casefold() == song and a.casefold() == artist:
            return parse(date), s, a
    return None


def first_plays(query, limit=10):
    """Search the whole history for songs. Every word of the query must appear in the
    song title or the artist name (case-insensitive, in any order), so
    "august taylor swift" finds august by Taylor Swift.

    Returns [(song, artist, first played datetime, plays, track uri or None)],
    most played first, at most `limit` of them; [] for a blank query or no match.
    The URI is the most recent one seen for that song.
    """
    words = query.casefold().split()
    if not words:
        return []
    history = load_history()
    text = history["song"] + " " + history["artist"]
    if "song_names" in history:
        text = text + " " + history["song_names"]  # a renamed song is found by its old names too
    text = text.str.casefold()
    mask = pd.Series(True, index=history.index)
    for word in words:
        mask &= text.str.contains(word, regex=False)
    matches = history[mask]
    matches = matches.assign(artist=song_artist(matches))
    if matches.empty:
        return []
    # timestamps are ISO 8601 text, so the smallest is the earliest; history is oldest
    # first, so "last" is the newest URI ("last" skips missing values)
    grouped = (matches.groupby(["song", "artist"], sort=False)
               .agg(first=("ts", "min"), plays=("ts", "count"), uri=("uri", "last"))
               .sort_values("plays", ascending=False, kind="stable")
               .head(limit))
    return [(name, by, parse(first), int(plays), None if pd.isna(uri) else uri)
            for (name, by), first, plays, uri in grouped.itertuples(name=None)]


def main():
    years = available_years()
    parser = argparse.ArgumentParser(description="See your top songs of a year.")
    parser.add_argument(
        "-t",
        "--type",
        metavar="type",
        choices=["artists", "songs", "albums"],
        default="songs",
        help="Whether to show top songs, top artists, or top albums (default: songs)"
    )
    parser.add_argument(
        "-y",
        "--year",
        metavar="year",
        choices=[str(y) for y in years] + ["all"],
        default="all",
        help=f"Year to check ({years[0] if years else '?'}-{years[-1] if years else '?'}, "
             "or 'all'; default: all)",
    )
    parser.add_argument(
        "-r",
        "--range",
        metavar="range",
        default=10,
        help="Number of items to show (default: 10)",
        type=int
    )
    parser.add_argument(
        "-p",
        "--playlist",
        action="store_true",
        help="Create a playlist of your top songs",
    )
    parser.add_argument(
        "-f",
        "--first_played",
        metavar=("SONG", "ARTIST"),
        nargs=2,
        default=None,
        help="Show when you first played a song, e.g. -f \"august\" \"Taylor Swift\"",
    )
    parser.add_argument(
        "-i",
        "--ignore",
        metavar="artist",
        nargs="+",
        default=[],
        help="Artists to leave out of top songs/albums/artists",
    )
    args = parser.parse_args()
    sp = create_spotify_client()

    streams, song_pairs, artists, albums = readInStreams(args.year, ignore=args.ignore)
    if args.first_played is not None:
        # first play is across your whole history, whatever --year is
        all_streams = streams if args.year == "all" else readInStreams("all")[0]
        first = firstTimePlayed(all_streams, *args.first_played)
        if first is None:
            print(f"{args.first_played[0]} by {args.first_played[1]} - never played")
        else:
            date, song, artist = first
            print(f"{song} by {artist} - First Played: {date}")
    match args.type:
        case "artists":
            topArtists(artists, args.range)
        case "songs":
            topSongList, outputImage = topSongs(song_pairs, args.range, args.year, sp)
            if args.playlist:
                uris = [uri for (_, _, uri), _ in topSongList if uri]
                create_playlist(sp, uris, outputImage, args.range, args.year)
        case "albums":
            topAlbum(albums, args.range, sp)


if __name__ == "__main__":
    main()
