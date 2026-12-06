import json

import httpx
import pytest

from app.compiler import llm
from app.compiler.llm import LLMConfig, normalize_output
from app.compiler.service import compile_text

TEXT = "Buy when the 20-day moving average crosses above the 50-day moving average and volatility is under 2%. Sell when RSI tops 70."

GOOD = {
    "entry": {
        "type": "logic", "op": "and", "children": [
            {"type": "cross", "direction": "above",
             "left": {"kind": "indicator", "name": "sma", "params": {"period": 20}},
             "right": {"kind": "indicator", "name": "sma", "params": {"period": 50}}},
            {"type": "compare", "op": "<",
             "left": {"kind": "indicator", "name": "volatility", "params": {"period": 20}},
             "right": {"kind": "number", "value": 2, "percent": True}},
        ]},
    "exit": {"type": "compare", "op": ">", "left": {"kind": "indicator", "name": "rsi", "params": {"period": 14}},
             "right": {"kind": "number", "value": 70, "percent": False}},
    "notes": [{"severity": "question", "message": "SMA or EMA?", "span": "20-day moving average",
               "options": [{"label": "EMA", "replacement": "20-day EMA"}]},
              {"severity": "assumption", "message": "made up span", "span": "not in text", "options": [{"label": "x", "replacement": "y"}]}],
}


def fake_client(handler):
    real = httpx.Client

    def factory(**kw):
        return real(transport=httpx.MockTransport(handler), **kw)

    return factory


@pytest.fixture(autouse=True)
def _clear():
    llm.clear_cache()
    yield
    llm.clear_cache()


def test_normalize_converts_percent_and_keeps_valid_spans():
    strategy, notes = normalize_output(GOOD, TEXT)
    vol = strategy["entry"]["children"][1]
    assert vol["right"]["value"] == pytest.approx(0.02)
    assert strategy["entry"]["children"][0]["left"]["params"] == {"period": 20, "source": "close"}
    q = next(n for n in notes if n["severity"] == "question")
    assert q["options"] and q["span"] == "20-day moving average"
    made_up = next(n for n in notes if n["message"] == "made up span")
    assert made_up["span"] is None and made_up["options"] == []


def test_normalize_is_lenient_with_aliases():
    data = {"entry": {"type": "and", "children": [
        {"type": "comparison", "op": "gte", "left": {"name": "Relative Strength Index", "length": 10}, "right": 40},
        {"type": "compare", "op": "crosses_above", "left": "close", "right": {"indicator": "ema", "period": 21}},
    ]}}
    strategy, _ = normalize_output(data, "x")
    a, b = strategy["entry"]["children"]
    assert a["op"] == ">=" and a["left"]["name"] == "rsi" and a["left"]["params"]["period"] == 10
    assert b["type"] == "cross" and b["right"]["params"]["period"] == 21


@pytest.mark.parametrize("provider", ["ollama", "openai", "anthropic"])
def test_providers_request_shape_and_compile(monkeypatch, provider):
    seen = {}

    def handler(request: httpx.Request):
        seen["url"] = str(request.url)
        seen["headers"] = dict(request.headers)
        body = json.loads(request.content)
        seen["body"] = body
        content = json.dumps(GOOD)
        if provider == "ollama":
            return httpx.Response(200, json={"message": {"content": content}})
        if provider == "anthropic":
            return httpx.Response(200, json={"content": [{"type": "text", "text": content}]})
        return httpx.Response(200, json={"choices": [{"message": {"content": content}}]})

    monkeypatch.setattr(llm.httpx, "Client", fake_client(handler))
    cfg = LLMConfig(provider=provider, model="test-model", api_key="sk-test-1234")
    r = compile_text(TEXT, "llm", cfg)
    assert r["engine"]["used"] == "llm" and r["ok"]
    assert "SMA(20) crosses above SMA(50)" in r["summary"]["entry"]
    assert r["math"]["entry"]["compact"] == "Entry(t) = C1(t) ∧ C2(t)"
    assert "c2 = volatility_20 < 0.02" in r["python"]
    if provider == "ollama":
        assert seen["url"].endswith("/api/chat") and seen["body"]["format"] == "json"
    elif provider == "anthropic":
        assert seen["url"].endswith("/v1/messages") and seen["headers"]["x-api-key"] == "sk-test-1234"
    else:
        assert seen["url"].endswith("/chat/completions") and seen["headers"]["authorization"] == "Bearer sk-test-1234"
    # cross-check with the deterministic compiler is reported
    assert "cross_check" in r


