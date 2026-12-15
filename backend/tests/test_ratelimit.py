import asyncio

import pytest
from fastapi import HTTPException
from starlette.requests import Request

from app import ratelimit
from app.config import get_settings


def _request(path: str, xff: str | None = None) -> Request:
    headers = []
    if xff:
        headers.append((b"x-forwarded-for", xff.encode()))
    scope = {
        "type": "http",
        "method": "POST",
        "path": path,
        "headers": headers,
        "client": ("203.0.113.1", 1234),
    }
    return Request(scope)


def test_forwarded_for_ignored_unless_trusted(monkeypatch):
    settings = get_settings()
    monkeypatch.setattr(settings, "app_env", "staging")
    monkeypatch.setattr(settings, "auth_rate_limit_per_minute", 2)
    monkeypatch.setattr(settings, "trust_forwarded_for", False)
    ratelimit._limiters.pop("/api/v1/auth/login-xff-off", None)

    async def run():
        # Same real client, spoofed different XFF values: one shared bucket.
        await ratelimit.rate_limit_auth(_request("/api/v1/auth/login-xff-off", "198.51.100.1"))
        await ratelimit.rate_limit_auth(_request("/api/v1/auth/login-xff-off", "198.51.100.2"))
        with pytest.raises(HTTPException) as exc:
            await ratelimit.rate_limit_auth(_request("/api/v1/auth/login-xff-off", "198.51.100.3"))
        assert exc.value.status_code == 429

    asyncio.run(run())


def test_forwarded_for_honored_when_trusted(monkeypatch):
    settings = get_settings()
    monkeypatch.setattr(settings, "app_env", "staging")
    monkeypatch.setattr(settings, "auth_rate_limit_per_minute", 1)
    monkeypatch.setattr(settings, "trust_forwarded_for", True)
    ratelimit._limiters.pop("/api/v1/auth/login-xff-on", None)

    async def run():
        await ratelimit.rate_limit_auth(_request("/api/v1/auth/login-xff-on", "198.51.100.1"))
        # A different forwarded client gets its own bucket.
        await ratelimit.rate_limit_auth(_request("/api/v1/auth/login-xff-on", "198.51.100.2"))

    asyncio.run(run())
