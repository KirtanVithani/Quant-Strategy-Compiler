"""Generate human-readable artefacts from a strategy AST:

* plain-English description
* mathematical notation with beginner explanations
* readable Python (pandas) pseudocode
"""
from __future__ import annotations

from app.engine.indicators import FIELD_INFO, REGISTRY, normalize_params, operand_key, operand_label

OP_WORDS = {
    ">": "is above",
    "<": "is below",
    ">=": "is at or above",
    "<=": "is at or below",
    "==": "equals",
    "!=": "is not equal to",
}
OP_MATH = {">": ">", "<": "<", ">=": "≥", "<=": "≤", "==": "=", "!=": "≠"}
NEG_MATH = {">": "≤", "<": "≥", ">=": "<", "<=": ">", "==": "≠", "!=": "="}
SUB = str.maketrans("0123456789.", "₀₁₂₃₄₅₆₇₈₉.")
FIELD_SYM = {"open": "O", "high": "H", "low": "L", "close": "C", "volume": "V"}


# --------------------------------------------------------------------------- #
# English
# --------------------------------------------------------------------------- #
def describe_operand(op: dict) -> str:
    return operand_label(op)


def describe_node(node: dict | None, top: bool = True) -> str:
    if not node:
        return ""
    t = node["type"]
    if t == "compare":
        return f"{describe_operand(node['left'])} {OP_WORDS[node['op']]} {describe_operand(node['right'])}"
    if t == "cross":
        return f"{describe_operand(node['left'])} crosses {node['direction']} {describe_operand(node['right'])}"
    if t == "not":
        return f"NOT ({describe_node(node['child'], False)})"
    parts = [describe_node(c, False) for c in node["children"]]
    joined = f" {node['op'].upper()} ".join(parts)
    return joined if top else f"({joined})"


# --------------------------------------------------------------------------- #
# Maths
# --------------------------------------------------------------------------- #
def _t(offset: int, extra: int = 0) -> str:
    k = offset + extra
    return "t" if k == 0 else f"t−{k}"


def math_symbol(op: dict, extra_lag: int = 0) -> str:
    if op["kind"] == "number":
        v = float(op["value"])
        return f"{v:g}"
    off = int(op.get("offset", 0) or 0)
    if op["kind"] == "field":
        return f"{FIELD_SYM[op['field']]}({_t(off, extra_lag)})"
    spec = REGISTRY[op["name"]]
    p = normalize_params(op["name"], op.get("params"))
    nums = [str(p[x.name]) if x.kind == "int" else f"{p[x.name]:g}" for x in spec.params if x.kind != "source"]
    sub = ",".join(nums).translate(SUB)
    src = p.get("source")
    src_note = f"[{FIELD_SYM[src]}]" if src and src != next((x.default for x in spec.params if x.name == "source"), None) else ""
    return f"{spec.label.replace(' ', '')}{sub}{src_note}({_t(off, extra_lag)})"


