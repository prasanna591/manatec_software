from __future__ import annotations

import asyncio
import logging
import os
import uuid
import time
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, Request, Response, status
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from .config import get_settings
from .errors import (
    envelope,
    http_exception_handler,
    unhandled_exception_handler,
    validation_exception_handler,
)
from .routers import (
    admin,
    analyzer,
    announcements,
    atp,
    attendance,
    audit,
    auth,
    biometrics,
    bom,
    catalog,
    dashboard,
    directory,
    expenses,
    guests,
    helpdesk,
    holidays,
    imports,
    integration,
    inventory,
    leave,
    machines,
    notifications,
    overtime,
    procurement,
    production,
    quality,
    quotes,
    search,
    shifts,
    stores,
    tasks,
    training,
    visits,
)

log = logging.getLogger("manatec")


@asynccontextmanager
async def lifespan(app: FastAPI):
    from .seed import init_db

    init_db()
    log.info("Manatec platform ready", extra={"event": "startup"})
    yield


settings = get_settings()
app = FastAPI(
    title=settings.app_name,
    version="0.1.0",
    lifespan=lifespan,
    # Production: disable docs endpoints to avoid exposing API surface.
    docs_url=None if settings.app_env == "prod" else "/docs",
    redoc_url=None if settings.app_env == "prod" else "/redoc",
    openapi_url=None if settings.app_env == "prod" else "/openapi.json",
)


# ---------------------------------------------------------------------------
# Request size limit middleware
# ---------------------------------------------------------------------------
@app.middleware("http")
async def request_size_middleware(request: Request, call_next):
    content_length = request.headers.get("content-length")
    if content_length is not None:
        try:
            size = int(content_length)
        except ValueError:
            size = 0
        if size > settings.max_request_size:
            from fastapi.responses import JSONResponse

            return JSONResponse(
                status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                content={
                    "success": False,
                    "detail": "Request body too large",
                    "error": {
                        "code": "PAYLOAD_TOO_LARGE",
                        "message": "Request body exceeds the maximum allowed size.",
                        "retryable": False,
                    },
                    "meta": {
                        "request_id": getattr(
                            request.state, "request_id", uuid.uuid4().hex[:12]
                        ),
                        "version": "v1",
                    },
                },
            )
    return await call_next(request)


# ---------------------------------------------------------------------------
# Request timeout middleware (registered between the size limiter and the
# security headers so timed-out responses still get security headers).
# ---------------------------------------------------------------------------
@app.middleware("http")
async def request_timeout_middleware(request: Request, call_next):
    timeout = settings.request_timeout_seconds
    if not timeout or timeout <= 0:
        return await call_next(request)
    try:
        return await asyncio.wait_for(call_next(request), timeout=timeout)
    except TimeoutError:
        log.warning(
            "Request timed out after %ss: %s %s",
            timeout,
            request.method,
            request.url.path,
            extra={"event": "request_timeout", "request_id": getattr(request.state, "request_id", "")},
        )
        return envelope(
            request,
            status.HTTP_503_SERVICE_UNAVAILABLE,
            "Request timed out",
            code="UNAVAILABLE",
            retryable=True,
        )


# ---------------------------------------------------------------------------
# Security headers middleware (applied to every response, including early
# rejections such as 413 from the size limiter — registered last so it is the
# outermost layer).
# ---------------------------------------------------------------------------
@app.middleware("http")
async def security_headers_middleware(request: Request, call_next):
    response: Response = await call_next(request)

    # Prevent MIME-type sniffing.
    response.headers["X-Content-Type-Options"] = "nosniff"
    # Prevent clickjacking.
    response.headers["X-Frame-Options"] = "DENY"
    # Control referrer information.
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    # Restrict browser features.
    response.headers["Permissions-Policy"] = (
        "camera=(), microphone=(), geolocation=(), "
        "payment=(), usb=(), magnetometer=(), gyroscope=()"
    )
    # API versioning header.
    response.headers["X-API-Version"] = "v1"

    # HSTS only when HTTPS is enforced (production/staging).
    if settings.app_env in ("staging", "prod") or settings.force_https:
        response.headers["Strict-Transport-Security"] = (
            "max-age=31536000; includeSubDomains; preload"
        )

    # Content-Security-Policy: restrictive by default.
    response.headers["Content-Security-Policy"] = (
        "default-src 'self'; "
        "script-src 'self'; "
        "style-src 'self' 'unsafe-inline'; "
        "img-src 'self' data:; "
        "connect-src 'self'; "
        "frame-ancestors 'none';"
    )

    return response


