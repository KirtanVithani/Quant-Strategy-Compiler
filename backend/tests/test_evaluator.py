import math

import numpy as np
import pandas as pd
import pytest

from app.compiler.service import compile_text
from app.engine.data import CSVValidationError, parse_csv, synthetic
from app.engine.evaluator import Evaluation, evaluate, explain_bar


def frame(closes):
    n = len(closes)
    c = np.array(closes, dtype=float)
    return pd.DataFrame({"date": [f"2024-01-{i+1:02d}" for i in range(n)], "open": c, "high": c + 1, "low": c - 1, "close": c, "volume": np.full(n, 100.0)})


def test_crossover_single_bar_event():
    strat = compile_text("buy when the close crosses above the 3-period sma")["strategy"]
    df = frame([10, 10, 10, 9, 8, 12, 13, 14, 15])
    ev = Evaluation(strat, df)
    res = ev.tri(strat["entry"]["id"])
    assert res[:3] == [None, None, None]  # warm-up (needs prev bar too)
    assert res.index(True) == 5
    assert res.count(True) == 1  # stays above afterwards → no further crosses


def test_kleene_logic():
    strat = compile_text("buy when the close > 5 and the 5-period sma > 100")["strategy"]
    df = frame([1, 2, 3, 4, 5, 6, 7])
    res = Evaluation(strat, df).tri(strat["entry"]["id"])
    assert res[0] is False  # close>5 false → AND false despite SMA missing
    assert res[5] is False  # SMA available and false
    strat2 = compile_text("buy when the close > 5 or the 5-period sma > 100")["strategy"]
    res2 = Evaluation(strat2, df).tri(strat2["entry"]["id"])
    assert res2[0] is None and res2[5] is True


def test_not_keeps_unknown():
    strat = compile_text("buy when not the 5-period sma > 3")["strategy"]
    res = Evaluation(strat, frame([1, 2, 3, 4, 5, 6])).tri(strat["entry"]["id"])
    assert res[0] is None and res[5] is False


@pytest.mark.parametrize("scenario", ["bullish", "bearish", "sideways", "volatile", "regime"])
def test_synthetic_valid_ohlc(scenario):
    df = synthetic(scenario, bars=400, seed=1)
    assert len(df) == 400
    assert (df["high"] >= df[["open", "close"]].max(axis=1)).all()
    assert (df["low"] <= df[["open", "close"]].min(axis=1)).all()
    assert (df[["open", "high", "low", "close"]] > 0).all().all()


def test_synthetic_deterministic_and_directional():
    a, b = synthetic("bullish", 500, seed=9), synthetic("bullish", 500, seed=9)
    assert a.equals(b)
    assert synthetic("bullish", 500, seed=9)["close"].iloc[-1] > synthetic("bearish", 500, seed=9)["close"].iloc[-1]


def test_evaluate_payload_and_scenarios():
    strat = compile_text("Enter when the 20-period SMA crosses above the 50-period SMA and volatility is below 2%. Exit when RSI > 70")["strategy"]
    out = evaluate(strat, synthetic("regime", 400, seed=5))
    assert len(out["bars"]["close"]) == 400
    assert "sma_20" in out["indicators"]
    sc = out["scenarios"]["entry"]
    assert sc["insufficient"] and sc["false"]
    for ex in sc["false"]:
        assert ex["explanation"]["result"] is False
    counts = out["summary"]["entry"]["counts"]
    assert sum(counts.values()) == 400


def test_explain_text():
    strat = compile_text("buy when the close crosses above the 3-period sma")["strategy"]
    ex = explain_bar(strat, frame([10, 10, 10, 9, 8, 12, 13]), 5)
    assert ex["entry"]["result"] is True and "Crossover happened" in ex["entry"]["explanation"]
    ex2 = explain_bar(strat, frame([10, 10, 10, 9, 8, 12, 13]), 6)
    assert "staying above" in ex2["entry"]["explanation"]


def test_csv_parsing_and_validation():
    df = synthetic("bullish", 60, seed=2)
    df = df.rename(columns={"date": "Date", "close": "Close"}).iloc[::-1]
    out, report = parse_csv(df.to_csv(index=False).encode())
    assert len(out) == 60 and out["date"].is_monotonic_increasing
    assert any("sorted" in w for w in report["warnings"])
    with pytest.raises(CSVValidationError):
        parse_csv(b"date,price\n2024-01-01,1\n")
    with pytest.raises(CSVValidationError):
        parse_csv(df.head(10).to_csv(index=False).encode())
