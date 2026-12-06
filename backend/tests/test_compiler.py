from app.compiler.ast_tools import validate_strategy
from app.compiler.service import compile_text, recompile_strategy


def codes(r):
    return {c["code"] for c in r["clarifications"]}


def test_example_from_brief():
    r = compile_text("Enter when the 20-period moving average crosses above the 50-period moving average and volatility is below 2%.")
    e = r["strategy"]["entry"]
    assert e["type"] == "logic" and e["op"] == "and"
    cross, vol = e["children"]
    assert cross["type"] == "cross" and cross["direction"] == "above"
    assert cross["left"]["params"]["period"] == 20 and cross["right"]["params"]["period"] == 50
    assert vol["op"] == "<" and vol["left"]["name"] == "volatility"
    assert vol["right"]["value"] == 0.02
    assert {"ma_type", "vol_def", "no_exit"} <= codes(r)
    assert r["ok"]


def test_entry_exit_and_implicit_subject():
    r = compile_text("Buy when RSI(14) is above 30 and below 70. Sell when RSI crosses above 70.")
    e = r["strategy"]["entry"]
    assert [c["op"] for c in e["children"]] == [">", "<"]
    assert all(c["left"]["name"] == "rsi" for c in e["children"])
    x = r["strategy"]["exit"]
    assert x["type"] == "cross" and x["right"]["value"] == 70


def test_precedence_and_or():
    r = compile_text("buy when ema 12 > ema 26 and atr < 5 or roc(10) > 3%")
    e = r["strategy"]["entry"]
    assert e["op"] == "or" and e["children"][0]["op"] == "and"
    assert e["children"][1]["right"]["value"] == 0.03
    assert "and_or_precedence" in codes(r)


def test_parentheses_override():
    r = compile_text("buy when sma 20 > sma 50 and (rsi < 30 or rsi > 70)")
    e = r["strategy"]["entry"]
    assert e["op"] == "and" and e["children"][1]["op"] == "or"
    assert "and_or_precedence" not in codes(r)


def test_between_and_not():
    r = compile_text("enter when rsi is between 40 and 60 and close does not cross below the sma 50")
    e = r["strategy"]["entry"]
    kinds = [c["type"] for c in e["children"]]
    assert kinds.count("compare") == 2 and "not" in kinds


def test_volume_its_average_and_breakout():
    r = compile_text("Buy when price breaks above the 20-day high with volume above its 20-day average.")
    e = r["strategy"]["entry"]
    cross, vol = e["children"]
    assert cross["right"]["name"] == "highest"
    assert vol["right"]["params"]["source"] == "volume"


def test_golden_cross():
    r = compile_text("Enter on a golden cross. Exit on a death cross.")
    assert r["strategy"]["entry"]["right"]["params"]["period"] == 200
    assert r["strategy"]["exit"]["direction"] == "below"


def test_rising():
    r = compile_text("buy when the 50 ema is rising")
    n = r["strategy"]["entry"]
    assert n["right"]["offset"] == 1 and n["left"]["name"] == "ema"


def test_ratio_without_percent_is_questioned():
    r = compile_text("buy when volatility is below 2")
    assert r["strategy"]["entry"]["right"]["value"] == 0.02
    assert any(c.startswith("ratio_scale") for c in codes(r))


def test_unknown_words_and_failure():
    r = compile_text("buy when the moon is full")
    assert not r["ok"]
    r2 = compile_text("")
    assert not r2["ok"]


def test_number_on_left_is_flipped():
    r = compile_text("buy when 30 > rsi")
    n = r["strategy"]["entry"]
    assert n["left"]["name"] == "rsi" and n["op"] == "<"


def test_recompile_and_validation():
    r = compile_text("Buy when SMA(10) crosses above SMA(30).")
    strat = r["strategy"]
    strat["entry"]["right"]["params"]["period"] = 40
    r2 = recompile_strategy(strat)
    assert "SMA(40)" in r2["summary"]["entry"]
    bad = {"entry": {"type": "compare", "op": "~", "left": {"kind": "number", "value": 1}, "right": {"kind": "number", "value": 2}}}
    assert validate_strategy(bad)


def test_artifacts_present():
    r = compile_text("Buy when the 10 EMA crosses above the 30 EMA. Exit when the close is below the 30 EMA.")
    assert "ema_10 = ema(close, 10)" in r["python"]
    assert r["math"]["entry"]["compact"] == "Entry(t) = C1(t)"
    assert len(r["math"]["definitions"]) >= 2
