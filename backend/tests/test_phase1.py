"""Phase 1 smoke tests for the HR + common employee scope.

Covers auth, notifications, health, and the unknown-route error envelope.
Modules outside HR/common (stores, production, dashboard, etc.) are intentionally
out of scope for this build and have no tests here.
"""
from __future__ import annotations

from app.main import app
from fastapi.testclient import TestClient


def _login(client: TestClient, username: str, password: str) -> dict:
    r = client.post("/api/v1/auth/login", data={"username": username, "password": password})
    assert r.status_code == 200, r.text
    return r.json()


def test_health():
    with TestClient(app) as client:
        r = client.get("/health")
        assert r.status_code == 200
        assert r.json()["status"] == "ok"


def test_login_and_me_and_permissions():
    with TestClient(app) as client:
        auth = _login(client, "admin", "admin123")
        assert auth["user"]["role"] == "ADMIN"
        token = auth["access_token"]

        me = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {token}"})
        assert me.status_code == 200
        assert "Admin:create" in me.json()["permissions"]


def test_unknown_route_wraps_404_in_envelope_and_unicodes_request_id():
    with TestClient(app) as client:
        r = client.post(
            "/api/v1/nope",
            json={},
            headers={"Authorization": f"Bearer {_login(client, 'admin', 'admin123')['access_token']}"},
        )
        assert r.status_code == 404
        body = r.json()
        assert body["error"]["code"] == "NOT_FOUND"
        assert r.headers.get("X-Request-ID")


def test_notifications_unread_and_mark_read():
    with TestClient(app) as client:
        token = _login(client, "admin", "admin123")["access_token"]
        h = {"Authorization": f"Bearer {token}"}
        assert client.get("/api/v1/notifications/unread-count", headers=h).json()["unread"] >= 1
        note = client.get("/api/v1/notifications/my", headers=h).json()[0]
        assert client.post(f"/api/v1/notifications/{note['id']}/read", headers=h).status_code == 200


# --- AGENT.md §3 · token lifetime, rotation, revocation ---------------------


def test_refresh_rotates_and_detects_reuse():
    with TestClient(app) as client:
        auth = _login(client, "manager", "testpass123")
        old_refresh = auth["refresh_token"]

        rotated = client.post("/api/v1/auth/refresh", json={"refresh_token": old_refresh})
        assert rotated.status_code == 200, rotated.text
        body = rotated.json()
        assert body["access_token"] and body["refresh_token"]
        assert body["refresh_token"] != old_refresh

        # Replaying the retired token is theft: 401 and the whole family dies.
        reuse = client.post("/api/v1/auth/refresh", json={"refresh_token": old_refresh})
        assert reuse.status_code == 401, reuse.text

        # The newly issued token was revoked by reuse detection too.
        after = client.post("/api/v1/auth/refresh", json={"refresh_token": body["refresh_token"]})
        assert after.status_code == 401, after.text


def test_refresh_token_cannot_authenticate_as_access():
    with TestClient(app) as client:
        auth = _login(client, "manager", "testpass123")
        r = client.get(
            "/api/v1/auth/me",
            headers={"Authorization": f"Bearer {auth['refresh_token']}"},
        )
        assert r.status_code == 401, r.text


def test_refresh_cookie_flow():
    """Browser clients refresh from the HttpOnly cookie without a body token."""
    with TestClient(app) as client:
        login_res = client.post(
            "/api/v1/auth/login",
            data={"username": "manager", "password": "testpass123"},
        )
        assert login_res.status_code == 200, login_res.text
        set_cookie = login_res.headers.get("set-cookie", "")
        assert "manatec_refresh=" in set_cookie
        assert "HttpOnly" in set_cookie

        refreshed = client.post("/api/v1/auth/refresh", json={})
        assert refreshed.status_code == 200, refreshed.text
        assert refreshed.json()["access_token"]
        assert "manatec_refresh=" in refreshed.headers.get("set-cookie", "")

        out = client.post("/api/v1/auth/logout", json={})
        assert out.status_code == 200, out.text
        assert client.post("/api/v1/auth/refresh", json={}).status_code == 401


def test_sessions_list_and_logout_all():
    with TestClient(app) as client:
        first = _login(client, "manager", "testpass123")
        second = _login(client, "manager", "testpass123")

        h = {"Authorization": f"Bearer {second['access_token']}"}
        listed = client.get("/api/v1/auth/sessions", headers=h)
        assert listed.status_code == 200, listed.text
        active = [s for s in listed.json()["items"] if s["active"]]
        assert len(active) >= 2
        assert all("created_at" in s and "expires_at" in s for s in active)

        out = client.post("/api/v1/auth/logout-all", headers=h)
        assert out.status_code == 200, out.text
        assert out.json()["revoked"] >= 2

        for token in (first["refresh_token"], second["refresh_token"]):
            assert client.post("/api/v1/auth/refresh", json={"refresh_token": token}).status_code == 401


def test_logout_revokes_single_session():
    with TestClient(app) as client:
        auth = _login(client, "manager", "testpass123")
        out = client.post("/api/v1/auth/logout", json={"refresh_token": auth["refresh_token"]})
        assert out.status_code == 200, out.text
        again = client.post("/api/v1/auth/refresh", json={"refresh_token": auth["refresh_token"]})
        assert again.status_code == 401, again.text


def test_access_token_lifetime_is_short():
    """AGENT.md §3: access 15-30 min, not the old 8 h."""
    import jwt
    from app.config import get_settings

    with TestClient(app) as client:
        auth = _login(client, "manager", "testpass123")
        cfg = get_settings()
        claims = jwt.decode(auth["access_token"], cfg.jwt_secret, algorithms=[cfg.jwt_algorithm])
        assert claims["type"] == "access"
        assert claims["exp"] - claims["iat"] == cfg.access_token_minutes * 60
        assert cfg.access_token_minutes <= 30
