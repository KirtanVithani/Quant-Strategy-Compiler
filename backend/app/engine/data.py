"""Market data sources: deterministic synthetic OHLCV generator and CSV import."""
from __future__ import annotations

import io

import numpy as np
import pandas as pd

SCENARIOS = {
    "bullish": {"label": "Bullish trend", "description": "Steady upward drift with moderate noise.", "drift": 0.0009, "vol": 0.012},
    "bearish": {"label": "Bearish trend", "description": "Persistent downward drift with slightly higher noise.", "drift": -0.0009, "vol": 0.014},
    "sideways": {"label": "Sideways / range-bound", "description": "Mean-reverting prices oscillating around a level.", "drift": 0.0, "vol": 0.010},
    "volatile": {"label": "High volatility", "description": "No clear direction, large swings and volatility clustering.", "drift": 0.0, "vol": 0.028},
    "regime": {"label": "Mixed regimes", "description": "Rally, then range, then sell-off, then a volatile recovery.", "drift": 0.0, "vol": 0.015},
}

MAX_BARS = 5000


def synthetic(scenario: str = "bullish", bars: int = 300, seed: int = 42, start_price: float = 100.0) -> pd.DataFrame:
    if scenario not in SCENARIOS:
        raise ValueError(f"unknown scenario {scenario!r}; choose one of {', '.join(SCENARIOS)}")
    bars = int(max(30, min(bars, MAX_BARS)))
    rng = np.random.default_rng(seed)
    cfg = SCENARIOS[scenario]
    drift = np.full(bars, cfg["drift"])
    vol = np.full(bars, cfg["vol"])

    if scenario == "volatile":
        # GARCH(1,1)-like volatility clustering
        omega, alpha, beta = cfg["vol"] ** 2 * 0.05, 0.12, 0.83
        var = cfg["vol"] ** 2
        shocks = rng.standard_normal(bars)
        rets = np.empty(bars)
        for i in range(bars):
            rets[i] = np.sqrt(var) * shocks[i]
            var = omega + alpha * rets[i] ** 2 + beta * var
    elif scenario == "sideways":
        level = np.log(start_price)
        logp = np.empty(bars)
        x = level
        for i in range(bars):
            x = x + 0.06 * (level - x) + cfg["vol"] * rng.standard_normal()
            logp[i] = x
        rets = np.diff(np.concatenate([[level], logp]))
    else:
        if scenario == "regime":
            q = bars // 4
            drift[:q], vol[:q] = 0.0015, 0.011
            drift[q : 2 * q], vol[q : 2 * q] = 0.0, 0.008
            drift[2 * q : 3 * q], vol[2 * q : 3 * q] = -0.0018, 0.016
            drift[3 * q :], vol[3 * q :] = 0.0012, 0.026
        rets = drift + vol * rng.standard_normal(bars)

    close = start_price * np.exp(np.cumsum(rets))
    prev_close = np.concatenate([[start_price], close[:-1]])
    gap = rng.normal(0, vol * 0.25, bars)
    open_ = prev_close * np.exp(gap)
    body_hi = np.maximum(open_, close)
    body_lo = np.minimum(open_, close)
    high = body_hi * (1 + np.abs(rng.normal(0, vol * 0.6, bars)))
    low = body_lo * (1 - np.abs(rng.normal(0, vol * 0.6, bars)))
    base_vol = 1_000_000
    volume = base_vol * np.exp(rng.normal(0, 0.25, bars)) * (1 + 25 * np.abs(rets))
    dates = pd.bdate_range("2023-01-02", periods=bars)
    df = pd.DataFrame({
        "date": dates.strftime("%Y-%m-%d"),
        "open": open_.round(4),
        "high": high.round(4),
        "low": low.round(4),
        "close": close.round(4),
        "volume": volume.round(0),
    })
    return df


# --------------------------------------------------------------------------- #
# CSV import
# --------------------------------------------------------------------------- #
ALIASES = {
    "date": ["date", "datetime", "time", "timestamp", "day"],
    "open": ["open", "o", "open price", "opening price"],
    "high": ["high", "h", "high price"],
    "low": ["low", "l", "low price"],
    "close": ["close", "c", "close price", "closing price", "adj close", "adj_close", "adjclose", "last", "price"],
    "volume": ["volume", "vol", "v", "qty", "quantity", "shares traded", "total traded quantity"],
}
MAX_UPLOAD_BYTES = 10 * 1024 * 1024


class CSVValidationError(ValueError):
    def __init__(self, errors: list[str]):
        super().__init__("; ".join(errors))
        self.errors = errors