def test_repair_round_then_success(monkeypatch):
    calls = {"n": 0}

    def handler(request):
        calls["n"] += 1
        content = "sorry, not json" if calls["n"] == 1 else "```json\n" + json.dumps(GOOD) + "\n```"
        return httpx.Response(200, json={"message": {"content": content}})

    monkeypatch.setattr(llm.httpx, "Client", fake_client(handler))
    r = compile_text(TEXT, "llm", LLMConfig(provider="ollama", model="m"))
    assert r["engine"]["used"] == "llm" and r["engine"]["attempts"] == 2


def test_failure_falls_back_to_rules(monkeypatch):
    monkeypatch.setattr(llm.httpx, "Client", fake_client(lambda req: httpx.Response(500, text="boom")))
    r = compile_text(TEXT, "llm", LLMConfig(provider="ollama", model="m"))
    assert r["engine"]["used"] == "rules"
    assert r["clarifications"][0]["code"] == "llm_failed"
    # "tops 70" is beyond the rule compiler -> an AI model reads more phrasings
    assert any(c["code"] == "unknown_words" for c in r["clarifications"])


def test_invalid_indicator_is_rejected_then_fallback(monkeypatch):
    bad = {"entry": {"type": "compare", "op": ">", "left": {"kind": "indicator", "name": "stochastic"}, "right": 80}}
    monkeypatch.setattr(llm.httpx, "Client", fake_client(lambda req: httpx.Response(200, json={"message": {"content": json.dumps(bad)}})))
    r = compile_text(TEXT, "llm", LLMConfig(provider="ollama", model="m"))
    assert r["engine"]["used"] == "rules"


def test_auto_without_config_uses_rules():
    r = compile_text(TEXT, "auto", LLMConfig())
    assert r["engine"]["used"] == "rules"


def test_cache(monkeypatch):
    calls = {"n": 0}

    def handler(request):
        calls["n"] += 1
        return httpx.Response(200, json={"message": {"content": json.dumps(GOOD)}})

    monkeypatch.setattr(llm.httpx, "Client", fake_client(handler))
    cfg = LLMConfig(provider="ollama", model="m")
    compile_text(TEXT, "llm", cfg)
    r = compile_text(TEXT, "llm", cfg)
    assert calls["n"] == 1 and r["engine"]["cached"]


def test_settings_api(monkeypatch, tmp_path):
    import importlib
    import os

    os.environ["DATABASE_URL"] = f"sqlite:///{tmp_path / 's.db'}"
    import app.config, app.db, app.main, app.models  # noqa: E401
    for m in (app.config, app.db, app.models, app.main):
        importlib.reload(m)
    from fastapi.testclient import TestClient

    monkeypatch.setattr(llm.httpx, "Client", fake_client(lambda req: httpx.Response(200, json={"message": {"content": json.dumps(GOOD)}})))
    with TestClient(app.main.app) as c:
        assert c.get("/api/settings/llm").json()["enabled"] is False
        s = c.put("/api/settings/llm", json={"provider": "ollama", "model": "qwen2.5:7b", "api_key": "secret-key-9876"}).json()
        assert s["enabled"] and s["api_key_hint"] == "…9876" and "secret" not in json.dumps(s)
        kept = c.put("/api/settings/llm", json={"provider": "ollama", "model": "qwen2.5:7b", "api_key": None}).json()
        assert kept["api_key_set"]
        r = c.post("/api/compile", json={"text": TEXT, "engine": "auto"}).json()
        assert r["engine"]["used"] == "llm"
        r2 = c.post("/api/compile", json={"text": TEXT, "engine": "rules"}).json()
        assert r2["engine"]["used"] == "rules"
        t = c.post("/api/settings/llm/test").json()
        assert t["ok"]