# ---------------------------------------------------------------------------
# Request ID + timing middleware (registered last so it is the outermost layer
# and every response — including 413s — gets a request id and timing header).
# ---------------------------------------------------------------------------
@app.middleware("http")
async def request_id_middleware(request: Request, call_next):
    rid = request.headers.get("X-Request-ID") or uuid.uuid4().hex[:12]
    request.state.request_id = rid
    start = time.monotonic()
    response = await call_next(request)
    duration_ms = int((time.monotonic() - start) * 1000)
    response.headers["X-Request-ID"] = rid
    response.headers["Server-Timing"] = f"app;dur={duration_ms}"
    # Structured access log.
    log.info(
        "request",
        extra={
            "event": "request",
            "method": request.method,
            "path": request.url.path,
            "status_code": response.status_code,
            "duration_ms": duration_ms,
            "request_id": rid,
        },
    )
    return response


# ---------------------------------------------------------------------------
# Standard error envelope for every failure path
# ---------------------------------------------------------------------------
app.add_exception_handler(StarletteHTTPException, http_exception_handler)
app.add_exception_handler(RequestValidationError, validation_exception_handler)
app.add_exception_handler(Exception, unhandled_exception_handler)


# ---------------------------------------------------------------------------
# CORS: production lockdown
# ---------------------------------------------------------------------------
if settings.app_env in ("staging", "prod"):
    _ALLOW_ORIGINS = [
        o.strip()
        for o in settings.cors_allow_origins.split(",")
        if o.strip()
    ]
    _ALLOW_ORIGIN_REGEX = None
else:
    _DEV_ORIGINS = [
        "http://localhost:8099",
        "http://127.0.0.1:8099",
        "http://localhost:8081",
        "http://127.0.0.1:8081",
        "http://localhost:19000",
        "http://127.0.0.1:19000",
        "http://localhost:19006",
        "http://127.0.0.1:19006",
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    ]
    _EXTRA_ORIGINS = [
        o.strip()
        for o in os.getenv("CORS_ALLOW_ORIGINS", "").split(",")
        if o.strip()
    ]
    _ALLOW_ORIGINS = _DEV_ORIGINS + _EXTRA_ORIGINS
    _ALLOW_ORIGIN_REGEX = r"http://(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+)(:\d+)?"

app.add_middleware(
    CORSMiddleware,
    allow_origins=_ALLOW_ORIGINS,
    allow_origin_regex=_ALLOW_ORIGIN_REGEX,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=[
        "Accept",
        "Accept-Language",
        "Content-Language",
        "Content-Type",
        "Authorization",
        "X-Request-ID",
        "Idempotency-Key",
        "If-Match",
    ],
    expose_headers=["X-Request-ID", "X-API-Version", "Server-Timing"],
)


# ---------------------------------------------------------------------------
# Routers
# ---------------------------------------------------------------------------
API = "/api/v1"
for r in (
    admin,
    announcements,
    atp,
    audit,
    auth,
    attendance,
    analyzer,
    biometrics,
    bom,
    catalog,
    dashboard,
    directory,
    expenses,
    guests,
    helpdesk,
    holidays,
    imports,
    integration,
    inventory,
    leave,
    machines,
    notifications,
    overtime,
    procurement,
    production,
    quality,
    quotes,
    search,
    shifts,
    stores,
    tasks,
    training,
    visits,
):
    app.include_router(r.router, prefix=API)


@app.get("/health", tags=["monitoring"])
def health():
    return {"status": "ok", "app": settings.app_name, "version": app.version, "env": settings.app_env}


@app.get("/ready", tags=["monitoring"])
def ready():
    """Readiness probe: database reachable and migrations at head."""
    from sqlalchemy import text

    from .db import SessionLocal

    try:
        with SessionLocal() as db:
            db.execute(text("SELECT 1"))
            version = db.scalar(
                text("SELECT version_num FROM alembic_version ORDER BY version_num DESC LIMIT 1")
            )
    except Exception:
        log.exception("Readiness check failed")
        return JSONResponse(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            content={"status": "not_ready", "db": "unavailable"},
        )

    from alembic.config import Config as AlembicConfig
    from alembic.script import ScriptDirectory

    ini_path = Path(__file__).resolve().parent.parent / "alembic.ini"
    head = ScriptDirectory.from_config(AlembicConfig(str(ini_path))).get_current_head()
    if version != head:
        return JSONResponse(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            content={"status": "not_ready", "db": "ok", "migration": version, "expected": head},
        )
    return {"status": "ready", "db": "ok", "migration": version, "env": settings.app_env}


@app.get("/", tags=["monitoring"])
def root():
    return {"app": settings.app_name, "docs": "/docs", "health": "/health"}