def parse_csv(content: bytes) -> tuple[pd.DataFrame, dict]:
    """Parse and validate an OHLCV CSV. Returns (clean frame, report)."""
    errors: list[str] = []
    warnings: list[str] = []
    if len(content) > MAX_UPLOAD_BYTES:
        raise CSVValidationError([f"File is larger than {MAX_UPLOAD_BYTES // (1024 * 1024)} MB."])
    try:
        text = content.decode("utf-8-sig")
    except UnicodeDecodeError:
        text = content.decode("latin-1")
    try:
        raw = pd.read_csv(io.StringIO(text), sep=None, engine="python")
    except Exception as e:  # noqa: BLE001
        raise CSVValidationError([f"Could not read the file as CSV: {e}"]) from e
    if raw.empty:
        raise CSVValidationError(["The file has no data rows."])

    norm = {c: str(c).strip().lower().replace("_", " ") for c in raw.columns}
    mapping: dict[str, str] = {}
    for target, names in ALIASES.items():
        for col, n in norm.items():
            if n in names or n.replace(" ", "") in [x.replace(" ", "") for x in names]:
                if target not in mapping and col not in mapping.values():
                    mapping[target] = col
    if "close" in mapping and norm[mapping["close"]].startswith("adj"):
        plain = next((c for c, n in norm.items() if n == "close"), None)
        if plain:
            mapping["close"] = plain
    required = ["date", "open", "high", "low", "close"]
    missing = [r for r in required if r not in mapping]
    if missing:
        raise CSVValidationError([
            f"Missing required column(s): {', '.join(missing)}. Found columns: {', '.join(map(str, raw.columns))}. "
            "Expected: date, open, high, low, close and optionally volume."
        ])
    df = pd.DataFrame({k: raw[v] for k, v in mapping.items()})
    if "volume" not in df:
        df["volume"] = 0.0
        warnings.append("No volume column found — volume set to 0 (volume-based conditions will not be meaningful).")

    for col in ["open", "high", "low", "close", "volume"]:
        cleaned = df[col].astype(str).str.replace(",", "", regex=False).str.strip()
        df[col] = pd.to_numeric(cleaned, errors="coerce")
    df["date"] = pd.to_datetime(df["date"], errors="coerce", format="mixed", dayfirst=False)

    n0 = len(df)
    bad_date = df["date"].isna()
    if bad_date.any():
        warnings.append(f"Dropped {int(bad_date.sum())} row(s) with unreadable dates.")
    bad_num = df[["open", "high", "low", "close"]].isna().any(axis=1) & ~bad_date
    if bad_num.any():
        warnings.append(f"Dropped {int(bad_num.sum())} row(s) with missing or non-numeric prices.")
    df = df[~bad_date & ~bad_num].copy()
    df["volume"] = df["volume"].fillna(0)

    nonpos = (df[["open", "high", "low", "close"]] <= 0).any(axis=1)
    if nonpos.any():
        warnings.append(f"Dropped {int(nonpos.sum())} row(s) with zero or negative prices.")
        df = df[~nonpos]
    if (df["volume"] < 0).any():
        errors.append("Volume contains negative values.")

    if not df["date"].is_monotonic_increasing:
        warnings.append("Rows were not in chronological order — sorted by date.")
        df = df.sort_values("date")
    dup = df["date"].duplicated(keep="last")
    if dup.any():
        warnings.append(f"Removed {int(dup.sum())} duplicate date(s) (kept the last occurrence).")
        df = df[~dup]

    hi_bad = df["high"] < df[["open", "close", "low"]].max(axis=1) - 1e-9
    lo_bad = df["low"] > df[["open", "close", "high"]].min(axis=1) + 1e-9
    inconsistent = hi_bad | lo_bad
    if inconsistent.any():
        warnings.append(
            f"{int(inconsistent.sum())} row(s) had high/low inconsistent with open/close; high/low were widened to include open and close."
        )
        df["high"] = df[["open", "high", "low", "close"]].max(axis=1)
        df["low"] = df[["open", "high", "low", "close"]].min(axis=1)

    if len(df) < 30:
        errors.append(f"Only {len(df)} valid row(s) — at least 30 bars are needed for meaningful indicators.")
    if len(df) > MAX_BARS:
        warnings.append(f"Kept the most recent {MAX_BARS} bars (file had {len(df)}).")
        df = df.iloc[-MAX_BARS:]
    if errors:
        raise CSVValidationError(errors)

    has_time = (df["date"].dt.hour != 0).any() or (df["date"].dt.minute != 0).any()
    df["date"] = df["date"].dt.strftime("%Y-%m-%d %H:%M" if has_time else "%Y-%m-%d")
    df = df.reset_index(drop=True)[["date", "open", "high", "low", "close", "volume"]]
    report = {
        "rows_in_file": n0,
        "rows_used": len(df),
        "column_mapping": mapping,
        "start": df["date"].iloc[0],
        "end": df["date"].iloc[-1],
        "warnings": warnings,
    }
    return df, report


def frame_to_payload(df: pd.DataFrame) -> dict:
    return {c: df[c].tolist() for c in ["date", "open", "high", "low", "close", "volume"]}


def payload_to_frame(data: dict) -> pd.DataFrame:
    return pd.DataFrame({c: data[c] for c in ["date", "open", "high", "low", "close", "volume"]})


def sample_csv(bars: int = 250) -> str:
    df = synthetic("regime", bars=bars, seed=7)
    return df.to_csv(index=False)
