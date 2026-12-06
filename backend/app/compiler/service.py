"""Public compiler API: text → structured strategy + generated artefacts."""
from __future__ import annotations

import copy

from app.compiler.ast_tools import collect_conditions, collect_operands, validate_strategy
from app.compiler.generators import describe_node, math_view, python_view
from app.compiler.nl import assign_ids, compile_section, split_sections
from app.engine.indicators import operand_key, operand_label

SCHEMA_VERSION = "1.0"


def build_artifacts(strategy: dict, clarifications: list[dict] | None = None, source_text: str = "", canonical: dict | None = None) -> dict:
    strategy = copy.deepcopy(strategy)
    for section in ("entry", "exit"):
        assign_ids(strategy.get(section), "E" if section == "entry" else "X")
    operands = collect_operands(strategy)
    indicators = []
    seen = set()
    for op in operands:
        if op["kind"] == "number":
            continue
        key = operand_key(op)
        if key in seen:
            continue
        seen.add(key)
        indicators.append({"key": key, "label": operand_label(op), "operand": op})
    return {
        "schema_version": SCHEMA_VERSION,
        "source_text": source_text,
        "strategy": strategy,
        "summary": {
            "entry": describe_node(strategy["entry"]) if strategy.get("entry") else None,
            "exit": describe_node(strategy["exit"]) if strategy.get("exit") else None,
        },
        "indicators": indicators,
        "conditions": collect_conditions(strategy),
        "clarifications": clarifications or [],
        "canonical": canonical or {},
        "math": math_view(strategy),
        "python": python_view(strategy, source_text),
        "ok": bool(strategy.get("entry") or strategy.get("exit")) and not any(
            c["severity"] == "error" for c in (clarifications or [])
        ),
    }


def compile_rules(text: str) -> dict:
    entry_txt, exit_txt, notes = split_sections(text or "")
    clar = [n.as_dict() for n in notes]
    entry, n1, c1 = compile_section(entry_txt, "entry") if entry_txt else (None, [], [])
    exit_, n2, c2 = compile_section(exit_txt, "exit") if exit_txt else (None, [], [])
    clar += [n.as_dict() for n in n1] + [n.as_dict() for n in n2]
    if not text.strip():
        clar.append({"severity": "error", "message": "Describe a strategy to compile.", "section": "general", "span": None, "options": [], "code": "empty"})
    elif entry is None and not any(c["section"] == "entry" and c["severity"] == "error" for c in clar):
        clar.append({
            "severity": "error",
            "message": "No entry rule was recognised. Start with something like “Enter when …” or “Buy when …”.",
            "section": "entry", "span": None, "options": [], "code": "no_entry",
        })
    if entry is not None and exit_ is None and not exit_txt:
        clar.append({
            "severity": "question",
            "message": "No exit rule was described. When should the position be closed? Example: “Exit when the 20-period SMA crosses below the 50-period SMA.”",
            "section": "exit", "span": None, "options": [], "code": "no_exit",
        })
    merged: list[dict] = []
    for c in clar:
        twin = next((m for m in merged if m["code"] == c["code"] and m["span"] == c["span"] and m["message"] == c["message"]), None)
        if twin:
            if twin["section"] != c["section"]:
                twin["section"] = "general"
            continue
        merged.append(c)
    clar = merged
    strategy = {"entry": entry, "exit": exit_}
    result = build_artifacts(strategy, clar, text, {"entry": c1, "exit": c2})
    result["engine"] = {"used": "rules", "label": "Built-in rule compiler"}
    return result


def recompile_strategy(strategy: dict, source_text: str = "") -> dict:
    """Regenerate artefacts after the visual builder edited the AST."""
    errors = validate_strategy(strategy)
    clar = [{"severity": "error", "message": e, "section": "general", "span": None, "options": [], "code": "invalid_ast"} for e in errors]
    if errors:
        return {"ok": False, "clarifications": clar, "strategy": strategy}
    return build_artifacts(strategy, clar, source_text)


