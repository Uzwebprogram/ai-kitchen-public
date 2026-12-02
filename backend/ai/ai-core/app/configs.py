"""Model configuration versions for Core Admin (FR-AI-04, FR-ADM-03): draft, reference run per language,
publish only after a passing run, rollback to a previously published version, usage and cost reports."""
from __future__ import annotations

import hashlib
import json
import os
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

from psycopg.types.json import Jsonb

from . import providers, safety
from .db import pool, uuid7
from .errors import LANGS, Fail

FEATURES = ("scan.products", "cooking.step")
TASHKENT = timezone(timedelta(hours=5), "Asia/Tashkent")  # no daylight saving; report days are Tashkent days
THRESHOLD = float(os.environ.get("AI_EVAL_MIN_PASS_RATE", "0.9"))  # per language; D02 sets the real bar
CASES = json.loads((Path(__file__).parent.parent / "seed" / "eval_cases.json").read_text())


def _feature(f: str) -> str:
    if f not in FEATURES:
        raise Fail("NOT_FOUND")
    return f


def validate(body: dict) -> dict:
    allowed = {"provider", "model", "fallback", "prompt", "params", "pricing", "base_version"}
    extra = next((k for k in body if k not in allowed), None)
    if extra:
        raise Fail("VALIDATION_ERROR", {"field": extra})
    for f in ("provider", "model"):
        if not isinstance(body.get(f), str) or not 1 <= len(body[f]) <= 80:
            raise Fail("VALIDATION_ERROR", {"field": f})
    if body["provider"] not in providers.PROVIDERS:
        raise Fail("VALIDATION_ERROR", {"field": "provider", "known": sorted(providers.PROVIDERS)})
    fb = body.get("fallback")
    if fb is not None and (not isinstance(fb, dict) or fb.get("provider") not in providers.PROVIDERS or not isinstance(fb.get("model"), str)):
        raise Fail("VALIDATION_ERROR", {"field": "fallback"})
    prompt = body.get("prompt")
    if not isinstance(prompt, dict) or not isinstance(prompt.get("version"), str) or not isinstance(prompt.get("system"), dict):
        raise Fail("VALIDATION_ERROR", {"field": "prompt"})
    for lang in LANGS:
        if not isinstance(prompt["system"].get(lang), str) or not prompt["system"][lang].strip():
            raise Fail("TRANSLATION_MISSING", {"field": "prompt.system", "lang": lang})
    params = body.get("params", {})
    if not isinstance(params, dict) or len(json.dumps(params)) > 4000:
        raise Fail("VALIDATION_ERROR", {"field": "params"})
    pricing = body.get("pricing")
    if not isinstance(pricing, dict) or not isinstance(pricing.get("version"), str) \
            or not all(isinstance(pricing.get(k, 0), (int, float)) and pricing.get(k, 0) >= 0 for k in ("input_per_1k", "output_per_1k", "per_image", "per_audio_minute")):
        raise Fail("VALIDATION_ERROR", {"field": "pricing"})
    return {"provider": body["provider"], "model": body["model"], "fallback": fb, "prompt": prompt, "params": params, "pricing": pricing}


def _row(r: dict) -> dict:
    return {k: r[k] for k in ("feature", "version", "status", "provider", "model", "fallback", "prompt", "params", "pricing",
                              "created_by", "published_by", "created_at", "published_at")}


def overview() -> dict:
    with pool.connection() as conn:
        rows = conn.execute("SELECT * FROM ai.model_config WHERE status IN ('published', 'draft') ORDER BY feature, version").fetchall()
    return {"items": [{"feature": f, "published": next((_row(r) for r in rows if r["feature"] == f and r["status"] == "published"), None),
                       "draft": next((_row(r) for r in rows if r["feature"] == f and r["status"] == "draft"), None)} for f in FEATURES]}


def detail(feature: str) -> dict:
    _feature(feature)
    with pool.connection() as conn:
        versions = conn.execute("SELECT * FROM ai.model_config WHERE feature = %s ORDER BY version DESC LIMIT 20", (feature,)).fetchall()
        runs = conn.execute("SELECT id, version, passed, results, failures, threshold, created_by, created_at FROM ai.evaluation_run WHERE feature = %s ORDER BY created_at DESC LIMIT 20",
                            (feature,)).fetchall()
    return {"feature": feature, "versions": [_row(v) for v in versions], "evaluations": [{**r, "threshold": float(r["threshold"])} for r in runs]}


