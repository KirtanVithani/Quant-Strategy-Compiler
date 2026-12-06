# Quant Strategy Compiler

Turn a trading idea written in plain English into precise, testable quantitative logic — **without writing code**.

> *“Enter when the 20-period moving average crosses above the 50-period moving average and volatility is below 2%.”*

becomes a structured rule tree, an editable flow diagram, exact mathematical formulas, commented Python, and a bar-by-bar evaluation on synthetic or uploaded market data.

**Educational and research tool only.** No live market data, no broker connection, no paid APIs, no AI API key, no trading signals or recommendations.

---

## Features

| Area | What it does |
|---|---|
| **Natural-language editor** | Understands indicators (SMA, EMA, “moving average”, RSI, ATR, volatility, ROC/momentum, MACD + signal line, Bollinger bands, N-day high/low, volume & average volume), comparisons (*above, below, at least, between X and Y, crosses above, breaks below, is rising*), logic (*and, or, not, unless,* brackets), entry/exit sections, lags (*previous close, close 3 bars ago*) and idioms (*golden cross, oversold*). Flags ambiguity with one-click clarifications (e.g. SMA vs EMA, crossover vs state, what “volatility” means, AND/OR precedence, % vs fraction). |
| **Compiler** | Deterministic pipeline: sectioning → phrase recognition → operator rewriting → token repair → **Lark** LALR grammar → semantic checks (units, percentages, number placement) → JSON AST. |
| **Visual rule builder** | React Flow diagram of AND / OR / NOT / comparison / crossover nodes. Click any node to change indicators, periods, operators, add/duplicate/delete conditions, add groups or wrap in NOT. Edits recompile instantly. |
| **Mathematics** | Each condition as a formula (crossovers as `[A(t) > B(t)] ∧ [A(t−1) ≤ B(t−1)]`) plus indicator definitions with your exact parameters and plain-language explanations. |
| **Python pseudocode** | Readable, commented pandas code for indicators, conditions and signals (downloadable). |
| **Testing playground** | Synthetic OHLCV (bullish, bearish, sideways, volatile, mixed regimes; seeded and reproducible) or your CSV. Candlestick/line chart with overlays and signal markers, indicator panels, a condition timeline heat-map, and a bar inspector explaining every result. Uses **three-valued logic** — true / false / insufficient data. |
| **Scenario explorer** | Picks real examples where the rule is true, false (near-misses first), or undecidable, with step-by-step explanations; per-condition statistics; one-click sweep across all market regimes. |
| **CSV import** | Flexible column matching, sorting, de-duplication, OHLC consistency repair, clear validation report. |
| **Optional AI reader** | Connect an LLM (Ollama locally for free, any OpenAI-compatible API such as OpenAI / Gemini / Groq / OpenRouter / LM Studio, or Anthropic) in **AI Settings**. The model turns free-form English into the rule tree; the deterministic engine still writes every formula. Output is validated, repaired once if needed, cross-checked against the built-in compiler, cached, and falls back to the built-in compiler on any failure. |
| **Library & dashboard** | Save, rename, tag, duplicate, delete and re-open strategies with all generated logic; experiment log; indicator usage. |

## Quick start

### Docker (recommended)

```bash
docker compose up --build
```

Open **http://localhost:8080** (API docs at http://localhost:8000/docs). Data persists in the `qsc-data` volume.

PostgreSQL instead of SQLite:

```bash
docker compose -f docker-compose.yml -f docker-compose.postgres.yml up --build
```

### Local development

Requirements: Python 3.11+ and Node 20.19+ (or 22+).

```bash
# backend
cd backend
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements-dev.txt
uvicorn app.main:app --reload --port 8000

# frontend (new terminal)
cd frontend
npm install
npm run dev            # http://localhost:5173 — /api is proxied to :8000
```

Or use `make install`, then `make backend` and `make frontend`.

### Tests

```bash
cd backend && pytest          # compiler, indicators (incl. Wilder RSI reference), evaluator, CSV, API
cd frontend && npm run typecheck
```

## Architecture

```
backend/app
├── compiler/
│   ├── grammar.lark      canonical condition DSL (precedence NOT > AND > OR)
│   ├── nl.py             English → DSL front end + clarifications + Lark → AST + semantic pass
│   ├── ast_tools.py      AST walking & validation
│   ├── generators.py     English summary, maths, Python pseudocode
│   └── service.py        compile_text() / recompile_strategy()
├── engine/
│   ├── indicators.py     indicator registry & NumPy/Pandas implementations
│   ├── evaluator.py      vectorised 3-valued evaluation, explanations, scenarios
│   └── data.py           synthetic OHLCV generator, CSV validation
├── models.py / db.py     SQLAlchemy 2 (SQLite default, PostgreSQL via DATABASE_URL)
└── main.py               FastAPI routes

frontend/src
├── pages/                Dashboard, Editor, Playground, Scenarios, DataPage, Library, Learn
├── components/rules/     React Flow rule builder + operand editor
├── components/charts/    Recharts price/indicator charts, condition timeline
├── context/Workspace.tsx current strategy, data source and last evaluation (persisted locally)
└── api/                  typed API client
```

