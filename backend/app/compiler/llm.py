from __future__ import annotations

import copy
import json
import re
import time
from collections import OrderedDict
from dataclasses import dataclass

import httpx

from app.compiler.ast_tools import validate_strategy
from app.compiler.nl import Context, semantic_pass
from app.engine.indicators import PRICE_FIELDS, REGISTRY, normalize_params

PROVIDERS = {
    "none": {"label": "Off (built-in rules only)", "base_url": "", "needs_key": False},
    "ollama": {"label": "Ollama (local, free)", "base_url": "http://localhost:11434", "needs_key": False},
    "openai": {"label": "OpenAI-compatible API", "base_url": "https://api.openai.com/v1", "needs_key": True},
    "anthropic": {"label": "Anthropic", "base_url": "https://api.anthropic.com", "needs_key": True},
}


class LLMError(RuntimeError):
    pass


@dataclass
class LLMConfig:
    provider: str = "none"
    base_url: str = ""
    model: str = ""
    api_key: str = ""
    timeout: float = 60.0

    @property
    def enabled(self) -> bool:
        if self.provider not in PROVIDERS or self.provider == "none" or not self.model:
            return False
        return bool(self.api_key) or not PROVIDERS[self.provider]["needs_key"] or self._is_local()

    def _is_local(self) -> bool:
        return any(h in self.url for h in ("localhost", "127.0.0.1", "host.docker.internal", "0.0.0.0"))

    @property
    def url(self) -> str:
        if not self.base_url and self.provider == "ollama":
            from app.config import OLLAMA_URL

            return OLLAMA_URL.rstrip("/")
        return (self.base_url or PROVIDERS.get(self.provider, {}).get("base_url", "")).rstrip("/")

    @property
    def label(self) -> str:
        return f"{self.model} · {PROVIDERS.get(self.provider, {}).get('label', self.provider)}"


# --------------------------------------------------------------------------- #
# Prompt
# --------------------------------------------------------------------------- #
def _catalog_text() -> str:
    lines = []
    for s in REGISTRY.values():
        params = ", ".join(f"{p.name}={p.default!r}" for p in s.params)
        lines.append(f'- "{s.name}" ({s.full_name}; unit: {s.unit}; params: {params}) — {s.description}')
    return "\n".join(lines)


SCHEMA = """
Return ONE JSON object, nothing else:
{
  "entry": NODE or null,
  "exit":  NODE or null,
  "notes": [ {"severity": "question" | "assumption" | "warning" | "error",
              "message": "short plain-English note for a beginner",
              "span": "exact words copied from the description that the note is about, or null",
              "options": [ {"label": "button text", "replacement": "words that would replace span"} ] } ]
}

NODE is one of:
  {"type": "logic", "op": "and" | "or", "children": [NODE, NODE, ...]}
  {"type": "not", "child": NODE}
  {"type": "compare", "op": ">" | "<" | ">=" | "<=" | "==" | "!=", "left": OPERAND, "right": OPERAND}
  {"type": "cross", "direction": "above" | "below", "left": OPERAND, "right": OPERAND}

OPERAND is one of:
  {"kind": "indicator", "name": INDICATOR_NAME, "params": {...}, "offset": BARS_AGO}
  {"kind": "field", "field": "open" | "high" | "low" | "close" | "volume", "offset": BARS_AGO}
  {"kind": "number", "value": NUMBER_AS_WRITTEN, "percent": true | false}
"""

