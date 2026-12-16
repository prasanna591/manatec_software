"""Idempotent seed: roles, FRS 5.2 permission matrix, departments, bootstrap admin.

Run automatically on startup and via `python -m app.seed`.
"""
from __future__ import annotations

from pathlib import Path

from sqlalchemy import select
from sqlalchemy.orm import Session

from .db import SessionLocal
from .models import Department, Employee, Permission, Role, Shift, User
from .security import hash_password
from .services import notify

ACTION = {"R": "view", "C": "create", "E": "edit", "A": "approve", "X": "export", "D": "delete"}

DEPARTMENTS = [
    ("MGMT", "Management"),
    ("COMM", "Commercial"),
    ("PLAN", "Planning"),
    ("PROD", "Production"),
    ("STOR", "Stores / Inventory"),
    ("PURC", "Purchase / Procurement"),
    ("LOGI", "Logistics / Dispatch"),
    ("QUAL", "Quality"),
    ("ENGI", "Engineering / R&D"),
    ("HRAD", "HR / Admin"),
]

ROLES = {
    "ADMIN": "Platform Administrator",
    "MGMT": "Management",
    "DH": "Department Head / Manager",
    "SUP": "Supervisor",
    "PLNR": "Planner",
    "OPER": "Production Operator",
    "STORE": "Stores Operator",
    "STK": "Stock Counter",
    "PUR": "Purchase Officer",
    "LOG": "Logistics / Dispatcher",
    "QINSP": "Quality Inspector",
    "ENG": "Engineer / Design",
    "COMM": "Commercial / Sales Officer",
    "HR": "HR / Admin Officer",
    "ACC": "Accounts",
    "ROBOT": "Robot system account",
}

