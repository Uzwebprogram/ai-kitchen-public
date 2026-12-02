"""PostgreSQL pool; connection settings come from the standard PG* environment variables."""
from __future__ import annotations

import os
import secrets
import time
import uuid

from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool

pool = ConnectionPool(conninfo="", open=False, min_size=1, max_size=int(os.environ.get("PG_POOL_MAX", "10")),
                      kwargs={"row_factory": dict_row, "autocommit": False}, timeout=4)


def uuid7() -> str:
    """RFC 9562 UUID v7: 48-bit Unix milliseconds, then random bits."""
    b = bytearray(int(time.time() * 1000).to_bytes(6, "big") + secrets.token_bytes(10))
    b[6] = (b[6] & 0x0F) | 0x70
    b[8] = (b[8] & 0x3F) | 0x80
    return str(uuid.UUID(bytes=bytes(b)))
