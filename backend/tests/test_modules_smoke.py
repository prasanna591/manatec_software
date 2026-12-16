"""End-to-end smoke tests across *every* API router.

For each route it asserts:
  1. an unauthenticated call is rejected (401), and
  2. an authenticated admin call never returns a 5xx (server error).

This is a crash/authorization smoke layer, not a business-rule suite: existing
test files (test_hr_features.py, test_self_service.py, test_phase1.py,
test_shifts_biometrics.py) cover behavior in depth. Together they exercise
every module end-to-end.
"""
from __future__ import annotations

import re
from typing import Iterable

from app.main import app
from fastapi.testclient import TestClient

SKIP_PATHS = {
    "/",
    "/health",
    "/ready",
    "/docs",
    "/docs/oauth2-redirect",
    "/openapi.json",
    "/redoc",
}

# Auth routes are covered in depth by test_phase1.py; exclude from generic loop.
SKIP_PREFIXES = ("/api/v1/auth/",)


def _login(client: TestClient, username: str, password: str = "testpass123") -> str:
    r = client.post(
        "/api/v1/auth/login",
        data={"username": username, "password": password},
    )
    assert r.status_code == 200, r.text
    return r.json()["access_token"]


def _route_specs() -> Iterable[tuple[str, str]]:
    """Yield (method, path) for every non-doc API route, path params replaced by 1."""
    seen: set[tuple[str, str]] = set()
    for route in app.routes:
        path = getattr(route, "path", "")
        if not path or path in SKIP_PATHS or path.startswith(SKIP_PREFIXES):
            continue
        methods = getattr(route, "methods", None) or set()
        method = next((m for m in sorted(methods) if m != "HEAD"), None)
        if not method:
            continue
        clean = re.sub(r"\{[^}]+\}", "1", path)
        key = (method, clean)
        if key not in seen:
            seen.add(key)
            yield key


def _all_specs() -> list[tuple[str, str]]:
    return sorted(_route_specs())


def _call(client: TestClient, method: str, path: str, headers: dict | None = None):
    kwargs = dict(headers=headers) if headers else {}
    if method == "GET":
        return client.get(path, **kwargs)
    if method == "DELETE":
        return client.delete(path, **kwargs)
    if method == "PUT":
        return client.put(path, json={}, **kwargs)
    if method == "PATCH":
        return client.patch(path, json={}, **kwargs)
    return client.post(path, json={}, **kwargs)


def test_every_route_requires_authentication():
    with TestClient(app) as client:
        failures = []
        for method, path in _all_specs():
            r = _call(client, method, path)
            if r.status_code not in (401, 403):
                failures.append((method, path, r.status_code))
        assert not failures, f"routes not protected: {failures[:20]}"


def test_every_route_returns_no_server_error_as_admin():
    with TestClient(app) as client:
        token = _login(client, "admin", "admin123")
        headers = {"Authorization": f"Bearer {token}"}
        failures = []
        for method, path in _all_specs():
            r = _call(client, method, path, headers=headers)
            if r.status_code >= 500:
                failures.append((method, path, r.status_code, r.text[:200]))
        assert not failures, f"server errors: {failures[:20]}"


def test_fixture_roles_can_reach_their_own_scope():
    """Each fixture employee can at least read /me and the directory without 5xx."""
    roles = [
        "manager", "commercial", "planner", "operator", "prod_sup", "stores",
        "purchase", "logistics", "quality", "engineer", "hr",
    ]
    with TestClient(app) as client:
        for role in roles:
            token = _login(client, role)
            headers = {"Authorization": f"Bearer {token}"}
            r = client.get("/api/v1/auth/me", headers=headers)
            assert r.status_code == 200, (role, r.status_code, r.text)
            assert r.json()["username"] == role
            # The directory is world-readable (Directory:view for every role).
            r = client.get("/api/v1/directory", headers=headers)
            assert r.status_code == 200, (role, "directory", r.status_code, r.text)