# FRS 5.2 default permission matrix, verbatim. Columns: MGMT DH SUP PLNR OPER STORE PUR LOG QINSP ENG COMM HR ACC
_MATRIX: dict[str, list[str]] = {
    "Home":         ["RC", "RC", "RC", "RC", "RC", "RC", "RC", "RC", "RC", "RC", "RC", "RC", "R"],
    "Dashboard":    ["RX", "RX", "R",  "R",  "R",  "R",  "R",  "R",  "R",  "R",  "R",  "R",  "R"],
    "Orders":       ["RX", "R",  "R",  "RCE","R",  "R",  "R",  "R",  "R",  "R",  "RCE","R",  "R"],
    "Orders.Intel": ["R",  "R",  "-",  "R",  "-",  "-",  "R",  "-",  "-",  "-",  "R",  "-",  "-"],
    "Planning":     ["R",  "RCEA","RCE","RCE","-",  "R",  "R",  "R",  "-",  "-",  "-",  "-",  "-"],
    "Production":   ["R",  "RX", "RCE","RC", "CE", "R",  "R",  "R",  "R",  "RCE","R",  "-",  "-"],
    "Machines":     ["R",  "R",  "RCE","R",  "CE", "-",  "-",  "-",  "-",  "-",  "-",  "-",  "-"],
    "Inventory":    ["RX", "RX", "R",  "R",  "R",  "RCE","RCE","R",  "R",  "R",  "R",  "-",  "R"],
    "MaterialReq":  ["R",  "RA", "RCEA","RC", "C",  "RCEA","R",  "-",  "-",  "RC", "RC", "-",  "-"],
    "Purchase":     ["RX", "RA", "R",  "R",  "-",  "R",  "RCEA","-",  "-",  "-",  "R",  "-",  "-"],
    "PurchaseReq":  ["R",  "R",  "R",  "RC", "-",  "RC", "RCA","-",  "-",  "RC", "RC", "-",  "-"],
    "Logistics":    ["R",  "RA", "RCE","R",  "-",  "R",  "-",  "RCEA","-",  "-",  "-",  "-",  "-"],
    "Quality":      ["R",  "RX", "R",  "R",  "R",  "R",  "R",  "R",  "RCEA","R",  "-",  "-",  "-"],
    "Engineering":  ["R",  "R",  "R",  "R",  "-",  "-",  "-",  "-",  "-",  "RCEA","-",  "-",  "-"],
    "Quotations":   ["R",  "RA", "-",  "R",  "-",  "-",  "-",  "-",  "-",  "R",  "RCE","-",  "-"],
    "Customers":    ["R",  "R",  "-",  "R",  "-",  "-",  "-",  "-",  "-",  "-",  "RCE","-",  "R"],
    "Suppliers":    ["R",  "R",  "-",  "R",  "-",  "-",  "RCE","-",  "-",  "-",  "-",  "-",  "-"],
    "Employees":    ["R",  "R",  "R",  "R",  "-",  "-",  "-",  "-",  "-",  "-",  "-",  "RCEA","R"],
    "Attendance":   ["RX", "RX", "RCE","-",  "RCE","RCE","RCE","RCE","RCE","RCE","RCE","RCEA","R"],
    # Holiday calendar: read for everyone (shown on shifts/leave); HR maintains it.
    "Holidays":     ["R",  "R",  "R",  "R",  "R",  "R",  "R",  "R",  "R",  "R",  "R",  "RCEA","R"],
    # HR self-service: every employee may raise; dept head / HR / management decide.
    "Expenses":     ["RCA","RCA","RC", "RC", "RC", "RC", "RC", "RC", "RC", "RC", "RC", "RCEA","RC"],
    "Overtime":     ["RCA","RCA","RC", "RC", "RC", "RC", "RC", "RC", "RC", "RC", "RC", "RCEA","RC"],
    "Helpdesk":     ["RCA","RCA","RC", "RC", "RC", "RC", "RC", "RC", "RC", "RC", "RC", "RCEA","RC"],
    "Directory":    ["R",  "R",  "R",  "R",  "R",  "R",  "R",  "R",  "R",  "R",  "R",  "R",   "R"],
    "Approvals":    ["RA"] * 13,
    # Posting a company announcement is a `create` grant (MGMT + HR), kept out
    # of the shared Notifications:view the floor has. Do not role-gate this.
    "Notifications":["RCX","RX", "RX", "RX", "RX", "RX", "RX", "RX", "RX", "RX", "RX", "RCX","RX"],
    "Reports":      ["RX"] * 13,
    "Admin":        ["-",  "-",  "-",  "-",  "-",  "-",  "-",  "-",  "-",  "-",  "-",  "CEAD","-"],
    "Analytics":    ["RX", "RX", "R",  "R",  "-",  "-",  "R",  "-",  "-",  "-",  "R",  "-",  "-"],
    "Robots":       ["R",  "R",  "R",  "RCE","-",  "-",  "-",  "-",  "-",  "-",  "-",  "-",  "-"],
    # Manufactured catalogue, item master & BOM/ATP (ported from manatec_platform).
    "Catalog":      ["RX", "RX", "R",  "R",  "R",  "RCE","R",  "R",  "R",  "RCE","RCE","-",  "R"],
    "BOM":          ["R",  "RCEA","RCE","RCE","-",  "R",  "R",  "-",  "R",  "RCEA","-", "-",  "-"],
    # Common company-wide service: any employee may raise a visit (RC), the host
    # department owns the workflow, and management approves the closed outcome.
    "Visits":       ["RCA", "RCEA","RCE", "RCE", "RC",  "RC", "RCE", "RCE", "RC", "RCE", "RCE", "RCE", "R"],
    # Location is deliberately narrower than the visit itself. Without this the
    # production floor could read a buyer's live position.
    "BuyerTracking":["R",   "R",   "R",   "-",   "-",   "-",  "R",  "R",  "-",  "-",   "R",   "R",   "-"],
    # Guest/gate register: every employee may register + see their own (RC);
    # security (MGMT/DH/HR/LOG) additionally admits, checks out and sees all
    # (A + E). Keep the admit gate permission-based, never role-based.
    "Guests":      ["RCEA","RCEA","RC",  "RC",  "RC",  "RC",  "RC", "RCEA","RC", "RC",  "RC",  "RCEA","RC"],
    # Training sessions and post-training feedback. Admin/HR create sessions and
    # forms; all employees can view sessions and submit feedback for sessions
    # they attended.
    "Training":    ["RCEAXD", "RCEAXD", "RCE", "R", "RCE", "RCE", "R", "R", "R", "R", "R", "RCEAXD", "R"],
}
# role columns in the same order as _MATRIX rows
_COLS = ["MGMT", "DH", "SUP", "PLNR", "OPER", "STORE", "PUR", "LOG", "QINSP", "ENG", "COMM", "HR", "ACC"]
# STK and ROBOT are not in the FRS 5.2 table; give them the documented minimum.
_EXTRA = {"STK": {"Inventory": "RCE", "MaterialReq": "-", "Attendance": "RCE", "Guests": "RC"}, "ROBOT": {}}