RULES = """
Rules:
1. ENTRY = enter / buy / go long / open a position. EXIT = exit / sell / close the position / take profit.
   Text with no such words is the entry rule. Leave a rule null if it is not described.
2. "crosses above/below", "crossover", "breaks above/below" -> a "cross" node (true only on the bar it happens).
   "is above/below", "greater/less than", "at least", "at most" -> a "compare" node (a state).
   "rises above", "falls below", "drops below", "moves above" are ambiguous: use "cross" AND add a "question" note
   with span = those words and options [{"label":"Crossover","replacement":"crosses below"},{"label":"State","replacement":"is below"}].
3. "between A and B" -> logic and of (x >= A) and (x <= B). "unless X" -> and not X. Keep the user's brackets.
   "and" binds tighter than "or".
4. Numbers: copy the number exactly as written. If it was written with %, set "percent": true and DO NOT divide by 100.
5. "moving average" / "MA" without SMA or EMA -> use "sma" and add a "question" note offering SMA and EMA
   (replacement like "20-period SMA" / "20-period EMA"). Missing period -> indicator default + an "assumption" note.
6. "volatility" -> "volatility" (std. dev. of bar returns). "momentum"/"rate of change" -> "roc".
   "price" -> field "close". "N-day high" -> "highest" period N source "high"; "N-day low" -> "lowest" period N source "low".
   "average volume" / "volume above its N-day average" -> "sma" with params {"period": N, "source": "volume"}.
   Bollinger middle band -> "sma" period 20. MACD signal line -> "macd_signal". "oversold" -> rsi < 30, "overbought" -> rsi > 70.
   "golden cross" -> sma 50 crosses above sma 200; "death cross" -> sma 50 crosses below sma 200.
7. "X is rising" -> X > X with offset 1. "previous close" -> field close offset 1. "N bars ago" -> offset N.
8. Use ONLY the indicator names listed. Never invent a condition the user did not describe.
   If a phrase cannot be expressed, leave it out and add a "warning" note naming it.
   If nothing can be expressed, return entry null, exit null and an "error" note explaining what is missing.
9. Notes must be short and written for a beginner. Do not add notes when everything is clear.
"""


def build_messages(text: str, examples: list[tuple[str, dict]]) -> tuple[str, list[dict]]:
    system = (
        "You are the reading component of an educational quantitative-strategy compiler. "
        "You translate a trading-strategy description written in plain English into a precise JSON rule tree. "
        "You never give trading advice.\n"
        + SCHEMA
        + "\nAvailable indicators (use exactly these names):\n"
        + _catalog_text()
        + "\n"
        + RULES
    )
    messages: list[dict] = []
    for ex_text, ex_json in examples:
        messages.append({"role": "user", "content": f"Description:\n{ex_text}"})
        messages.append({"role": "assistant", "content": json.dumps(ex_json, ensure_ascii=False)})
    messages.append({"role": "user", "content": f"Description:\n{text}"})
    return system, messages


# --------------------------------------------------------------------------- #
# Transport
# --------------------------------------------------------------------------- #
def chat(cfg: LLMConfig, system: str, messages: list[dict]) -> str:
    """Send a chat request and return the model's text reply."""
    if not cfg.enabled:
        raise LLMError("No AI model is configured. Open AI Settings to set one up.")
    try:
        with httpx.Client(timeout=cfg.timeout) as client:
            if cfg.provider == "ollama":
                r = client.post(
                    f"{cfg.url}/api/chat",
                    json={"model": cfg.model, "stream": False, "format": "json", "options": {"temperature": 0},
                          "messages": [{"role": "system", "content": system}, *messages]},
                )
                _raise(r)
                return r.json()["message"]["content"]
            if cfg.provider == "anthropic":
                r = client.post(
                    f"{cfg.url}/v1/messages",
                    headers={"x-api-key": cfg.api_key, "anthropic-version": "2023-06-01"},
                    json={"model": cfg.model, "max_tokens": 4000, "temperature": 0, "system": system, "messages": messages},
                )
                _raise(r)
                return "".join(b.get("text", "") for b in r.json().get("content", []))
            # OpenAI-compatible
            headers = {"Authorization": f"Bearer {cfg.api_key}"} if cfg.api_key else {}
            body = {"model": cfg.model, "temperature": 0, "response_format": {"type": "json_object"},
                    "messages": [{"role": "system", "content": system}, *messages]}
            r = client.post(f"{cfg.url}/chat/completions", headers=headers, json=body)
            if r.status_code == 400 and "response_format" in r.text:
                body.pop("response_format")
                r = client.post(f"{cfg.url}/chat/completions", headers=headers, json=body)
            _raise(r)
            return r.json()["choices"][0]["message"]["content"]
    except httpx.TimeoutException as e:
        raise LLMError(f"The AI model did not answer within {cfg.timeout:g} s.") from e
    except httpx.HTTPError as e:
        raise LLMError(f"Could not reach the AI model at {cfg.url}: {e}") from e
    except (KeyError, IndexError, ValueError) as e:
        raise LLMError("The AI model returned an unexpected response format.") from e


