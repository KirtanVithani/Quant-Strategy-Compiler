"""Technical indicator registry and reference implementations.

Every indicator is implemented with NumPy/Pandas and returns a ``pd.Series``
aligned to the input frame. Bars that do not have enough history are ``NaN``
so the evaluator can report them as *insufficient data* rather than guessing.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Callable

import numpy as np
import pandas as pd

PRICE_FIELDS = ("open", "high", "low", "close", "volume")


# --------------------------------------------------------------------------- #
# Core numeric helpers
# --------------------------------------------------------------------------- #
def sma(series: pd.Series, period: int) -> pd.Series:
    return series.rolling(window=period, min_periods=period).mean()


def ema(series: pd.Series, period: int) -> pd.Series:
    """EMA seeded with the SMA of the first ``period`` valid values.

    alpha = 2 / (period + 1);  EMA_t = alpha * x_t + (1 - alpha) * EMA_{t-1}
    """
    values = series.to_numpy(dtype=float)
    out = np.full(len(values), np.nan)
    valid = np.where(~np.isnan(values))[0]
    if len(valid) < period:
        return pd.Series(out, index=series.index)
    start = valid[0]
    seed_idx = start + period - 1
    window = values[start : seed_idx + 1]
    if np.isnan(window).any():
        return pd.Series(out, index=series.index)
    alpha = 2.0 / (period + 1.0)
    out[seed_idx] = window.mean()
    for i in range(seed_idx + 1, len(values)):
        x = values[i]
        out[i] = out[i - 1] if np.isnan(x) else alpha * x + (1 - alpha) * out[i - 1]
    return pd.Series(out, index=series.index)


def wilder(values: np.ndarray, period: int, first: int) -> np.ndarray:
    """Wilder smoothing. ``first`` is the index of the first usable value."""
    out = np.full(len(values), np.nan)
    seed_idx = first + period - 1
    if seed_idx >= len(values):
        return out
    out[seed_idx] = values[first : seed_idx + 1].mean()
    for i in range(seed_idx + 1, len(values)):
        out[i] = (out[i - 1] * (period - 1) + values[i]) / period
    return out


def rsi(close: pd.Series, period: int) -> pd.Series:
    """Wilder's RSI. Needs ``period`` price changes, i.e. ``period + 1`` bars."""
    c = close.to_numpy(dtype=float)
    delta = np.diff(c, prepend=np.nan)
    gains = np.where(delta > 0, delta, 0.0)
    losses = np.where(delta < 0, -delta, 0.0)
    avg_gain = wilder(gains, period, first=1)
    avg_loss = wilder(losses, period, first=1)
    with np.errstate(divide="ignore", invalid="ignore"):
        rs = avg_gain / avg_loss
        out = 100.0 - 100.0 / (1.0 + rs)
    out = np.where((avg_loss == 0) & (avg_gain > 0), 100.0, out)
    out = np.where((avg_loss == 0) & (avg_gain == 0), 50.0, out)
    out = np.where(np.isnan(avg_gain), np.nan, out)
    return pd.Series(out, index=close.index)


def true_range(df: pd.DataFrame) -> pd.Series:
    prev_close = df["close"].shift(1)
    tr = pd.concat(
        [df["high"] - df["low"], (df["high"] - prev_close).abs(), (df["low"] - prev_close).abs()],
        axis=1,
    ).max(axis=1, skipna=False)
    return tr


def atr(df: pd.DataFrame, period: int) -> pd.Series:
    tr = true_range(df).to_numpy(dtype=float)
    return pd.Series(wilder(tr, period, first=1), index=df.index)


def volatility(close: pd.Series, period: int) -> pd.Series:
    """Rolling sample standard deviation of simple bar-to-bar returns (a ratio)."""
    returns = close.pct_change(fill_method=None)
    return returns.rolling(window=period, min_periods=period).std(ddof=1)


def roc(close: pd.Series, period: int) -> pd.Series:
    return close / close.shift(period) - 1.0


def macd_parts(close: pd.Series, fast: int, slow: int, signal: int):
    line = ema(close, fast) - ema(close, slow)
    sig = ema(line, signal)
    return line, sig, line - sig


def bollinger(close: pd.Series, period: int, mult: float):
    mid = sma(close, period)
    sd = close.rolling(window=period, min_periods=period).std(ddof=0)
    return mid + mult * sd, mid - mult * sd


# --------------------------------------------------------------------------- #
# Registry
# --------------------------------------------------------------------------- #
@dataclass
class ParamSpec:
    name: str
    default: float | int | str
    kind: str = "int"  # int | float | source
    label: str = ""
    min: float = 1
    max: float = 500


