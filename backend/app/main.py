"""Quant Strategy Compiler — FastAPI application."""
from __future__ import annotations

from contextlib import asynccontextmanager

import pandas as pd
from fastapi import Depends, FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import PlainTextResponse
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app import models  # noqa: F401  (register tables)
from app.compiler.ast_tools import validate_strategy
from app import config
from app.compiler.llm import PROVIDERS, LLMConfig, LLMError, clear_cache, list_models
from app.compiler.service import compile_rules, compile_text, recompile_strategy
from app.config import CORS_ORIGINS, SEED_EXAMPLES
from app.db import Base, SessionLocal, engine, get_db
from app.engine.data import (
    SCENARIOS,
    CSVValidationError,
    frame_to_payload,
    parse_csv,
    payload_to_frame,
    sample_csv,
    synthetic,
)
from app.engine.evaluator import evaluate, explain_bar
from app.engine.indicators import catalog
from app.models import AppSetting, Dataset, Experiment, Strategy, utcnow
from app.schemas import (
    CompileRequest,
    DatasetOut,
    DatasetSource,
    EvaluateRequest,
    ExperimentOut,
    ExplainRequest,
    LLMSettingsIn,
    RecompileRequest,
    StrategyIn,
    StrategyOut,
    StrategyPatch,
    SyntheticSource,
)

EXAMPLES = [
    ("Moving-average crossover with low volatility",
     "Enter when the 20-period SMA crosses above the 50-period SMA and 20-period volatility is below 2%. "
     "Exit when the 20-period SMA crosses below the 50-period SMA.",
     ["trend", "crossover"]),
    ("RSI mean reversion",
     "Buy when the 14-period RSI is below 30 and the close is above the 200-day SMA. "
     "Sell when the 14-period RSI crosses above 55.",
     ["mean-reversion", "rsi"]),
    ("20-day breakout with volume",
     "Buy when the close crosses above the 20-day high and volume is above its 20-day average. "
     "Exit when the close crosses below the 10-day low.",
     ["breakout", "volume"]),
    ("MACD momentum",
     "Enter when the MACD line crosses above the signal line and RSI(14) is between 40 and 65. "
     "Exit when the MACD line crosses below the signal line or RSI(14) is above 75.",
     ["momentum", "macd"]),
]


def seed(db: Session) -> None:
    if db.scalar(select(func.count(Strategy.id))):
        return
    for name, text, tags in EXAMPLES:
        db.add(Strategy(name=name, description=text, tags=tags, compiled=compile_rules(text), notes="Example strategy"))
    db.commit()


@asynccontextmanager
async def lifespan(app: FastAPI):
    Base.metadata.create_all(engine)
    if SEED_EXAMPLES:
        with SessionLocal() as db:
            seed(db)
    yield


app = FastAPI(
    title="Quant Strategy Compiler API",
    version="1.0.0",
    description="Turns plain-English trading-strategy descriptions into structured, testable logic. Educational use only.",
    lifespan=lifespan,
)
app.add_middleware(CORSMiddleware, allow_origins=CORS_ORIGINS, allow_methods=["*"], allow_headers=["*"])


# --------------------------------------------------------------------------- #
# Helpers
# --------------------------------------------------------------------------- #
def load_frame(src: SyntheticSource | DatasetSource, db: Session) -> tuple[pd.DataFrame, str]:
    if isinstance(src, DatasetSource):
        ds = db.get(Dataset, src.dataset_id)
        if not ds:
            raise HTTPException(404, "Dataset not found")
        return payload_to_frame(ds.data), f"CSV: {ds.name}"
    df = synthetic(src.scenario, src.bars, src.seed, src.start_price)
    return df, f"Synthetic · {SCENARIOS[src.scenario]['label']} · {src.bars} bars · seed {src.seed}"


def check_strategy(strategy: dict) -> None:
    errors = validate_strategy(strategy)
    if errors:
        raise HTTPException(422, {"message": "Invalid strategy", "errors": errors})


