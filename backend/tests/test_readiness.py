import asyncio

from fastapi.testclient import TestClient

from app import main as main_module
from app.main import app


def test_ready_ok():
    with TestClient(app) as client:
        r = client.get("/ready")
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["status"] == "ready"
        assert body["db"] == "ok"
        assert body["migration"]


def test_request_timeout_returns_503_envelope(monkeypatch):
    @app.get("/_slow_probe")
    async def _slow():
        await asyncio.sleep(1)
        return {"ok": True}

    try:
        monkeypatch.setattr(main_module.settings, "request_timeout_seconds", 0.05)
        with TestClient(app) as client:
            r = client.get("/_slow_probe")
            assert r.status_code == 503, r.text
            assert r.json()["error"]["code"] == "UNAVAILABLE"
            assert r.json()["error"]["retryable"] is True
            # Security + request-id headers still applied by outer middleware.
            assert r.headers.get("x-content-type-options") == "nosniff"
            assert r.headers.get("x-request-id")
    finally:
        app.routes[:] = [route for route in app.routes if getattr(route, "path", "") != "/_slow_probe"]
