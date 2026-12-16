"""HR self-service bundle: directory, expenses, overtime and helpdesk."""
from __future__ import annotations

from datetime import date, timedelta

from app.main import app
from fastapi.testclient import TestClient


def _login(client: TestClient, username: str, password: str = "testpass123") -> dict:
    r = client.post("/api/v1/auth/login", data={"username": username, "password": password})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def test_directory_lists_employees_with_department():
    with TestClient(app) as client:
        headers = _login(client, "operator")
        rows = client.get("/api/v1/directory", headers=headers, params={"q": "Arun"}).json()
        assert rows, "expected at least one directory match"
        row = rows[0]
        assert row["code"] and row["name"]
        assert "department_name" in row

        all_rows = client.get("/api/v1/directory", headers=headers).json()
        assert len(all_rows) >= len(rows)


def test_expense_claim_approval():
    with TestClient(app) as client:
        op = _login(client, "operator")
        created = client.post("/api/v1/expenses", headers=op, json={
            "category": "travel",
            "amount": 245.5,
            "expense_date": (date.today() - timedelta(days=1)).isoformat(),
            "description": "Cab to supplier site",
        })
        assert created.status_code == 201, created.text
        claim = created.json()
        assert claim["status"] == "pending" and claim["claim_no"].startswith("EXP")

        mgr = _login(client, "manager")
        approvals = client.get("/api/v1/expenses/approvals", headers=mgr).json()
        assert any(c["id"] == claim["id"] for c in approvals)

        approved = client.post(f"/api/v1/expenses/{claim['id']}/approve",
                               headers=mgr, json={"note": "ok"})
        assert approved.status_code == 200, approved.text
        assert approved.json()["status"] == "approved"

        mine = client.get("/api/v1/expenses/me", headers=op).json()
        assert any(c["id"] == claim["id"] and c["status"] == "approved" for c in mine)

        # bad payloads are rejected
        assert client.post("/api/v1/expenses", headers=op, json={
            "category": "travel", "amount": 0, "expense_date": date.today().isoformat(),
            "description": "x"}).status_code == 422


def test_department_head_approves_without_company_grant():
    """A SUP who heads the department decides their team's claims; a peer cannot."""
    with TestClient(app) as client:
        op = _login(client, "operator")
        created = client.post("/api/v1/expenses", headers=op, json={
            "category": "food",
            "amount": 180,
            "expense_date": date.today().isoformat(),
            "description": "Team lunch on the floor",
        })
        assert created.status_code == 201, created.text
        claim = created.json()

        # The applicant cannot approve their own claim.
        assert client.post(f"/api/v1/expenses/{claim['id']}/approve",
                           headers=op, json={"note": ""}).status_code == 403

        sup = _login(client, "prod_sup")
        approvals = client.get("/api/v1/expenses/approvals", headers=sup).json()
        assert any(c["id"] == claim["id"] for c in approvals)

        approved = client.post(f"/api/v1/expenses/{claim['id']}/approve",
                               headers=sup, json={"note": "ok"})
        assert approved.status_code == 200, approved.text
        assert approved.json()["status"] == "approved"


def test_overtime_approval_feeds_attendance():
    with TestClient(app) as client:
        op = _login(client, "operator")
        work_date = (date.today() - timedelta(days=1)).isoformat()
        created = client.post("/api/v1/overtime", headers=op, json={
            "work_date": work_date, "minutes": 90, "reason": "Breakdown recovery"})
        assert created.status_code == 201, created.text
        req = created.json()
        assert req["status"] == "pending" and req["req_no"].startswith("OT")

        mgr = _login(client, "manager")
        approved = client.post(f"/api/v1/overtime/{req['id']}/approve", headers=mgr,
                               json={"note": "approved"})
        assert approved.status_code == 200, approved.text
        assert approved.json()["status"] == "approved"

        me = client.get("/api/v1/overtime/me", headers=op).json()
        assert any(r["id"] == req["id"] and r["status"] == "approved" for r in me)

        too_little = client.post("/api/v1/overtime", headers=op, json={
            "work_date": work_date, "minutes": 5, "reason": "x"})
        assert too_little.status_code == 422


def test_helpdesk_ticket_lifecycle():
    with TestClient(app) as client:
        op = _login(client, "operator")
        created = client.post("/api/v1/helpdesk", headers=op, json={
            "category": "it", "subject": "Laptop will not boot",
            "description": "Shows a black screen after power-on", "priority": "high"})
        assert created.status_code == 201, created.text
        ticket = created.json()
        assert ticket["status"] == "open" and ticket["ticket_no"].startswith("HD")

        mgr = _login(client, "manager")
        queue = client.get("/api/v1/helpdesk/queue", headers=mgr).json()
        assert any(t["id"] == ticket["id"] for t in queue)

        # a non-handler cannot open the queue
        assert client.get("/api/v1/helpdesk/queue", headers=op).status_code == 403

        started = client.post(f"/api/v1/helpdesk/{ticket['id']}/start", headers=mgr)
        assert started.status_code == 200 and started.json()["status"] == "in_progress"

        resolved = client.post(f"/api/v1/helpdesk/{ticket['id']}/resolve", headers=mgr,
                               json={"resolution": "Battery connector reseated"})
        assert resolved.status_code == 200 and resolved.json()["status"] == "resolved"

        closed = client.post(f"/api/v1/helpdesk/{ticket['id']}/close", headers=op)
        assert closed.status_code == 200 and closed.json()["status"] == "closed"
