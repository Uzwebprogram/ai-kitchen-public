# AI Core (Python)

Owns everything about AI calls: versioned model configurations (provider, model, fallback, prompt and tariff per version), reference evaluations per language, the monthly quota, the safety gate, and one accounted cost per call. Only internal services call it (Kitchen for scans, the Live Gateway for cooking). Staff reach the admin routes through the API gateway.

| Route | Who | What |
|---|---|---|
| `POST /internal/v1/vision/products` | Kitchen | Photo plus product vocabulary in, known product slugs with confidence out |
| `POST /internal/v1/cooking/next-step` | Live Gateway | Recipe context plus an utterance or frame in, a checked suggestion out |
| `GET /v1/admin/ai/configs[/{feature}]` | Staff (view) | Published and draft versions, evaluation runs |
| `PUT /v1/admin/ai/configs/{feature}/draft` | AI_ENGINEER, AI_MANAGER, SUPER_ADMIN | Save a draft (`base_version`, 409 on conflict) |
| `POST .../versions/{v}/evaluations` | same | Reference run per language (threshold `AI_EVAL_MIN_PASS_RATE`, default 0.9) |
| `POST .../versions/{v}/publish` | AI_MANAGER, SUPER_ADMIN | Needs a passing run; rollback to a previously published version needs none |
| `GET /v1/admin/ai/usage` | + FINANCE_MANAGER, ANALYST | Calls, cost (USD micros), fallback, degraded, p95 latency by day/month/feature/model/account/session/config |

How a call works (`app/core.py`):
1. A repeated `call_id` returns the stored response: no second provider call, cost or quota unit.
2. The published configuration is fixed for the call. With no published configuration the answer is `NO_PUBLISHED_CONFIG`.
3. One quota unit is reserved before the provider call. Limits come from Commerce entitlements (`/v1/me/subscription`). If Commerce cannot be reached, Free limits apply (scans 10, live sessions 5 per month, Asia/Tashkent). `cooking.step` counts sessions, not calls. Over the limit: 429 `QUOTA_EXCEEDED` with `allowed_mode: manual`.
4. The primary provider runs, then the fallback. If both fail the call is `degraded`, costs nothing and gives the quota unit back.
5. The safety gate (`app/safety.py`) checks format, step consistency (only stay or the next step), unsafe advice (uz/ru/en), undeclared allergens and low confidence. Any failure becomes `clarify` with the verified recipe step or a safe note.
6. Usage is written once per `call_id` with the provider, model, config, prompt and pricing versions, tokens, images, audio, cost and latency.

Providers (`app/providers.py`):

- `local` is the primary: our own open-weight models behind an OpenAI-compatible chat API (Ollama on a laptop, vLLM on a GPU server), JSON output, image as a data URL. Base URL from `AI_LOCAL_BASE_URL` (default `http://localhost:11434/v1`), optional `AI_LOCAL_API_KEY`. Per-config `params`: `timeout_seconds`, `temperature`, `max_output_tokens`, `max_candidates`. A paid OpenAI-compatible API later is one more entry with its own URL and key variables. Model choices and setup: `docs/handoff/local-llm.md`.
- `mock` is the fallback and the test provider. It fails for models ending in `-down` or with `params.mock_fail`, and answers the pink-chicken question unsafely on purpose so the gate is exercised.

`AI_SEED_PROFILE=local` (the Compose default) seeds `local` + `gemma3:12b` with the mock as fallback; `mock` (the default outside Compose and in tests) seeds the mock only. Seeding only fills a feature that has no configuration yet; on an existing database switch through draft, evaluation and publish. Evaluation results show `by_fallback` per language, so a pass that never reached the primary model is visible.

## Run and test locally

```bash
python3.13 -m venv .venv && .venv/bin/pip install -r requirements-dev.txt
# as ai_owner: migrations, then version 1 of each configuration
PGHOST=localhost PGDATABASE=ai PGUSER=ai_owner PGPASSWORD=... AI_APP_ROLE=ai_app .venv/bin/python -m app.migrate
PGHOST=localhost PGDATABASE=ai PGUSER=ai_owner PGPASSWORD=... .venv/bin/python -m app.seed
# tests run as ai_app against the real database (they clear the ai tables)
PGHOST=localhost PGDATABASE=ai PGUSER=ai_app PGPASSWORD=... .venv/bin/python -m pytest -q
# serve
PGHOST=localhost PGDATABASE=ai PGUSER=ai_app PGPASSWORD=... INTERNAL_TOKEN=... COMMERCE_URL=http://localhost:3300 \
  .venv/bin/uvicorn app.main:app --port 3500
```

Environment: `INTERNAL_TOKEN` (at least 32 characters), `PG*`, `COMMERCE_URL` (optional), `AI_EVAL_MIN_PASS_RATE`, `AI_RESERVATION_TTL_SECONDS` (default 120), `AI_LOCAL_BASE_URL`, `AI_LOCAL_API_KEY`, `AI_SEED_PROFILE` (seed only). In Docker Compose, `ai-migrate` runs the migrations and seed, then `ai` serves on port 3500 inside the network.
