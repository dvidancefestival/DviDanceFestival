"""Postgres (Supabase) access: one asyncpg pool, a tiny migration runner, JSON-safe row helpers."""

import json
import logging
import os
from datetime import date, datetime, time
from decimal import Decimal
from pathlib import Path
from urllib.parse import unquote, urlsplit
from uuid import UUID

import asyncpg
from fastapi import HTTPException

logger = logging.getLogger(__name__)
MIGRATIONS_DIR = Path(__file__).parent.parent / "migrations"

_pool: asyncpg.Pool | None = None


async def _init_conn(conn: asyncpg.Connection) -> None:
    await conn.set_type_codec("jsonb", encoder=json.dumps, decoder=json.loads, schema="pg_catalog")


async def open_pool() -> None:
    global _pool
    dsn = os.environ.get("DATABASE_URL")
    if not dsn:
        logger.warning("DATABASE_URL not set — database features unavailable until configured")
        return
    extra = {}
    u = urlsplit(dsn)
    pooler = os.environ.get("SUPABASE_POOLER_HOST")
    # Supabase direct hosts (db.<ref>.supabase.co) are IPv6-only; route through the IPv4 session pooler.
    if pooler and u.hostname and u.hostname.startswith("db.") and u.hostname.endswith(".supabase.co"):
        ref = u.hostname.split(".")[1]
        extra = {"host": pooler, "port": 5432, "user": f"postgres.{ref}", "password": unquote(u.password or ""),
                 "database": (u.path or "/postgres").lstrip("/")}
        dsn = None
    # Session pooler (port 5432) supports prepared statements; set DB_STATEMENT_CACHE=0 for transaction-mode poolers (6543).
    _pool = await asyncpg.create_pool(dsn=dsn, min_size=1, max_size=int(os.environ.get('DB_POOL_MAX', '5')), command_timeout=30,
                                      statement_cache_size=int(os.environ.get('DB_STATEMENT_CACHE', '100')), init=_init_conn, **extra)
    await run_migrations()


async def close_pool() -> None:
    if _pool:
        await _pool.close()


def pool() -> asyncpg.Pool:
    if _pool is None:
        raise HTTPException(503, "Database is not configured yet")
    return _pool


async def run_migrations() -> None:
    async with pool().acquire() as conn:
        await conn.execute("create table if not exists schema_migrations (name text primary key, applied_at timestamptz default now())")
        await conn.execute("select pg_advisory_lock(424242)")
        try:
            done = {r["name"] for r in await conn.fetch("select name from schema_migrations")}
            for f in sorted(MIGRATIONS_DIR.glob("*.sql")):
                if f.name in done:
                    continue
                async with conn.transaction():
                    await conn.execute(f.read_text())
                    await conn.execute("insert into schema_migrations(name) values($1)", f.name)
                logger.info("applied migration %s", f.name)
        finally:
            await conn.execute("select pg_advisory_unlock(424242)")


def _safe(v):
    if isinstance(v, Decimal):
        return float(v)
    if isinstance(v, UUID):
        return str(v)
    if isinstance(v, (datetime, date, time)):
        return v.isoformat()
    return v


def row(r) -> dict | None:
    return None if r is None else {k: _safe(v) for k, v in dict(r).items()}


def rows(rs) -> list[dict]:
    return [row(r) for r in rs]  # type: ignore[misc]


async def get_event(conn) -> dict:
    ev = await conn.fetchrow("select * from events where slug='main'")
    if not ev:
        raise HTTPException(500, "Event row missing")
    return row(ev)  # type: ignore[return-value]


async def get_settings(conn, event_id) -> dict:
    rs = await conn.fetch("select key, value from event_settings where event_id=$1", UUID(str(event_id)))
    return {r["key"]: r["value"] for r in rs}
