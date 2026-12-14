import asyncio
from types import SimpleNamespace

import anthropic
import httpx2 as httpx
import pytest

import listening_chat


def text(value):
    return SimpleNamespace(type="text", text=value)


def thinking():
    return SimpleNamespace(type="thinking", thinking="", signature="sig")


def tool_use(id, name, input):
    return SimpleNamespace(type="tool_use", id=id, name=name, input=input)


def reply(content, stop_reason="end_turn"):
    return SimpleNamespace(content=content, stop_reason=stop_reason)


class FakeStream:
    """What `client.beta.messages.stream(...)` returns: an async context manager that yields
    one "text" event per text block, then hands back the final message."""

    def __init__(self, item):
        self.item = item

    async def __aenter__(self):
        if isinstance(self.item, Exception):
            raise self.item
        return self

    async def __aexit__(self, *exc):
        return False

    def __aiter__(self):
        async def events():
            for block in self.item.content:
                if block.type == "text":
                    for piece in (block.text[:3], block.text[3:]):
                        yield SimpleNamespace(type="text", text=piece)
        return events()

    async def get_final_message(self):
        return self.item


class FakeClient:
    """Stands in for AsyncAnthropic: hands out the queued replies (or raises a queued error)."""

    def __init__(self, *replies):
        self.replies = list(replies)
        self.calls = []
        self.beta = SimpleNamespace(messages=SimpleNamespace(stream=self.stream))

    def stream(self, **kwargs):
        self.calls.append({**kwargs, "messages": list(kwargs["messages"])})
        return FakeStream(self.replies.pop(0))


def ask(client, question="q", history=None, on_text=None):
    history = [] if history is None else history
    return asyncio.run(listening_chat.ask(client, history, question, on_text)), history


def status_error(cls, status):
    request = httpx.Request("POST", "https://api.anthropic.com/v1/messages")
    return cls("boom", response=httpx.Response(status, request=request), body=None)


@pytest.fixture(autouse=True)
def fake_tools(monkeypatch):
    def top(kind, year="all", n=10, artist=None):
        if kind == "bad":
            raise ValueError("Unknown kind 'bad'.")
        return {"kind": kind, "year": year, "items": [{"rank": 1, "title": "A", "streams": 3}]}
    monkeypatch.setattr(listening_chat.listening_tools, "TOOLS", (top,))


def test_schema_comes_from_signature_and_docstring():
    top = listening_chat.tool_schema(listening_chat.listening_tools.TOOLS[0])
    assert top["name"] == "top" and top["input_schema"]["required"] == ["kind"]
    assert top["input_schema"]["properties"]["n"] == {"type": "integer"}
    assert top["input_schema"]["properties"]["year"] == {"type": ["string", "integer"]}
    real = listening_chat.tool_schema(__import__("listening_tools").top)
    assert "most-played" in real["description"].lower()


def test_tool_round_then_answer_and_request_shape():
    first = reply([thinking(), tool_use("t1", "top", {"kind": "artists", "year": "2019"})], "tool_use")
    final = reply([text("Your top artist was A.")])
    client = FakeClient(first, final)
    answer, history = ask(client)
    assert answer.ok and answer.text == "Your top artist was A."
    assert answer.tools_used == [("top", {"kind": "artists", "year": "2019"})]
    call = client.calls[0]
    assert call["model"] == "claude-opus-5-5" and call["thinking"] == {"type": "adaptive"}
    assert call["output_config"] == {"effort": "medium"} and call["fallbacks"] == "default"
    assert call["betas"] == ["server-side-fallback-2026-07-01"] and call["max_tokens"] <= 8000
    for banned in ("temperature", "top_p", "top_k", "tool_choice"):
        assert banned not in call
    # History: user, assistant (full block list incl. thinking), one user message of results, assistant
    assert [m["role"] for m in history] == ["user", "assistant", "user", "assistant"]
    assert history[1]["content"] is first.content
    results = history[2]["content"]
    assert len(results) == 1 and results[0]["tool_use_id"] == "t1" and "is_error" not in results[0]


def test_parallel_tool_calls_share_one_user_message():
    first = reply([tool_use("a", "top", {"kind": "songs"}), tool_use("b", "top", {"kind": "albums"})], "tool_use")
    _, history = ask(FakeClient(first, reply([text("ok")])))
    assert [r["tool_use_id"] for r in history[2]["content"]] == ["a", "b"]


def test_tool_value_error_is_an_error_result():
    first = reply([tool_use("t1", "top", {"kind": "bad"})], "tool_use")
    client = FakeClient(first, reply([text("Sorry.")]))
    answer, history = ask(client)
    result = history[2]["content"][0]
    assert result["is_error"] is True and "Unknown kind" in result["content"]
    assert answer.ok


def test_five_round_cap_returns_friendly_message_and_leaves_history_alone():
    loop = [reply([tool_use(f"t{i}", "top", {"kind": "songs"})], "tool_use") for i in range(10)]
    client = FakeClient(*loop)
    earlier = [{"role": "user", "content": "old"}, {"role": "assistant", "content": [text("old answer")]}]
    history = list(earlier)
    answer, history = ask(client, history=history)
    assert not answer.ok and answer.text == listening_chat.CAP_MESSAGE
    assert len(client.calls) == listening_chat.MAX_TOOL_ROUNDS + 1
    assert history == earlier


