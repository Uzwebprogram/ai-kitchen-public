"""Publishes version 1 of each feature's configuration if the feature has none yet. Idempotent.

AI_SEED_PROFILE picks the file: `mock` (default, tests and CI unit runs) uses seed/configs.json;
`local` uses seed/configs.local.json, our own model through Ollama/vLLM with the mock as fallback."""
from __future__ import annotations

import json
import os
from pathlib import Path

import psycopg
from psycopg.types.json import Jsonb

from .configs import validate


def main() -> None:
    profile = os.environ.get("AI_SEED_PROFILE", "mock")
    if profile not in ("mock", "local"):
        raise SystemExit("AI_SEED_PROFILE must be mock or local")
    name = "configs.json" if profile == "mock" else f"configs.{profile}.json"
    docs = json.loads((Path(__file__).parent.parent / "seed" / name).read_text())
    with psycopg.connect("") as conn:
        for feature, doc in docs.items():
            cfg = validate(doc)
            r = conn.execute(
                """INSERT INTO ai.model_config (feature, version, status, provider, model, fallback, prompt, params, pricing, published_at)
                   SELECT %s, 1, 'published', %s, %s, %s, %s, %s, %s, now()
                    WHERE NOT EXISTS (SELECT 1 FROM ai.model_config WHERE feature = %s)""",
                (feature, cfg["provider"], cfg["model"], Jsonb(cfg["fallback"]), Jsonb(cfg["prompt"]), Jsonb(cfg["params"]), Jsonb(cfg["pricing"]), feature))
            if r.rowcount:
                print("seeded", feature)
            elif profile == "local":
                _upgrade_untouched(conn, feature, cfg)


def _upgrade_untouched(conn, feature: str, cfg: dict) -> None:
    """A database seeded earlier with the mock profile, where nobody has changed anything since (only the seeded
    version 1 exists), moves to our own model as version 2. Anything staff created stays as it is."""
    rows = conn.execute("SELECT version, provider, created_by FROM ai.model_config WHERE feature = %s", (feature,)).fetchall()
    if len(rows) != 1 or rows[0][0] != 1 or rows[0][1] != "mock" or rows[0][2] is not None:
        return
    conn.execute("UPDATE ai.model_config SET status = 'retired' WHERE feature = %s AND version = 1", (feature,))
    conn.execute(
        """INSERT INTO ai.model_config (feature, version, status, provider, model, fallback, prompt, params, pricing, published_at)
           VALUES (%s, 2, 'published', %s, %s, %s, %s, %s, %s, now())""",
        (feature, cfg["provider"], cfg["model"], Jsonb(cfg["fallback"]), Jsonb(cfg["prompt"]), Jsonb(cfg["params"]), Jsonb(cfg["pricing"])))
    print("switched", feature, "to", cfg["provider"], cfg["model"])


if __name__ == "__main__":
    main()
