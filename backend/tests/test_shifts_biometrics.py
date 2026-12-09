"""Regression coverage for shifts, biometric punches and attendance fixes."""
from __future__ import annotations

from app.main import app
from fastapi.testclient import TestClient


def _auth(client: TestClient) -> dict[str, str]:
    res = client.post("/api/v1/auth/login", data={"username": "admin", "password": "admin123"})
    assert res.status_code == 200, res.text
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


def test_shift_routes_and_validation():
    with TestClient(app) as client:
        headers = _auth(client)
        assignments = client.get("/api/v1/shifts/assignments", headers=headers)
        assert assignments.status_code == 200, assignments.text

        shifts = client.get("/api/v1/shifts", headers=headers).json()
        night = next(s for s in shifts if s["code"] == "NIGHT")
        bad_time = client.post(
            "/api/v1/shifts",
            headers=headers,
            json={**{k: night[k] for k in (
                "code", "name", "is_night_shift", "grace_late_minutes",
                "grace_early_out_minutes", "overtime_threshold_minutes",
                "applies_mon", "applies_tue", "applies_wed", "applies_thu",
                "applies_fri", "applies_sat", "applies_sun", "active",
            )}, "code": "BAD", "start_time": "25:99", "end_time": night["end_time"]},
        )
        assert bad_time.status_code == 422, bad_time.text

        bad_window = client.post(
            "/api/v1/shifts/assignments",
            headers=headers,
            json={"employee_id": 1, "shift_id": night["id"],
                  "effective_from": "2026-12-02", "effective_to": "2026-12-01"},
        )
        assert bad_window.status_code == 422, bad_window.text


def test_punch_validation_and_audit_actor():
    with TestClient(app) as client:
        headers = _auth(client)
        employees = client.get("/api/v1/admin/employees", headers=headers).json()
        emp = next(e for e in employees if e["code"] == "ADM001")

        bad_type = client.post(
            "/api/v1/biometrics/punch", headers=headers,
            json={"employee_code": emp["code"], "punch_at": "2026-11-30T09:00:00Z",
                  "punch_type": "BREAK"},
        )
        assert bad_type.status_code == 422, bad_type.text

        bad_date = client.get(
            f"/api/v1/biometrics/attendance/{emp['id']}", headers=headers,
            params={"from_date": "yesterday"},
        )
        assert bad_date.status_code == 422, bad_date.text

        punch = client.post(
            "/api/v1/biometrics/punch", headers=headers,
            json={"employee_code": emp["code"], "punch_at": "2026-11-30T09:00:00Z",
                  "punch_type": "in"},
        )
        assert punch.status_code == 201, punch.text
        assert punch.json()["punch_type"] == "IN"

        audit = client.get("/api/v1/audit", headers=headers,
                           params={"entity_type": "attendance", "actor": "admin"}).json()
        assert any(row["action"] == "attendance_in" for row in audit), audit


def test_night_shift_after_midnight_maps_to_previous_work_date():
    with TestClient(app) as client:
        headers = _auth(client)
        employees = client.get("/api/v1/admin/employees", headers=headers).json()
        emp = next(e for e in employees if e["code"] == "ADM001")
        shifts = client.get("/api/v1/shifts", headers=headers).json()
        night = next(s for s in shifts if s["code"] == "NIGHT")

        assignment = client.post(
            "/api/v1/shifts/assignments", headers=headers,
            json={"employee_id": emp["id"], "shift_id": night["id"],
                  "effective_from": "2026-11-01"},
        )
        assert assignment.status_code == 201, assignment.text

        # Punch times are supplied as plant-local (IST, +05:30): 01:00 and 05:00
        # on 1 Dec belong to the night shift that started 22:00 on 30 Nov.
        for when, punch_type in (
            ("2026-12-01T01:00:00+05:30", "IN"),
            ("2026-12-01T05:00:00+05:30", "OUT"),
        ):
            res = client.post(
                "/api/v1/biometrics/punch", headers=headers,
                json={"employee_code": emp["code"], "punch_at": when,
                      "punch_type": punch_type},
            )
            assert res.status_code == 201, res.text

        rows = client.get(
            f"/api/v1/biometrics/attendance/{emp['id']}", headers=headers,
            params={"from_date": "2026-11-29", "to_date": "2026-12-02"},
        ).json()
        row = next(r for r in rows if r["work_date"] == "2026-11-30")
        # Stored UTC: 01:00 IST == 2026-11-30T19:30Z.
        assert row["check_in"].startswith("2026-11-30T19:30:00"), row
        assert row["minutes"] == 240, row
        # Shift window converted from plant-local to UTC: 22:00 IST -> 16:30Z.
        assert row["scheduled_in"].startswith("2026-11-30T16:30:00"), row


def test_day_shift_times_are_interpreted_as_plant_local_not_utc():
    """A 09:00–18:00 IST shift must not be treated as 09:00–18:00 UTC.

    Guards the regression where the shift window was built in UTC, marking every
    on-time day-shift worker as ~5h30m early on checkout.
    """
    with TestClient(app) as client:
        headers = _auth(client)
        employees = client.get("/api/v1/admin/employees", headers=headers).json()
        emp = next(e for e in employees if e["code"] != "ADM001")
        shifts = client.get("/api/v1/shifts", headers=headers).json()
        gen = next(s for s in shifts if s["code"] == "GEN")

        assignment = client.post(
            "/api/v1/shifts/assignments", headers=headers,
            json={"employee_id": emp["id"], "shift_id": gen["id"],
                  "effective_from": "2026-11-01"},
        )
        assert assignment.status_code == 201, assignment.text

        for when, punch_type in (
            ("2026-12-01T09:00:00+05:30", "IN"),
            ("2026-12-01T18:00:00+05:30", "OUT"),
        ):
            res = client.post(
                "/api/v1/biometrics/punch", headers=headers,
                json={"employee_code": emp["code"], "punch_at": when,
                      "punch_type": punch_type},
            )
            assert res.status_code == 201, res.text

        rows = client.get(
            f"/api/v1/biometrics/attendance/{emp['id']}", headers=headers,
            params={"from_date": "2026-12-01", "to_date": "2026-12-01"},
        ).json()
        row = next(r for r in rows if r["work_date"] == "2026-12-01")
        assert row["late_minutes"] == 0, row
        assert row["early_out_minutes"] == 0, row
        assert row["overtime_minutes"] == 0, row
        assert row["minutes"] == 540, row
