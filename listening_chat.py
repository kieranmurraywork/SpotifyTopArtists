"""Ask Claude questions about the listening history (the dashboard chat box).

Claude answers with the same read-only tools the /mcp endpoint serves
(`listening_tools.TOOLS`), called in-process, so its numbers match the app's.

A manual tool loop over the Messages API (beta endpoint, for the server-side refusal
fallback). The history is append-only: `response.content` goes back unchanged. A question
that fails or hits a limit is not added to the history at all, so it never ends up
with a tool call that has no result.
"""
import asyncio
import inspect
import json
import logging
import os
from dataclasses import dataclass, field

import anthropic
from dotenv import load_dotenv

import listening_tools

log = logging.getLogger(__name__)

MODEL = "claude-opus-5-5"
BETAS = ["server-side-fallback-2026-07-01"]
MAX_TOKENS = 6000  # thinking + answer; the system prompt also asks for short answers
MAX_TOOL_ROUNDS = 5
MAX_CONVERSATIONS = 50  # per-browser chats kept in memory

SYSTEM_PROMPT = (
    "You answer questions about the user's own Spotify listening history inside their "
    "dashboard. Always use the tools for every number, date and ranking; never guess or "
    "answer from memory. Years are UTC calendar years, dates are UK local time, and a "
    "stream is a play of at least 30 seconds. Keep answers short: a sentence or two, or a "
    "short list. If the tools cannot answer, say so plainly."
)

NO_KEY_HINT = "Add ANTHROPIC_API_KEY to .env (or run `ant auth login`) to ask questions here"
CAP_MESSAGE = "I couldn't finish that one: it needed too many lookups. Try a narrower question."
REFUSAL_MESSAGE = "Claude declined to answer that question. Try asking it differently."
TRUNCATED_MESSAGE = "I couldn't finish that answer (it got too long). Try a narrower question."


def api_key_set():
    """True when ANTHROPIC_API_KEY is available (read from .env the way the rest of the app does)."""
    load_dotenv(dotenv_path=".env")
    return bool(os.getenv("ANTHROPIC_API_KEY"))


def friendly_error(error):
    """A one-line message for a typed SDK error (most specific first)."""
    if isinstance(error, anthropic.AuthenticationError):
        return "The Anthropic API key was rejected. Check ANTHROPIC_API_KEY in .env."
    if isinstance(error, anthropic.PermissionDeniedError):
        return "That API key isn't allowed to use this model."
    if isinstance(error, anthropic.PaymentRequiredError):
        return "Your Anthropic account has no credit left. Add credit and try again."
    if isinstance(error, anthropic.RateLimitError):
        return "Claude is rate limited right now. Wait a minute and try again."
    if isinstance(error, anthropic.APIStatusError):
        return (f"Claude's service returned an error (status {error.status_code}). "
                "Check your Anthropic account has credit, then try again.")
    if isinstance(error, anthropic.APIConnectionError):
        return "Couldn't reach Claude. Check your internet connection and try again."
    return "Something went wrong asking Claude. Try again."


# --- tools -------------------------------------------------------------------------------

_JSON_TYPES = {str: "string", int: "integer", float: "number", bool: "boolean"}


def tool_schema(tool, eager=False):
    """The API tool definition for a listening_tools function: name, docstring, and an input
    schema built from the signature (a parameter's type comes from its default; no default
    means a required string)."""
    properties, required = {}, []
    for name, parameter in inspect.signature(tool).parameters.items():
        default = parameter.default
        if default is inspect.Parameter.empty:
            required.append(name)
            kind = "string"
        else:
            kind = _JSON_TYPES.get(type(default), "string")
        if name == "year":  # "2019", 2019 and "all" are all fine (listening_tools checks the value)
            kind = ["string", "integer"]
        properties[name] = {"type": kind}
    definition = {"name": tool.__name__, "description": inspect.getdoc(tool),
                  "input_schema": {"type": "object", "properties": properties, "required": required}}
    if eager:
        definition["eager_input_streaming"] = True
    return definition


def tool_definitions(eager=False):
    return [tool_schema(tool, eager) for tool in listening_tools.TOOLS]


def _type_ok(value, json_type):
    if isinstance(json_type, list):
        return any(_type_ok(value, one) for one in json_type)
    if json_type == "integer":
        return isinstance(value, int) and not isinstance(value, bool)
    if json_type == "number":
        return isinstance(value, (int, float)) and not isinstance(value, bool)
    if json_type == "boolean":
        return isinstance(value, bool)
    return isinstance(value, str)


def invalid_input(schema, tool_input):
    """None if `tool_input` fits the tool's schema, else a short reason."""
    if not isinstance(tool_input, dict):
        return "input is not an object"
    spec = schema["input_schema"]
    for key in spec["required"]:
        if key not in tool_input:
            return f"missing required key {key!r}"
    for key, value in tool_input.items():
        if key not in spec["properties"]:
            return f"unknown key {key!r}"
        if value is not None and not _type_ok(value, spec["properties"][key]["type"]):
            return f"{key!r} should be a {spec['properties'][key]['type']}"
    return None


async def run_tool(block, schemas):
    """Run one tool_use block in-process; always returns a tool_result dict."""
    result = {"type": "tool_result", "tool_use_id": block.id}
    schema = schemas.get(block.name)
    function = next((t for t in listening_tools.TOOLS if t.__name__ == block.name), None)
    if schema is None or function is None:
        return {**result, "is_error": True, "content": f"Unknown tool {block.name!r}."}
    problem = invalid_input(schema, block.input)
    if problem:
        return {**result, "is_error": True,
                "content": json.dumps({"INVALID_INPUT": problem, "input": block.input}, default=str)}
    try:
        data = await asyncio.to_thread(function, **block.input)
    except ValueError as error:
        return {**result, "is_error": True, "content": str(error)}
    except Exception:  # one bad lookup must not kill the chat
        log.exception("Tool %s failed", block.name)
        return {**result, "is_error": True, "content": "The lookup failed unexpectedly."}
    return {**result, "content": json.dumps(data)}


