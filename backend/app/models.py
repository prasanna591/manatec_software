"""Canonical data model — FRS Section 4.

Foundation (identity, RBAC, employees/departments, integration cache, audit,
notifications) plus the operational spine ported from the legacy Manatec
prototype: catalogue registry, items, inventory ledger, BOM, ATP, purchase
orders, production orders and quotes (FRS §5 Modules D–G).
"""
from __future__ import annotations

from datetime import date, datetime, timezone

from sqlalchemy import (
    JSON,
    Boolean,
    Date,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .db import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class Department(Base):
    __tablename__ = "departments"
    id: Mapped[int] = mapped_column(primary_key=True)
    code: Mapped[str] = mapped_column(String(32), unique=True, index=True)
    name: Mapped[str] = mapped_column(String(128))
    # plain int, no FK: avoids departments<->employees circular DDL (SQLite can't ALTER-add FKs)
    head_employee_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    active: Mapped[bool] = mapped_column(default=True)


class Role(Base):
    __tablename__ = "roles"
    id: Mapped[int] = mapped_column(primary_key=True)
    code: Mapped[str] = mapped_column(String(32), unique=True, index=True)
    name: Mapped[str] = mapped_column(String(128))
    permissions: Mapped[list["Permission"]] = relationship(
        back_populates="role", cascade="all, delete-orphan"
    )


class Permission(Base):
    """One row per (role, module, action). Actions: view/create/edit/approve/export/delete/admin."""
    __tablename__ = "permissions"
    __table_args__ = (UniqueConstraint("role_id", "module", "action"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    role_id: Mapped[int] = mapped_column(ForeignKey("roles.id"), index=True)
    module: Mapped[str] = mapped_column(String(64), index=True)
    action: Mapped[str] = mapped_column(String(16))
    role: Mapped[Role] = relationship(back_populates="permissions")


class Employee(Base):
    __tablename__ = "employees"
    id: Mapped[int] = mapped_column(primary_key=True)
    code: Mapped[str] = mapped_column(String(32), unique=True, index=True)
    name: Mapped[str] = mapped_column(String(128))
    department_id: Mapped[int | None] = mapped_column(ForeignKey("departments.id"), nullable=True)
    manager_id: Mapped[int | None] = mapped_column(ForeignKey("employees.id"), nullable=True)
    phone: Mapped[str | None] = mapped_column(String(32), nullable=True)
    email: Mapped[str | None] = mapped_column(String(128), nullable=True)
    active: Mapped[bool] = mapped_column(default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    user: Mapped["User | None"] = relationship(back_populates="employee", uselist=False)


class User(Base):
    __tablename__ = "users"
    id: Mapped[int] = mapped_column(primary_key=True)
    username: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    password_hash: Mapped[str] = mapped_column(String(255))
    employee_id: Mapped[int | None] = mapped_column(ForeignKey("employees.id"), nullable=True)
    role_id: Mapped[int] = mapped_column(ForeignKey("roles.id"))
    active: Mapped[bool] = mapped_column(default=True)
    last_login_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    employee: Mapped[Employee | None] = relationship(back_populates="user")
    role: Mapped[Role] = relationship()


class RefreshSession(Base):
    """One row per issued refresh token (AGENT.md §3).

    Enables refresh-token **rotation** (each refresh mints a new token and
    retires the old row via ``replaced_by_jti``), **revocation** (single device
    or every device for a user), and a **device/session list**. Only the
    SHA-256 hash of the token is stored, so a leaked DB cannot mint tokens.
    Presenting an already-rotated/revoked token is treated as theft and revokes
    the whole family (reuse detection), see ``app/sessions.py``.
    """
    __tablename__ = "refresh_sessions"
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    jti: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    token_hash: Mapped[str] = mapped_column(String(64), index=True)
    device: Mapped[str | None] = mapped_column(String(128), nullable=True)
    user_agent: Mapped[str | None] = mapped_column(String(256), nullable=True)
    ip: Mapped[str | None] = mapped_column(String(64), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    last_used_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    revoked_reason: Mapped[str | None] = mapped_column(String(32), nullable=True)
    replaced_by_jti: Mapped[str | None] = mapped_column(String(64), nullable=True)
    user: Mapped["User"] = relationship()


class ERPObjCache(Base):
    """FRS 4.3 — filtered ERP master references, never the whole ERP DB."""
    __tablename__ = "erp_obj_cache"
    __table_args__ = (UniqueConstraint("entity", "erp_key"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    entity: Mapped[str] = mapped_column(String(64), index=True)
    erp_key: Mapped[str] = mapped_column(String(64), index=True)
    snapshot: Mapped[dict] = mapped_column(JSON)
    hash: Mapped[str] = mapped_column(String(64))
    synced_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class SyncJob(Base):
    __tablename__ = "sync_jobs"
    id: Mapped[int] = mapped_column(primary_key=True)
    entity: Mapped[str] = mapped_column(String(64), index=True)
    direction: Mapped[str] = mapped_column(String(16))  # inbound | outbound
    status: Mapped[str] = mapped_column(String(16))      # ok | error
    rows: Mapped[int] = mapped_column(Integer, default=0)
    error: Mapped[str | None] = mapped_column(Text, nullable=True)
    ran_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)


class AuditLog(Base):
    """FRS 20.2 — append-only accountability trail."""
    __tablename__ = "audit_log"
    id: Mapped[int] = mapped_column(primary_key=True)
    actor_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    actor_username: Mapped[str | None] = mapped_column(String(64), nullable=True)
    action: Mapped[str] = mapped_column(String(64), index=True)
    entity_type: Mapped[str] = mapped_column(String(64), index=True)
    entity_ref: Mapped[str | None] = mapped_column(String(64), nullable=True)
    before: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    after: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    ip: Mapped[str | None] = mapped_column(String(64), nullable=True)
    at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)


class Notification(Base):
    """FRS 17.2 — infrastructure only in Phase 1; rules arrive with later modules."""
    __tablename__ = "notifications"
    id: Mapped[int] = mapped_column(primary_key=True)
    recipient_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    channel: Mapped[str] = mapped_column(String(16), default="inapp")
    priority: Mapped[str] = mapped_column(String(16), default="normal")
    title: Mapped[str] = mapped_column(String(200))
    body: Mapped[str | None] = mapped_column(Text, nullable=True)
    entity_type: Mapped[str | None] = mapped_column(String(64), nullable=True)
    entity_ref: Mapped[str | None] = mapped_column(String(64), nullable=True)
    read_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)


class Task(Base):
    """FRS 15.6 — platform-owned work item; drives mobile My Tasks + dashboard."""
    __tablename__ = "tasks"
    id: Mapped[int] = mapped_column(primary_key=True)
    type: Mapped[str] = mapped_column(String(64))            # work_order | approval | request | generic
    title: Mapped[str] = mapped_column(String(200))
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    source_ref: Mapped[str | None] = mapped_column(String(64), nullable=True)
    assigned_to: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True, index=True)
    department_id: Mapped[int | None] = mapped_column(ForeignKey("departments.id"), nullable=True)
    priority: Mapped[str] = mapped_column(String(16), default="normal")
    status: Mapped[str] = mapped_column(String(16), default="open", index=True)
    due_date: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    created_by: Mapped[int | None] = mapped_column(Integer, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)


# --- FRS 10 · STORES / INVENTORY (platform-owned operational spine) ---


class Shift(Base):
    """Shift definition — start/end time, grace windows, applicable weekdays."""
    __tablename__ = "shifts"
    id: Mapped[int] = mapped_column(primary_key=True)
    code: Mapped[str] = mapped_column(String(32), unique=True, index=True)  # GEN / MORNING / EVENING / NIGHT
    name: Mapped[str] = mapped_column(String(128))
    start_time: Mapped[str] = mapped_column(String(8))   # "HH:MM"
    end_time: Mapped[str] = mapped_column(String(8))     # "HH:MM"
    is_night_shift: Mapped[bool] = mapped_column(default=False)  # crosses midnight
    grace_late_minutes: Mapped[int] = mapped_column(default=0)
    grace_early_out_minutes: Mapped[int] = mapped_column(default=0)
    overtime_threshold_minutes: Mapped[int] = mapped_column(default=0)
    applies_mon: Mapped[bool] = mapped_column(default=True)
    applies_tue: Mapped[bool] = mapped_column(default=True)
    applies_wed: Mapped[bool] = mapped_column(default=True)
    applies_thu: Mapped[bool] = mapped_column(default=True)
    applies_fri: Mapped[bool] = mapped_column(default=True)
    applies_sat: Mapped[bool] = mapped_column(default=False)
    applies_sun: Mapped[bool] = mapped_column(default=False)
    active: Mapped[bool] = mapped_column(default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class EmployeeShift(Base):
    """Employee → shift assignment with effective date window."""
    __tablename__ = "employee_shifts"
    id: Mapped[int] = mapped_column(primary_key=True)
    employee_id: Mapped[int] = mapped_column(ForeignKey("employees.id"), index=True)
    shift_id: Mapped[int] = mapped_column(ForeignKey("shifts.id"), index=True)
    effective_from: Mapped[date] = mapped_column(Date)
    effective_to: Mapped[date | None] = mapped_column(Date, nullable=True)
    is_primary: Mapped[bool] = mapped_column(default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class BiometricPunch(Base):
    """Raw biometric punch from a terminal; processed into Attendance automatically."""
    __tablename__ = "biometric_punches"
    id: Mapped[int] = mapped_column(primary_key=True)
    employee_code: Mapped[str] = mapped_column(String(32), index=True)
    punch_at: Mapped[datetime] = mapped_column(DateTime, index=True)
    punch_type: Mapped[str] = mapped_column(String(8))  # IN | OUT
    device_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    source: Mapped[str] = mapped_column(default="biometric")  # biometric | manual | api
    processed: Mapped[bool] = mapped_column(default=False, index=True)
    processed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    error: Mapped[str | None] = mapped_column(String(200), nullable=True)
    attendance_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class Attendance(Base):
    """One row per employee per work day — check-in/check-out self-service + shift-derived."""
    __tablename__ = "attendance"
    __table_args__ = (UniqueConstraint("employee_id", "work_date", name="uq_attendance_day"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    employee_id: Mapped[int] = mapped_column(ForeignKey("employees.id"), index=True)
    work_date: Mapped[date] = mapped_column(Date, index=True)
    shift_id: Mapped[int | None] = mapped_column(ForeignKey("shifts.id"), nullable=True, index=True)
    scheduled_in: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    scheduled_out: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    check_in: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    check_out: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    late_minutes: Mapped[int] = mapped_column(default=0)
    early_out_minutes: Mapped[int] = mapped_column(default=0)
    overtime_minutes: Mapped[int] = mapped_column(default=0)
    status: Mapped[str] = mapped_column(String(16), default="absent", index=True)  # present/late/absent/half_day
    note: Mapped[str] = mapped_column(String(200), default="")
    source: Mapped[str] = mapped_column(String(16), default="mobile")  # mobile | web | seeded | biometric
    bio_device_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)

    shift: Mapped["Shift | None"] = relationship()

    @property
    def minutes(self) -> int | None:
        if not self.check_in or not self.check_out:
            return None
        start = self.check_in if self.check_in.tzinfo else self.check_in.replace(tzinfo=timezone.utc)
        end = self.check_out if self.check_out.tzinfo else self.check_out.replace(tzinfo=timezone.utc)
        return max(0, int((end - start).total_seconds() // 60))


class AttendanceRegularization(Base):
    """Request to correct a day's punches (missed check-in/out, wrong time).

    A dept head / HR approves, which updates the underlying Attendance row and
    recomputes late / early-out / overtime. Times are entered as plant-local
    ``HH:MM`` and stored on the row as UTC datetimes.
    """
    __tablename__ = "attendance_regularizations"
    id: Mapped[int] = mapped_column(primary_key=True)
    employee_id: Mapped[int] = mapped_column(ForeignKey("employees.id"), index=True)
    work_date: Mapped[date] = mapped_column(Date, index=True)
    requested_in: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    requested_out: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    reason: Mapped[str] = mapped_column(Text, default="")
    status: Mapped[str] = mapped_column(String(16), default="pending", index=True)  # pending/approved/rejected
    decided_by: Mapped[int | None] = mapped_column(Integer, nullable=True)
    decided_note: Mapped[str] = mapped_column(Text, default="")
    created_by: Mapped[int | None] = mapped_column(Integer, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    decided_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)



class LeaveRequest(Base):
    """Self-service leave with a lightweight 2-step chain: dept head → HR."""
    __tablename__ = "leave_requests"
    id: Mapped[int] = mapped_column(primary_key=True)
    employee_id: Mapped[int] = mapped_column(ForeignKey("employees.id"), index=True)
    leave_type: Mapped[str] = mapped_column(String(24), index=True)  # casual/sick/earned/other
    from_date: Mapped[date] = mapped_column(Date)
    to_date: Mapped[date] = mapped_column(Date)
    days: Mapped[float] = mapped_column(default=1)
    reason: Mapped[str] = mapped_column(Text, default="")
    status: Mapped[str] = mapped_column(String(20), default="pending_dept", index=True)
    # 2-step approval: pending_dept → pending_hr → approved / rejected / cancelled
    dept_approved_by: Mapped[int | None] = mapped_column(Integer, nullable=True)
    dept_approved_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    hr_approved_by: Mapped[int | None] = mapped_column(Integer, nullable=True)
    hr_approved_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    decided_note: Mapped[str] = mapped_column(Text, default="")
    created_by: Mapped[int | None] = mapped_column(Integer, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)

    @property
    def is_pending(self) -> bool:
        return self.status in ("pending_dept", "pending_hr")


class LeaveBalance(Base):
    """Annual entitlement vs used, per employee + leave type."""
    __tablename__ = "leave_balances"
    __table_args__ = (UniqueConstraint("employee_id", "leave_type", "year", name="uq_leave_bal"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    employee_id: Mapped[int] = mapped_column(ForeignKey("employees.id"), index=True)
    leave_type: Mapped[str] = mapped_column(String(24))
    year: Mapped[int] = mapped_column(Integer, default=0)
    allocated: Mapped[float] = mapped_column(default=0)
    used: Mapped[float] = mapped_column(default=0)


class Holiday(Base):
    """Plant holiday calendar — excluded from leave day counts and roster planning."""
    __tablename__ = "holidays"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(128))
    date: Mapped[date] = mapped_column(Date, unique=True, index=True)
    kind: Mapped[str] = mapped_column(String(16), default="public")  # public | festival | optional
    note: Mapped[str] = mapped_column(String(200), default="")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class ExpenseClaim(Base):
    """Self-service reimbursement claim with a single approver decision."""
    __tablename__ = "expense_claims"
    id: Mapped[int] = mapped_column(primary_key=True)
    claim_no: Mapped[str] = mapped_column(String(32), unique=True, index=True)
    employee_id: Mapped[int] = mapped_column(ForeignKey("employees.id"), index=True)
    category: Mapped[str] = mapped_column(String(24), default="other")
    amount: Mapped[float] = mapped_column(default=0)
    currency: Mapped[str] = mapped_column(String(8), default="INR")
    expense_date: Mapped[date] = mapped_column(Date)
    description: Mapped[str] = mapped_column(Text, default="")
    receipt_note: Mapped[str] = mapped_column(String(200), default="")
    status: Mapped[str] = mapped_column(String(16), default="pending", index=True)
    decided_by: Mapped[int | None] = mapped_column(Integer, nullable=True)
    decided_note: Mapped[str] = mapped_column(Text, default="")
    created_by: Mapped[int | None] = mapped_column(Integer, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    decided_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


class OvertimeRequest(Base):
    """An employee's request to book extra hours; approval feeds attendance OT."""
    __tablename__ = "overtime_requests"
    id: Mapped[int] = mapped_column(primary_key=True)
    req_no: Mapped[str] = mapped_column(String(32), unique=True, index=True)
    employee_id: Mapped[int] = mapped_column(ForeignKey("employees.id"), index=True)
    work_date: Mapped[date] = mapped_column(Date, index=True)
    minutes: Mapped[int] = mapped_column(default=0)
    reason: Mapped[str] = mapped_column(Text, default="")
    status: Mapped[str] = mapped_column(String(16), default="pending", index=True)
    decided_by: Mapped[int | None] = mapped_column(Integer, nullable=True)
    decided_note: Mapped[str] = mapped_column(Text, default="")
    created_by: Mapped[int | None] = mapped_column(Integer, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    decided_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


class HelpdeskTicket(Base):
    """Internal support ticket (IT / HR / facilities) raised by any employee."""
    __tablename__ = "helpdesk_tickets"
    id: Mapped[int] = mapped_column(primary_key=True)
    ticket_no: Mapped[str] = mapped_column(String(32), unique=True, index=True)
    employee_id: Mapped[int] = mapped_column(ForeignKey("employees.id"), index=True)
    department_id: Mapped[int | None] = mapped_column(
        ForeignKey("departments.id"), nullable=True)
    category: Mapped[str] = mapped_column(String(24), default="other")
    subject: Mapped[str] = mapped_column(String(200))
    description: Mapped[str] = mapped_column(Text, default="")
    priority: Mapped[str] = mapped_column(String(16), default="normal")
    status: Mapped[str] = mapped_column(String(16), default="open", index=True)
    assigned_to: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    resolution: Mapped[str] = mapped_column(Text, default="")
    created_by: Mapped[int | None] = mapped_column(Integer, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


class GuestVisit(Base):
    """Gate/security register: register a visitor, security clears, checkout on exit."""
    __tablename__ = "guest_visits"
    id: Mapped[int] = mapped_column(primary_key=True)
    visit_no: Mapped[str] = mapped_column(String(32), unique=True, index=True)
    visitor_name: Mapped[str] = mapped_column(String(128))
    phone: Mapped[str] = mapped_column(String(32), default="")
    purpose: Mapped[str] = mapped_column(String(300), default="")
    host_name: Mapped[str] = mapped_column(String(128), default="")
    department_name: Mapped[str] = mapped_column(String(128), default="")
    vehicle_no: Mapped[str] = mapped_column(String(32), default="")
    check_in: Mapped[datetime] = mapped_column(DateTime)
    check_out: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    status: Mapped[str] = mapped_column(String(16), default="pending", index=True)
    # pending → admitted → checked_out / cancelled
    security_approved_by: Mapped[int | None] = mapped_column(Integer, nullable=True)
    security_approved_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    created_by: Mapped[int | None] = mapped_column(Integer, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class CompanyNotice(Base):
    """Broadcast announcement visible to every employee (company notification)."""
    __tablename__ = "company_notices"
    id: Mapped[int] = mapped_column(primary_key=True)
    title: Mapped[str] = mapped_column(String(200))
    body: Mapped[str] = mapped_column(Text, default="")
    posted_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)


# --- COMMON · VISITS (company-wide register, FRS 14) -----------------------
#
# A visit is not a gate log: it is a workflow. Any employee may raise one, the
# host confirms it, the visitor is tracked to the gate, the meeting happens, and
# closing the visit produces an outcome plus a follow-up task. That makes
# "Supplier visit on 8 Oct" traceable instead of a line in a register.


class Visit(Base):
    """One external visitor from invitation to closed outcome.

    `visit_type` decides who is accountable for the outcome: a supplier visit is
    a sourcing conversation, a buyer visit is a commercial/technical one, and a
    vendor visit is a service or installation job. The workflow itself is shared.
    """

    __tablename__ = "visits"

    id: Mapped[int] = mapped_column(primary_key=True)
    visit_no: Mapped[str] = mapped_column(String(32), unique=True, index=True)
    visit_type: Mapped[str] = mapped_column(
        String(16), index=True
    )  # supplier/customer/buyer/vendor/guest/official/other
    visitor_name: Mapped[str] = mapped_column(String(128))
    company: Mapped[str] = mapped_column(String(160), default="", index=True)
    contact: Mapped[str] = mapped_column(String(40), default="")
    purpose: Mapped[str] = mapped_column(Text, default="")
    requirement: Mapped[str] = mapped_column(Text, default="")

    host_user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True, index=True)
    department_id: Mapped[int | None] = mapped_column(ForeignKey("departments.id"), nullable=True, index=True)

    visit_date: Mapped[date | None] = mapped_column(Date, nullable=True, index=True)
    expected_time: Mapped[str] = mapped_column(String(8), default="")

    food_arrangement: Mapped[str] = mapped_column(String(24), default="none")
    # none / refreshments / lunch / dinner / full_meals / veg_meals
    transport_required: Mapped[bool] = mapped_column(Boolean, default=False)
    vehicle_no: Mapped[str] = mapped_column(String(32), default="")
    location_note: Mapped[str] = mapped_column(String(200), default="")
    attachments: Mapped[list] = mapped_column(JSON, default=list)

    status: Mapped[str] = mapped_column(
        String(16), default="created", index=True
    )  # created→confirmed→on_the_way→arrived→meeting→follow_up→completed / cancelled

    # Buyer/visitor tracking. Coordinates are only ever surfaced to roles holding
    # `BuyerTracking:view`, so a production operator cannot read a customer's
    # whereabouts even though they can see that the visit exists.
    tracking_enabled: Mapped[bool] = mapped_column(Boolean, default=False)
    eta_minutes: Mapped[int | None] = mapped_column(Integer, nullable=True)
    latitude: Mapped[float | None] = mapped_column(Float, nullable=True)
    longitude: Mapped[float | None] = mapped_column(Float, nullable=True)
    location_note_tracking: Mapped[str] = mapped_column(String(200), default="")
    location_updated_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)

    # Outcome captured at close — drives the follow-up task.
    outcome_requirement: Mapped[bool] = mapped_column(Boolean, default=False)
    outcome_sample: Mapped[bool] = mapped_column(Boolean, default=False)
    outcome_purchase: Mapped[bool] = mapped_column(Boolean, default=False)
    outcome_followup: Mapped[bool] = mapped_column(Boolean, default=False)
    next_action: Mapped[str] = mapped_column(String(200), default="")
    followup_due: Mapped[date | None] = mapped_column(Date, nullable=True)

    notes: Mapped[str] = mapped_column(Text, default="")
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)
    confirmed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    arrived_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    meeting_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    closed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)
    version: Mapped[int] = mapped_column(Integer, default=1, server_default="1")


class VisitNote(Base):
    """Timestamped note on a visit — decisions, requirements, photos-by-link."""

    __tablename__ = "visit_notes"
    id: Mapped[int] = mapped_column(primary_key=True)
    visit_id: Mapped[int] = mapped_column(ForeignKey("visits.id", ondelete="CASCADE"), index=True)
    author_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    body: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)


# --- QUALITY · INSPECTION + NCR (FRS 11) -----------------------------------


class IdempotencyKey(Base):
    """Server-side idempotency cache (AGENT.md §5/§6).

    Clients send ``Idempotency-Key: <uuid>`` on mutating requests. The server
    stores the first response keyed by that uuid and replays it on duplicates,
    so a retried POST is never executed twice.
    """
    __tablename__ = "idempotency_keys"
    key: Mapped[str] = mapped_column(String(128), primary_key=True)
    status_code: Mapped[int] = mapped_column(Integer, default=202)
    response: Mapped[dict] = mapped_column(JSON, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)


class TrainingSession(Base):
    """A training session run by a trainer for a group of employees.

    After the session, an admin can attach a ``TrainingFeedbackForm`` so that
    attendees receive a feedback form on their mobile app.
    """

    __tablename__ = "training_sessions"

    id: Mapped[int] = mapped_column(primary_key=True)
    title: Mapped[str] = mapped_column(String(200), index=True)
    topic: Mapped[str] = mapped_column(String(200), default="")
    trainer_name: Mapped[str] = mapped_column(String(128), default="")
    scheduled_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)
    duration_minutes: Mapped[int] = mapped_column(default=60)
    location: Mapped[str] = mapped_column(String(200), default="")
    # attendee employee codes, stored as JSON list
    attendee_codes: Mapped[list] = mapped_column(JSON, default=list)
    status: Mapped[str] = mapped_column(
        String(20), default="scheduled", index=True
    )  # scheduled → completed → cancelled
    notes: Mapped[str] = mapped_column(Text, default="")
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    version: Mapped[int] = mapped_column(Integer, default=1, server_default="1")


class TrainingFeedbackForm(Base):
    """Feedback form template attached to a training session.

    Questions are stored as JSON: [{id, question, type, required, options?}]
    type ∈ {rating, text, choice, boolean}.
    """

    __tablename__ = "training_feedback_forms"
    __table_args__ = (UniqueConstraint("session_id", name="uq_feedback_form_session"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    session_id: Mapped[int] = mapped_column(
        ForeignKey("training_sessions.id", ondelete="CASCADE"), unique=True, index=True
    )
    title: Mapped[str] = mapped_column(String(200), default="Training Feedback")
    instructions: Mapped[str] = mapped_column(Text, default="")
    # JSON array of question definitions
    questions: Mapped[list] = mapped_column(JSON, default=list)
    # When true, the form is pushed to attendees' mobile apps
    is_published: Mapped[bool] = mapped_column(default=False, index=True)
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    published_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)

    session: Mapped["TrainingSession"] = relationship()


class TrainingFeedbackResponse(Base):
    """An employee's submitted feedback for a training session."""

    __tablename__ = "training_feedback_responses"

    id: Mapped[int] = mapped_column(primary_key=True)
    form_id: Mapped[int] = mapped_column(
        ForeignKey("training_feedback_forms.id", ondelete="CASCADE"), index=True
    )
    session_id: Mapped[int] = mapped_column(
        ForeignKey("training_sessions.id", ondelete="CASCADE"), index=True
    )
    employee_id: Mapped[int] = mapped_column(ForeignKey("employees.id"), index=True)
    # JSON object mapping question id → answer value
    answers: Mapped[dict] = mapped_column(JSON, default=dict)
    submitted_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)
    version: Mapped[int] = mapped_column(Integer, default=1, server_default="1")

    __table_args__ = (
        UniqueConstraint("form_id", "employee_id", name="uq_feedback_response_employee"),
    )


# --- Biometric Device Registry (X2008 & compatible terminals) ----------------


class BiometricDevice(Base):
    """Registered biometric terminal (e.g. X2008 serial NCD8242102606).

    Tracks device metadata so punches can be attributed to a specific terminal
    and so the import pipeline knows which device a batch of records came from.
    """

    __tablename__ = "biometric_devices"

    id: Mapped[int] = mapped_column(primary_key=True)
    device_name: Mapped[str] = mapped_column(String(64), default="X2008")
    serial_number: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    mac_address: Mapped[str | None] = mapped_column(String(32), nullable=True, index=True)
    platform: Mapped[str | None] = mapped_column(String(64), nullable=True)
    face_algorithm: Mapped[str | None] = mapped_column(String(64), nullable=True)
    mcu_version: Mapped[str | None] = mapped_column(String(32), nullable=True)
    firmware_version: Mapped[str | None] = mapped_column(String(64), nullable=True)
    system_version: Mapped[str | None] = mapped_column(String(64), nullable=True)
    last_sync_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    is_active: Mapped[bool] = mapped_column(default=True, index=True)
    notes: Mapped[str] = mapped_column(Text, default="")
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    version: Mapped[int] = mapped_column(Integer, default=1, server_default="1")

# --- Common-app features: push tokens, document vault, chat, task attachments ---


class PushToken(Base):
    """Expo push token registered for a signed-in user on a device/install."""

    __tablename__ = "push_tokens"
    __table_args__ = (UniqueConstraint("token", name="uq_push_token"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    token: Mapped[str] = mapped_column(String(255), unique=True, index=True)
    platform: Mapped[str | None] = mapped_column(String(32), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)


class Document(Base):
    """Document vault entry. File bytes live on disk under settings.uploads_dir."""

    __tablename__ = "documents"

    id: Mapped[int] = mapped_column(primary_key=True)
    title: Mapped[str] = mapped_column(String(200))
    category: Mapped[str] = mapped_column(String(64), default="general", index=True)
    file_name: Mapped[str] = mapped_column(String(255))
    content_type: Mapped[str] = mapped_column(String(128), default="application/octet-stream")
    size_bytes: Mapped[int] = mapped_column(Integer, default=0)
    storage_name: Mapped[str] = mapped_column(String(255))
    owner_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    is_public: Mapped[bool] = mapped_column(default=False, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class ChatMessage(Base):
    """Direct message between two platform users."""

    __tablename__ = "chat_messages"

    id: Mapped[int] = mapped_column(primary_key=True)
    sender_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    recipient_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    body: Mapped[str] = mapped_column(Text)
    read_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)


class TaskAttachment(Base):
    """Photo/document attached to a task update."""

    __tablename__ = "task_attachments"

    id: Mapped[int] = mapped_column(primary_key=True)
    task_id: Mapped[int] = mapped_column(ForeignKey("tasks.id", ondelete="CASCADE"), index=True)
    uploaded_by: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    file_name: Mapped[str] = mapped_column(String(255))
    content_type: Mapped[str] = mapped_column(String(128), default="application/octet-stream")
    size_bytes: Mapped[int] = mapped_column(Integer, default=0)
    storage_name: Mapped[str] = mapped_column(String(255))
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)
