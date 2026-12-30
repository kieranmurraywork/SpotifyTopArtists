from unittest.mock import MagicMock

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from spotipy.exceptions import SpotifyException

import room_login
import room_playlists


@pytest.fixture(autouse=True)
def nothing_saved(monkeypatch):
    monkeypatch.setattr(room_playlists, "_saved", {})


def item(n, **changes):
    return {"name": f"List {n}", "uri": f"spotify:playlist:{n}", "owner": {"display_name": "Someone"},
            "images": [{"url": f"small{n}", "width": 60}, {"url": f"big{n}", "width": 640}],
            "items": {"total": n}} | changes


def spotify(*pages):
    client = MagicMock()
    client.current_user_playlists.side_effect = [
        {"items": page, "next": "more" if i < len(pages) - 1 else None} for i, page in enumerate(pages)]
    return client


def ask(client, token="abc", now=0):
    return room_playlists.playlists(lambda: {"status": "connected", "token": token}, lambda _: client, lambda: now)


def test_every_page_in_order_without_gaps_or_repeats():
    client = spotify([item(1), None, item(2)], [item(2), item(3)])
    answer = ask(client)
    assert [each["name"] for each in answer["playlists"]] == ["List 1", "List 2", "List 3"]
    assert [call.kwargs["offset"] for call in client.current_user_playlists.call_args_list] == [0, 50]
    assert answer["playlists"][0] == {"name": "List 1", "owner": "Someone", "songs": 1, "cover": "big1",
                                      "link": "https://open.spotify.com/playlist/1", "uri": "spotify:playlist:1"}


def test_missing_details_dont_break_the_list():
    old = {key: value for key, value in item(3).items() if key != "items"} | {"tracks": {"total": 9}}
    found = ask(spotify([item(1, images=None, owner=None, name=" "), item(0), old,
                         item(4, images=[{"url": "mine", "width": None}], items=None)]))["playlists"]
    assert (found[0]["name"], found[0]["owner"], found[0]["cover"]) == ("Untitled playlist", "", None)
    assert [each["songs"] for each in found] == [1, 0, 9, None]
    assert found[3]["cover"] == "mine"


def test_asked_again_only_after_a_while_or_for_a_new_login():
    client = spotify([item(1)])
    ask(client)
    ask(client, now=59)
    assert client.current_user_playlists.call_count == 1
    assert ask(spotify([item(2)]), token="new", now=59)["playlists"][0]["name"] == "List 2"
    assert ask(spotify([item(3)]), token="new", now=200)["playlists"][0]["name"] == "List 3"


@pytest.mark.parametrize("status", ["disconnected", "unavailable", "offline"])
def test_without_a_login_spotify_isnt_asked(status):
    get_client = MagicMock()
    assert room_playlists.playlists(lambda: {"status": status}, get_client) == {"status": status}
    get_client.assert_not_called()


@pytest.mark.parametrize("problem, status", [
    (SpotifyException(403, -1, "no"), "refused"), (SpotifyException(429, -1, "wait"), "offline"),
    (ConnectionError(), "offline")])
def test_spotify_problems_are_a_status(problem, status):
    client = MagicMock()
    client.current_user_playlists.side_effect = problem
    assert ask(client) == {"status": status}


def test_this_machine_only(monkeypatch):
    monkeypatch.setattr(room_playlists, "playlists", lambda: {"status": "disconnected"})
    app = FastAPI()
    room_playlists.attach(app)

    def get(address, host="localhost:8080"):
        return TestClient(app, base_url=f"http://{host}", client=(address, 5000)).get("/room/playlists.json")

    assert get("127.0.0.1").json() == {"status": "disconnected"}
    assert get("127.0.0.1").headers["cache-control"] == "no-store"
    assert get("192.168.1.20").status_code == get("127.0.0.1", "evil.example").status_code == 403


def test_the_login_asks_to_see_private_playlists():
    assert "playlist-read-private" in room_login.SCOPE.split()
