import asyncio
import inspect
import json
import threading

import pytest

import listening_tools
import mcp_server


def run_middleware(path, client, scope_type="http"):
    """Send one request through LoopbackOnly; returns (which app answered, status or None)."""
    seen = {}

    async def downstream(scope, receive, send):
        seen["who"] = "ui"

    async def mcp_app(scope, receive, send):
        seen["who"] = "mcp"

    sent = []

    async def send(message):
        sent.append(message)

    middleware = mcp_server.LoopbackOnly(downstream, mcp_app)
    scope = {"type": scope_type, "path": path, "client": client}
    asyncio.run(middleware(scope, None, send))
    status = sent[0]["status"] if sent else None
    return seen.get("who"), status


@pytest.mark.parametrize("client", [("127.0.0.1", 5000), ("::1", 5000), ("::ffff:127.0.0.1", 5000)])
def test_loopback_reaches_mcp(client):
    assert run_middleware("/mcp", client) == ("mcp", None)
    assert run_middleware("/mcp/", client) == ("mcp", None)


@pytest.mark.parametrize("client", [("192.168.1.50", 5000), ("8.8.8.8", 1), ("fe80::1", 5000), None])
def test_other_addresses_get_403_on_mcp(client):
    assert run_middleware("/mcp", client) == (None, 403)
    assert run_middleware("/mcp/anything", client) == (None, 403)


def test_the_web_ui_stays_reachable_from_anywhere():
    for path in ["/", "/dashboard", "/mcpx", "/assets/style.css", "/_nicegui/x"]:
        assert run_middleware(path, ("192.168.1.50", 5000)) == ("ui", None), path
    assert run_middleware("/mcp", ("192.168.1.50", 5000), scope_type="websocket") == ("ui", None)


def test_server_lists_the_listening_tools_with_descriptions():
    tools = asyncio.run(mcp_server.build_server().list_tools())
    assert [t.name for t in tools] == [f.__name__ for f in listening_tools.TOOLS]
    top = next(t for t in tools if t.name == "top")
    assert "top artist in 2019" in top.description
    assert set(top.inputSchema["properties"]) == {"kind", "year", "n", "artist"}
    assert top.inputSchema["required"] == ["kind"]


def test_tools_run_in_a_worker_thread_with_the_same_signature(fake_history):
    threads = []

    def probe(year="all"):
        """Doc."""
        threads.append(threading.current_thread())
        return {"year": year}

    wrapped = mcp_server._off_the_event_loop(probe)
    assert inspect.iscoroutinefunction(wrapped)
    assert inspect.signature(wrapped) == inspect.signature(probe)
    assert asyncio.run(wrapped("2020")) == {"year": "2020"}
    assert threads[0] is not threading.main_thread()


def test_a_tool_call_through_the_server_matches_the_function(fake_history):
    server = mcp_server.build_server()
    result = asyncio.run(server.call_tool("top", {"kind": "artists", "year": "2024", "n": 1}))
    assert json.loads(result[0].text) == listening_tools.top("artists", "2024", 1)
    with pytest.raises(Exception, match="Unknown kind"):
        asyncio.run(server.call_tool("top", {"kind": "tracks"}))


def test_setup_snippets_use_this_machines_paths():
    import json

    import mcp_server

    code, desktop = mcp_server.setup_snippets(port=8085, project_dir="/x/proj", uv_path="/bin/uv")
    assert code == "claude mcp add --transport http spotify-history http://localhost:8085/mcp"
    entry = json.loads(desktop)["mcpServers"]["spotify-history"]
    assert entry == {"command": "/bin/uv", "args": ["--directory", "/x/proj", "run", "python", "mcp_server.py"]}
