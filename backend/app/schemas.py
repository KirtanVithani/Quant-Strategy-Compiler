"""Pydantic request/response schemas."""
from __future__ import annotations

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field


class CompileRequest(BaseModel):
    text: str = Field(..., max_length=5000)
    engine: Literal["auto", "rules", "llm"] = "auto"


class LLMSettingsIn(BaseModel):
    provider: Literal["none", "ollama", "openai", "anthropic"] = "none"
    base_url: str = Field("", max_length=500)
    model: str = Field("", max_length=200)
    api_key: str | None = Field(None, max_length=500, description="null = keep the stored key, '' = remove it")
    timeout: float = Field(60, ge=5, le=600)


class RecompileRequest(BaseModel):
    strategy: dict[str, Any]
    source_text: str = ""


class SyntheticSource(BaseModel):
    source: Literal["synthetic"] = "synthetic"
    scenario: Literal["bullish", "bearish", "sideways", "volatile", "regime"] = "bullish"
    bars: int = Field(300, ge=30, le=5000)
    seed: int = Field(42, ge=0, le=2**31 - 1)
    start_price: float = Field(100.0, gt=0, le=1e7)


class DatasetSource(BaseModel):
    source: Literal["dataset"] = "dataset"
    dataset_id: int


DataSource = SyntheticSource | DatasetSource


class EvaluateRequest(BaseModel):
    strategy: dict[str, Any]
    data: SyntheticSource | DatasetSource = Field(default_factory=SyntheticSource, discriminator="source")
    strategy_id: int | None = None
    strategy_name: str | None = None
    record: bool = True


class ExplainRequest(BaseModel):
    strategy: dict[str, Any]
    data: SyntheticSource | DatasetSource = Field(default_factory=SyntheticSource, discriminator="source")
    index: int = Field(..., ge=0)


class StrategyIn(BaseModel):
    name: str = Field(..., min_length=1, max_length=200)
    description: str = Field("", max_length=5000)
    notes: str = Field("", max_length=5000)
    tags: list[str] = Field(default_factory=list)
    compiled: dict[str, Any] = Field(default_factory=dict)


class StrategyPatch(BaseModel):
    name: str | None = Field(None, min_length=1, max_length=200)
    description: str | None = Field(None, max_length=5000)
    notes: str | None = Field(None, max_length=5000)
    tags: list[str] | None = None
    compiled: dict[str, Any] | None = None


class StrategyOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    description: str
    notes: str
    tags: list[str]
    compiled: dict[str, Any]
    created_at: datetime
    updated_at: datetime


class DatasetOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    filename: str
    rows: int
    start: str
    end: str
    report: dict[str, Any]
    created_at: datetime


class ExperimentOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    strategy_id: int | None
    strategy_name: str
    data_label: str
    bars: int
    entry_signals: int
    exit_signals: int
    created_at: datetime