SUGGESTED_QUESTIONS = (
    "Who is my most played artist of all time?",
    "Which year did I listen to the most?",
    "What was my longest listening streak?",
)


def _year_words(year):
    return "all time" if str(year).lower() == "all" else str(year)


def describe_call(name, tool_input):
    """A tool call in plain words, e.g. 'top artists 2019'."""
    args = tool_input if isinstance(tool_input, dict) else {}
    year = _year_words(args.get("year", "all"))
    query = str(args.get("query", "")).strip()
    if name == "summary":
        return f"headline numbers, {year}"
    if name == "top":
        who = f" by {args['artist']}" if args.get("artist") else ""
        return f"top {args.get('kind', 'items')}{who}, {year}"
    if name == "first_played":
        return f"when first played: {query}"
    if name == "plays_per_month":
        return f"plays per month, {year}"
    if name == "listening_clock":
        return f"listening clock, {year}"
    if name == "records":
        return f"records, {year}"
    if name == "find":
        return f"search: {query}"
    return name.replace("_", " ")


def looked_up(tools_used):
    """'Looked up: ...' for a list of (name, input) calls (repeats dropped), or '' if none."""
    seen = []
    for name, tool_input in tools_used:
        text = describe_call(name, tool_input)
        if text not in seen:
            seen.append(text)
    return "Looked up: " + "; ".join(seen) if seen else ""


# --- the loop ----------------------------------------------------------------------------

@dataclass
class Answer:
    text: str
    ok: bool = True  # False for a friendly error / limit message (not kept in the history)
    tools_used: list = field(default_factory=list)  # [(tool name, input dict)] in call order


def new_client():
    """The zero-argument client: reads ANTHROPIC_API_KEY (or an `ant auth login` profile)."""
    return anthropic.AsyncAnthropic()


MAX_JSON_RETRIES = 2


async def _stream_turn(client, messages, tools, on_text):
    """One model turn, streamed: text deltas go to `on_text` as they arrive; returns the final
    message. Tool input that the SDK cannot parse at all raises ValueError from the stream
    (eager input streaming); the turn is re-issued a couple of times before giving up."""
    failures = 0
    while True:
        try:
            async with client.beta.messages.stream(
                    model=MODEL, max_tokens=MAX_TOKENS, system=SYSTEM_PROMPT, tools=tools,
                    messages=messages, thinking={"type": "adaptive"},
                    output_config={"effort": "medium"}, betas=BETAS, fallbacks="default") as stream:
                async for event in stream:
                    if event.type == "text" and on_text:
                        on_text(event.text)
                return await stream.get_final_message()
        except ValueError:
            failures += 1
            if failures > MAX_JSON_RETRIES:
                raise


def _text_of(response):
    return "".join(block.text for block in response.content if block.type == "text").strip()


async def ask(client, history, question, on_text=None):
    """Answer `question`, appending the whole exchange to `history` (a list of messages) only
    when it completes. `on_text(delta)` is called with each piece of answer text as it streams.
    Never raises for API errors: returns an Answer with ok=False."""
    tools = tool_definitions(eager=True)
    schemas = {tool["name"]: tool for tool in tools}
    messages = list(history) + [{"role": "user", "content": question}]
    used, rounds = [], 0
    try:
        while True:
            response = await _stream_turn(client, messages, tools, on_text)
            # Check why it stopped before reading the content or running anything
            if response.stop_reason == "refusal":
                return Answer(REFUSAL_MESSAGE, ok=False, tools_used=used)
            uses = [block for block in response.content if block.type == "tool_use"]
            if response.stop_reason == "max_tokens" and uses:
                return Answer(TRUNCATED_MESSAGE, ok=False, tools_used=used)
            messages.append({"role": "assistant", "content": response.content})
            if response.stop_reason != "tool_use" or not uses:
                text = _text_of(response) or "(No answer.)"
                if response.stop_reason == "max_tokens":
                    text += " (cut short)"
                history[:] = messages
                return Answer(text, tools_used=used)
            if rounds >= MAX_TOOL_ROUNDS:
                return Answer(CAP_MESSAGE, ok=False, tools_used=used)
            rounds += 1
            if on_text and _text_of(response):
                on_text("\n\n")  # keep the next turn's streamed text apart from this one's
            used.extend((block.name, block.input) for block in uses)
            # All tool_results of one turn go in ONE user message
            messages.append({"role": "user",
                             "content": [await run_tool(block, schemas) for block in uses]})
    except anthropic.APIError as error:
        log.warning("Claude call failed: %r", error)
        return Answer(friendly_error(error), ok=False, tools_used=used)
    except ValueError:  # tool input JSON that never parsed, even after retries
        return Answer("Claude's reply got garbled. Please try again.", ok=False, tools_used=used)


# --- per-browser conversations -----------------------------------------------------------

class Conversation:
    """One browser's chat: the API history plus what the page shows (list of (role, text, ok, looked_up))."""

    def __init__(self):
        self.history = []
        self.shown = []

    def clear(self):
        self.history.clear()
        self.shown.clear()


_conversations = {}


def conversation_for(browser_id):
    """The Conversation for a browser (kept in memory; oldest dropped past MAX_CONVERSATIONS)."""
    if browser_id not in _conversations:
        if len(_conversations) >= MAX_CONVERSATIONS:
            _conversations.pop(next(iter(_conversations)))
        _conversations[browser_id] = Conversation()
    return _conversations[browser_id]