# --------------------------------------------------------------------------- #
# AI-model reading (optional)
# --------------------------------------------------------------------------- #
_EXAMPLE_TEXTS = [
    (
        "Enter when the 20-period moving average crosses above the 50-period moving average and volatility is below 2%. "
        "Exit when price falls below the 50-period EMA.",
        [
            {"severity": "question", "message": "“moving average” doesn't say SMA or EMA. I assumed SMA.",
             "span": "20-period moving average",
             "options": [{"label": "SMA(20)", "replacement": "20-period SMA"}, {"label": "EMA(20)", "replacement": "20-period EMA"}]},
            {"severity": "question", "message": "“moving average” doesn't say SMA or EMA. I assumed SMA.",
             "span": "50-period moving average",
             "options": [{"label": "SMA(50)", "replacement": "50-period SMA"}, {"label": "EMA(50)", "replacement": "50-period EMA"}]},
            {"severity": "assumption", "message": "Volatility = standard deviation of bar-to-bar returns over 20 bars.", "span": "volatility", "options": []},
            {"severity": "question", "message": "“falls below” could mean the bar it crosses below, or every bar it is below. I used the crossover.",
             "span": "falls below",
             "options": [{"label": "Crossover", "replacement": "crosses below"}, {"label": "State", "replacement": "is below"}]},
        ],
    ),
    (
        "Buy when RSI(14) is between 40 and 60 and the close is above the previous close, unless volume is below its 20-day average. "
        "Sell when the MACD line crosses below the signal line.",
        [],
    ),
]
_EXAMPLES: list[tuple[str, dict]] | None = None


def _as_written(node):
    """Strip ids and turn engine numbers back into 'as written' numbers for few-shot examples."""
    if isinstance(node, dict):
        out = {k: _as_written(v) for k, v in node.items() if k not in ("id", "display")}
        if node.get("kind") == "number" and node.get("percent"):
            out["value"] = float(str(node.get("display", "")).rstrip("%") or node["value"] * 100)
        if node.get("kind") == "number":
            out["percent"] = bool(node.get("percent"))
        return out
    if isinstance(node, list):
        return [_as_written(x) for x in node]
    return node


def llm_examples() -> list[tuple[str, dict]]:
    global _EXAMPLES
    if _EXAMPLES is None:
        _EXAMPLES = []
        for text, notes in _EXAMPLE_TEXTS:
            st = compile_rules(text)["strategy"]
            _EXAMPLES.append((text, {"entry": _as_written(st["entry"]), "exit": _as_written(st["exit"]), "notes": notes}))
    return _EXAMPLES


def compile_text(text: str, engine: str = "rules", llm_config=None) -> dict:
    """Compile a description.

    engine: "rules" (built-in only), "llm" (AI model, falls back to rules on failure),
            "auto" (AI model when one is configured, otherwise rules).
    """
    from app.compiler.llm import LLMError, read_strategy

    use_llm = engine == "llm" or (engine == "auto" and llm_config is not None and llm_config.enabled)
    if not use_llm or not (text or "").strip():
        return compile_rules(text or "")

    rules_result = compile_rules(text)
    if llm_config is None or not llm_config.enabled:
        rules_result["clarifications"].insert(0, _note("warning", "No AI model is set up, so the built-in rule compiler was used. Configure one in AI Settings.", "llm_off"))
        return rules_result
    try:
        strategy, notes, meta = read_strategy(llm_config, text, llm_examples())
    except LLMError as e:
        rules_result["clarifications"].insert(0, _note("warning", f"AI model unavailable — used the built-in rule compiler instead. ({e})", "llm_failed"))
        rules_result["engine"]["fallback_reason"] = str(e)
        return rules_result

    if not text_has_exit(text) and strategy.get("entry") and not strategy.get("exit"):
        notes.append(_note("question", "No exit rule was described. When should the position be closed?", "no_exit"))
    result = build_artifacts(strategy, notes, text, {})
    result["engine"] = {"used": "llm", "label": llm_config.label, "provider": llm_config.provider, "model": llm_config.model, **meta}

    # Cross-check against the deterministic compiler so misreadings are visible.
    if rules_result.get("ok"):
        same = all(
            (result["summary"].get(s) or "") == (rules_result["summary"].get(s) or "") for s in ("entry", "exit")
        )
        result["cross_check"] = {
            "agrees": same,
            "rules_summary": rules_result["summary"],
        }
    else:
        result["cross_check"] = {"agrees": None, "rules_summary": rules_result["summary"]}
    return result


def text_has_exit(text: str) -> bool:
    import re

    from app.compiler.nl import EXIT_RE

    return bool(re.search(rf"\b{EXIT_RE}\b", text, re.I))


def _note(severity: str, message: str, code: str) -> dict:
    return {"severity": severity, "message": message, "section": "general", "span": None, "options": [], "code": code}
