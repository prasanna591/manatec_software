"""HR common-app tests: attendance, leave (2-step approval)."""
from __future__ import annotations

from app.main import app
from fastapi.testclient import TestClient


def _login(client: TestClient, username: str, password: str = "demo123") -> str:
    r = client.post("/api/v1/auth/login", data={"username": username, "password": password})
    assert r.status_code == 200, r.text
    return r.json()["access_token"]


def _h(token: str) -> dict:
    return {"Authorization": f"Bearer {token}"}


def test_attendance_checkin_checkout_and_roster():
    with TestClient(app) as client:
        op = _login(client, "operator")
        r = client.post("/api/v1/attendance/check-in", headers=_h(op))
        assert r.status_code in (200, 409)  # 409 when demo seed already checked in
        today = client.get("/api/v1/attendance/today", headers=_h(op)).json()
        assert today["status"] in ("present", "checked_out")

        # check-out must resolve the shift without a NameError (regression guard)
        r = client.post("/api/v1/attendance/check-out", headers=_h(op))
        assert r.status_code == 200, r.text
        assert r.json()["check_out"] is not None
        me = client.get("/api/v1/attendance/me", headers=_h(op)).json()
        assert len(me) >= 1

        roster = client.get("/api/v1/attendance/roster", headers=_h(_login(client, "manager"))).json()
        assert roster["rows"] and all("attendance" in row for row in roster["rows"])

        # operator is not a dept head → 403 on roster
        r = client.get("/api/v1/attendance/roster", headers=_h(op))
        assert r.status_code == 403


def test_leave_two_step_approval_updates_balance():
    with TestClient(app) as client:
        op = _login(client, "operator")
        bal_before = {b["leave_type"]: b["used"] for b in
                      client.get("/api/v1/leave/balances", headers=_h(op)).json()["items"]}

        r = client.post("/api/v1/leave/apply", headers=_h(op), json={
            "leave_type": "sick", "from_date": "2026-11-02", "to_date": "2026-11-02",
            "reason": "fever"})
        assert r.status_code == 200, r.text
        lid = r.json()["id"]
        assert r.json()["status"] == "pending_dept"

        # step 1: department head (Suresh SUP over PROD) approves → pending_hr
        sup = _login(client, "prod_sup")
        r = client.post(f"/api/v1/leave/{lid}/approve", headers=_h(sup), json={"note": ""})
        assert r.json()["status"] == "pending_hr"

        # step 2: HR approves → done + balance consumed
        hr = _login(client, "hr")
        open_approvals = client.get("/api/v1/leave/approvals", headers=_h(hr)).json()
        assert any(x["id"] == lid for x in open_approvals)
        r = client.post(f"/api/v1/leave/{lid}/approve", headers=_h(hr), json={"note": "ok"})
        assert r.json()["status"] == "approved"
        bal_after = {b["leave_type"]: b["used"] for b in
                     client.get("/api/v1/leave/balances", headers=_h(op)).json()["items"]}
        assert bal_after["sick"] == bal_before["sick"] + 1

        # operator (not an approver) cannot approve anyone
        r = client.post(f"/api/v1/leave/{lid}/reject", headers=_h(op), json={"note": ""})
        assert r.status_code in (403, 409)  # 409 if already settled above