def indicator_definition(op: dict) -> dict:
    if op["kind"] == "field":
        label, unit, desc = FIELD_INFO[op["field"]]
        return {
            "key": operand_key(op), "label": operand_label(op), "symbol": math_symbol(op),
            "formula": f"{math_symbol(op)} = {label.lower()} price of bar {_t(int(op.get('offset', 0) or 0))}" if op["field"] != "volume" else f"{math_symbol(op)} = volume of bar {_t(int(op.get('offset', 0) or 0))}",
            "explanation": desc + (f" Shifted {op['offset']} bar(s) back in time." if op.get("offset") else ""),
            "unit": unit, "warmup": int(op.get("offset", 0) or 0),
        }
    spec = REGISTRY[op["name"]]
    p = normalize_params(op["name"], op.get("params"))
    sym = math_symbol({**op, "offset": 0})
    src = FIELD_SYM.get(p.get("source", "close"), "C")
    n = p.get("period")
    name = spec.name
    if name == "sma":
        f = f"{sym} = (1/{n}) · Σᵢ₌₀^{n - 1} {src}(t−i)"
    elif name == "ema":
        a = 2 / (n + 1)
        f = f"{sym} = {a:.4f}·{src}(t) + {1 - a:.4f}·EMA(t−1)   (α = 2/({n}+1), first value = SMA{str(n).translate(SUB)})"
    elif name == "rsi":
        f = f"{sym} = 100 − 100 / (1 + AvgGain{str(n).translate(SUB)}(t) / AvgLoss{str(n).translate(SUB)}(t)),  Avg(t) = (Avg(t−1)·{n - 1} + x(t)) / {n}"
    elif name == "atr":
        f = f"{sym} = (ATR(t−1)·{n - 1} + TR(t)) / {n},  TR(t) = max(H(t)−L(t), |H(t)−C(t−1)|, |L(t)−C(t−1)|)"
    elif name == "volatility":
        f = f"{sym} = √[ Σᵢ₌₀^{n - 1} (r(t−i) − r̄)² / {n - 1} ],  r(t) = C(t)/C(t−1) − 1"
    elif name == "roc":
        f = f"{sym} = C(t) / C(t−{n}) − 1"
    elif name in ("macd", "macd_signal", "macd_hist"):
        fa, sl, sg = p["fast"], p["slow"], p["signal"]
        base = f"MACD(t) = EMA{str(fa).translate(SUB)}(t) − EMA{str(sl).translate(SUB)}(t)"
        f = {"macd": base, "macd_signal": f"Signal(t) = EMA{str(sg).translate(SUB)} of MACD;  {base}",
             "macd_hist": f"Hist(t) = MACD(t) − Signal(t);  {base}"}[name]
    elif name in ("bb_upper", "bb_lower"):
        sign = "+" if name == "bb_upper" else "−"
        f = f"{sym} = SMA{str(n).translate(SUB)}(t) {sign} {p['mult']:g} · σ{str(n).translate(SUB)}(t)"
    elif name == "highest":
        f = f"{sym} = max({src}(t−1), …, {src}(t−{n}))"
    elif name == "lowest":
        f = f"{sym} = min({src}(t−1), …, {src}(t−{n}))"
    else:  # pragma: no cover
        f = spec.formula
    off = int(op.get("offset", 0) or 0)
    return {
        "key": operand_key(op),
        "label": operand_label(op),
        "symbol": math_symbol(op),
        "formula": f,
        "general_formula": spec.formula,
        "explanation": spec.formula_explained + (f" The value used is from {off} bar(s) earlier." if off else ""),
        "description": spec.description,
        "unit": spec.unit,
        "warmup": spec.warmup(p) + off,
    }


def condition_math(node: dict) -> tuple[str, str]:
    L, R = node["left"], node["right"]
    ll, rl = describe_operand(L), describe_operand(R)
    if node["type"] == "compare":
        expr = f"{math_symbol(L)} {OP_MATH[node['op']]} {math_symbol(R)}"
        rv = R.get("display") if R["kind"] == "number" else None
        extra = ""
        if R["kind"] == "number" and R.get("percent"):
            extra = f" Note: {rv} is written as {float(R['value']):g} because the indicator is a fraction."
        expl = f"True on every bar where {ll} {OP_WORDS[node['op']]} {rl}. It can stay true for many bars in a row.{extra}"
        return expr, expl
    op, neg = (">", "≤") if node["direction"] == "above" else ("<", "≥")
    expr = (
        f"[{math_symbol(L)} {op} {math_symbol(R)}] ∧ "
        f"[{math_symbol(L, 1)} {neg} {math_symbol(R, 1)}]"
    )
    expl = (
        f"A crossover is a one-bar event. It is true only when {ll} is {node['direction']} {rl} on this bar "
        f"AND was not {node['direction']} it on the previous bar. On the following bars it is false again, even if {ll} stays {node['direction']}."
    )
    return expr, expl


def _expr(node: dict, labels: dict[str, str], expand: bool, top: bool = True) -> str:
    t = node["type"]
    if t in ("compare", "cross"):
        return condition_math(node)[0] if expand else labels[node["id"]] + "(t)"
    if t == "not":
        return f"¬({_expr(node['child'], labels, expand, False)})"
    sep = " ∧ " if node["op"] == "and" else " ∨ "
    s = sep.join(_expr(c, labels, expand, False) for c in node["children"])
    return s if top else f"({s})"


