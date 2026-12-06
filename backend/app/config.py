"""Runtime configuration (environment variables)."""
import os

DATABASE_URL = os.getenv("DATABASE_URL", "sqlite:///./data/qsc.db")
CORS_ORIGINS = [o.strip() for o in os.getenv("CORS_ORIGINS", "http://localhost:5173,http://localhost:3000").split(",") if o.strip()]
SEED_EXAMPLES = os.getenv("SEED_EXAMPLES", "1") == "1"

# Optional AI model used to read strategy descriptions (never required).
#   LLM_PROVIDER: none | ollama | openai | anthropic   ("openai" = any OpenAI-compatible API:
#   OpenAI, Google Gemini, Groq, OpenRouter, LM Studio, vLLM ...)
LLM_PROVIDER = os.getenv("LLM_PROVIDER", "none").lower()
LLM_BASE_URL = os.getenv("LLM_BASE_URL", "")
LLM_MODEL = os.getenv("LLM_MODEL", "")
LLM_API_KEY = os.getenv("LLM_API_KEY", "")
LLM_TIMEOUT = float(os.getenv("LLM_TIMEOUT", "60"))
OLLAMA_URL = os.getenv("OLLAMA_URL", "http://localhost:11434")