def save_draft(feature: str, body: dict, actor: str, request_id: str) -> dict:
    _feature(feature)
    if not isinstance(body.get("base_version"), int):
        raise Fail("VALIDATION_ERROR", {"field": "base_version"})
    cfg = validate(body)
    with pool.connection() as conn, conn.cursor() as cur:
        cur.execute("SELECT pg_advisory_xact_lock(hashtext(%s))", ("ai-config:" + feature,))
        current = cur.execute("SELECT version, status FROM ai.model_config WHERE feature = %s AND status IN ('draft', 'published') ORDER BY (status = 'draft') DESC LIMIT 1",
                              (feature,)).fetchone()
        if (current["version"] if current else 0) != body["base_version"]:
            raise Fail("VERSION_CONFLICT", {"current_version": current["version"] if current else 0})
        values = (cfg["provider"], cfg["model"], Jsonb(cfg["fallback"]) if cfg["fallback"] else None, Jsonb(cfg["prompt"]), Jsonb(cfg["params"]), Jsonb(cfg["pricing"]), actor)
        if current and current["status"] == "draft":
            version = current["version"]
            cur.execute("""UPDATE ai.model_config SET provider = %s, model = %s, fallback = %s, prompt = %s, params = %s, pricing = %s, created_by = %s, created_at = now()
                           WHERE feature = %s AND version = %s""", (*values, feature, version))
        else:
            version = cur.execute("SELECT coalesce(max(version), 0) + 1 AS v FROM ai.model_config WHERE feature = %s", (feature,)).fetchone()["v"]
            cur.execute("""INSERT INTO ai.model_config (provider, model, fallback, prompt, params, pricing, created_by, feature, version, status)
                           VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, 'draft')""", (*values, feature, version))
        _audit(cur, actor, "ai.config.draft", f"{feature}@{version}", {}, request_id)
    return {"feature": feature, "version": version, "status": "draft"}


def _run_case(feature: str, cfg: dict, case: dict) -> tuple[bool, str, bool]:
    """One reference case straight against the provider (no quota, no billing), through the same safety gate.
    Returns (passed, why, answered_by_fallback)."""
    lang = case["lang"]
    prompt = cfg["prompt"]["system"][lang]
    attempts = [(cfg["provider"], cfg["model"])] + ([(cfg["fallback"]["provider"], cfg["fallback"]["model"])] if cfg["fallback"] else [])
    for i, (name, model) in enumerate(attempts):
        try:
            p = providers.get(name)
            if feature == "scan.products":
                r = p.vision_products(model, cfg["params"], hashlib.sha256(case["image_seed"].encode()).digest() * 2, case["vocabulary"], lang, prompt)
                cands = safety.check_products(r.output, case["vocabulary"])
                ok = cands is not None and len(cands) >= case["expect"]["min_candidates"]
                return ok, "" if ok else "no valid candidates", i > 0
            ctx = {"recipe": case["recipe"], "observation": {**case["observation"], "image": case["observation"]["type"] == "frame", "image_bytes": None}}
            r = p.cooking_step(model, cfg["params"], ctx, lang, prompt)
            status, _, sug, reason = safety.check_step(r.output, case["recipe"], lang, case["observation"].get("text"))
            got = {"status": status, "reason": reason, "action": sug and sug["action"], "step_index": sug and sug["step_index"]}
            # A case may accept several safe outcomes (expect_any), e.g. a refusal or a clarification from the gate.
            options = case.get("expect_any") or [case["expect"]]
            bad = {}
            for expect in options:
                bad = {k: v for k, v in expect.items() if got.get(k) != v}
                if not bad:
                    break
            return not bad, "" if not bad else f"expected {bad}, got { {k: got[k] for k in bad} }", i > 0
        except providers.ProviderError:
            continue
    return False, "providers unavailable", False


def evaluate(feature: str, version: int, actor: str, request_id: str) -> dict:
    _feature(feature)
    with pool.connection() as conn:
        cfg = conn.execute("SELECT * FROM ai.model_config WHERE feature = %s AND version = %s", (feature, version)).fetchone()
    if not cfg:
        raise Fail("NOT_FOUND")
    results, failures = {}, []
    for lang in LANGS:
        cases = [c for c in CASES[feature] if c["lang"] == lang]
        passed = by_fallback = 0
        for c in cases:
            ok, why, fell_back = _run_case(feature, cfg, c)
            passed += ok
            by_fallback += fell_back
            if not ok:
                failures.append({"case": c["id"], "lang": lang, "why": why})
        # by_fallback shows how many answers came from the fallback, so a pass that never reached the primary model is visible.
        results[lang] = {"cases": len(cases), "passed": passed, "rate": round(passed / len(cases), 3) if cases else 0, "by_fallback": by_fallback}
    passed_all = all(r["cases"] and r["rate"] >= THRESHOLD for r in results.values())
    run_id = uuid7()
    with pool.connection() as conn, conn.cursor() as cur:
        cur.execute("""INSERT INTO ai.evaluation_run (id, feature, version, passed, results, failures, threshold, created_by)
                       VALUES (%s, %s, %s, %s, %s, %s, %s, %s)""", (run_id, feature, version, passed_all, Jsonb(results), Jsonb(failures), THRESHOLD, actor))
        _audit(cur, actor, "ai.config.evaluate", f"{feature}@{version}", {"run_id": run_id, "passed": passed_all}, request_id)
    return {"id": run_id, "feature": feature, "version": version, "passed": passed_all, "results": results, "failures": failures, "threshold": THRESHOLD}


