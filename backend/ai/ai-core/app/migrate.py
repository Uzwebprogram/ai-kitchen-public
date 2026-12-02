"""Migration job: applies migrations/*.sql in order, once each, as the schema owner; then grants DML to the app role."""
from __future__ import annotations

import os
import re
from pathlib import Path

import psycopg
from psycopg import sql

DIR = Path(__file__).parent.parent / "migrations"


def main() -> None:
    app_role = os.environ.get("AI_APP_ROLE")
    with psycopg.connect("") as conn, conn.cursor() as cur:
        cur.execute("SELECT pg_advisory_xact_lock(104826)")
        cur.execute("CREATE SCHEMA IF NOT EXISTS ai")
        cur.execute("CREATE TABLE IF NOT EXISTS ai.schema_migration (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())")
        done = {r[0] for r in cur.execute("SELECT name FROM ai.schema_migration").fetchall()}
        for path in sorted(p for p in DIR.iterdir() if re.match(r"^\d{4}_.+\.sql$", p.name)):
            if path.name in done:
                continue
            cur.execute(path.read_text())
            cur.execute("INSERT INTO ai.schema_migration (name) VALUES (%s)", (path.name,))
            print("applied", path.name)
        if app_role:
            role = sql.Identifier(app_role)
            cur.execute(sql.SQL("GRANT USAGE ON SCHEMA ai TO {}").format(role))
            cur.execute(sql.SQL("GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA ai TO {}").format(role))
            cur.execute(sql.SQL("REVOKE ALL ON ai.schema_migration FROM {}").format(role))


if __name__ == "__main__":
    main()