def load_llm_config(db: Session) -> LLMConfig:
    """Environment variables give the defaults; settings saved from the UI override them."""
    cfg = LLMConfig(config.LLM_PROVIDER, config.LLM_BASE_URL, config.LLM_MODEL, config.LLM_API_KEY, config.LLM_TIMEOUT)
    row = db.get(AppSetting, "llm")
    if row and row.value:
        for k in ("provider", "base_url", "model", "api_key", "timeout"):
            if k in row.value and row.value[k] is not None:
                setattr(cfg, k, row.value[k])
    if cfg.provider not in PROVIDERS:
        cfg.provider = "none"
    return cfg


def llm_public(cfg: LLMConfig) -> dict:
    key = cfg.api_key or ""
    return {
        "provider": cfg.provider,
        "base_url": cfg.base_url,
        "effective_base_url": cfg.url,
        "model": cfg.model,
        "timeout": cfg.timeout,
        "api_key_set": bool(key),
        "api_key_hint": f"…{key[-4:]}" if len(key) >= 8 else ("set" if key else ""),
        "enabled": cfg.enabled,
        "label": cfg.label if cfg.enabled else "Built-in rule compiler",
        "providers": [{"id": k, "label": v["label"], "base_url": v["base_url"], "needs_key": v["needs_key"]} for k, v in PROVIDERS.items()],
    }


def get_strategy(db: Session, sid: int) -> Strategy:
    s = db.get(Strategy, sid)
    if not s:
        raise HTTPException(404, "Strategy not found")
    return s


# --------------------------------------------------------------------------- #
# Meta
# --------------------------------------------------------------------------- #
@app.get("/api/health")
def health():
    return {"status": "ok"}


@app.get("/api/indicators")
def indicators():
    return catalog()


@app.get("/api/scenarios")
def scenarios():
    return [{"id": k, "label": v["label"], "description": v["description"]} for k, v in SCENARIOS.items()]


# --------------------------------------------------------------------------- #
# Compiler
# --------------------------------------------------------------------------- #
@app.post("/api/compile")
def compile_endpoint(req: CompileRequest, db: Session = Depends(get_db)):
    cfg = load_llm_config(db) if req.engine != "rules" else None
    return compile_text(req.text, req.engine, cfg)


# --------------------------------------------------------------------------- #
# AI model settings (optional)
# --------------------------------------------------------------------------- #
@app.get("/api/settings/llm")
def get_llm_settings(db: Session = Depends(get_db)):
    return llm_public(load_llm_config(db))


@app.put("/api/settings/llm")
def put_llm_settings(body: LLMSettingsIn, db: Session = Depends(get_db)):
    row = db.get(AppSetting, "llm") or AppSetting(key="llm", value={})
    value = dict(row.value or {})
    value.update({"provider": body.provider, "base_url": body.base_url.strip(), "model": body.model.strip(), "timeout": body.timeout})
    if body.api_key is not None:
        value["api_key"] = body.api_key.strip()
    row.value = value
    db.merge(row)
    db.commit()
    clear_cache()
    return llm_public(load_llm_config(db))


@app.post("/api/settings/llm/test")
def test_llm(db: Session = Depends(get_db)):
    import time

    cfg = load_llm_config(db)
    if not cfg.enabled:
        return {"ok": False, "message": "Choose a provider and a model first (and an API key for cloud providers)."}
    sample = "Buy when the 10-period EMA crosses above the 30-period EMA and RSI is below 70. Sell when RSI crosses above 75."
    clear_cache()
    t0 = time.perf_counter()
    result = compile_text(sample, "llm", cfg)
    ms = int((time.perf_counter() - t0) * 1000)
    if result.get("engine", {}).get("used") != "llm":
        return {"ok": False, "message": result["engine"].get("fallback_reason", "The model could not be used."), "latency_ms": ms}
    agrees = (result.get("cross_check") or {}).get("agrees")
    return {
        "ok": True,
        "latency_ms": ms,
        "summary": result["summary"],
        "agrees_with_rules": agrees,
        "message": "The model read the test strategy correctly." if agrees else "The model answered, but its reading differs from the built-in compiler — check the summary below.",
    }


