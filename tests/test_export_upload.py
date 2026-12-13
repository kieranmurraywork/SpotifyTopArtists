import io
import json
import os
import zipfile

import pytest

import export_upload
import SpotifyStreamingHistory as history_module

UPLOADED = export_upload.UPLOAD_DIR_NAME


def make_zip(members):
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        for name, content in members.items():
            archive.writestr(name, content)
    return buffer.getvalue()


def stream(ts, song="Song", ms=60_000):
    return {"ts": ts, "master_metadata_track_name": song, "master_metadata_album_artist_name": "Artist",
            "master_metadata_album_album_name": "Album", "spotify_track_uri": "spotify:track:x",
            "ms_played": ms}


def test_extracts_only_history_files_flattened(tmp_path):
    data = make_zip({
        "Spotify Extended Streaming History/Streaming_History_Audio_2020.json": "[]",
        "Spotify Extended Streaming History/Streaming_History_Video_2020.json": "[]",
        "Spotify Extended Streaming History/ReadMeFirst.pdf": "x",
        "Streaming_History_Audio_2021.txt": "x",
    })
    assert export_upload.extract_history_zip(data, tmp_path) == 2
    assert sorted(os.listdir(tmp_path / UPLOADED)) == ["Streaming_History_Audio_2020.json",
                                                       "Streaming_History_Video_2020.json"]
    assert os.listdir(tmp_path) == [UPLOADED]  # no temp folder left behind


def test_accepts_a_zip_path(tmp_path):
    path = tmp_path / "export.zip"
    path.write_bytes(make_zip({"Streaming_History_Audio_2020.json": "[]"}))
    assert export_upload.extract_history_zip(str(path), tmp_path / "base") == 1


def test_zip_slip_members_stay_inside_the_folder(tmp_path):
    base = tmp_path / "base"
    data = make_zip({
        "../evil.json": "x",
        "../Streaming_History_Audio_evil.json": "x",
        "/abs/Streaming_History_Audio_abs.json": "x",
        "a/../../Streaming_History_Audio_up.json": "x",
        "ok/Streaming_History_Audio_ok.json": "[]",
    })
    assert export_upload.extract_history_zip(data, base) == 1
    assert os.listdir(base / UPLOADED) == ["Streaming_History_Audio_ok.json"]
    assert not (tmp_path / "evil.json").exists()
    assert not (tmp_path / "Streaming_History_Audio_evil.json").exists()
    assert os.listdir(tmp_path) == ["base"]


def test_not_a_zip_is_a_clear_error(tmp_path):
    with pytest.raises(ValueError, match="isn't a valid zip"):
        export_upload.extract_history_zip(b"definitely not a zip", tmp_path)
    assert os.listdir(tmp_path) == []


def test_zip_without_history_files_is_a_clear_error(tmp_path):
    with pytest.raises(ValueError, match="No Streaming_History_Audio"):
        export_upload.extract_history_zip(make_zip({"notes.txt": "x"}), tmp_path)
    assert os.listdir(tmp_path) == []


def test_new_upload_replaces_only_the_uploaded_folder(tmp_path):
    other = tmp_path / "Spotify Extended Streaming History"
    other.mkdir()
    (other / "Streaming_History_Audio_2019.json").write_text("[]")
    export_upload.extract_history_zip(make_zip({"Streaming_History_Audio_old.json": "[]"}), tmp_path)
    export_upload.extract_history_zip(make_zip({"Streaming_History_Audio_new.json": "[]"}), tmp_path)
    assert os.listdir(tmp_path / UPLOADED) == ["Streaming_History_Audio_new.json"]
    assert os.listdir(other) == ["Streaming_History_Audio_2019.json"]
    assert sorted(os.listdir(tmp_path)) == sorted([UPLOADED, other.name])


def test_failed_upload_keeps_the_previous_one(tmp_path):
    export_upload.extract_history_zip(make_zip({"Streaming_History_Audio_old.json": "[]"}), tmp_path)
    with pytest.raises(ValueError):
        export_upload.extract_history_zip(b"junk", tmp_path)
    assert os.listdir(tmp_path / UPLOADED) == ["Streaming_History_Audio_old.json"]


def test_uploaded_folder_is_read_as_history(tmp_path, monkeypatch):
    monkeypatch.setattr(history_module, "HISTORY_BASE_DIR", str(tmp_path))
    assert history_module.history_files() == []
    assert not history_module.has_history()
    export_upload.extract_history_zip(make_zip({"x/Streaming_History_Audio_2021.json": "[]"}), tmp_path)
    assert history_module.has_history()
    assert 2021 in history_module.available_years()


def test_parse_history_counts_exact_duplicates_once(tmp_path):
    first = tmp_path / "Streaming_History_Audio_a.json"
    second = tmp_path / "Streaming_History_Audio_b.json"
    plays = [stream("2020-01-01T10:00:00Z"), stream("2020-01-02T10:00:00Z", song="Other")]
    first.write_text(json.dumps(plays))
    # the same export again, plus one new play and one that differs only by song
    second.write_text(json.dumps(plays + [stream("2020-01-03T10:00:00Z"),
                                          stream("2020-01-01T10:00:00Z", song="Different")]))
    frame = history_module._parse_history([str(first), str(second)])
    assert len(frame) == 4
    assert frame["ts"].is_monotonic_increasing


def test_corrupt_json_changes_nothing(tmp_path):
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as archive:
        archive.writestr("x/Streaming_History_Audio_2024.json", "[{not json")
    with pytest.raises(ValueError, match="isn't valid JSON"):
        export_upload.extract_history_zip(buf.getvalue(), str(tmp_path))
    assert not (tmp_path / export_upload.UPLOAD_DIR_NAME).exists()