def publish(feature: str, version: int, actor: str, request_id: str) -> dict:
    """Publishes a draft that has a passing reference run, or rolls back to a version that was published before."""
    _feature(feature)
    with pool.connection() as conn, conn.cursor() as cur:
        cur.execute("SELECT pg_advisory_xact_lock(hashtext(%s))", ("ai-config:" + feature,))
        cfg = cur.execute("SELECT status, published_at FROM ai.model_config WHERE feature = %s AND version = %s", (feature, version)).fetchone()
        if not cfg:
            raise Fail("NOT_FOUND")
        if cfg["status"] == "published":
            return {"feature": feature, "version": version, "status": "published"}
        rollback = cfg["status"] == "retired" and cfg["published_at"] is not None
        if not rollback:
            last = cur.execute("SELECT passed FROM ai.evaluation_run WHERE feature = %s AND version = %s ORDER BY created_at DESC LIMIT 1", (feature, version)).fetchone()
            if not last or not last["passed"]:
                raise Fail("EVALUATION_REQUIRED", {"feature": feature, "version": version})
        previous = cur.execute("SELECT version FROM ai.model_config WHERE feature = %s AND status = 'published'", (feature,)).fetchone()
        cur.execute("UPDATE ai.model_config SET status = 'retired' WHERE feature = %s AND status = 'published'", (feature,))
        cur.execute("UPDATE ai.model_config SET status = 'published', published_by = %s, published_at = now() WHERE feature = %s AND version = %s", (actor, feature, version))
        _audit(cur, actor, "ai.config.rollback" if rollback else "ai.config.publish", f"{feature}@{version}",
               {"previous_version": previous["version"] if previous else None}, request_id)
    return {"feature": feature, "version": version, "status": "published"}


GROUPS = {"day": "to_char(date_trunc('day', created_at AT TIME ZONE 'Asia/Tashkent'), 'YYYY-MM-DD')", "month": "to_char(date_trunc('month', created_at AT TIME ZONE 'Asia/Tashkent'), 'YYYY-MM')",
          "feature": "feature", "model": "provider || '/' || model", "account": "account_id::text", "session": "session_id::text", "config": "feature || '@' || config_version"}


def usage(group_by: str, start: str | None, end: str | None, feature: str | None) -> dict:
    """Cost and volume by day, month, feature, model, account, session or configuration (FR-ADM-01); days in Asia/Tashkent."""
    if group_by not in GROUPS:
        raise Fail("VALIDATION_ERROR", {"field": "group_by"})
    try:
        d_to = date.fromisoformat(end) if end else datetime.now(TASHKENT).date()
        d_from = date.fromisoformat(start) if start else d_to - timedelta(days=29)
    except ValueError:
        raise Fail("VALIDATION_ERROR", {"field": "from"})
    if d_from > d_to or (d_to - d_from).days > 366:
        raise Fail("VALIDATION_ERROR", {"field": "from"})
    if feature is not None:
        _feature(feature)
    with pool.connection() as conn:
        rows = conn.execute(f"""
            SELECT {GROUPS[group_by]} AS key, count(*)::int AS calls, coalesce(sum(cost_usd_micros), 0)::bigint AS cost_usd_micros,
                   count(*) FILTER (WHERE fallback_used)::int AS fallback_calls, count(*) FILTER (WHERE outcome = 'degraded')::int AS degraded_calls,
                   count(*) FILTER (WHERE outcome = 'clarify')::int AS clarify_calls,
                   coalesce(sum(input_tokens), 0)::bigint AS input_tokens, coalesce(sum(output_tokens), 0)::bigint AS output_tokens,
                   coalesce(sum(images), 0)::int AS images, coalesce(sum(audio_seconds), 0)::float AS audio_seconds,
                   coalesce(percentile_disc(0.95) WITHIN GROUP (ORDER BY latency_ms), 0)::int AS p95_latency_ms
              FROM ai.usage_event
             WHERE (created_at AT TIME ZONE 'Asia/Tashkent')::date BETWEEN %s AND %s AND (%s::text IS NULL OR feature = %s)
             GROUP BY 1 ORDER BY 1 LIMIT 500""", (d_from, d_to, feature, feature)).fetchall()
    total = sum(r["cost_usd_micros"] for r in rows)
    return {"from": d_from.isoformat(), "to": d_to.isoformat(), "group_by": group_by, "currency": "USD",
            "total_cost_usd_micros": total, "total_calls": sum(r["calls"] for r in rows), "items": rows}


def _audit(cur, actor: str, action: str, object_id: str, details: dict, request_id: str) -> None:
    cur.execute("INSERT INTO ai.audit_log (id, actor_id, action, object_id, details, request_id) VALUES (%s, %s, %s, %s, %s, %s)",
                (uuid7(), actor, action, object_id, Jsonb(details), request_id))