@app.get("/api/settings/llm/models")
def llm_models(db: Session = Depends(get_db)):
    cfg = load_llm_config(db)
    if cfg.provider == "none":
        return {"models": []}
    try:
        return {"models": list_models(cfg)}
    except LLMError as e:
        raise HTTPException(502, str(e)) from e


@app.post("/api/compile/ast")
def recompile_endpoint(req: RecompileRequest):
    return recompile_strategy(req.strategy, req.source_text)


# --------------------------------------------------------------------------- #
# Data
# --------------------------------------------------------------------------- #
@app.post("/api/data/synthetic")
def synthetic_endpoint(req: SyntheticSource):
    df, label = load_frame(req, None)  # type: ignore[arg-type]
    return {"label": label, "data": frame_to_payload(df)}


@app.get("/api/data/sample.csv", response_class=PlainTextResponse)
def sample():
    return PlainTextResponse(sample_csv(), headers={"Content-Disposition": "attachment; filename=sample_ohlcv.csv"})


@app.post("/api/datasets", response_model=DatasetOut)
async def upload_dataset(file: UploadFile = File(...), name: str = Form(""), db: Session = Depends(get_db)):
    content = await file.read()
    try:
        df, report = parse_csv(content)
    except CSVValidationError as e:
        raise HTTPException(422, {"message": "CSV validation failed", "errors": e.errors}) from e
    ds = Dataset(
        name=(name or (file.filename or "dataset").rsplit(".", 1)[0])[:200],
        filename=file.filename or "",
        rows=len(df), start=report["start"], end=report["end"], report=report, data=frame_to_payload(df),
    )
    db.add(ds)
    db.commit()
    db.refresh(ds)
    return ds


@app.get("/api/datasets", response_model=list[DatasetOut])
def list_datasets(db: Session = Depends(get_db)):
    return db.scalars(select(Dataset).order_by(Dataset.created_at.desc())).all()


@app.get("/api/datasets/{did}")
def get_dataset(did: int, db: Session = Depends(get_db)):
    ds = db.get(Dataset, did)
    if not ds:
        raise HTTPException(404, "Dataset not found")
    return {**DatasetOut.model_validate(ds).model_dump(mode="json"), "data": ds.data}


@app.delete("/api/datasets/{did}", status_code=204)
def delete_dataset(did: int, db: Session = Depends(get_db)):
    ds = db.get(Dataset, did)
    if not ds:
        raise HTTPException(404, "Dataset not found")
    db.delete(ds)
    db.commit()


# --------------------------------------------------------------------------- #
# Evaluation
# --------------------------------------------------------------------------- #
@app.post("/api/evaluate")
def evaluate_endpoint(req: EvaluateRequest, db: Session = Depends(get_db)):
    check_strategy(req.strategy)
    df, label = load_frame(req.data, db)
    result = evaluate(req.strategy, df)
    result["data_label"] = label
    if req.record:
        summ = result["summary"]
        exp = Experiment(
            strategy_id=req.strategy_id if req.strategy_id and db.get(Strategy, req.strategy_id) else None,
            strategy_name=(req.strategy_name or "Untitled strategy")[:200],
            data_label=label[:200],
            bars=len(df),
            entry_signals=summ["entry"]["counts"]["true"] if summ.get("entry") else 0,
            exit_signals=summ["exit"]["counts"]["true"] if summ.get("exit") else 0,
            summary={k: (v["counts"] if v else None) for k, v in summ.items()},
        )
        db.add(exp)
        db.commit()
        result["experiment_id"] = exp.id
    return result


@app.post("/api/explain")
def explain_endpoint(req: ExplainRequest, db: Session = Depends(get_db)):
    check_strategy(req.strategy)
    df, _ = load_frame(req.data, db)
    try:
        return explain_bar(req.strategy, df, req.index)
    except IndexError as e:
        raise HTTPException(422, str(e)) from e


