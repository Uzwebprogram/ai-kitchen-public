"""One AI call end to end: published configuration, quota reservation, primary then fallback provider,
safety check, one accounted cost per call_id, settlement. Callers are internal services only."""
from __future__ import annotations

import base64
import binascii
import json
import os
import time
import urllib.request
from datetime import datetime
from zoneinfo import ZoneInfo

from psycopg.types.json import Jsonb

from . import providers, safety
from .db import pool
from .errors import Fail

TASHKENT = ZoneInfo("Asia/Tashkent")
COMMERCE_URL = os.environ.get("COMMERCE_URL", "").rstrip("/")
INTERNAL_TOKEN = os.environ.get("INTERNAL_TOKEN", "")
# Same numbers as Commerce's Free plan; used when Commerce cannot be reached (fail closed to Free).
FREE = {"scan.products": 10, "cooking.step": 5}
STALE_RESERVATION_SECONDS = int(os.environ.get("AI_RESERVATION_TTL_SECONDS", "120"))


def period(now: datetime | None = None) -> str:
    return (now or datetime.now(TASHKENT)).astimezone(TASHKENT).strftime("%Y-%m")


def limits_for(account_id: str) -> dict[str, int | None]:
    """Monthly limits from the account's entitlements in Commerce (the owner of rights)."""
    if not COMMERCE_URL:
        return dict(FREE)
    req = urllib.request.Request(f"{COMMERCE_URL}/v1/me/subscription",
                                 headers={"X-Internal-Token": INTERNAL_TOKEN, "X-Account-Id": account_id})
    try:
        with urllib.request.urlopen(req, timeout=2) as r:
            ent = json.load(r)["entitlements"]
        return {"scan.products": ent["scans"]["limit"], "cooking.step": ent["ai_live_sessions"]["limit"]}
    except Exception:
        return dict(FREE)


def decode_image(raw: object, field: str) -> bytes:
    if not isinstance(raw, str) or not raw:
        raise Fail("VALIDATION_ERROR", {"field": field})
    try:
        data = base64.b64decode(raw, validate=True)
    except (binascii.Error, ValueError):
        raise Fail("VALIDATION_ERROR", {"field": field})
    if not 16 <= len(data) <= 2 * 1024 * 1024:
        raise Fail("VALIDATION_ERROR", {"field": field, "max_bytes": 2 * 1024 * 1024})
    return data


def published_config(cur, feature: str) -> dict:
    cfg = cur.execute("SELECT * FROM ai.model_config WHERE feature = %s AND status = 'published'", (feature,)).fetchone()
    if not cfg:
        raise Fail("NO_PUBLISHED_CONFIG", {"feature": feature})
    return cfg


def cost_micros(pricing: dict, r: providers.Result) -> int:
    usd = (r.input_tokens / 1000 * pricing.get("input_per_1k", 0) + r.output_tokens / 1000 * pricing.get("output_per_1k", 0)
           + r.images * pricing.get("per_image", 0) + r.audio_seconds / 60 * pricing.get("per_audio_minute", 0))
    return round(usd * 1_000_000)


def reserve(account_id: str, feature: str, call_id: str, session_id: str | None) -> None:
    """Holds one unit of the monthly quota before the provider call (FR-AI-04).
    cooking.step counts live sessions: only the first call of a session takes a unit."""
    limit = limits_for(account_id)[feature]
    p = period()
    with pool.connection() as conn, conn.cursor() as cur:
        cur.execute("SELECT pg_advisory_xact_lock(hashtext(%s))", (f"budget:{account_id}:{feature}",))
        cur.execute("UPDATE ai.budget_reservation SET status = 'released' WHERE status = 'reserved' AND created_at < now() - %s * interval '1 second'",
                    (STALE_RESERVATION_SECONDS,))
        unit = session_id if feature == "cooking.step" else call_id
        if feature == "cooking.step":
            seen = cur.execute("SELECT 1 FROM ai.budget_reservation WHERE account_id = %s AND feature = %s AND period = %s AND status <> 'released' AND call_id::text = %s",
                               (account_id, feature, p, unit)).fetchone()
            if seen:
                return
        used = cur.execute("SELECT count(*) AS n FROM ai.budget_reservation WHERE account_id = %s AND feature = %s AND period = %s AND status <> 'released'",
                           (account_id, feature, p)).fetchone()["n"]
        if limit is not None and used >= limit:
            raise Fail("QUOTA_EXCEEDED", {"feature": feature, "limit": limit, "used": used, "period": p, "allowed_mode": "manual"})
        cur.execute("INSERT INTO ai.budget_reservation (call_id, account_id, feature, period) VALUES (%s, %s, %s, %s) ON CONFLICT DO NOTHING",
                    (unit, account_id, feature, p))


def settle(unit: str, charged: bool) -> None:
    """A degraded call (no provider answered) gives the quota unit back."""
    with pool.connection() as conn:
        conn.execute("UPDATE ai.budget_reservation SET status = %s, settled_at = now() WHERE call_id = %s AND status = 'reserved'",
                     ("settled" if charged else "released", unit))


def replay(call_id: str) -> dict | None:
    with pool.connection() as conn:
        row = conn.execute("SELECT response FROM ai.usage_event WHERE call_id = %s", (call_id,)).fetchone()
    return row["response"] if row else None