@dataclass
class IndicatorSpec:
    name: str
    label: str
    full_name: str
    unit: str  # price | ratio | index | volume
    overlay: bool  # plotted on the price chart?
    params: list[ParamSpec]
    description: str
    formula: str
    formula_explained: str
    compute: Callable[[pd.DataFrame, dict], pd.Series]
    warmup: Callable[[dict], int]  # number of leading bars that are NaN
    python_fn: str  # pseudocode call template
    aliases: list[str] = field(default_factory=list)

    def defaults(self) -> dict:
        return {p.name: p.default for p in self.params}


def _src(df: pd.DataFrame, p: dict) -> pd.Series:
    return df[p.get("source", "close")]


REGISTRY: dict[str, IndicatorSpec] = {}


def _register(spec: IndicatorSpec) -> None:
    REGISTRY[spec.name] = spec


SOURCE = ParamSpec("source", "close", "source", "Source")

_register(IndicatorSpec(
    name="sma", label="SMA", full_name="Simple Moving Average", unit="price", overlay=True,
    params=[ParamSpec("period", 20, label="Period", min=1), SOURCE],
    description="The plain average of the last N values. It smooths out noise so you can see the trend.",
    formula="SMA_t(N) = (x_t + x_{t-1} + … + x_{t-N+1}) / N",
    formula_explained="Add up the last N closing prices and divide by N.",
    compute=lambda df, p: sma(_src(df, p), int(p["period"])),
    warmup=lambda p: int(p["period"]) - 1,
    python_fn="sma({source}, {period})",
))
_register(IndicatorSpec(
    name="ema", label="EMA", full_name="Exponential Moving Average", unit="price", overlay=True,
    params=[ParamSpec("period", 20, label="Period", min=1), SOURCE],
    description="A moving average that gives more weight to recent prices, so it reacts faster than an SMA.",
    formula="EMA_t = α·x_t + (1 − α)·EMA_{t−1},  α = 2/(N+1),  EMA seeded with SMA(N)",
    formula_explained="Each new value nudges the average toward the latest price by a fraction α. Larger N → smaller α → smoother line.",
    compute=lambda df, p: ema(_src(df, p), int(p["period"])),
    warmup=lambda p: int(p["period"]) - 1,
    python_fn="ema({source}, {period})",
))
_register(IndicatorSpec(
    name="rsi", label="RSI", full_name="Relative Strength Index", unit="index", overlay=False,
    params=[ParamSpec("period", 14, label="Period", min=2)],
    description="A 0–100 momentum gauge comparing recent gains to recent losses. Below 30 is often called 'oversold', above 70 'overbought'.",
    formula="RSI_t = 100 − 100 / (1 + RS_t),  RS_t = AvgGain_t / AvgLoss_t  (Wilder smoothing over N)",
    formula_explained="Average the up-moves and the down-moves over N bars. If gains dominate, RSI approaches 100; if losses dominate, it approaches 0.",
    compute=lambda df, p: rsi(df["close"], int(p["period"])),
    warmup=lambda p: int(p["period"]),
    python_fn="rsi(close, {period})",
))
_register(IndicatorSpec(
    name="atr", label="ATR", full_name="Average True Range", unit="price", overlay=False,
    params=[ParamSpec("period", 14, label="Period", min=1)],
    description="Average size of each bar's full price range (including gaps). It measures volatility in price units.",
    formula="TR_t = max(H_t − L_t, |H_t − C_{t−1}|, |L_t − C_{t−1}|);  ATR_t = Wilder average of TR over N",
    formula_explained="For every bar take the biggest of: today's high-low range, or the gap from yesterday's close. Then average it.",
    compute=lambda df, p: atr(df, int(p["period"])),
    warmup=lambda p: int(p["period"]),
    python_fn="atr(high, low, close, {period})",
))
_register(IndicatorSpec(
    name="volatility", label="Volatility", full_name="Historical Volatility (std. dev. of returns)", unit="ratio", overlay=False,
    params=[ParamSpec("period", 20, label="Period", min=2)],
    description="How much returns bounce around. Computed as the standard deviation of bar-to-bar % changes over N bars (not annualised).",
    formula="r_t = C_t / C_{t−1} − 1;   σ_t(N) = sqrt( Σ (r_i − r̄)² / (N − 1) ) over the last N returns",
    formula_explained="Turn prices into daily % changes, then measure how spread out the last N changes are. 0.02 means a typical move of about 2% per bar.",
    compute=lambda df, p: volatility(df["close"], int(p["period"])),
    warmup=lambda p: int(p["period"]),
    python_fn="close.pct_change().rolling({period}).std()",
))
_register(IndicatorSpec(
    name="roc", label="ROC", full_name="Rate of Change", unit="ratio", overlay=False,
    params=[ParamSpec("period", 10, label="Period", min=1)],
    description="Percentage change in price compared with N bars ago.",
    formula="ROC_t(N) = C_t / C_{t−N} − 1",
    formula_explained="How much higher (or lower) is today's close than the close N bars ago, as a fraction.",
    compute=lambda df, p: roc(df["close"], int(p["period"])),
    warmup=lambda p: int(p["period"]),
    python_fn="close / close.shift({period}) - 1",
    aliases=["momentum"],
))
_register(IndicatorSpec(
    name="macd", label="MACD", full_name="MACD line", unit="price", overlay=False,
    params=[ParamSpec("fast", 12, label="Fast"), ParamSpec("slow", 26, label="Slow"), ParamSpec("signal", 9, label="Signal")],
    description="Difference between a fast and a slow EMA. Positive means short-term momentum is above long-term momentum.",
    formula="MACD_t = EMA_t(fast) − EMA_t(slow)",
    formula_explained="Subtract the slow EMA from the fast EMA. It crosses zero when the two averages cross.",
    compute=lambda df, p: macd_parts(df["close"], int(p["fast"]), int(p["slow"]), int(p["signal"]))[0],
    warmup=lambda p: int(p["slow"]) - 1,
    python_fn="ema(close, {fast}) - ema(close, {slow})",
))
_register(IndicatorSpec(
    name="macd_signal", label="MACD Signal", full_name="MACD signal line", unit="price", overlay=False,
    params=[ParamSpec("fast", 12, label="Fast"), ParamSpec("slow", 26, label="Slow"), ParamSpec("signal", 9, label="Signal")],
    description="A smoothed version (EMA) of the MACD line. MACD crossing its signal line is a classic momentum trigger.",
    formula="Signal_t = EMA_t(MACD, signal)",
    formula_explained="Take the MACD line itself and smooth it with an EMA.",
    compute=lambda df, p: macd_parts(df["close"], int(p["fast"]), int(p["slow"]), int(p["signal"]))[1],
    warmup=lambda p: int(p["slow"]) + int(p["signal"]) - 2,
    python_fn="ema(macd_line, {signal})",
))
_register(IndicatorSpec(
    name="macd_hist", label="MACD Hist", full_name="MACD histogram", unit="price", overlay=False,
    params=[ParamSpec("fast", 12, label="Fast"), ParamSpec("slow", 26, label="Slow"), ParamSpec("signal", 9, label="Signal")],
    description="Gap between the MACD line and its signal line.",
    formula="Hist_t = MACD_t − Signal_t",
    formula_explained="Positive when MACD is above its signal line, negative when below.",
    compute=lambda df, p: macd_parts(df["close"], int(p["fast"]), int(p["slow"]), int(p["signal"]))[2],
    warmup=lambda p: int(p["slow"]) + int(p["signal"]) - 2,
    python_fn="macd_line - macd_signal",
))
_register(IndicatorSpec(
    name="bb_upper", label="BB Upper", full_name="Upper Bollinger Band", unit="price", overlay=True,
    params=[ParamSpec("period", 20, label="Period", min=2), ParamSpec("mult", 2.0, "float", "Std devs", min=0.1, max=10)],
    description="A band placed k standard deviations above the N-bar average. Price touching it means it is stretched upward.",
    formula="Upper_t = SMA_t(N) + k · σ_t(N)   (σ = population std. dev. of closes)",
    formula_explained="Start from the moving average and add k times how much prices have been varying.",
    compute=lambda df, p: bollinger(df["close"], int(p["period"]), float(p["mult"]))[0],
    warmup=lambda p: int(p["period"]) - 1,
    python_fn="sma(close, {period}) + {mult} * close.rolling({period}).std(ddof=0)",
))
_register(IndicatorSpec(
    name="bb_lower", label="BB Lower", full_name="Lower Bollinger Band", unit="price", overlay=True,
    params=[ParamSpec("period", 20, label="Period", min=2), ParamSpec("mult", 2.0, "float", "Std devs", min=0.1, max=10)],
    description="A band placed k standard deviations below the N-bar average.",
    formula="Lower_t = SMA_t(N) − k · σ_t(N)",
    formula_explained="Start from the moving average and subtract k times how much prices have been varying.",
    compute=lambda df, p: bollinger(df["close"], int(p["period"]), float(p["mult"]))[1],
    warmup=lambda p: int(p["period"]) - 1,
    python_fn="sma(close, {period}) - {mult} * close.rolling({period}).std(ddof=0)",
))
_register(IndicatorSpec(
    name="highest", label="Highest", full_name="Highest value of the previous N bars", unit="price", overlay=True,
    params=[ParamSpec("period", 20, label="Period", min=1), ParamSpec("source", "high", "source", "Source")],
    description="The highest value over the previous N bars (the current bar is excluded so a breakout above it is possible).",
    formula="Highest_t(N) = max(x_{t−1}, …, x_{t−N})",
    formula_explained="Look back over the last N completed bars and take the maximum.",
    compute=lambda df, p: _src(df, p).shift(1).rolling(int(p["period"]), min_periods=int(p["period"])).max(),
    warmup=lambda p: int(p["period"]),
    python_fn="{source}.shift(1).rolling({period}).max()",
))
_register(IndicatorSpec(
    name="lowest", label="Lowest", full_name="Lowest value of the previous N bars", unit="price", overlay=True,
    params=[ParamSpec("period", 20, label="Period", min=1), ParamSpec("source", "low", "source", "Source")],
    description="The lowest value over the previous N bars (current bar excluded).",
    formula="Lowest_t(N) = min(x_{t−1}, …, x_{t−N})",
    formula_explained="Look back over the last N completed bars and take the minimum.",
    compute=lambda df, p: _src(df, p).shift(1).rolling(int(p["period"]), min_periods=int(p["period"])).min(),
    warmup=lambda p: int(p["period"]),
    python_fn="{source}.shift(1).rolling({period}).min()",
))