def math_view(strategy: dict) -> dict:
    from app.compiler.ast_tools import is_condition, walk

    labels: dict[str, str] = {}
    conditions = []
    defs: dict[str, dict] = {}
    n = 0
    for section in ("entry", "exit"):
        for node in walk(strategy.get(section)):
            if is_condition(node):
                n += 1
                labels[node["id"]] = f"C{n}"
                expr, expl = condition_math(node)
                conditions.append({"id": node["id"], "label": f"C{n}", "section": section,
                                   "text": describe_node(node), "expression": expr, "explanation": expl})
                for op in (node["left"], node["right"]):
                    if op["kind"] != "number":
                        d = indicator_definition(op)
                        defs.setdefault(d["key"], d)
    out = {"definitions": list(defs.values()), "conditions": conditions}
    for section, name in (("entry", "Entry"), ("exit", "Exit")):
        node = strategy.get(section)
        if node:
            out[section] = {
                "compact": f"{name}(t) = {_expr(node, labels, False)}",
                "expanded": f"{name}(t) = {_expr(node, labels, True)}",
                "warmup": max([d["warmup"] for d in defs.values()] + [0]),
            }
        else:
            out[section] = None
    out["notes"] = [
        "t is the current bar, t−1 the previous bar. Every condition is re-checked on every bar.",
        "∧ means AND (all must be true), ∨ means OR (at least one true), ¬ means NOT (flips true/false).",
        "Three-valued logic: if an indicator does not yet have enough history, its condition is ‘insufficient data’. "
        "AND is false if any part is false, otherwise insufficient if any part is insufficient. "
        "OR is true if any part is true, otherwise insufficient if any part is insufficient.",
    ]
    return out


# --------------------------------------------------------------------------- #
# Python pseudocode
# --------------------------------------------------------------------------- #
HELPERS = {
    "sma": '''def sma(series, n):
    """Simple moving average: the mean of the last n values."""
    return series.rolling(n).mean()''',
    "ema": '''def ema(series, n):
    """Exponential moving average. alpha = 2 / (n + 1).
    Recent values get more weight. (The engine seeds it with SMA(n).)"""
    return series.ewm(span=n, adjust=False).mean()''',
    "rsi": '''def rsi(close, n=14):
    """Relative Strength Index (Wilder). 0..100."""
    change = close.diff()
    gain = change.clip(lower=0)
    loss = -change.clip(upper=0)
    avg_gain = gain.ewm(alpha=1 / n, adjust=False).mean()   # Wilder smoothing
    avg_loss = loss.ewm(alpha=1 / n, adjust=False).mean()
    rs = avg_gain / avg_loss
    return 100 - 100 / (1 + rs)''',
    "atr": '''def atr(high, low, close, n=14):
    """Average True Range (Wilder) - volatility in price units."""
    prev_close = close.shift(1)
    true_range = pd.concat([high - low,
                            (high - prev_close).abs(),
                            (low - prev_close).abs()], axis=1).max(axis=1)
    return true_range.ewm(alpha=1 / n, adjust=False).mean()''',
    "macd": '''def macd(close, fast=12, slow=26, signal=9):
    """MACD line, signal line and histogram."""
    line = ema(close, fast) - ema(close, slow)
    signal_line = ema(line, signal)
    return line, signal_line, line - signal_line''',
}
NEEDS = {"macd": ["ema", "macd"], "macd_signal": ["ema", "macd"], "macd_hist": ["ema", "macd"],
         "bb_upper": ["sma"], "bb_lower": ["sma"], "sma": ["sma"], "ema": ["ema"], "rsi": ["rsi"], "atr": ["atr"]}


def _var(op: dict) -> str:
    if op["kind"] == "number":
        return f"{float(op['value']):g}"
    off = int(op.get("offset", 0) or 0)
    base = operand_key({**op, "offset": 0})
    return f"{base}.shift({off})" if off else base


def _py_expr(op: dict) -> str:
    spec = REGISTRY[op["name"]]
    p = normalize_params(op["name"], op.get("params"))
    n = p.get("period")
    src = p.get("source", "close")
    return {
        "sma": lambda: f"sma({src}, {n})",
        "ema": lambda: f"ema({src}, {n})",
        "rsi": lambda: f"rsi(close, {n})",
        "atr": lambda: f"atr(high, low, close, {n})",
        "volatility": lambda: f"close.pct_change().rolling({n}).std()",
        "roc": lambda: f"close / close.shift({n}) - 1",
        "macd": lambda: f"macd(close, {p.get('fast')}, {p.get('slow')}, {p.get('signal')})[0]",
        "macd_signal": lambda: f"macd(close, {p.get('fast')}, {p.get('slow')}, {p.get('signal')})[1]",
        "macd_hist": lambda: f"macd(close, {p.get('fast')}, {p.get('slow')}, {p.get('signal')})[2]",
        "bb_upper": lambda: f"sma(close, {n}) + {p.get('mult'):g} * close.rolling({n}).std(ddof=0)",
        "bb_lower": lambda: f"sma(close, {n}) - {p.get('mult'):g} * close.rolling({n}).std(ddof=0)",
        "highest": lambda: f"{src}.shift(1).rolling({n}).max()",
        "lowest": lambda: f"{src}.shift(1).rolling({n}).min()",
    }.get(spec.name, lambda: spec.python_fn)()


