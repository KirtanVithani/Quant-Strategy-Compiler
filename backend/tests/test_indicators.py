import numpy as np
import pandas as pd
import pytest

from app.engine import indicators as ind
from app.engine.data import synthetic


@pytest.fixture
def df():
    return synthetic("volatile", bars=200, seed=3)


def test_sma_matches_manual(df):
    s = ind.sma(df["close"], 5)
    assert s.iloc[:4].isna().all()
    assert s.iloc[10] == pytest.approx(df["close"].iloc[6:11].mean())


def test_ema_seed_and_recursion(df):
    n = 10
    e = ind.ema(df["close"], n)
    assert e.iloc[: n - 1].isna().all()
    assert e.iloc[n - 1] == pytest.approx(df["close"].iloc[:n].mean())
    a = 2 / (n + 1)
    assert e.iloc[n] == pytest.approx(a * df["close"].iloc[n] + (1 - a) * e.iloc[n - 1])


def test_rsi_bounds_and_warmup(df):
    r = ind.rsi(df["close"], 14)
    assert r.iloc[:14].isna().all()
    assert not np.isnan(r.iloc[14])
    valid = r.dropna()
    assert ((valid >= 0) & (valid <= 100)).all()


def test_rsi_monotonic_up_is_100():
    close = pd.Series(np.arange(1, 40, dtype=float))
    assert ind.rsi(close, 14).iloc[-1] == 100.0


def test_rsi_wilder_reference():
    # classic Wilder example prices
    prices = [44.34, 44.09, 44.15, 43.61, 44.33, 44.83, 45.10, 45.42, 45.84, 46.08, 45.89, 46.03, 45.61, 46.28, 46.28, 46.00]
    r = ind.rsi(pd.Series(prices), 14)
    assert r.iloc[14] == pytest.approx(70.46, abs=0.05)


def test_atr_positive(df):
    a = ind.atr(df, 14)
    assert a.iloc[:14].isna().all()
    assert (a.dropna() > 0).all()


def test_volatility_is_ratio(df):
    v = ind.volatility(df["close"], 20)
    assert v.iloc[:20].isna().all()
    manual = df["close"].pct_change().iloc[1:21].std(ddof=1)
    assert v.iloc[20] == pytest.approx(manual)


def test_highest_excludes_current_bar(df):
    h = ind.REGISTRY["highest"].compute(df, {"period": 5, "source": "high"})
    assert h.iloc[10] == pytest.approx(df["high"].iloc[5:10].max())


def test_bollinger_symmetry(df):
    up, lo = ind.bollinger(df["close"], 20, 2)
    mid = ind.sma(df["close"], 20)
    assert ((up - mid) - (mid - lo)).dropna().abs().max() < 1e-9


def test_operand_keys():
    assert ind.operand_key({"kind": "indicator", "name": "sma", "params": {"period": 20}}) == "sma_20"
    assert ind.operand_key({"kind": "indicator", "name": "sma", "params": {"period": 20, "source": "volume"}}) == "sma_20_volume"
    assert ind.operand_key({"kind": "field", "field": "close", "offset": 1}) == "close_lag1"