def seed(db: Session) -> None:
    dept_by_code: dict[str, Department] = {}
    for code, name in DEPARTMENTS:
        dept = db.scalar(select(Department).where(Department.code == code))
        if not dept:
            dept = Department(code=code, name=name)
            db.add(dept)
            db.flush()
        dept_by_code[code] = dept

    role_by_code: dict[str, Role] = {}
    for code, name in ROLES.items():
        role = db.scalar(select(Role).where(Role.code == code))
        if not role:
            role = Role(code=code, name=name)
            db.add(role)
            db.flush()
        role_by_code[code] = role

    def add_perms(role: Role, module: str, letters: str) -> None:
        for letter in letters:
            action = ACTION.get(letter)
            if not action:
                continue
            exists = db.scalar(
                select(Permission.id).where(
                    Permission.role_id == role.id,
                    Permission.module == module,
                    Permission.action == action,
                )
            )
            if not exists:
                db.add(Permission(role_id=role.id, module=module, action=action))

    for module, cols in _MATRIX.items():
        for role_code, letters in zip(_COLS, cols):
            add_perms(role_by_code[role_code], module, letters)
    for role_code, modules in _EXTRA.items():
        for module, letters in modules.items():
            add_perms(role_by_code[role_code], module, letters)
    # ADMIN implies every permission (RBAC bypass also enforced in security.requires)
    for module in _MATRIX:
        add_perms(role_by_code["ADMIN"], module, "RCEAXD")

    if not db.scalar(select(User).where(User.username == "admin")):
        from .config import get_settings

        _settings = get_settings()
        bootstrap_password = _settings.bootstrap_admin_password
        if not bootstrap_password:
            if _settings.app_env == "dev":
                bootstrap_password = "admin123"
            else:
                raise ValueError(
                    "BOOTSTRAP_ADMIN_PASSWORD must be set to create the "
                    "initial admin user outside dev."
                )
        emp = Employee(code="ADM001", name="Platform Administrator", department_id=dept_by_code["MGMT"].id)
        db.add(emp)
        db.flush()
        admin = User(
            username="admin",
            password_hash=hash_password(bootstrap_password),
            employee_id=emp.id,
            role_id=role_by_code["ADMIN"].id,
        )
        db.add(admin)
        db.flush()
        notify(db, recipient_id=admin.id, title="Welcome to Manatec Digital",
               body="Platform administrator account created.")
    db.commit()


def seed_hr(db: Session) -> None:
    """HR structural seed (production-safe).

    1. Department heads (leave step 1 requires a dept head).
    2. Annual leave balances for every employee (idempotent).
    """
    from datetime import date

    from .models import Department, Employee, LeaveBalance, User

    HEAD_ROLE_BY_DEPT = {
        "MGMT": "MGMT", "COMM": "COMM", "PLAN": "PLNR", "PROD": "SUP",
        "STOR": "STORE", "PURC": "PUR", "LOGI": "LOG", "QUAL": "QINSP",
        "ENGI": "ENG", "HRAD": "HR",
    }
    DEFAULT_BALANCES = {"casual": 12, "sick": 10, "earned": 15, "other": 5}

    # -- department heads ----------------------------------------------------
    for dept in db.query(Department).all():
        if dept.head_employee_id:
            continue
        want_role = HEAD_ROLE_BY_DEPT.get(dept.code)
        user = None
        if want_role:
            user = db.scalar(
                select(User).join(Role).where(Role.code == want_role).limit(1)
            )
        if user is None:
            user = db.scalar(
                select(User)
                .join(Role)
                .join(Employee, Employee.id == User.employee_id)
                .where(Employee.department_id == dept.id)
                .limit(1)
            )
        if user and user.employee_id:
            dept.head_employee_id = user.employee_id
    db.commit()

    # -- leave balances (current year) ---------------------------------------
    year = date.today().year
    employees = db.query(Employee).all()
    for emp in employees:
        for ltype, alloc in DEFAULT_BALANCES.items():
            existing = db.scalar(
                select(LeaveBalance).where(
                    LeaveBalance.employee_id == emp.id,
                    LeaveBalance.leave_type == ltype,
                    LeaveBalance.year == year,
                )
            )
            if existing is None:
                db.add(LeaveBalance(employee_id=emp.id, leave_type=ltype, year=year, allocated=alloc))
    db.commit()

