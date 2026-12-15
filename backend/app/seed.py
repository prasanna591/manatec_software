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

# Demo accounts for the UI-first phase (dev only). (dept, role, username, name)
DEMO_USERS = [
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

DEMO_TASKS = [
    ("work_order", "Production Order PO00003 - Op 2", "Complete milling operation", "operator", "high"),
    ("work_order", "Production Order PO00005 - Op 1", "Start cutting operation", "operator", "urgent"),
    ("material_request", "Issue material for PO00003", "Item ITM0002 x 20 required", "stores", "high"),
    ("inspection", "Inspect lot SO00002", "Pre-dispatch inspection", "quality", "normal"),
    ("planning", "Set week plan w/c", "Freeze weekly plan and release work orders", "planner", "high"),
    ("purchase", "Expedite PO for ITM0007", "Shortage expected in 3 days", "purchase", "urgent"),
    ("dispatch", "Schedule dispatch SO00001", "Ready for dispatch", "logistics", "normal"),
    ("approval", "Approve leave request", "Pending HR approval", "hr", "normal"),
    ("engineering", "Drawing revision for PRD002", "ECR raised by production", "engineer", "normal"),
    ("generic", "Review delayed orders", "7 orders past due date", "manager", "high"),
]


def seed_demo(db: Session) -> None:
    """Dev demo accounts + tasks so the dashboard/mobile have something to render."""
    from datetime import datetime, timedelta, timezone

    from .models import Task

    dept_by_code = {d.code: d for d in db.scalars(select(Department)).all()}
    role_by_code = {r.code: r for r in db.scalars(select(Role)).all()}
    users: dict[str, User] = {}
    for dept_code, role_code, username, name in DEMO_USERS:
        user = db.scalar(select(User).where(User.username == username))
        if not user:
            emp = Employee(code=f"EMP{username.upper()[:4]}", name=name,
                           department_id=dept_by_code[dept_code].id)
            db.add(emp)
            db.flush()
            user = User(username=username, password_hash=hash_password("demo123"),
                        employee_id=emp.id, role_id=role_by_code[role_code].id)
            db.add(user)
            db.flush()
            notify(db, recipient_id=user.id, title="Welcome to Manatec Digital",
                   body=f"Demo account for {role_code}", priority="normal")
        users[username] = user
    db.commit()

    if not db.scalar(select(Task).where(Task.type == "work_order")):
        now = datetime.now(timezone.utc)
        for i, (ttype, title, desc, username, priority) in enumerate(DEMO_TASKS):
            owner = users[username]
            emp = db.get(Employee, owner.employee_id)
            db.add(Task(
                type=ttype, title=title, description=desc, priority=priority,
                assigned_to=owner.id, department_id=emp.department_id if emp else None,
                due_date=now + timedelta(days=(i % 5) - 1), created_by=users["manager"].id,
            ))
        db.commit()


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
    """HR common app seed.

    1. Department heads (leave step 1 requires a dept head).
    2. Annual leave balances for every employee (idempotent).
    3. Demo rows when SEED_DEMO is on: today's attendance, a sample leave
       request, guest visits and company notices so the mobile app is alive.
    """
    from datetime import date, datetime, timedelta, timezone

    from .config import get_settings
    from .models import (
        Attendance,
        CompanyNotice,
        Department,
        Employee,
        GuestVisit,
        LeaveBalance,
        LeaveRequest,
        User,
    )
    from .services import notify

    DEMO_HOURLY = {  # department code -> role code of the dept head in demo data
        "MGMT": "MGMT", "COMM": "COMM", "PLAN": "PLNR", "PROD": "SUP",
        "STOR": "STORE", "PURC": "PUR", "LOGI": "LOG", "QUAL": "QINSP",
        "ENGI": "ENG", "HRAD": "HR",
    }
    DEFAULT_BALANCES = {"casual": 12, "sick": 10, "earned": 15, "other": 5}

    # ── department heads ────────────────────────────────────────────────
    for dept in db.query(Department).all():
        if dept.head_employee_id:
            continue
        want_role = DEMO_HOURLY.get(dept.code)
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

    # ── leave balances (current year) ───────────────────────────────────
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

    if not get_settings().seed_demo:
        return

    # ── demo: today's attendance ────────────────────────────────────────
    today = date.today()
    for uname, minute_offset in (("manager", 2), ("planner", 8), ("operator", 19),
                                 ("stores", 27), ("engineer", 12), ("commercial", 5)):
        user = db.scalar(select(User).where(User.username == uname))
        if not user or not user.employee_id:
            continue
        if db.scalar(select(Attendance.id).where(
                Attendance.employee_id == user.employee_id,
                Attendance.work_date == today)):
            continue
        now = datetime.now(timezone.utc)
        db.add(Attendance(employee_id=user.employee_id, work_date=today,
                          check_in=now - timedelta(hours=2) - timedelta(minutes=minute_offset),
                          source="seeded"))
    db.commit()

    # ── demo: one pending leave (operator → SUP head → HR) ──────────────
    operator = db.scalar(select(User).where(User.username == "operator"))
    if operator and operator.employee_id:
        if not db.scalar(select(LeaveRequest.id).where(LeaveRequest.employee_id == operator.employee_id,
                                                       LeaveRequest.status == "pending_dept")):
            frm = today + timedelta(days=4)
            db.add(LeaveRequest(employee_id=operator.employee_id, leave_type="casual",
                                from_date=frm, to_date=frm + timedelta(days=1), days=2,
                                reason="Personal work", status="pending_dept",
                                created_by=operator.id))
            db.commit()
            head = db.scalar(select(User).join(Employee, Employee.id == User.employee_id)
                             .where(Employee.id == db.scalar(select(Department.head_employee_id)
                                                              .select_from(Department)
                                                              .where(Department.code == "PROD"))))
            if head:
                notify(db, recipient_id=head.id, title="Leave request pending",
                       body="Arun Operator applied for 2 days casual leave", entity_type="leave")

    # ── demo: guest visits ──────────────────────────────────────────────
    if not db.scalar(select(GuestVisit.id)):
        now = datetime.now(timezone.utc)
        db.add(GuestVisit(visit_no="GV0001", visitor_name="Mr Kumar (Vendor SKP Steels)",
                          phone="98800 12345", purpose="Discuss steel supply rates",
                          host_name="Ravi Purchase", department_name="Purchase / Procurement",
                          check_in=now - timedelta(hours=3), status="admitted",
                          security_approved_by=operator.id if operator else None,
                          security_approved_at=now - timedelta(hours=3)))
        db.add(GuestVisit(visit_no="GV0002", visitor_name="Mrs Lakshmi (CGS Couriers)",
                          phone="90000 11111", purpose="Deliver documents",
                          host_name="Lakshmi Logistics", department_name="Logistics / Dispatch",
                          check_in=now - timedelta(minutes=30), status="pending"))
        db.commit()

    # ── demo: company notices ───────────────────────────────────────────
    hr = db.scalar(select(User).where(User.username == "hr"))
    if not db.scalar(select(CompanyNotice.id)):
        today_s = today.strftime("%d %b")
        db.add(CompanyNotice(title="Plant maintenance shutdown — maintenance work",
                             body=f"On {today_s} afternoon, compressed-air supply will be down "
                                  "for scheduled servicing between 14:00 and 16:00. "
                                  "Plan your work accordingly.", posted_by=hr.id if hr else None))
        db.add(CompanyNotice(title="Safety: personal protective equipment compliance",
                             body="Remember to wear helmet, goggles and safety shoes inside the "
                                  "plant. Periodic checks resume this week.", posted_by=hr.id if hr else None))
        db.commit()
        # broadcast an in-app notification so the badge updates
        for u in db.query(User).filter(User.active.is_(True)).all():
            notify(db, recipient_id=u.id, title="New company announcement",
                   body="Plant maintenance shutdown on " + today_s, entity_type="notice")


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

    Lunar festival dates are fixed placeholders for the demo; HR can correct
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
    from .config import get_settings
    from .db import run_migrations
    from .erp import sync_all

    if get_settings().run_migrations_on_startup:
        run_migrations()
    with SessionLocal() as db:
        seed(db)
        demo = get_settings().seed_demo
        if demo:
            seed_demo(db)
            seed_hr(db)
            seed_shifts(db)
            seed_holidays(db)
        if demo:
            sync_all(db)   # FRS 18.5 — populate ERP cache at startup


if __name__ == "__main__":
    init_db()
    print("seeded")