def _cond_code(node: dict) -> str:
    L, R = _var(node["left"]), _var(node["right"])
    if node["type"] == "compare":
        return f"{L} {node['op']} {R}"

    def lag(op, s):
        if op["kind"] == "number":
            return s
        off = int(op.get("offset", 0) or 0)
        base = operand_key({**op, "offset": 0})
        return f"{base}.shift({off + 1})"

    pl, pr = lag(node["left"], L), lag(node["right"], R)
    if node["direction"] == "above":
        return f"({L} > {R}) & ({pl} <= {pr})"
    return f"({L} < {R}) & ({pl} >= {pr})"


def _logic_code(node: dict, names: dict[str, str], top=True) -> str:
    t = node["type"]
    if t in ("compare", "cross"):
        return names[node["id"]]
    if t == "not":
        return f"~{_logic_code(node['child'], names, False)}"
    sep = " & " if node["op"] == "and" else " | "
    s = sep.join(_logic_code(c, names, False) for c in node["children"])
    return s if top else f"({s})"


def python_view(strategy: dict, source_text: str = "") -> str:
    from app.compiler.ast_tools import is_condition, walk

    helpers: list[str] = []
    indicator_lines: list[str] = []
    seen: set[str] = set()
    cond_lines: list[str] = []
    names: dict[str, str] = {}
    n = 0
    for section in ("entry", "exit"):
        for node in walk(strategy.get(section)):
            if not is_condition(node):
                continue
            for op in (node["left"], node["right"]):
                if op["kind"] != "indicator":
                    continue
                for h in NEEDS.get(op["name"], []):
                    if h not in helpers:
                        helpers.append(h)
                key = operand_key({**op, "offset": 0})
                if key in seen:
                    continue
                seen.add(key)
                spec = REGISTRY[op["name"]]
                indicator_lines.append(f"# {operand_label({**op, 'offset': 0})}: {spec.description}")
                indicator_lines.append(f"{key} = {_py_expr(op)}")
                indicator_lines.append("")
            n += 1
            names[node["id"]] = f"c{n}"
            cond_lines.append(f"# C{n} ({section}): {describe_node(node)}")
            if node["type"] == "cross":
                cond_lines.append("#   crossover = on the wrong side on the previous bar, on the right side now")
            cond_lines.append(f"c{n} = {_cond_code(node)}")
            cond_lines.append("")

    lines = [
        '"""',
        "Strategy logic generated by Quant Strategy Compiler.",
        "Educational pseudocode - not investment advice and not a trading system.",
    ]
    if source_text.strip():
        lines += ["", "Original description:"] + [f"    {ln}" for ln in source_text.strip().splitlines()]
    lines += [
        '"""',
        "import pandas as pd",
        "",
        "# df is a DataFrame with columns: open, high, low, close, volume (one row per bar)",
        "open, high, low, close, volume = (df[c] for c in ['open', 'high', 'low', 'close', 'volume'])",
        "",
    ]
    if helpers:
        lines.append("# ---------------------------------------------------------------- helpers")
        for h in helpers:
            lines += [HELPERS[h], ""]
    lines.append("# ---------------------------------------------------------------- indicators")
    lines += indicator_lines or ["# (only raw price fields are used)", ""]
    lines.append("# ---------------------------------------------------------------- conditions")
    lines.append("# Each condition is a True/False column with one value per bar.")
    lines.append("# Note: pandas treats missing history (NaN) as False; the app reports it as 'insufficient data'.")
    lines.append("")
    lines += cond_lines
    lines.append("# ---------------------------------------------------------------- signals")
    for section in ("entry", "exit"):
        node = strategy.get(section)
        if node:
            lines.append(f"# {section.upper()}: {describe_node(node)}")
            lines.append(f"{section}_signal = {_logic_code(node, names)}")
        else:
            lines.append(f"{section}_signal = None  # no {section} rule defined")
    lines += [
        "",
        "# Bars where the entry rule is satisfied:",
        "signal_bars = df.index[entry_signal]" if strategy.get("entry") else "",
        "",
    ]
    return "\n".join(lines)