def seed_shifts(db: Session) -> None:
    """Seed default plant shifts: general day, morning, evening and night."""

    defaults = [
        Shift(
            code="GEN", name="General Shift",
            start_time="09:00", end_time="18:00", is_night_shift=False,
            grace_late_minutes=15, grace_early_out_minutes=15,
            overtime_threshold_minutes=0,
            applies_mon=True, applies_tue=True, applies_wed=True,
            applies_thu=True, applies_fri=True, applies_sat=False, applies_sun=False,
            active=True,
        ),
        Shift(
            code="MORNING", name="Morning Shift",
            start_time="06:00", end_time="14:00", is_night_shift=False,
            grace_late_minutes=10, grace_early_out_minutes=10,
            overtime_threshold_minutes=0,
            applies_mon=True, applies_tue=True, applies_wed=True,
            applies_thu=True, applies_fri=True, applies_sat=True, applies_sun=False,
            active=True,
        ),
        Shift(
            code="EVENING", name="Evening Shift",
            start_time="14:00", end_time="22:00", is_night_shift=False,
            grace_late_minutes=10, grace_early_out_minutes=10,
            overtime_threshold_minutes=0,
            applies_mon=True, applies_tue=True, applies_wed=True,
            applies_thu=True, applies_fri=True, applies_sat=True, applies_sun=False,
            active=True,
        ),
        Shift(
            code="NIGHT", name="Night Shift",
            start_time="22:00", end_time="06:00", is_night_shift=True,
            grace_late_minutes=15, grace_early_out_minutes=15,
            overtime_threshold_minutes=30,
            applies_mon=True, applies_tue=True, applies_wed=True,
            applies_thu=True, applies_fri=True, applies_sat=True, applies_sun=True,
            active=True,
        ),
    ]
    for s in defaults:
        exists = db.scalar(select(Shift.id).where(Shift.code == s.code))
        if not exists:
            db.add(s)
    db.commit()


def seed_holidays(db: Session) -> None:
    """Seed the plant holiday calendar for this year and next (idempotent).

    Lunar festival dates are fixed placeholders; HR can correct
    them via the Holidays screen / API.
    """
    from datetime import date

    from .models import Holiday

    if db.scalar(select(Holiday.id).limit(1)):
        return
    fixed = [
        (1, 1, "New Year"),
        (1, 14, "Pongal"),
        (1, 26, "Republic Day"),
        (4, 14, "Tamil New Year"),
        (5, 1, "May Day"),
        (8, 15, "Independence Day"),
        (10, 2, "Gandhi Jayanti"),
        (11, 8, "Deepavali"),
        (12, 25, "Christmas"),
    ]
    year = date.today().year
    for y in (year, year + 1):
        for month, day, name in fixed:
            db.add(Holiday(name=name, date=date(y, month, day), kind="public"))
    db.commit()


def init_db() -> None:
    """Production-safe bootstrap: migrations + structural reference data only.

    Creates roles/permissions, departments, shifts, holidays, department
    heads, leave balances and the bootstrap admin. No demo users, tasks or
    mock ERP data are ever created here.
    """
    from .config import get_settings
    from .db import run_migrations

    if get_settings().run_migrations_on_startup:
        run_migrations()
    with SessionLocal() as db:
        seed(db)
        seed_hr(db)
        seed_shifts(db)
        seed_holidays(db)


if __name__ == "__main__":
    init_db()
    print("seeded")