"""Coverage for the mobile HR feature set: holidays, working-day leave,
attendance summary, self shift schedule and punch regularization."""
from __future__ import annotations

from datetime import date

from app.main import app
from fastapi.testclient import TestClient


def _login(client: TestClient, username: str, password: str = "testpass123") -> str:
    r = client.post("/api/v1/auth/login", data={"username": username, "password": password})
    assert r.status_code == 200, r.text
    return r.json()["access_token"]


def _h(token: str) -> dict:
    return {"Authorization": f"Bearer {token}"}


def _admin(client: TestClient) -> dict:
    r = client.post("/api/v1/auth/login", data={"username": "admin", "password": "admin123"})
    assert r.status_code == 200, r.text
    return _h(r.json()["access_token"])


def test_holidays_crud_and_seed():
    with TestClient(app) as client:
        headers = _admin(client)
        seeded = client.get("/api/v1/holidays", headers=headers).json()
        assert seeded, "expected seeded holidays"

        created = client.post("/api/v1/holidays", headers=headers, json={
            "name": "Test Holiday", "date": "2031-01-02", "kind": "optional", "note": "qa"})
        assert created.status_code == 201, created.text
        hid = created.json()["id"]

        listed = client.get("/api/v1/holidays", headers=headers, params={"year": 2031}).json()
        assert any(h["id"] == hid for h in listed)

        dup = client.post("/api/v1/holidays", headers=headers, json={
            "name": "Clash", "date": "2031-01-02", "kind": "public"})
        assert dup.status_code == 409, dup.text

        assert client.delete(f"/api/v1/holidays/{hid}", headers=headers).status_code == 204


def test_leave_counts_working_days_and_can_be_cancelled():
    with TestClient(app) as client:
        headers = _admin(client)
        # Mon 2027-03-01 → Sun 2027-03-07: Sunday is excluded → 6 working days.
        r = client.post("/api/v1/leave/apply", headers=headers, json={
            "leave_type": "casual", "from_date": "2027-03-01", "to_date": "2027-03-07",
            "reason": "family function"})
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["days"] == 6, body
        lid = body["id"]

        cancelled = client.post(f"/api/v1/leave/{lid}/cancel", headers=headers)
        assert cancelled.status_code == 200, cancelled.text
        assert cancelled.json()["status"] == "cancelled"

        # Cancelling twice is a conflict, not a silent success.
        assert client.post(f"/api/v1/leave/{lid}/cancel", headers=headers).status_code == 409


def test_attendance_summary_and_my_schedule():
    with TestClient(app) as client:
        headers = _admin(client)
        summary = client.get("/api/v1/attendance/summary", headers=headers,
                             params={"month": "2026-12"})
        assert summary.status_code == 200, summary.text
        data = summary.json()
        assert data["month"] == "2026-12"
        assert data["working_days"] >= 1
        assert isinstance(data["holidays"], list)

        sched = client.get("/api/v1/shifts/me", headers=headers, params={"days": 7})
        assert sched.status_code == 200, sched.text
        days = sched.json()["days"]
        assert len(days) == 7
        assert days[0]["date"] == date.today().isoformat()
        assert all("is_holiday" in d and "shift" in d for d in days)


def test_regularization_approval_updates_attendance():
    with TestClient(app) as client:
        op = _h(_login(client, "operator"))
        created = client.post("/api/v1/attendance/regularize", headers=op, json={
            "work_date": "2026-12-01", "check_in": "09:05", "check_out": "18:10",
            "reason": "Forgot to punch on the biometric device"})
        assert created.status_code == 201, created.text
        reg_id = created.json()["id"]
        assert created.json()["status"] == "pending"

        mine = client.get("/api/v1/attendance/regularizations", headers=op).json()
        assert any(r["id"] == reg_id for r in mine["mine"])

        mgr = _h(_login(client, "manager"))
        approvals = client.get("/api/v1/attendance/regularizations", headers=mgr).json()
        assert any(r["id"] == reg_id for r in approvals["approvals"])

        approved = client.post(f"/api/v1/attendance/regularizations/{reg_id}/approve",
                               headers=mgr, json={"note": "ok"})
        assert approved.status_code == 200, approved.text
        assert approved.json()["status"] == "approved"

        me = client.get("/api/v1/attendance/me", headers=op,
                        params={"from_date": "2026-12-01", "to_date": "2026-12-01"}).json()
        row = next(r for r in me if r["work_date"] == "2026-12-01")
        assert row["check_in"] and row["check_out"]
        assert row["status"] == "present"