def _raise(r: httpx.Response) -> None:
    if r.status_code >= 400:
        detail = r.text[:300].replace("\n", " ")
        if r.status_code in (401, 403):
            raise LLMError(f"The AI provider rejected the API key ({r.status_code}).")
        if r.status_code == 404:
            raise LLMError(f"Model or endpoint not found ({r.status_code}). Check the model name and base URL. {detail}")
        raise LLMError(f"AI provider error {r.status_code}: {detail}")


def list_models(cfg: LLMConfig) -> list[str]:
    try:
        with httpx.Client(timeout=min(cfg.timeout, 10)) as client:
            if cfg.provider == "ollama":
                r = client.get(f"{cfg.url}/api/tags")
                _raise(r)
                return sorted(m["name"] for m in r.json().get("models", []))
            if cfg.provider == "openai":
                headers = {"Authorization": f"Bearer {cfg.api_key}"} if cfg.api_key else {}
                r = client.get(f"{cfg.url}/models", headers=headers)
                _raise(r)
                return sorted(m["id"] for m in r.json().get("data", []))
            if cfg.provider == "anthropic":
                r = client.get(f"{cfg.url}/v1/models", headers={"x-api-key": cfg.api_key, "anthropic-version": "2023-06-01"})
                _raise(r)
                return [m["id"] for m in r.json().get("data", [])]
    except httpx.HTTPError as e:
        raise LLMError(f"Could not reach {cfg.url}: {e}") from e
    return []


def extract_json(reply: str) -> dict:
    reply = reply.strip()
    fence = re.search(r"```(?:json)?\s*(\{.*\})\s*```", reply, re.S)
    if fence:
        reply = fence.group(1)
    start, end = reply.find("{"), reply.rfind("}")
    if start < 0 or end < 0:
        raise LLMError("The AI model did not return JSON.")
    try:
        return json.loads(reply[start : end + 1])
    except json.JSONDecodeError as e:
        raise LLMError(f"The AI model returned invalid JSON ({e.msg}).") from e


# --------------------------------------------------------------------------- #
# Normalisation: lenient reading of model output -> strict AST
# --------------------------------------------------------------------------- #
OP_ALIASES = {
    "gt": ">", "lt": "<", "ge": ">=", "gte": ">=", "le": "<=", "lte": "<=", "eq": "==", "=": "==",
    "ne": "!=", "neq": "!=", "≥": ">=", "≤": "<=", "≠": "!=", ">": ">", "<": "<", ">=": ">=", "<=": "<=", "==": "==", "!=": "!=",
    "above": ">", "below": "<", "greater_than": ">", "less_than": "<",
}
NAME_ALIASES = {
    "ma": "sma", "moving_average": "sma", "simple_moving_average": "sma", "exponential_moving_average": "ema",
    "relative_strength_index": "rsi", "average_true_range": "atr", "momentum": "roc", "rate_of_change": "roc",
    "historical_volatility": "volatility", "std": "volatility", "macd_line": "macd", "signal": "macd_signal",
    "macdsignal": "macd_signal", "macd_histogram": "macd_hist", "bollinger_upper": "bb_upper", "upper_band": "bb_upper",
    "bollinger_lower": "bb_lower", "lower_band": "bb_lower", "max": "highest", "highest_high": "highest",
    "min": "lowest", "lowest_low": "lowest", "donchian_high": "highest", "donchian_low": "lowest",
}


class NormalizeError(ValueError):
    pass