### Strategy JSON

```json
{
  "entry": {
    "id": "E1", "type": "logic", "op": "and",
    "children": [
      { "id": "E2", "type": "cross", "direction": "above",
        "left":  { "kind": "indicator", "name": "sma", "params": { "period": 20, "source": "close" }, "offset": 0 },
        "right": { "kind": "indicator", "name": "sma", "params": { "period": 50, "source": "close" }, "offset": 0 } },
      { "id": "E3", "type": "compare", "op": "<",
        "left":  { "kind": "indicator", "name": "volatility", "params": { "period": 20 }, "offset": 0 },
        "right": { "kind": "number", "value": 0.02, "display": "2%", "percent": true } }
    ]
  },
  "exit": null
}
```

### Mathematical conventions

* **SMA** – arithmetic mean of the last N values. **EMA** – α = 2/(N+1), seeded with SMA(N).
* **RSI / ATR** – Wilder smoothing (RSI needs N+1 bars, ATR uses true range incl. gaps).
* **Volatility** – sample std. dev. (ddof = 1) of simple bar-to-bar returns over N bars, *not annualised*; a fraction (0.02 = 2%).
* **Bollinger** – SMA ± k·σ with population std. dev.; **Highest/Lowest(N)** – previous N bars, current bar excluded (so breakouts can occur).
* **Crossover above** – `A(t) > B(t)` and `A(t−1) ≤ B(t−1)`: a one-bar event.
* **Three-valued logic** – AND is false if any part is false, otherwise *insufficient* if any part lacks data; OR is true if any part is true, otherwise *insufficient* if any part lacks data; NOT keeps *insufficient*.

### API

| Method | Path | Purpose |
|---|---|---|
| POST | `/api/compile` | `{text}` → strategy, clarifications, maths, Python |
| POST | `/api/compile/ast` | regenerate artefacts from an edited AST |
| POST | `/api/evaluate` | run a strategy on synthetic data or a dataset (logs an experiment) |
| POST | `/api/explain` | explanation tree for one bar |
| GET/POST/PATCH/DELETE | `/api/strategies[/{id}]`, `POST /{id}/duplicate` | library |
| GET/POST/DELETE | `/api/datasets[/{id}]`, `GET /api/data/sample.csv` | CSV datasets |
| GET | `/api/dashboard`, `/api/experiments`, `/api/indicators`, `/api/scenarios`, `/api/health` | metadata |

## Optional AI model

The app works fully without AI. To let a language model read descriptions:

1. **Free & local:** install [Ollama](https://ollama.com), run `ollama pull qwen2.5:7b`, then in the app open **AI Settings → Ollama → Save & test**. (In Docker leave the base URL empty — the container uses `OLLAMA_URL=http://host.docker.internal:11434`.)
2. **Cloud:** choose *OpenAI-compatible* (presets for OpenAI, Google Gemini, Groq, OpenRouter, LM Studio) or *Anthropic*, enter the model id and API key, then **Save & test**.

How it is wired (`backend/app/compiler/llm.py`):

```
English ──► LLM (JSON mode, few-shot examples, indicator catalogue)
        ──► lenient normaliser + unit/percent pass ──► schema validation (1 repair round)
        ──► same strategy AST as the rule compiler ──► formulas · Python · evaluation (deterministic)
        └─► built-in compiler runs in parallel as a cross-check; any failure falls back to it
```

`POST /api/compile` takes `"engine": "auto" | "llm" | "rules"`. Settings: `GET/PUT /api/settings/llm`, `POST /api/settings/llm/test`, `GET /api/settings/llm/models`, or the `LLM_*` environment variables in `.env.example`. API keys are stored in the local database and never returned by the API.

## Configuration

See `.env.example`. `DATABASE_URL` accepts any SQLAlchemy URL (e.g. `postgresql+psycopg://user:pass@host/db`; install `requirements-postgres.txt`). Tables are created on start-up and four example strategies are seeded (`SEED_EXAMPLES=0` to disable).

## Disclaimer

This software is for education and research. It does not provide financial advice, and nothing it outputs is a recommendation to buy or sell any security.