@app.get("/api/experiments", response_model=list[ExperimentOut])
def experiments(limit: int = 20, db: Session = Depends(get_db)):
    return db.scalars(select(Experiment).order_by(Experiment.created_at.desc(), Experiment.id.desc()).limit(min(limit, 200))).all()


# --------------------------------------------------------------------------- #
# Strategy library
# --------------------------------------------------------------------------- #
@app.get("/api/strategies", response_model=list[StrategyOut])
def list_strategies(q: str = "", db: Session = Depends(get_db)):
    stmt = select(Strategy).order_by(Strategy.updated_at.desc())
    if q:
        like = f"%{q.lower()}%"
        stmt = stmt.where(func.lower(Strategy.name).like(like) | func.lower(Strategy.description).like(like))
    return db.scalars(stmt).all()


@app.post("/api/strategies", response_model=StrategyOut, status_code=201)
def create_strategy(body: StrategyIn, db: Session = Depends(get_db)):
    compiled = body.compiled or compile_text(body.description)
    s = Strategy(name=body.name, description=body.description, notes=body.notes, tags=body.tags, compiled=compiled)
    db.add(s)
    db.commit()
    db.refresh(s)
    return s


@app.get("/api/strategies/{sid}", response_model=StrategyOut)
def read_strategy(sid: int, db: Session = Depends(get_db)):
    return get_strategy(db, sid)


@app.patch("/api/strategies/{sid}", response_model=StrategyOut)
def update_strategy(sid: int, body: StrategyPatch, db: Session = Depends(get_db)):
    s = get_strategy(db, sid)
    data = body.model_dump(exclude_unset=True)
    if "description" in data and "compiled" not in data and data["description"] != s.description:
        data["compiled"] = compile_text(data["description"])
    for k, v in data.items():
        setattr(s, k, v)
    s.updated_at = utcnow()
    db.commit()
    db.refresh(s)
    return s


@app.post("/api/strategies/{sid}/duplicate", response_model=StrategyOut, status_code=201)
def duplicate_strategy(sid: int, db: Session = Depends(get_db)):
    s = get_strategy(db, sid)
    copy_ = Strategy(name=f"{s.name} (copy)"[:200], description=s.description, notes=s.notes, tags=list(s.tags), compiled=s.compiled)
    db.add(copy_)
    db.commit()
    db.refresh(copy_)
    return copy_


@app.delete("/api/strategies/{sid}", status_code=204)
def delete_strategy(sid: int, db: Session = Depends(get_db)):
    s = get_strategy(db, sid)
    for e in db.scalars(select(Experiment).where(Experiment.strategy_id == sid)):
        e.strategy_id = None
    db.delete(s)
    db.commit()


# --------------------------------------------------------------------------- #
# Dashboard
# --------------------------------------------------------------------------- #
@app.get("/api/dashboard")
def dashboard(db: Session = Depends(get_db)):
    strategies = db.scalars(select(Strategy).order_by(Strategy.updated_at.desc())).all()
    usage: dict[str, int] = {}
    for s in strategies:
        for ind in (s.compiled or {}).get("indicators", []):
            op = ind.get("operand", {})
            name = op.get("name") or op.get("field")
            if name:
                usage[name] = usage.get(name, 0) + 1
    recent = db.scalars(select(Experiment).order_by(Experiment.created_at.desc(), Experiment.id.desc()).limit(8)).all()
    return {
        "counts": {
            "strategies": len(strategies),
            "datasets": db.scalar(select(func.count(Dataset.id))) or 0,
            "experiments": db.scalar(select(func.count(Experiment.id))) or 0,
            "conditions": sum(len((s.compiled or {}).get("conditions", [])) for s in strategies),
        },
        "indicator_usage": sorted(({"name": k, "count": v} for k, v in usage.items()), key=lambda x: -x["count"]),
        "recent_strategies": [StrategyOut.model_validate(s).model_dump(mode="json") for s in strategies[:6]],
        "recent_experiments": [ExperimentOut.model_validate(e).model_dump(mode="json") for e in recent],
    }
