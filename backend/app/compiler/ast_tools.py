"""Helpers for walking and validating the strategy AST.

AST shape (JSON)::

    logic   {"id", "type": "logic", "op": "and"|"or", "children": [node, ...]}
    not     {"id", "type": "not", "child": node}
    compare {"id", "type": "compare", "op": ">"|"<"|">="|"<="|"=="|"!=", "left": operand, "right": operand}
    cross   {"id", "type": "cross", "direction": "above"|"below", "left": operand, "right": operand}

    operand: {"kind": "indicator", "name": "sma", "params": {...}, "offset": 0}
           | {"kind": "field", "field": "close", "offset": 0}
           | {"kind": "number", "value": 0.02, "display": "2%", "percent": true}
"""
from __future__ import annotations

from typing import Iterator

from app.engine.indicators import PRICE_FIELDS, REGISTRY

COMPARE_OPS = {">", "<", ">=", "<=", "==", "!="}


def walk(node: dict | None) -> Iterator[dict]:
    if not node:
        return
    yield node
    if node["type"] == "logic":
        for c in node["children"]:
            yield from walk(c)
    elif node["type"] == "not":
        yield from walk(node["child"])


def is_condition(node: dict) -> bool:
    return node["type"] in ("compare", "cross")


def collect_operands(strategy: dict) -> list[dict]:
    out = []
    for section in ("entry", "exit"):
        for n in walk(strategy.get(section)):
            if is_condition(n):
                out.extend([n["left"], n["right"]])
    return out


def collect_conditions(strategy: dict) -> list[dict]:
    from app.compiler.generators import describe_node

    out = []
    for section in ("entry", "exit"):
        for n in walk(strategy.get(section)):
            if is_condition(n):
                out.append({"id": n["id"], "section": section, "type": n["type"], "text": describe_node(n)})
    return out


def validate_operand(op: dict, path: str) -> list[str]:
    errs = []
    kind = op.get("kind") if isinstance(op, dict) else None
    if kind == "number":
        try:
            float(op["value"])
        except (KeyError, TypeError, ValueError):
            errs.append(f"{path}: number operand needs a numeric value")
    elif kind == "field":
        if op.get("field") not in PRICE_FIELDS:
            errs.append(f"{path}: unknown price field {op.get('field')!r}")
    elif kind == "indicator":
        spec = REGISTRY.get(op.get("name"))
        if not spec:
            errs.append(f"{path}: unknown indicator {op.get('name')!r}")
        else:
            for p in spec.params:
                v = (op.get("params") or {}).get(p.name, p.default)
                if p.kind == "source":
                    if v not in PRICE_FIELDS:
                        errs.append(f"{path}: invalid source {v!r}")
                    continue
                try:
                    fv = float(v)
                except (TypeError, ValueError):
                    errs.append(f"{path}: parameter {p.name} must be a number")
                    continue
                if not (p.min <= fv <= p.max):
                    errs.append(f"{path}: {spec.label} {p.label or p.name} must be between {p.min:g} and {p.max:g}")
    else:
        errs.append(f"{path}: unknown operand kind {kind!r}")
    if kind in ("field", "indicator"):
        off = op.get("offset", 0) or 0
        if not isinstance(off, int) or not (0 <= off <= 500):
            errs.append(f"{path}: offset must be an integer between 0 and 500")
    return errs


def validate_node(node: dict, path: str) -> list[str]:
    if not isinstance(node, dict):
        return [f"{path}: node must be an object"]
    t = node.get("type")
    if t == "logic":
        if node.get("op") not in ("and", "or"):
            return [f"{path}: logic op must be 'and' or 'or'"]
        children = node.get("children") or []
        if not children:
            return [f"{path}: {node['op'].upper()} group is empty"]
        errs = []
        for i, c in enumerate(children):
            errs += validate_node(c, f"{path}.{i}")
        return errs
    if t == "not":
        return validate_node(node.get("child"), f"{path}.not")
    if t in ("compare", "cross"):
        errs = []
        if t == "compare" and node.get("op") not in COMPARE_OPS:
            errs.append(f"{path}: invalid comparison {node.get('op')!r}")
        if t == "cross" and node.get("direction") not in ("above", "below"):
            errs.append(f"{path}: crossover direction must be 'above' or 'below'")
        errs += validate_operand(node.get("left"), f"{path}.left")
        errs += validate_operand(node.get("right"), f"{path}.right")
        if not errs and node["left"]["kind"] == "number" and node["right"]["kind"] == "number":
            errs.append(f"{path}: at least one side must be a price or indicator")
        return errs
    return [f"{path}: unknown node type {t!r}"]


def validate_strategy(strategy: dict) -> list[str]:
    if not isinstance(strategy, dict):
        return ["strategy must be an object"]
    errs = []
    for section in ("entry", "exit"):
        node = strategy.get(section)
        if node is not None:
            errs += validate_node(node, section)
    if strategy.get("entry") is None and strategy.get("exit") is None:
        errs.append("strategy has no entry or exit rule")
    return errs
