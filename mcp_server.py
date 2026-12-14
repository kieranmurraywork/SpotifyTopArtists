"""MCP endpoint at /mcp: lets Claude Code (or any MCP client) ask the listening tools.

`attach(app)` hooks it into NiceGUI's FastAPI app:
  * a pure-ASGI middleware sends /mcp requests to the MCP app (everything else goes on to
    NiceGUI untouched), after checking the caller is on this machine (403 otherwise);
  * the MCP session manager runs for as long as the webapp does (startup/shutdown hooks).
Tools run in worker threads, so the web UI's event loop is never blocked.
"""
import asyncio
import functools

from mcp.server.fastmcp import FastMCP

import listening_tools

MCP_PATH = "/mcp"
LOOPBACK = {"127.0.0.1", "::1", "::ffff:127.0.0.1", "localhost"}


# At most this many tool calls compute at once. Python threads share one interpreter lock, so a
# burst of heavy calls would otherwise slow the web UI down; extra calls just wait their turn.
MAX_PARALLEL_CALLS = 1
_slots = asyncio.Semaphore(MAX_PARALLEL_CALLS)


def _off_the_event_loop(tool):
    """An async copy of the sync `tool` that runs it in a worker thread. functools.wraps keeps
    the name, docstring and signature, which MCP turns into the tool description and schema."""
    @functools.wraps(tool)
    async def run(*args, **kwargs):
        async with _slots:
            return await asyncio.to_thread(tool, *args, **kwargs)
    return run


def build_server():
    """A FastMCP server with the listening tools. Stateless JSON replies: each call stands alone."""
    server = FastMCP("spotify-history", stateless_http=True, json_response=True,
                     instructions="Questions about the user's Spotify listening history "
                                  "(streams, top artists/songs/albums, records). Read-only.")
    for tool in listening_tools.TOOLS:
        server.add_tool(_off_the_event_loop(tool), name=tool.__name__)
    return server


class LoopbackOnly:
    """ASGI middleware: /mcp (and below) is for this machine only; other callers get 403.
    Every other path passes straight through to `app`."""

    def __init__(self, app, mcp_app):
        self.app, self.mcp_app = app, mcp_app

    async def __call__(self, scope, receive, send):
        path = scope.get("path", "")
        if scope["type"] != "http" or not (path == MCP_PATH or path.startswith(MCP_PATH + "/")):
            return await self.app(scope, receive, send)
        client = scope.get("client")
        if not client or client[0] not in LOOPBACK:
            body = b"The MCP endpoint only accepts requests from this machine."
            await send({"type": "http.response.start", "status": 403,
                        "headers": [(b"content-type", b"text/plain"), (b"content-length", str(len(body)).encode())]})
            await send({"type": "http.response.body", "body": body})
            return
        await self.mcp_app(scope, receive, send)


def attach(app):
    """Serve the MCP tools at /mcp on NiceGUI's `app`. Returns the FastMCP server."""
    server = build_server()
    mcp_app = server.streamable_http_app()  # also creates server.session_manager
    app.add_middleware(LoopbackOnly, mcp_app=mcp_app)
    runner = {}

    async def hold_session_manager(ready, release):
        # One task enters and leaves the manager's context (anyio requires that), so
        # startup/shutdown just signal it.
        async with server.session_manager.run():
            ready.set()
            await release.wait()

    async def start():
        ready, runner["release"] = asyncio.Event(), asyncio.Event()
        runner["task"] = asyncio.create_task(hold_session_manager(ready, runner["release"]))
        await ready.wait()

    async def stop():
        runner["release"].set()
        await runner["task"]

    app.on_startup(start)
    app.on_shutdown(stop)
    return server