def test_refusal_stops_before_running_tools():
    client = FakeClient(reply([tool_use("t1", "top", {"kind": "songs"})], "refusal"))
    answer, history = ask(client)
    assert not answer.ok and answer.text == listening_chat.REFUSAL_MESSAGE
    assert answer.tools_used == [] and history == []


def test_max_tokens_with_tool_use_does_not_run_the_tool():
    answer, history = ask(FakeClient(reply([tool_use("t1", "top", {"kind": "songs"})], "max_tokens")))
    assert not answer.ok and answer.tools_used == [] and history == []


def test_max_tokens_text_answer_is_kept_and_marked():
    answer, history = ask(FakeClient(reply([text("Partial")], "max_tokens")))
    assert answer.ok and answer.text.endswith("(cut short)") and len(history) == 2


@pytest.mark.parametrize("error, fragment", [
    (status_error(anthropic.AuthenticationError, 401), "key was rejected"),
    (status_error(anthropic.PermissionDeniedError, 403), "isn't allowed"),
    (status_error(anthropic.PaymentRequiredError, 402), "no credit"),
    (status_error(anthropic.RateLimitError, 429), "rate limited"),
    (status_error(anthropic.InternalServerError, 500), "status 500"),
    (anthropic.APIConnectionError(request=httpx.Request("POST", "https://x")), "internet"),
])
def test_api_errors_become_friendly_messages(error, fragment):
    answer, history = ask(FakeClient(error))
    assert not answer.ok and fragment in answer.text and history == []


def test_unknown_tool_and_bad_input_are_error_results():
    first = reply([tool_use("a", "nope", {}), tool_use("b", "top", {"kind": 5}),
                   tool_use("c", "top", {}), tool_use("d", "top", {"kind": "songs", "x": 1}),
                   tool_use("e", "top", "not an object")], "tool_use")
    _, history = ask(FakeClient(first, reply([text("ok")])))
    results = history[2]["content"]
    assert all(r["is_error"] for r in results) and len(results) == 5
    assert "INVALID_INPUT" in results[1]["content"] and "missing required" in results[2]["content"]


def test_requests_use_eager_input_streaming_tools():
    client = FakeClient(reply([text("hi")]))
    ask(client)
    assert all(t["eager_input_streaming"] for t in client.calls[0]["tools"])


def test_text_streams_to_the_callback_and_tool_use_is_listed():
    first = reply([text("Checking. "), tool_use("t1", "top", {"kind": "artists", "year": "2019"})], "tool_use")
    pieces = []
    answer, _ = ask(FakeClient(first, reply([text("Answer here")])), on_text=pieces.append)
    assert "".join(pieces) == "Checking. \n\nAnswer here" and len(pieces) == 5
    assert answer.text == "Answer here"
    assert listening_chat.looked_up(answer.tools_used) == "Looked up: top artists, 2019"


def test_unparseable_tool_json_is_retried_then_gives_a_friendly_message():
    client = FakeClient(ValueError("bad json"), reply([text("fine")]))
    answer, _ = ask(client)
    assert answer.ok and answer.text == "fine" and len(client.calls) == 2
    answer, history = ask(FakeClient(*[ValueError("bad")] * 3))
    assert not answer.ok and history == []


def test_describe_call_in_plain_words():
    d = listening_chat.describe_call
    assert d("top", {"kind": "artists", "year": "2019"}) == "top artists, 2019"
    assert d("top", {"kind": "songs", "artist": "Kygo"}) == "top songs by Kygo, all time"
    assert d("first_played", {"query": "august"}) == "when first played: august"
    assert d("listening_clock", {}) == "listening clock, all time"
    assert d("summary", {"year": "all"}) == "headline numbers, all time"
    assert d("plays_per_month", {"year": "2022"}) == "plays per month, 2022"
    assert d("something_new", None) == "something new"
    assert listening_chat.looked_up([]) == ""
    both = [("records", {}), ("records", {}), ("find", {"query": "x"})]
    assert listening_chat.looked_up(both) == "Looked up: records, all time; search: x"


def test_suggested_questions():
    assert 2 <= len(listening_chat.SUGGESTED_QUESTIONS) <= 3


def test_eager_streaming_flag_on_every_tool():
    assert all(t["eager_input_streaming"] for t in listening_chat.tool_definitions(eager=True))
    assert not any("eager_input_streaming" in t for t in listening_chat.tool_definitions())


def test_api_key_set(monkeypatch):
    monkeypatch.setattr(listening_chat, "load_dotenv", lambda **kw: None)
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    assert not listening_chat.api_key_set()
    monkeypatch.setenv("ANTHROPIC_API_KEY", "x")
    assert listening_chat.api_key_set()


def test_conversations_are_per_browser_and_clearable():
    a, b = listening_chat.conversation_for("a-test"), listening_chat.conversation_for("b-test")
    assert a is not b and a is listening_chat.conversation_for("a-test")
    a.history.append(1)
    a.shown.append(1)
    a.clear()
    assert a.history == [] and a.shown == []


def test_year_accepts_a_number_or_text():
    import listening_chat

    schema = {t["name"]: t for t in listening_chat.tool_definitions()}["top"]
    assert listening_chat.invalid_input(schema, {"kind": "artists", "year": 2019}) is None
    assert listening_chat.invalid_input(schema, {"kind": "artists", "year": "all"}) is None
    assert listening_chat.invalid_input(schema, {"kind": "artists", "year": 20.5}) is not None