FIELD_INFO = {
    "open": ("Open", "price", "The first traded price of the bar."),
    "high": ("High", "price", "The highest traded price of the bar."),
    "low": ("Low", "price", "The lowest traded price of the bar."),
    "close": ("Close", "price", "The last traded price of the bar (the closing price)."),
    "volume": ("Volume", "volume", "Number of shares/contracts traded during the bar."),
}


def normalize_params(name: str, params: dict | None) -> dict:
    spec = REGISTRY[name]
    out = spec.defaults()
    for k, v in (params or {}).items():
        if k not in out:
            continue
        p = next(x for x in spec.params if x.name == k)
        if p.kind == "int":
            out[k] = int(round(float(v)))
        elif p.kind == "float":
            out[k] = float(v)
        else:
            out[k] = str(v) if str(v) in PRICE_FIELDS else p.default
    return out


def operand_key(op: dict) -> str:
    """Stable column key for an operand, e.g. ``sma_20`` or ``close_lag1``."""
    if op["kind"] == "number":
        return f"num_{op['value']}"
    if op["kind"] == "field":
        base = op["field"]
    else:
        spec = REGISTRY[op["name"]]
        params = normalize_params(op["name"], op.get("params"))
        parts = [op["name"]]
        for p in spec.params:
            val = params[p.name]
            if p.kind == "source":
                if val != p.default:
                    parts.append(str(val))
            else:
                parts.append(f"{val:g}" if isinstance(val, float) else str(val))
        base = "_".join(parts)
    off = int(op.get("offset", 0) or 0)
    return f"{base}_lag{off}" if off else base


