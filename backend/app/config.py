from __future__ import annotations

import os
from functools import lru_cache

from pydantic import field_validator, model_validator
from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    app_name: str = "Manatec Digital Operations Platform"
    # FRS 20.1; default dev DB is SQLite, prod uses Postgres via DATABASE_URL
    database_url: str = "sqlite:///./manatec.db"
    # JWT_SECRET must be set in production — no default allowed outside dev.
    jwt_secret: str = os.getenv("JWT_SECRET", "dev-secret-change-me")
    jwt_algorithm: str = "HS256"
    # AGENT.md §3: access 15-30 min, refreshed ~120 s early by clients.
    access_token_minutes: int = 30
    refresh_expire_days: int = 14        # FRS 5.3 refresh token
    mock_erp_items: int = 54             # size of mock ERP catalogue
    seed_demo: bool = False              # demo users/tasks/operational rows (tests enable it)
    # Password for the bootstrap admin on a fresh database. Required outside
    # dev; dev falls back to "admin123" for local iteration only.
    bootstrap_admin_password: str | None = None
    # Run Alembic migrations during app startup (dev convenience; keep off in
    # production and migrate explicitly in the deploy step).
    run_migrations_on_startup: bool = True
    app_env: str = "dev"                 # dev | staging | prod — gates demo seeding
    # Wall-clock timezone for shift windows (shift start/end are plant-local
    # "HH:MM"). Punches/timestamps are stored in UTC; convert at the boundary.
    plant_timezone: str = "Asia/Kolkata"

    # --- Production security settings ---
    # CORS allowed origins (comma-separated). In production, only explicit
    # HTTPS origins are permitted. LAN regex is dev-only.
    cors_allow_origins: str = ""         # e.g. "https://plant.example.com,https://m.example.com"
    # Require HTTPS on all non-localhost requests in production.
    force_https: bool = False
    # Maximum request body size in bytes (default 10 MB).
    max_request_size: int = 10 * 1024 * 1024
    # Rate limiting: requests per minute per IP for auth endpoints.
    auth_rate_limit_per_minute: int = 30
    # Only trust X-Forwarded-For when a trusted proxy sets it (staging/prod
    # behind a reverse proxy). Off by default so clients cannot spoof IPs.
    trust_forwarded_for: bool = False
    # Request timeout in seconds.
    request_timeout_seconds: int = 30

    # --- Common-app uploads (document vault + task attachments) ---
    # Local disk in dev/single-node prod; point at a mounted volume in Docker.
    # Swap for S3-compatible storage behind this setting in multi-node deploys.
    uploads_dir: str = "uploads"

    @model_validator(mode="after")
    def _enforce_production_security(self) -> "Settings":
        # --- seed_demo must never run in staging/prod ---
        if self.seed_demo and self.app_env != "dev":
            raise ValueError(
                "seed_demo must be false in non-dev environments "
                f"(got app_env={self.app_env!r}). Set SEED_DEMO=false."
            )

        # --- migrations are an explicit deploy step outside dev ---
        if self.app_env != "dev" and self.run_migrations_on_startup:
            raise ValueError(
                "RUN_MIGRATIONS_ON_STARTUP must be false outside dev; "
                "run `alembic upgrade head` as a deploy step."
            )

        # --- JWT secret must not be the default in production/staging ---
        if self.app_env in ("staging", "prod") and self.jwt_secret in (
            "dev-secret-change-me", ""
        ):
            raise ValueError(
                "JWT_SECRET must be set to a strong, unique value in "
                f"{self.app_env} environment."
            )

        # --- DATABASE_URL must not be the dev SQLite default in production ---
        if self.app_env == "prod" and self.database_url.startswith("sqlite"):
            raise ValueError(
                "SQLite is not supported in production. Set DATABASE_URL to a "
                "PostgreSQL connection string."
            )

        # --- CORS: production requires explicit HTTPS origins ---
        if self.app_env in ("staging", "prod"):
            origins = [
                o.strip()
                for o in self.cors_allow_origins.split(",")
                if o.strip()
            ]
            if not origins:
                raise ValueError(
                    f"CORS_ALLOW_ORIGINS must be set in {self.app_env} "
                    "environment with explicit HTTPS origins."
                )
            for origin in origins:
                if not origin.startswith("https://"):
                    raise ValueError(
                        f"CORS origin {origin} must use HTTPS in "
                        f"{self.app_env} environment."
                    )

        # --- Force HTTPS in production ---
        if self.app_env == "prod" and not self.force_https:
            raise ValueError(
                "FORCE_HTTPS must be true in production environment."
            )

        return self


@lru_cache
def get_settings() -> Settings:
    return Settings()