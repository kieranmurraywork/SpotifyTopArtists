"""Which releases count as albums, and which plays count towards them (no NiceGUI, tested).

Spotify logs a play under the release it came from, so an album's songs are spread over the album
and its singles. Here a single's plays count towards the album its song is on, and singles
themselves are left out: only albums, EPs and compilations are listed. The record room's albums
box and album award, and the dashboard's top albums, all use top_albums().

A "name" below is one release as the history knows it: its (album, album_artist) pair.
"""
import threading
import time

import pandas as pd

import dashboard_stats
import missing_covers
import spotify_lookup
import SpotifyStreamingHistory

EP_TRACKS = 4  # Spotify calls EPs singles too: from this many tracks on it counts as an EP
PREFERRED = ["album", "ep", "compilation"]  # where a single's play goes when its song is on several
SECONDS_BETWEEN_REQUESTS = 1  # when learning types in the background, 50 tracks a request
MAX_WAITS, MAX_WAIT_SECONDS = 3, 120  # then give up: the next run carries on

_lock = threading.Lock()
_releases_of = {"history": None, "releases": None}   # the last history's _Releases
_counted = {"releases": None, "types": None, "plays": None}  # the last _count_plays answer


class _Releases:
    """What a history says about its releases, worked out once: which tracks and songs each has."""

    def __init__(self, history):
        rows = pd.DataFrame({"album": history["album"], "under": SpotifyStreamingHistory.album_artist(history),
                             "song": history["song"], "by": SpotifyStreamingHistory.song_artist(history),
                             "uri": history["uri"]})
        self.history = history
        self.name = rows.groupby(["album", "under"], sort=False, dropna=False).ngroup()  # a number for each play's name
        song = rows.groupby(["song", "by"], sort=False, dropna=False).ngroup()
        firsts = rows.loc[~self.name.duplicated(), ["album", "under"]]
        self.names = list(firsts.itertuples(index=False, name=None))
        self.number = {name: number for number, name in enumerate(self.names)}

        # each name's tracks, most played first (the newest first in a tie, as most_played_uris)
        played = pd.DataFrame({"name": self.name, "uri": rows["uri"], "at": range(len(rows))})
        played = played[played["uri"].astype("string").str.startswith("spotify:track:").fillna(False).astype(bool)]
        tracks = played.groupby(["name", "uri"], sort=False)["at"].agg(["size", "max"]).reset_index()
        tracks = tracks.sort_values(["size", "max"], ascending=False)
        self.tracks = {name: uris.tolist() for name, uris in tracks.groupby("name")["uri"]}
        self.all_tracks = tracks["uri"].unique().tolist()

        # each song's names, most played first
        self.song_on = pd.Series(list(zip(song.tolist(), self.name.tolist())), index=history.index, dtype=object)
        pairs = pd.DataFrame({"song": song, "name": self.name}).value_counts(sort=True)
        on = {}
        for number, name in pairs.index:
            on.setdefault(number, []).append(name)
        self.shared = {number: names for number, names in on.items() if len(names) > 1}
        self.sharing = sorted({name for names in self.shared.values() for name in names})


def _read(history):
    """The _Releases of this history, kept in memory until the history changes."""
    with _lock:
        if _releases_of["history"] is not history:
            _releases_of["releases"] = _Releases(history)
            _releases_of["history"] = history
        return _releases_of["releases"]


def _is_short(release):
    return bool(release) and release[0] == "single" and (release[1] or 0) < EP_TRACKS


def _kind(tracks, types):
    """"album", "ep", "compilation", "single", or None when not known (yet), for a name with these
    tracks. What counts is the release its most played track is on. An album can share its name with
    its first single, so a single is an album if you also played it from an album of that name."""
    release = types.get(tracks[0]) if tracks else None
    if not release or not release[0]:
        return None
    if not _is_short(release):
        return "ep" if release[0] == "single" else release[0]
    others = [types[uri][0] for uri in tracks[1:] if types.get(uri)]
    return next((kind for kind in others if kind and kind != "single"), "single")


def _to_ask(tracks, types):
    """The tracks whose release is still needed to know what a name is ([] when it's known)."""
    if not tracks:
        return []
    if tracks[0] not in types:
        return tracks[:1]
    if _is_short(types[tracks[0]]) and _kind(tracks, types) == "single":
        return [uri for uri in tracks[1:] if uri not in types]
    return []


