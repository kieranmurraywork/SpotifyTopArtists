"""Safely unpack a Spotify "Extended streaming history" zip into the history folder."""
import fnmatch
import io
import json
import os
import posixpath
import shutil
import tempfile
import zipfile

# Starts with SpotifyStreamingHistory.HISTORY_DIR_PREFIX, so it is read as history.
# It only ever holds uploaded files: a new upload replaces its contents.
UPLOAD_DIR_NAME = "Spotify Extended Streaming History (uploaded)"
HISTORY_PATTERNS = ("Streaming_History_Audio*.json", "Streaming_History_Video*.json")


def _history_members(archive):
    """[(member, safe basename)] for the history files in the zip.

    Members with an absolute path or a '..' part are skipped (zip-slip), and the rest
    are flattened to their basename, so nothing can land outside the target folder."""
    members = []
    for info in archive.infolist():
        if info.is_dir():
            continue
        name = info.filename.replace("\\", "/")
        parts = name.split("/")
        if name.startswith("/") or ".." in parts or (parts[0] and parts[0].endswith(":")):
            continue
        base = posixpath.basename(name)
        if any(fnmatch.fnmatchcase(base, pattern) for pattern in HISTORY_PATTERNS):
            members.append((info, base))
    return members


def extract_history_zip(zip_source, base_dir):
    """Extract the streaming-history JSON files of an export zip into
    `<base_dir>/Spotify Extended Streaming History (uploaded)/`, replacing that folder's
    contents. Returns the number of files extracted.

    zip_source: the zip's bytes or a path to it. Raises ValueError (with a message fit
    for the user) if it isn't a zip or has no history files; nothing is changed then."""
    try:
        source = io.BytesIO(zip_source) if isinstance(zip_source, (bytes, bytearray)) else zip_source
        archive = zipfile.ZipFile(source)
    except (zipfile.BadZipFile, OSError) as error:
        raise ValueError("That file isn't a valid zip. Upload the .zip Spotify emailed you.") from error

    with archive:
        members = _history_members(archive)
        if not members:
            raise ValueError("No Streaming_History_Audio*.json files found in that zip. Make sure it "
                             "is the 'Extended streaming history' export, not the account data one.")
        os.makedirs(base_dir, exist_ok=True)
        # Work in a temp folder next to the target (same disk, and its name doesn't start
        # with the history prefix so it is never read), then swap it in.
        work = tempfile.mkdtemp(prefix=".upload-", dir=base_dir)
        try:
            staged = os.path.join(work, "new")
            os.mkdir(staged)
            root = os.path.realpath(staged)
            names = set()
            for info, base in members:
                target = os.path.realpath(os.path.join(staged, base))
                if os.path.dirname(target) != root:
                    continue  # would land outside the folder
                with archive.open(info) as source_file, open(target, "wb") as out:
                    shutil.copyfileobj(source_file, out)
                names.add(base)
            if not names:
                raise ValueError("No usable history files found in that zip.")
            for name in names:  # check before swapping in: a broken file would stop the app loading
                try:
                    with open(os.path.join(staged, name), encoding="utf-8") as staged_file:
                        json.load(staged_file)
                except ValueError as error:
                    raise ValueError(f"{name} in that zip isn't valid JSON, so nothing was changed.") from error
            final = os.path.join(base_dir, UPLOAD_DIR_NAME)
            old = os.path.join(work, "old")
            if os.path.isdir(final):
                os.rename(final, old)
            try:
                os.rename(staged, final)
            except OSError:
                if os.path.isdir(old):
                    os.rename(old, final)  # put the previous upload back
                raise
            return len(names)
        except zipfile.BadZipFile as error:  # corrupt member found while reading
            raise ValueError("That zip is damaged and couldn't be read.") from error
        finally:
            shutil.rmtree(work, ignore_errors=True)
