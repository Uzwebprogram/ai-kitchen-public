# Our own models as the primary AI provider

Decision (2026-11, from the owner): there are no paid API keys yet, so AI Core runs our own models first. We do **not** train a model from scratch; we run ready open-weight models on our own hardware, keep the mock as the fallback, and add paid providers by key later only where they add something.

## How it is wired

- AI Core provider `local` (`backend/ai/ai-core/app/providers.py`) speaks the OpenAI chat-completions API, which both Ollama and vLLM serve. The same adapter will talk to a paid OpenAI-compatible API later.
- `AI_LOCAL_BASE_URL` points at the server, `AI_LOCAL_API_KEY` is optional (vLLM `--api-key`). Neither is stored in a config row.
- Model, prompt, timeout and limits are per config version, changed through draft → evaluation → publish in Core Admin. Compose seeds `local` + `gemma3:12b` with the mock as fallback (`AI_SEED_PROFILE=local`).
- The model's answer still passes the safety gate: only listed products, only the next step, no unsafe advice, no undeclared allergens, low confidence becomes a clarification. Unreadable output becomes a clarification too.
- If the model server is down or slow (scan 15 s, step 10 s), the call goes to the fallback, so the app keeps working.

## Model choice (start here, the per-language evaluation decides)

| Use | Laptop (dev) | GPU server | Why |
|---|---|---|---|
| Photo scan + cooking chat | `gemma3:12b` (≈ 8–10 GB RAM; `gemma3:4b` for 8 GB Macs) | `gemma3:27b` (vLLM, fp8/AWQ on one 24–48 GB GPU) | One model for vision and text; broad multilingual training including Uzbek and Russian; commercial use allowed under the Gemma terms |
| Alternative for photos | `qwen2.5vl:7b` | Qwen2.5-VL 32B/72B | Stronger object recognition, Apache 2.0; weaker Uzbek, so keep chat on Gemma |
| Speech to text | Whisper large-v3-turbo (faster-whisper) | same, on GPU | Uzbek, Russian, English in one model; Uzbek accuracy is the weakest of the three |
| Text to speech | phone's own TTS for now | Piper (ru, en); Uzbek needs a choice | Meta MMS-TTS has Uzbek but a non-commercial licence, so not for production |

Uzbek quality is the main risk. We pass the publish bar only on the evaluation per language (threshold 0.9), so a weak Uzbek model cannot be published by accident. The scan reference cases still use synthetic image bytes; real reference photos are needed before the scan evaluation means anything for a vision model (a scan evaluation run against `local` today reports every answer under `by_fallback`).

## Run it on a MacBook

1. Install Ollama natively (it uses the Apple GPU; inside Docker it would not): `brew install ollama`, then `OLLAMA_CONTEXT_LENGTH=8192 ollama serve`.
2. `ollama pull gemma3:12b`
3. `docker compose up -d` as usual. AI Core reaches the host at `http://host.docker.internal:11434/v1` by default. Outside Docker set `AI_LOCAL_BASE_URL=http://localhost:11434/v1`.
4. Warm the model once so the first live answer is not slow: `ollama run gemma3:12b "salom"` (Ollama keeps it loaded for `OLLAMA_KEEP_ALIVE`, default 5 minutes; set `OLLAMA_KEEP_ALIVE=24h` before `ollama serve`).
5. Check: a scan answer and every live `suggestion` show `"source": {"provider": "local", "fallback_used": false}`. `fallback_used: true` means the model did not answer in time (scan 15 s, live step 10 s) and the backup answered.

A database that was seeded earlier with the mock and never changed by staff switches to `local` by itself on the next `docker compose up` (the seed step adds version 2). A database where staff already published something keeps it: switch in Core Admin (draft → evaluation → publish).

Camera frames: send JPEG, about 768 px on the long side (a full-size photo makes the model slow). One frame per second at most; the Live Gateway drops extra frames. What the camera sees never moves the step: a frame that looks done comes back with `requires_confirmation: true`, and the cook confirms with an `advance` action.

## Run it on a Linux GPU server

- Ollama in Compose: `docker compose --profile local-llm up -d ollama`, `docker compose exec ollama ollama pull gemma3:12b`, set `AI_LOCAL_BASE_URL=http://ollama:11434/v1`.
- Or vLLM for higher throughput: `vllm serve google/gemma-3-27b-it --api-key <secret> --max-model-len 8192`, then `AI_LOCAL_BASE_URL=http://<host>:8000/v1`, `AI_LOCAL_API_KEY=<secret>`, and publish a config with that model name.

## Next steps

1. Real reference photos for the scan evaluation (uz/ru/en vocabularies), then evaluate `gemma3:12b` vs `qwen2.5vl:7b`.
2. STT service (faster-whisper) behind the Live Gateway, so the app can send audio instead of text; TTS stays on the phone until an Uzbek voice with a usable licence is chosen.
3. Cost: self-hosted calls are priced at 0 per call (`self-hosted-p1`); the GPU server is a fixed monthly cost tracked outside AI Core.
4. When keys arrive: add a provider entry (URL + key variables) and use it as primary or fallback per feature through the same publish flow.