def _operand(op) -> dict:
    if isinstance(op, (int, float)):
        return {"kind": "number", "value": float(op), "display": f"{op:g}", "percent": False}
    if isinstance(op, str):
        s = op.strip().lower()
        m = re.fullmatch(r"(-?\d+(?:\.\d+)?)\s*(%?)", s)
        if m:
            return {"kind": "number", "value": float(m.group(1)), "display": s.replace(" ", ""), "percent": bool(m.group(2))}
        if s in PRICE_FIELDS or s == "price":
            return {"kind": "field", "field": "close" if s == "price" else s, "offset": 0}
        raise NormalizeError(f"unknown operand {op!r}")
    if not isinstance(op, dict):
        raise NormalizeError(f"operand must be an object, got {type(op).__name__}")
    kind = op.get("kind") or op.get("type")
    off = op.get("offset", op.get("bars_ago", 0)) or 0
    try:
        off = int(off)
    except (TypeError, ValueError):
        off = 0
    if kind == "number" or ("value" in op and kind in (None, "number", "constant")):
        try:
            value = float(op["value"])
        except (KeyError, TypeError, ValueError) as e:
            raise NormalizeError("number operand without a numeric value") from e
        pct = bool(op.get("percent")) or str(op.get("display", "")).strip().endswith("%")
        return {"kind": "number", "value": value, "display": f"{value:g}%" if pct else f"{value:g}", "percent": pct}
    if kind == "field" or (kind is None and "field" in op):
        f = str(op.get("field", "close")).lower()
        f = "close" if f == "price" else f
        if f not in PRICE_FIELDS:
            raise NormalizeError(f"unknown price field {f!r}")
        return {"kind": "field", "field": f, "offset": off}
    name = str(op.get("name") or op.get("indicator") or "").lower().replace(" ", "_").replace("-", "_")
    name = NAME_ALIASES.get(name, name)
    if name in PRICE_FIELDS:
        return {"kind": "field", "field": name, "offset": off}
    if name not in REGISTRY:
        raise NormalizeError(f"unknown indicator {name!r}")
    params = dict(op.get("params") or {})
    for k in ("period", "length", "window", "n"):
        if k in op and "period" not in params:
            params["period"] = op[k]
        if k in params and k != "period":
            params.setdefault("period", params.pop(k))
    if "source" in op and "source" not in params:
        params["source"] = op["source"]
    return {"kind": "indicator", "name": name, "params": normalize_params(name, params), "offset": off}


def _node(n) -> dict:
    if not isinstance(n, dict):
        raise NormalizeError("rule node must be an object")
    t = str(n.get("type", "")).lower()
    if t in ("and", "or"):
        n = {"type": "logic", "op": t, "children": n.get("children") or n.get("conditions") or []}
        t = "logic"
    if t == "logic":
        op = str(n.get("op", "and")).lower()
        if op not in ("and", "or"):
            raise NormalizeError(f"logic op must be and/or, got {op!r}")
        kids = [_node(c) for c in (n.get("children") or [])]
        if not kids:
            raise NormalizeError("empty AND/OR group")
        flat = []
        for k in kids:
            flat.extend(k["children"] if k["type"] == "logic" and k["op"] == op else [k])
        return flat[0] if len(flat) == 1 else {"type": "logic", "op": op, "children": flat}
    if t == "not":
        return {"type": "not", "child": _node(n.get("child") or (n.get("children") or [None])[0])}
    if t in ("cross", "crossover", "crosses"):
        d = str(n.get("direction", "above")).lower().replace("crosses_", "")
        if d not in ("above", "below"):
            raise NormalizeError(f"cross direction must be above/below, got {d!r}")
        return {"type": "cross", "direction": d, "left": _operand(n.get("left")), "right": _operand(n.get("right"))}
    if t in ("compare", "comparison", "condition"):
        raw = str(n.get("op", "")).strip().lower()
        if raw in ("crosses_above", "crosses_below"):
            return {"type": "cross", "direction": raw.split("_")[1], "left": _operand(n.get("left")), "right": _operand(n.get("right"))}
        op = OP_ALIASES.get(raw)
        if not op:
            raise NormalizeError(f"unknown comparison {raw!r}")
        return {"type": "compare", "op": op, "left": _operand(n.get("left")), "right": _operand(n.get("right"))}
    raise NormalizeError(f"unknown node type {t!r}")


