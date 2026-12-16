"""Pytest bootstrap.

Configures a throwaway DB + secret BEFORE the app imports settings, then
creates the fixture users the suite logs in as. Application code contains no
demo seeding: production startup (``app.seed.init_db``) only creates structural
reference data (roles, departments, shifts, holidays, bootstrap admin).
The people below exist only inside this test database.
"""
import os
import sys
import tempfile

# configure a throwaway DB + secret before the app imports settings
_tmp = tempfile.mkdtemp()
os.environ.setdefault("DATABASE_URL", f"sqlite:///{_tmp}/test.db")
os.environ.setdefault("JWT_SECRET", "test-secret")

BACKEND = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if BACKEND not in sys.path:
    sys.path.insert(0, BACKEND)

import pytest  # noqa: E402

TEST_PASSWORD = "testpass123"

# (department code, role code, username, name) — copied from the shapes the
# workflows need: a manager, dept head (prod_sup), operator, HR officer, etc.
FIXTURE_USERS = [
    ("MGMT", "MGMT", "manager", "Meena Manager"),
    ("COMM", "COMM", "commercial", "Karthik Commercial"),
    ("PLAN", "PLNR", "planner", "Priya Planner"),
    ("PROD", "OPER", "operator", "Arun Operator"),
    ("PROD", "SUP", "prod_sup", "Suresh Supervisor"),
    ("STOR", "STORE", "stores", "Divya Stores"),
    ("PURC", "PUR", "purchase", "Ravi Purchase"),
    ("LOGI", "LOG", "logistics", "Lakshmi Logistics"),
    ("QUAL", "QINSP", "quality", "Ganesh Quality"),
    ("ENGI", "ENG", "engineer", "Nithya Engineer"),
    ("HRAD", "HR", "hr", "Anjali HR"),
]


@pytest.fixture(scope="session", autouse=True)
def _fixture_users():
    """Run the app lifespan (structural seed), then add test-only users."""
    from fastapi.testclient import TestClient

    from app.main import app

    # Entering the client runs lifespan -> init_db() (migrations + structural seed).
    with TestClient(app):
        pass

    from sqlalchemy import select

    from app.db import SessionLocal
    from app.models import Department, Employee, Role, User
    from app.security import hash_password
    from app.seed import seed_hr

    with SessionLocal() as db:
        dept_by_code = {d.code: d for d in db.scalars(select(Department)).all()}
        role_by_code = {r.code: r for r in db.scalars(select(Role)).all()}
        for dept_code, role_code, username, name in FIXTURE_USERS:
            if db.scalar(select(User).where(User.username == username)):
                continue
            emp = Employee(
                code=f"EMP{username.upper()[:4]}",
                name=name,
                department_id=dept_by_code[dept_code].id,
            )
            db.add(emp)
            db.flush()
            db.add(
                User(
                    username=username,
                    password_hash=hash_password(TEST_PASSWORD),
                    employee_id=emp.id,
                    role_id=role_by_code[role_code].id,
                )
            )
        db.commit()
        # Department heads + leave balances for the fixture employees.
        seed_hr(db)
    yield
