"""The /dashboard page: a year picker, the year's headline numbers and four sections
(top lists, plays per month, listening clock, records).

webapp.py registers the route and passes in its upload control, so this module never
imports webapp (which starts the server on import).
"""
import inspect
import os

from nicegui import app, run, ui

import dashboard_charts
import dashboard_stats
import dashboard_tiles
import listening_chat
import mcp_server
import SpotifyStreamingHistory
from SpotifyStreamingHistory import available_years

GREEN = "#1DB954"
SECTION_CLASSES = "w-full bg-[#121212] text-white p-4 border border-[#1DB95433]"

# (title, render function); each is called as render(history, year) inside its card
SECTIONS = [
    ("Top 5", dashboard_tiles.render_top),
    ("Plays per month", dashboard_charts.render_months),
    ("Listening clock", dashboard_charts.render_clock),
    ("Records", dashboard_tiles.render_records),
]


def default_year(years, saved=None):
    """The year picked last time in this browser if still offered, else the latest year."""
    if saved in years:
        return saved
    numeric = [year for year in years if year != "all"]
    return max(numeric) if numeric else "all"


def claude_panel():
    """Collapsed 'Use with Claude' panel: setup for Claude Code and Claude Desktop on this machine."""
    claude_code, desktop = mcp_server.setup_snippets(port=int(os.getenv("PORT", "8080")))
    with ui.expansion("Use with Claude", icon="smart_toy").classes("w-full max-w-2xl"):
        ui.label("Claude Code (while this app is running): run in a terminal").classes("text-sm")
        ui.code(claude_code, language="bash").classes("w-full")
        ui.label("Claude Desktop (works without this app running): add to "
                 "~/Library/Application Support/Claude/claude_desktop_config.json, "
                 "then restart Claude Desktop").classes("text-sm mt-2")
        ui.code(desktop, language="json").classes("w-full")
        ui.label("Then ask things like \"Who was my top artist in 2019?\"").classes("text-sm mt-2 opacity-70")


def chat_panel():
    """'Ask about my listening': a chat box when ANTHROPIC_API_KEY is set, else a one-line hint."""
    if not listening_chat.api_key_set():
        ui.label(listening_chat.NO_KEY_HINT).classes("text-sm opacity-70")
        return
    conversation = listening_chat.conversation_for(app.storage.browser["id"])
    client = listening_chat.new_client()

    def bubble(role, text, ok=True, looked_up=""):
        mine = role == "user"
        with (ui.row().classes("w-full " + ("justify-end" if mine else "justify-start")),
              ui.card().classes("max-w-[90%] gap-1 " + ("bg-[#1DB95433]" if mine else "bg-[#1e1e1e]"))):
            label = ui.label(text).classes("whitespace-pre-wrap" + ("" if ok else " text-orange-300"))
            note = ui.label(looked_up).classes("text-xs opacity-60")
            note.set_visibility(bool(looked_up))
        return label, note

    busy = False

    async def send(question=None):
        nonlocal busy
        question = (question or box.value).strip()
        if not question or busy:
            return
        box.value = ""
        suggestions.set_visibility(False)
        conversation.shown.append(("user", question, True, ""))
        busy = True
        send_button.props("loading")
        box.disable()
        with log:
            bubble("user", question)
            label, note = bubble("assistant", "…")
        streamed = []

        def show_text(delta):
            streamed.append(delta)
            label.set_text("".join(streamed))

        try:
            answer = await listening_chat.ask(client, conversation.history, question, on_text=show_text)
        finally:
            busy = False
            send_button.props(remove="loading")
            box.enable()
        used = listening_chat.looked_up(answer.tools_used)
        conversation.shown.append(("assistant", answer.text, answer.ok, used))
        # The final text replaces anything streamed before a tool call; errors show in orange
        label.set_text(answer.text)
        label.classes(remove="text-orange-300", add="" if answer.ok else "text-orange-300")
        note.set_text(used)
        note.set_visibility(bool(used))
        box.run_method("focus")

    def clear():
        conversation.clear()
        log.clear()
        suggestions.set_visibility(True)

    with ui.card().classes(SECTION_CLASSES):
        with ui.row().classes("w-full items-center justify-between"):
            ui.label("Ask about my listening").classes("text-lg font-bold")
            ui.button("Clear", icon="delete_sweep", on_click=clear).props("flat dense")
        log = ui.column().classes("w-full gap-2")
        with log:
            for role, text, ok, used in conversation.shown:
                bubble(role, text, ok, used)
        with ui.row().classes("w-full gap-2") as suggestions:
            for suggestion in listening_chat.SUGGESTED_QUESTIONS:
                ui.button(suggestion, on_click=lambda _, q=suggestion: send(q)).props("outline dense no-caps")
        suggestions.set_visibility(not conversation.shown)
        with ui.row().classes("w-full items-center no-wrap"):
            box = ui.input(placeholder="Who was my top artist in 2019?").classes("grow").props("dark outlined dense")
            box.on("keydown.enter", lambda: send())
            send_button = ui.button("Ask", icon="send", on_click=lambda: send(), color=GREEN)


