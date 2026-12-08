import json

import httpx
import pytest

from speaklyt_worker.errors import ErrorCode, PermanentError, TransientError
from speaklyt_worker.llm.base import ChatMessage
from speaklyt_worker.llm.ollama import OllamaLLM, model_matches

MSGS = [ChatMessage("user", "hi")]
SCHEMA = {"type": "object", "properties": {"a": {"type": "string"}}, "required": ["a"]}


def client(handler, model="qwen3:4b"):
    return OllamaLLM("http://ollama:11434/", model, num_ctx=4096, transport=httpx.MockTransport(handler))


def tags(*names):
    return httpx.Response(200, json={"models": [{"name": n, "model": n} for n in names]})


def test_model_matching():
    assert model_matches("qwen3:4b", "qwen3:4b")
    assert model_matches("qwen3", "qwen3:latest")
    assert not model_matches("qwen3:4b", "qwen3:8b")


def test_ensure_ready_ok_and_missing_model():
    client(lambda r: tags("qwen3:4b", "gemma3:4b")).ensure_ready()
    with pytest.raises(PermanentError) as e:
        client(lambda r: tags("qwen3:8b")).ensure_ready()
    assert e.value.code == ErrorCode.LLM_MODEL_MISSING
    assert "ollama pull qwen3:4b" in e.value.user_message
    assert "ollama pull qwen3:4b" in e.value.detail


def test_connection_error_is_transient():
    def handler(request):
        raise httpx.ConnectError("connection refused", request=request)

    with pytest.raises(TransientError) as e:
        client(handler).ensure_ready()
    assert e.value.code == ErrorCode.LLM_UNAVAILABLE
    with pytest.raises(TransientError):
        client(handler).chat_json(MSGS, SCHEMA)
    st = client(handler).status()
    assert not st.reachable and not st.model_available


def test_timeout_is_transient():
    def handler(request):
        raise httpx.ReadTimeout("slow", request=request)

    with pytest.raises(TransientError):
        client(handler).chat_json(MSGS, SCHEMA)


def test_chat_payload_and_content():
    seen = {}

    def handler(request):
        seen.update(json.loads(request.content))
        assert request.url.path == "/api/chat"
        return httpx.Response(200, json={"message": {"role": "assistant", "content": "{\"a\": \"x\"}"}})

    out = client(handler).chat_json(MSGS, SCHEMA)
    assert out == "{\"a\": \"x\"}"
    assert seen["stream"] is False and seen["think"] is False
    assert seen["format"] == SCHEMA
    assert seen["options"]["num_ctx"] == 4096 and seen["options"]["temperature"] == 0.2
    assert seen["model"] == "qwen3:4b"


def test_think_unsupported_falls_back():
    payloads = []

    def handler(request):
        body = json.loads(request.content)
        payloads.append(body)
        if "think" in body:
            return httpx.Response(400, json={"error": "\"gemma3:4b\" does not support thinking"})
        return httpx.Response(200, json={"message": {"content": "{}"}})

    assert client(handler, "gemma3:4b").chat_json(MSGS, SCHEMA) == "{}"
    assert "think" in payloads[0] and "think" not in payloads[1]


def test_http_errors():
    with pytest.raises(PermanentError) as e:
        client(lambda r: httpx.Response(404, json={"error": "model 'qwen3:4b' not found"})).chat_json(MSGS, SCHEMA)
    assert e.value.code == ErrorCode.LLM_MODEL_MISSING
    with pytest.raises(TransientError):
        client(lambda r: httpx.Response(500, text="out of memory")).chat_json(MSGS, SCHEMA)
    with pytest.raises(PermanentError) as e:
        client(lambda r: httpx.Response(200, json={"done": True})).chat_json(MSGS, SCHEMA)
    assert e.value.code == ErrorCode.LLM_INVALID_OUTPUT