def _count_plays(releases, types):
    """The history as its albums count it: "ts", "artist", and the "album" and "album_artist" each
    play counts for. "uri" is only there on plays really from that album, so its cover and link
    never come from a single. A play moves only from a single, to the album its song was played on;
    each play counts once."""
    with _lock:
        if _counted["releases"] is releases and _counted["types"] == types:
            return _counted["plays"]
    kinds = {}
    for name in releases.sharing:
        tracks = releases.tracks.get(name, [])
        kinds[name] = None if _to_ask(tracks, types) else _kind(tracks, types)
    moves = {}  # (song, single) -> the album its plays count for
    for song, names in releases.shared.items():
        homes = [name for name in names if kinds[name] in PREFERRED]
        if homes:
            home = min(homes, key=lambda name: PREFERRED.index(kinds[name]))  # the most played of the best kind
            moves.update({(song, name): home for name in names if kinds[name] == "single"})

    history = releases.history
    moved = releases.song_on.map(moves)
    counts_for = moved.fillna(releases.name).astype(int)
    uri = history["uri"].astype(object)
    single_tracks = {uri for uri, release in types.items() if _is_short(release)}
    names = pd.DataFrame(releases.names, columns=["album", "under"])
    plays = pd.DataFrame({"ts": history["ts"], "artist": history["artist"],
                          "album": names["album"].take(counts_for).values,
                          "album_artist": names["under"].take(counts_for).values,
                          "uri": uri.where(moved.isna() & ~uri.isin(single_tracks), None)})
    with _lock:
        _counted.update(releases=releases, types=types, plays=plays)
    return plays


def top_albums(history, year, n, look_up=missing_covers.look_up, least=1):
    """(the top n albums, as top_items gives them, and the plays they were counted from). A single's
    plays count towards its album, and singles are left out: only albums, EPs and compilations are
    listed. One whose type isn't known (no Spotify, a local file) stays, with its own plays.
    Spotify is asked for the types the list needs and that aren't saved yet. n None: all of them (up to
    the first 1000 names); least: only those with this many plays."""
    releases = _read(history)
    learnt = {}
    while True:
        types = spotify_lookup.cached_releases(releases.all_tracks) | learnt
        plays = _count_plays(releases, types)
        types, known = dict(types), len(learnt)
        kept = []
        items = [item for item in dashboard_stats.top_items(plays, "albums", year, 1000) if item["count"] >= least]
        for start in range(0, len(items), spotify_lookup.TRACKS_PER_REQUEST):
            batch = [(item, releases.tracks.get(releases.number[(item["title"], item["subtitle"])], []))
                     for item in items[start:start + spotify_lookup.TRACKS_PER_REQUEST]]
            for _ in range(2):  # the most played tracks, then the others of what looks like a single
                unknown = [uri for _, tracks in batch for uri in _to_ask(tracks, types)]
                found = look_up("releases", list(dict.fromkeys(unknown))) if unknown else None
                if found is None:
                    break
                answers = {uri: found.get(uri) for uri in unknown}
                learnt.update(answers)
                types.update(answers)
            for item, tracks in batch:
                if _kind(tracks, types) != "single":
                    own = next((uri for uri in tracks if not _is_short(types.get(uri))), None)
                    kept.append(item | {"uri": item["uri"] or own})
            if n is not None and len(kept) >= n:
                break
        if len(learnt) == known:
            return kept[:n], plays
        # something new was learnt: count again, as it may move plays


def albums_only(history, year, n, look_up=missing_covers.look_up):
    """The top n albums, as top_albums, without the plays."""
    return top_albums(history, year, n, look_up)[0]


def types_to_learn(history):
    """The tracks whose release isn't saved yet and could decide where a play counts: those of names
    that share a song with another name. [] when all are known."""
    releases = _read(history)
    types = spotify_lookup.cached_releases(releases.all_tracks)
    return list(dict.fromkeys(uri for name in releases.sharing for uri in _to_ask(releases.tracks.get(name, []), types)))


def learn_types(history, look_up=missing_covers.look_up, sleep=time.sleep):
    """Ask Spotify for every type in types_to_learn, 50 a request with a pause between, saving each
    answer. Slow: for the background only. Stops without a login, or after a few failures; the
    next run carries on from there. Returns how many tracks were looked up."""
    asked, waits, last = 0, 0, None
    while batch := types_to_learn(history)[:spotify_lookup.TRACKS_PER_REQUEST]:
        if batch == last and not waits:
            break  # answered but not saved: asking again wouldn't help
        last = batch
        if look_up("releases", batch) is not None:
            asked, waits = asked + len(batch), 0
            sleep(SECONDS_BETWEEN_REQUESTS)
            continue
        wait = missing_covers.pause_left()
        waits += 1
        if not wait or wait > MAX_WAIT_SECONDS or waits > MAX_WAITS:
            break
        sleep(wait)
    return asked


def learn_types_in_background():
    """Start learn_types on its own thread, so nothing waits for it (the web app's start)."""
    def learn():
        try:
            if asked := learn_types(SpotifyStreamingHistory.load_history()):
                print(f"Looked up the release of {asked} tracks.")
        except FileNotFoundError:
            pass  # no export yet
        except Exception as error:  # noqa: BLE001 - the app works without it
            print(f"Couldn't look up releases: {type(error).__name__}: {error}")

    # a daemon, so a pause never holds up closing or reloading the app
    threading.Thread(target=learn, name="learn-types", daemon=True).start()