def operand_label(op: dict) -> str:
    if op["kind"] == "number":
        return op.get("display") or f"{op['value']:g}"
    if op["kind"] == "field":
        base = FIELD_INFO[op["field"]][0]
    else:
        spec = REGISTRY[op["name"]]
        params = normalize_params(op["name"], op.get("params"))
        args = []
        for p in spec.params:
            val = params[p.name]
            if p.kind == "source":
                if val != p.default:
                    args.append(str(val))
            else:
                args.append(f"{val:g}" if isinstance(val, float) else str(val))
        base = f"{spec.label}({', '.join(args)})"
    off = int(op.get("offset", 0) or 0)
    return f"{base} [{off} bar{'s' if off > 1 else ''} ago]" if off else base


def operand_unit(op: dict) -> str:
    if op["kind"] == "number":
        return "number"
    if op["kind"] == "field":
        return FIELD_INFO[op["field"]][1]
    spec = REGISTRY[op["name"]]
    if spec.name in ("sma", "ema", "highest", "lowest"):
        src = normalize_params(spec.name, op.get("params")).get("source", "close")
        return "volume" if src == "volume" else "price"
    return spec.unit


def compute_operand(df: pd.DataFrame, op: dict) -> pd.Series:
    if op["kind"] == "number":
        return pd.Series(float(op["value"]), index=df.index)
    if op["kind"] == "field":
        s = df[op["field"]].astype(float)
    else:
        params = normalize_params(op["name"], op.get("params"))
        s = REGISTRY[op["name"]].compute(df, params)
    off = int(op.get("offset", 0) or 0)
    return s.shift(off) if off else s


def catalog() -> list[dict]:
    return [
        {
            "name": s.name,
            "label": s.label,
            "full_name": s.full_name,
            "unit": s.unit,
            "overlay": s.overlay,
            "description": s.description,
            "formula": s.formula,
            "formula_explained": s.formula_explained,
            "params": [
                {"name": p.name, "default": p.default, "kind": p.kind, "label": p.label or p.name, "min": p.min, "max": p.max}
                for p in s.params
            ],
        }
        for s in REGISTRY.values()
    ]
