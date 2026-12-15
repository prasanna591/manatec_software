from __future__ import annotations

import logging

from pathlib import Path

from sqlalchemy import create_engine
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from .config import get_settings

log = logging.getLogger("manatec")


class Base(DeclarativeBase):
    pass


def _engine():
    url = get_settings().database_url
    if url.startswith("sqlite"):
        # SQLite: single-threaded, no pooling needed.
        return create_engine(url, connect_args={"check_same_thread": False})

    # PostgreSQL production connection pool.
    # tune via environment:
    #   DB_POOL_SIZE        (default 10)
    #   DB_MAX_OVERFLOW     (default 20)
    #   DB_POOL_TIMEOUT     (default 30)
    #   DB_POOL_RECYCLE     (default 1800 seconds / 30 min)
    import os

    pool_size = int(os.getenv("DB_POOL_SIZE", "10"))
    max_overflow = int(os.getenv("DB_MAX_OVERFLOW", "20"))
    pool_timeout = int(os.getenv("DB_POOL_TIMEOUT", "30"))
    pool_recycle = int(os.getenv("DB_POOL_RECYCLE", "1800"))

    return create_engine(
        url,
        pool_size=pool_size,
        max_overflow=max_overflow,
        pool_timeout=pool_timeout,
        pool_recycle=pool_recycle,
        pool_pre_ping=True,  # detect stale connections before use
    )


engine = _engine()
SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)


def run_migrations() -> None:
    """Apply all Alembic migrations to head.

    Used only when ``RUN_MIGRATIONS_ON_STARTUP`` is enabled (dev/test).
    Production deployments must run ``alembic upgrade head`` explicitly.

    A pre-Alembic database (tables exist, no ``alembic_version``) is stamped
    at head instead of being recreated.
    """
    from alembic.config import Config as AlembicConfig
    from alembic import command
    from sqlalchemy import inspect as sa_inspect

    ini_path = Path(__file__).resolve().parent.parent / "alembic.ini"
    cfg = AlembicConfig(str(ini_path))

    inspector = sa_inspect(engine)
    tables = set(inspector.get_table_names())
    if "users" in tables and "alembic_version" not in tables:
        log.info("Existing pre-Alembic database detected; stamping at head")
        command.stamp(cfg, "head")
        return

    log.info("Applying database migrations")
    command.upgrade(cfg, "head")


def get_db():
    db: Session = SessionLocal()
    try:
        yield db
    finally:
        db.close()