def run(feature: str, call_id: str, account_id: str, session_id: str | None, lang: str, invoke, check) -> dict:
    """invoke(provider, model, params, prompt) -> Result; check(output) -> (status, body) or None for bad output."""
    previous = replay(call_id)
    if previous is not None:
        return previous
    with pool.connection() as conn, conn.cursor() as cur:
        cfg = published_config(cur, feature)
    reserve(account_id, feature, call_id, session_id)
    unit = session_id if feature == "cooking.step" else call_id
    started = time.monotonic()
    prompt = cfg["prompt"]["system"][lang]
    attempts = [(cfg["provider"], cfg["model"], False)]
    if cfg["fallback"]:
        attempts.append((cfg["fallback"]["provider"], cfg["fallback"]["model"], True))
    result = used = None
    for provider_name, model, is_fallback in attempts:
        try:
            result = invoke(providers.get(provider_name), model, cfg["params"], prompt)
            used = (provider_name, model, is_fallback)
            break
        except providers.ProviderError:
            continue
    if result is None:
        status, body = "degraded", {"reason": "providers_unavailable", "allowed_mode": "manual"}
        used = (cfg["provider"], cfg["model"], bool(cfg["fallback"]))
        result = providers.Result({})
    else:
        status, body = check(result.output)
    source = {"provider": used[0], "model": used[1], "config_version": cfg["version"], "prompt_version": cfg["prompt"]["version"], "fallback_used": used[2]}
    cost = cost_micros(cfg["pricing"], result) if status != "degraded" else 0
    response = {"call_id": call_id, "feature": feature, "status": status, **body, "source": source,
                "usage": {"input_tokens": result.input_tokens, "output_tokens": result.output_tokens, "images": result.images,
                          "audio_seconds": result.audio_seconds, "cost_usd_micros": cost, "pricing_version": cfg["pricing"]["version"]}}
    with pool.connection() as conn:
        inserted = conn.execute(
            """INSERT INTO ai.usage_event (call_id, account_id, session_id, feature, config_version, prompt_version, provider, model, fallback_used,
                   outcome, input_tokens, output_tokens, images, audio_seconds, cost_usd_micros, pricing_version, latency_ms, lang, response)
               VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s) ON CONFLICT (call_id) DO NOTHING RETURNING call_id""",
            (call_id, account_id, session_id, feature, cfg["version"], cfg["prompt"]["version"], used[0], used[1], used[2], status,
             result.input_tokens, result.output_tokens, result.images, result.audio_seconds, cost, cfg["pricing"]["version"],
             int((time.monotonic() - started) * 1000), lang, Jsonb(response))).fetchone()
    if not inserted:  # a concurrent duplicate won; answer what it stored
        return replay(call_id) or response
    settle(unit, charged=status != "degraded")
    return response


def vision_products(body: dict, lang: str) -> dict:
    image = decode_image(body.get("image_base64"), "image_base64")
    vocab = body.get("vocabulary")
    if not isinstance(vocab, list) or not 1 <= len(vocab) <= 500 or not all(isinstance(v, dict) and isinstance(v.get("slug"), str) for v in vocab):
        raise Fail("VALIDATION_ERROR", {"field": "vocabulary"})

    def check(output):
        candidates = safety.check_products(output, vocab)
        if candidates is None:
            return "clarify", {"observation": {"type": "products", "candidates": [], "confidence": 0}, "reason": "invalid_format"}
        top = max((c["confidence"] for c in candidates), default=0)
        return ("ok" if candidates else "clarify"), {"observation": {"type": "products", "candidates": candidates, "confidence": top},
                                                     "reason": None if candidates else "nothing_recognised"}

    return run("scan.products", body["call_id"], body["account_id"], None, lang,
               lambda p, model, params, prompt: p.vision_products(model, params, image, vocab, lang, prompt), check)


def cooking_step(body: dict, lang: str) -> dict:
    recipe, obs = body.get("recipe"), body.get("observation")
    if not isinstance(recipe, dict) or not isinstance(recipe.get("steps"), list) or not recipe["steps"] \
            or not all(isinstance(s, dict) and isinstance(s.get("index"), int) and isinstance(s.get("text"), str) for s in recipe["steps"]) \
            or not isinstance(recipe.get("current_step"), int):
        raise Fail("VALIDATION_ERROR", {"field": "recipe"})
    if not isinstance(obs, dict) or obs.get("type") not in ("utterance", "frame"):
        raise Fail("VALIDATION_ERROR", {"field": "observation"})
    if obs["type"] == "utterance" and (not isinstance(obs.get("text"), str) or not 1 <= len(obs["text"]) <= 1000):
        raise Fail("VALIDATION_ERROR", {"field": "observation.text"})
    frame = decode_image(obs.get("image_base64"), "observation.image_base64") if obs["type"] == "frame" else None
    context = {"recipe": recipe, "observation": {"type": obs["type"], "text": obs.get("text"), "image": frame is not None, "image_bytes": frame}}

    def check(output):
        status, observation, suggestion, reason = safety.check_step(output, recipe, lang, obs.get("text") if obs["type"] == "utterance" else None)
        return status, {"observation": observation, "suggestion": suggestion, "reason": reason}

    return run("cooking.step", body["call_id"], body["account_id"], body["session_id"], lang,
               lambda p, model, params, prompt: p.cooking_step(model, params, context, lang, prompt), check)
