"""Bar-by-bar strategy evaluation with three-valued (Kleene) logic.

Each node produces a float array: 1.0 = true, 0.0 = false, NaN = insufficient data.
"""
from __future__ import annotations

import math

import numpy as np
import pandas as pd

from app.compiler.ast_tools import is_condition, walk
from app.compiler.generators import OP_WORDS, describe_node
from app.engine.indicators import compute_operand, operand_key, operand_label, operand_unit

OPS = {
    ">": np.greater,
    "<": np.less,
    ">=": np.greater_equal,
    "<=": np.less_equal,
    "==": lambda a, b: np.isclose(a, b, rtol=1e-9, atol=1e-12),
    "!=": lambda a, b: ~np.isclose(a, b, rtol=1e-9, atol=1e-12),
}


class Evaluation:
    def __init__(self, strategy: dict, df: pd.DataFrame):
        self.strategy = strategy
        self.df = df.reset_index(drop=True)
        self.series: dict[str, np.ndarray] = {}
        self.operands: dict[str, dict] = {}
        self.results: dict[str, np.ndarray] = {}
        self.nodes: dict[str, dict] = {}
        for section in ("entry", "exit"):
            root = strategy.get(section)
            if root:
                self._eval(root)

    # ---------------------------------------------------------------- values
    def value(self, op: dict) -> np.ndarray:
        key = operand_key(op)
        if key not in self.series:
            self.series[key] = compute_operand(self.df, op).to_numpy(dtype=float)
            self.operands[key] = op
        return self.series[key]

    def lagged(self, op: dict) -> np.ndarray:
        if op["kind"] == "number":
            return self.value(op)
        return self.value({**op, "offset": int(op.get("offset", 0) or 0) + 1})

    # ---------------------------------------------------------------- logic
    def _eval(self, node: dict) -> np.ndarray:
        t = node["type"]
        if t == "compare":
            left, right = self.value(node["left"]), self.value(node["right"])
            valid = ~np.isnan(left) & ~np.isnan(right)
            with np.errstate(invalid="ignore"):
                raw = OPS[node["op"]](left, right)
            res = np.where(valid, raw.astype(float), np.nan)
        elif t == "cross":
            l0, r0 = self.value(node["left"]), self.value(node["right"])
            l1, r1 = self.lagged(node["left"]), self.lagged(node["right"])
            valid = ~(np.isnan(l0) | np.isnan(r0) | np.isnan(l1) | np.isnan(r1))
            with np.errstate(invalid="ignore"):
                if node["direction"] == "above":
                    raw = (l0 > r0) & (l1 <= r1)
                else:
                    raw = (l0 < r0) & (l1 >= r1)
            res = np.where(valid, raw.astype(float), np.nan)
        elif t == "not":
            child = self._eval(node["child"])
            res = 1.0 - child
        else:
            stack = np.vstack([self._eval(c) for c in node["children"]])
            any_nan = np.isnan(stack).any(axis=0)
            if node["op"] == "and":
                any_false = (stack == 0.0).any(axis=0)
                res = np.where(any_false, 0.0, np.where(any_nan, np.nan, 1.0))
            else:
                any_true = (stack == 1.0).any(axis=0)
                res = np.where(any_true, 1.0, np.where(any_nan, np.nan, 0.0))
        self.results[node["id"]] = res
        self.nodes[node["id"]] = node
        return res

    # ---------------------------------------------------------------- output
    def tri(self, node_id: str) -> list[bool | None]:
        return [None if math.isnan(v) else bool(v) for v in self.results[node_id]]

    def counts(self, node_id: str) -> dict:
        arr = self.results[node_id]
        return {
            "true": int(np.sum(arr == 1.0)),
            "false": int(np.sum(arr == 0.0)),
            "insufficient": int(np.sum(np.isnan(arr))),
        }

    def explain(self, idx: int) -> dict:
        out = {}
        for section in ("entry", "exit"):
            root = self.strategy.get(section)
            out[section] = self._explain(root, idx) if root else None
        return out

    def _fmt(self, v: float, op: dict) -> str:
        if v is None or (isinstance(v, float) and math.isnan(v)):
            return "n/a"
        if op["kind"] == "number":
            return op.get("display") or f"{float(op['value']):g}"
        unit = operand_unit(op)
        if unit == "ratio":
            return f"{v * 100:.3f}%"
        if unit == "volume":
            return f"{v:,.0f}"
        if abs(v) >= 1000:
            return f"{v:,.2f}"
        return f"{v:.4g}" if abs(v) < 1 else f"{v:.2f}"

    def _val(self, op: dict, idx: int, lag: bool = False) -> float:
        arr = self.lagged(op) if lag else self.value(op)
        return float(arr[idx]) if 0 <= idx < len(arr) else float("nan")

    def _explain(self, node: dict, idx: int) -> dict:
        res = self.results[node["id"]][idx]
        result = None if math.isnan(res) else bool(res)
        t = node["type"]
        base = {"id": node["id"], "type": t, "label": describe_node(node), "result": result}
        if t in ("compare", "cross"):
            L, R = node["left"], node["right"]
            lv, rv = self._val(L, idx), self._val(R, idx)
            ll, rl = operand_label(L), operand_label(R)
            values = [
                {"label": ll, "value": None if math.isnan(lv) else lv, "display": self._fmt(lv, L), "key": operand_key(L)},
                {"label": rl, "value": None if math.isnan(rv) else rv, "display": self._fmt(rv, R), "key": operand_key(R)},
            ]
            if t == "compare":
                if result is None:
                    missing = ll if math.isnan(lv) else rl
                    text = f"{missing} has no value yet on this bar (not enough history), so the condition cannot be decided."
                else:
                    word = OP_WORDS[node["op"]]
                    verdict = "✓ satisfied" if result else "✗ not satisfied"
                    shown = f"{ll} = {self._fmt(lv, L)}" + ("" if R["kind"] == "number" else f" and {rl} = {self._fmt(rv, R)}")
                    text = f"{shown}. Is {ll} {word.replace('is ', '')} {rl}? {'Yes' if result else 'No'} → {verdict}."
            else:
                lp, rp = self._val(L, idx, True), self._val(R, idx, True)
                values += [
                    {"label": f"{ll} (prev bar)", "value": None if math.isnan(lp) else lp, "display": self._fmt(lp, L), "key": None},
                    {"label": f"{rl} (prev bar)", "value": None if math.isnan(rp) else rp, "display": self._fmt(rp, R), "key": None},
                ]
                d = node["direction"]
                if result is None:
                    text = "A crossover needs values on this bar AND the previous bar; at least one is missing (not enough history)."
                else:
                    now = (lv > rv) if d == "above" else (lv < rv)
                    before = (lp <= rp) if d == "above" else (lp >= rp)
                    now_s = f"now {ll} ({self._fmt(lv, L)}) is {'' if now else 'NOT '}{d} {rl} ({self._fmt(rv, R)})"
                    before_s = f"on the previous bar it was {'not ' if before else 'already '}{d} ({self._fmt(lp, L)} vs {self._fmt(rp, R)})"
                    if result:
                        text = f"Crossover happened: {now_s}, and {before_s}. ✓"
                    elif not now:
                        text = f"No crossover: {now_s}. ✗"
                    else:
                        text = f"No crossover: {now_s}, but {before_s} — it is staying {d}, not crossing. ✗"
            base.update({"values": values, "explanation": text})
            return base
        if t == "not":
            child = self._explain(node["child"], idx)
            text = "Child is undecided, so NOT is undecided too." if result is None else f"NOT flips the child result ({child['result']}) → {result}."
            base.update({"children": [child], "explanation": text})
            return base
        children = [self._explain(c, idx) for c in node["children"]]
        n_true = sum(1 for c in children if c["result"] is True)
        n_false = sum(1 for c in children if c["result"] is False)
        n_none = sum(1 for c in children if c["result"] is None)
        if node["op"] == "and":
            if result is True:
                text = f"All {len(children)} parts are true → AND is true."
            elif result is False:
                text = f"{n_false} of {len(children)} parts {'is' if n_false == 1 else 'are'} false → AND is false (every part must be true)."
            else:
                text = f"No part is false, but {n_none} {'is' if n_none == 1 else 'are'} undecided → AND is undecided."
        else:
            if result is True:
                text = f"{n_true} of {len(children)} parts {'is' if n_true == 1 else 'are'} true → OR is true (one is enough)."
            elif result is False:
                text = f"All {len(children)} parts are false → OR is false."
            else:
                text = f"No part is true, but {n_none} {'is' if n_none == 1 else 'are'} undecided → OR is undecided."
        base.update({"children": children, "explanation": text, "op": node["op"]})
        return base

    # ---------------------------------------------------------------- scenarios
    def scenarios(self, section: str = "entry", per_kind: int = 3) -> dict:
        root = self.strategy.get(section)
        if not root:
            return {"true": [], "false": [], "insufficient": []}
        arr = self.results[root["id"]]
        leaves = [n["id"] for n in walk(root) if is_condition(n)]
        leaf_true = np.vstack([self.results[i] == 1.0 for i in leaves]).sum(axis=0)
        leaf_nan = np.vstack([np.isnan(self.results[i]) for i in leaves]).any(axis=0)

        def spread(ix: np.ndarray, k: int) -> list[int]:
            if len(ix) <= k:
                return [int(i) for i in ix]
            picks = np.linspace(0, len(ix) - 1, k).round().astype(int)
            return [int(ix[p]) for p in picks]

        true_ix = np.where(arr == 1.0)[0]
        false_ix = np.where(arr == 0.0)[0]
        none_ix = np.where(np.isnan(arr))[0]
        # false examples: prefer "near misses" (most sub-conditions true)
        false_pick: list[int] = []
        if len(false_ix):
            decided = false_ix[~leaf_nan[false_ix]]
            if len(decided):
                false_ix = decided
            best = leaf_true[false_ix].max()
            near = false_ix[leaf_true[false_ix] == best]
            false_pick = spread(near, min(2, per_kind))
            rest = np.setdiff1d(false_ix, false_pick)
            false_pick += spread(rest, per_kind - len(false_pick))
        none_pick = spread(none_ix, per_kind)
        out = {}
        for kind, picks in (("true", spread(true_ix, per_kind)), ("false", sorted(false_pick)), ("insufficient", none_pick)):
            out[kind] = [{"index": i, "date": self.df["date"].iloc[i], "explanation": self._explain(root, i)} for i in picks]
        return out