def normalize_output(data: dict, text: str) -> tuple[dict, list[dict]]:
    """Model JSON -> (strict strategy AST, clarification notes)."""
    if not isinstance(data, dict):
        raise NormalizeError("top level must be a JSON object")
    strategy = {}
    notes: list[dict] = []
    for section in ("entry", "exit"):
        raw = data.get(section)
        if raw in (None, {}, []):
            strategy[section] = None
            continue
        node = _node(raw)
        ctx = Context(section)
        node = semantic_pass(node, ctx)
        notes += [c.as_dict() for c in ctx.notes]
        strategy[section] = node
    low = text.lower()
    for raw in data.get("notes") or []:
        if not isinstance(raw, dict) or not raw.get("message"):
            continue
        sev = raw.get("severity") if raw.get("severity") in ("question", "assumption", "warning", "error") else "assumption"
        span = raw.get("span") if isinstance(raw.get("span"), str) and raw["span"].strip() else None
        options = []
        if span and span.lower() in low:
            for o in raw.get("options") or []:
                if isinstance(o, dict) and o.get("label") and isinstance(o.get("replacement"), str):
                    options.append({"label": str(o["label"])[:60], "replacement": o["replacement"][:120]})
        elif span:
            span = None
        notes.append({"severity": sev, "message": str(raw["message"])[:400], "section": "general",
                      "span": span, "options": options[:4], "code": f"llm_{sev}"})
    return strategy, notes


# --------------------------------------------------------------------------- #
# Orchestration
# --------------------------------------------------------------------------- #
_CACHE: "OrderedDict[tuple, tuple[dict, list[dict]]]" = OrderedDict()
_CACHE_MAX = 256


def read_strategy(cfg: LLMConfig, text: str, examples: list[tuple[str, dict]]) -> tuple[dict, list[dict], dict]:
    """Ask the model for a strategy AST. One repair round if the first answer is invalid.

    Returns (strategy, notes, meta). Raises LLMError on failure.
    """
    key = (cfg.provider, cfg.url, cfg.model, text.strip())
    if key in _CACHE:
        _CACHE.move_to_end(key)
        strategy, notes = _CACHE[key]
        return copy.deepcopy(strategy), copy.deepcopy(notes), {"cached": True, "latency_ms": 0, "attempts": 0}

    system, messages = build_messages(text, examples)
    t0 = time.perf_counter()
    problem = ""
    for attempt in (1, 2):
        reply = chat(cfg, system, messages)
        try:
            data = extract_json(reply)
            strategy, notes = normalize_output(data, text)
            errors = validate_strategy(strategy) if (strategy.get("entry") or strategy.get("exit")) else []
            if errors:
                raise NormalizeError("; ".join(errors))
            if not strategy.get("entry") and not strategy.get("exit") and not any(n["severity"] == "error" for n in notes):
                notes.append({"severity": "error", "message": "The AI model found no rule it could express.",
                              "section": "general", "span": None, "options": [], "code": "llm_empty"})
            meta = {"cached": False, "latency_ms": int((time.perf_counter() - t0) * 1000), "attempts": attempt}
            _CACHE[key] = (copy.deepcopy(strategy), copy.deepcopy(notes))
            if len(_CACHE) > _CACHE_MAX:
                _CACHE.popitem(last=False)
            return strategy, notes, meta
        except (LLMError, NormalizeError) as e:
            problem = str(e)
            messages = messages + [
                {"role": "assistant", "content": reply[:4000]},
                {"role": "user", "content": f"That JSON is not valid for the schema: {problem}. "
                                            "Return the corrected JSON object only."},
            ]
    raise LLMError(f"The AI model's answer could not be used ({problem}).")


def clear_cache() -> None:
    _CACHE.clear()