async def build_dashboard(upload_control):
    year_options = available_years() + ["all"]
    year = default_year(year_options, app.storage.user.get("dashboard_year"))

    with ui.column().classes("items-center w-full max-w-6xl mx-auto p-4 gap-4"):
        with ui.row().classes("items-center justify-center gap-3"):
            ui.image("assets/Spotify Logo.png").classes("w-12")
            ui.label("Your listening").classes("text-2xl font-bold")
        year_select = ui.select(year_options, label="Year", value=year).classes("w-40")
        headline_row = ui.row().classes("justify-center gap-4")
        with ui.row().classes("justify-center gap-2"):
            ui.button("Top lists", icon="leaderboard", on_click=lambda: ui.navigate.to("/top-list"),
                      color=GREEN)
            ui.button("When did I first play…?", on_click=lambda: ui.navigate.to("/first-played"),
                      color=GREEN).props("flat")
        containers = []
        with ui.element("div").classes("grid grid-cols-1 md:grid-cols-2 gap-4 w-full"):
            with ui.card().classes(SECTION_CLASSES + " md:col-span-2"):
                ui.label("Recently played").classes("text-lg font-bold")
                recent_container = ui.column().classes("w-full")
            for title, render in SECTIONS:
                with ui.card().classes(SECTION_CLASSES):
                    ui.label(title).classes("text-lg font-bold")
                    containers.append((ui.column().classes("w-full"), render))
        chat_panel()
        with ui.expansion("Upload a new export", icon="upload_file").classes("w-64 mt-2"):
            upload_control("/dashboard")
        claude_panel()

    spinner = None
    with headline_row:
        spinner = ui.spinner(size="lg", color=GREEN)
    # Parsing the export can take seconds on first load: keep it off the event loop
    history = await run.io_bound(SpotifyStreamingHistory.load_history)
    spinner.delete()

    async def show(year):
        app.storage.user["dashboard_year"] = year
        stats = dashboard_stats.headline(history, year)
        headline_row.clear()
        with headline_row:
            for value, label in [(f"{stats['streams']:,}", "streams"),
                                 (f"{stats['hours']:,}", "hours listened"),
                                 (f"{stats['artists']:,}", "artists")]:
                with ui.column().classes("items-center gap-0 min-w-[7rem]"):
                    ui.label(value).classes(f"text-2xl font-bold text-[{GREEN}]")
                    ui.label(label).classes("text-sm opacity-80")
        for container, render in containers:
            container.clear()
            with container:
                result = render(history, year)
                if inspect.isawaitable(result):
                    await result

    year_select.on_value_change(lambda event: show(event.value))
    with recent_container:  # not tied to the year, so built once
        await dashboard_tiles.render_recent(history)
    await show(year)