def evaluate(strategy: dict, df: pd.DataFrame, include_scenarios: bool = True) -> dict:
    ev = Evaluation(strategy, df)
    df2 = ev.df
    # columns to plot
    columns = []
    for key, op in ev.operands.items():
        if op["kind"] == "number" or (op["kind"] == "field" and not op.get("offset")):
            continue
        if op.get("offset"):
            continue
        from app.engine.indicators import REGISTRY

        overlay = op["kind"] == "field" or (REGISTRY[op["name"]].overlay and operand_unit(op) == "price")
        columns.append({"key": key, "label": operand_label(op), "overlay": overlay, "unit": operand_unit(op)})

    def clean(arr):
        return [None if (v is None or (isinstance(v, float) and math.isnan(v))) else round(float(v), 6) for v in arr]

    bars = {
        "date": df2["date"].tolist(),
        "open": clean(df2["open"].to_numpy(float)),
        "high": clean(df2["high"].to_numpy(float)),
        "low": clean(df2["low"].to_numpy(float)),
        "close": clean(df2["close"].to_numpy(float)),
        "volume": clean(df2["volume"].to_numpy(float)),
    }
    indicators = {c["key"]: clean(ev.series[c["key"]]) for c in columns}
    results = {nid: ev.tri(nid) for nid in ev.results}
    conditions = []
    for section in ("entry", "exit"):
        for n in walk(strategy.get(section)):
            if is_condition(n):
                conditions.append({"id": n["id"], "section": section, "text": describe_node(n), "counts": ev.counts(n["id"])})
    summary = {}
    for section in ("entry", "exit"):
        root = strategy.get(section)
        if root:
            arr = ev.results[root["id"]]
            valid = np.where(~np.isnan(arr))[0]
            summary[section] = {
                "root_id": root["id"],
                "counts": ev.counts(root["id"]),
                "first_valid_index": int(valid[0]) if len(valid) else None,
                "signal_indices": [int(i) for i in np.where(arr == 1.0)[0]],
            }
        else:
            summary[section] = None
    out = {
        "bars": bars,
        "columns": columns,
        "indicators": indicators,
        "results": results,
        "conditions": conditions,
        "summary": summary,
    }
    if include_scenarios:
        out["scenarios"] = {s: ev.scenarios(s) for s in ("entry", "exit") if strategy.get(s)}
    return out


def explain_bar(strategy: dict, df: pd.DataFrame, idx: int) -> dict:
    ev = Evaluation(strategy, df)
    if not 0 <= idx < len(ev.df):
        raise IndexError("bar index out of range")
    return {"index": idx, "date": ev.df["date"].iloc[idx], **ev.explain(idx)}
