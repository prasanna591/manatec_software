"""Rate limiting for auth endpoints (production-grade).

Uses an in-memory sliding-window counter per (identifier, endpoint) pair.
In multi-instance production deployments, this should be backed by Redis.
"""

from __future__ import annotations

import time
from collections import defaultdict
from threading import Lock
from typing import Dict, Tuple

from fastapi import HTTPException, Request, status

from .config import get_settings


class _SlidingWindowCounter:
    """Thread-safe sliding-window rate counter."""

    def __init__(self, window_seconds: int = 60, max_requests: int = 30):
        self.window_seconds = window_seconds
        self.max_requests = max_requests
        self._lock = Lock()
        # identifier -> list of timestamps
        self._hits: Dict[str, list[float]] = defaultdict(list)

    def allow(self, identifier: str) -> Tuple[bool, int]:
        """Return (allowed, remaining_requests)."""
        now = time.monotonic()
        cutoff = now - self.window_seconds
        with self._lock:
            # Bound memory: drop identifiers with no hits inside the window.
            if len(self._hits) > 1000:
                stale = [
                    key
                    for key, hits in list(self._hits.items())
                    if not hits or max(hits) <= cutoff
                ]
                for key in stale:
                    del self._hits[key]
            hits = [t for t in self._hits[identifier] if t > cutoff]
            if len(hits) >= self.max_requests:
                self._hits[identifier] = hits
                return False, 0
            hits.append(now)
            self._hits[identifier] = hits
            return True, self.max_requests - len(hits)


# One limiter per auth endpoint path.
_limiters: Dict[str, _SlidingWindowCounter] = {}


def _get_limiter(path: str) -> _SlidingWindowCounter:
    settings = get_settings()
    if path not in _limiters:
        _limiters[path] = _SlidingWindowCounter(
            window_seconds=60,
            max_requests=settings.auth_rate_limit_per_minute,
        )
    return _limiters[path]


async def rate_limit_auth(request: Request) -> None:
    """Dependency to rate-limit auth endpoints (login, refresh).

    Identifies the client by IP address (or X-Forwarded-For when behind a
    trusted proxy). Returns 429 when the per-minute limit is exceeded.
    """
    settings = get_settings()
    # Only enforce in staging/prod; dev is unrestricted for iteration.
    if settings.app_env == "dev":
        return

    # Resolve client IP. X-Forwarded-For is spoofable unless a trusted proxy
    # sits in front of the app, so it is honored only when explicitly enabled.
    forwarded = request.headers.get("x-forwarded-for") if settings.trust_forwarded_for else None
    client_ip = (
        forwarded.split(",")[0].strip() if forwarded else request.client.host
    )
    identifier = f"{request.url.path}:{client_ip}"

    allowed, remaining = _get_limiter(request.url.path).allow(identifier)
    if not allowed:
        from fastapi.responses import JSONResponse

        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many requests. Please try again later.",
            headers={
                "Retry-After": "60",
                "X-RateLimit-Limit": str(settings.auth_rate_limit_per_minute),
                "X-RateLimit-Remaining": "0",
            },
        )
