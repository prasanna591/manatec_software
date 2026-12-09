"""Attendance — self check-in/check-out plus department roster view (FRS 15.4).

Self-service endpoints (my day/history/check-in/check-out) are open to every
authenticated user. The department roster is limited to the dept head and to
HR/management roles. Shift-based timing and biometric auto-attendance live in
`app/routers/shifts.py` and `app/routers/biometrics.py`.
"""
from __future__ import annotations

from datetime import date, datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..db import get_db
from ..models import (
    Attendance,
    AttendanceRegularization,
    Department,
    Employee,
    Holiday,
    User,
)
from ..security import get_current_user
from ..services import audit, notify
from ..shift_service import (
    active_shift_for,
    local_hhmm_to_utc,
    resolve_shift_for_punch,
    shift_window,
)

router = APIRouter(prefix="/attendance", tags=["attendance"])

MGMT_ROLES = {"ADMIN", "MGMT", "DH", "HR"}
APPROVER_ROLES = {"ADMIN", "MGMT", "DH", "HR"}
REG_STATUS_LABEL = {
    "pending": "Pending",
    "approved": "Approved",
    "rejected": "Rejected",
}


def _employee(db: Session, user: User) -> Employee:
    emp = db.get(Employee, user.employee_id) if user.employee_id else None
    if emp is None:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "No employee profile linked to your account")
    return emp


def _utc(dt: datetime) -> datetime:
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def _difference_minutes(later: datetime, earlier: datetime) -> int:
    return int((_utc(later) - _utc(earlier)).total_seconds() // 60)


def _serialize(a: Attendance) -> dict:
    minutes = None
    if a.check_in and a.check_out:
        minutes = round((_utc(a.check_out) - _utc(a.check_in)).total_seconds() / 60)
    # Fall back to dynamic status when the row was seeded before shift logic
    # existed (stored status may be the default "absent" despite a check-in).
    stored_status = a.status
    if stored_status == "absent" and a.check_in:
        stored_status = "checked_out" if a.check_out else "present"
    shift = a.shift if a.shift_id else None
    return {
        "id": a.id,
        "work_date": a.work_date.isoformat(),
        "shift_id": a.shift_id,
        "shift_code": shift.code if shift else None,
        "shift_name": shift.name if shift else None,
        "scheduled_in": a.scheduled_in.isoformat() if a.scheduled_in else None,
        "scheduled_out": a.scheduled_out.isoformat() if a.scheduled_out else None,
        "check_in": a.check_in.isoformat() if a.check_in else None,
        "check_out": a.check_out.isoformat() if a.check_out else None,
        "late_minutes": a.late_minutes,
        "early_out_minutes": a.early_out_minutes,
        "overtime_minutes": a.overtime_minutes,
        "status": stored_status,
        "minutes": minutes,
        "note": a.note or "",
        "source": a.source,
        "bio_device_id": a.bio_device_id,
    }


def _apply_metrics(row: Attendance, shift) -> None:
    """Derive late / early-out / overtime / status from stored punches + shift."""
    late = early = ot = 0
    if row.check_in and row.scheduled_in:
        late = max(
            0,
            _difference_minutes(row.check_in, row.scheduled_in)
            - (shift.grace_late_minutes if shift else 0),
        )
    if row.check_out and row.scheduled_out:
        early = max(
            0,
            _difference_minutes(row.scheduled_out, row.check_out)
            - (shift.grace_early_out_minutes if shift else 0),
        )
        raw = _difference_minutes(row.check_out, row.scheduled_out)
        threshold = shift.overtime_threshold_minutes if shift else 0
        if raw > threshold:
            ot = raw - threshold
    row.late_minutes = late
    row.early_out_minutes = early
    row.overtime_minutes = ot
    if not row.check_in:
        row.status = "absent"
    elif row.check_out:
        row.status = "early_out" if early > 0 else ("late" if late > 0 else "present")
    else:
        row.status = "late" if late > 0 else "present"


def _holiday_map(db: Session, start: date, end: date) -> dict[date, str]:
    rows = db.scalars(select(Holiday).where(
        Holiday.date >= start, Holiday.date <= end)).all()
    return {h.date: h.name for h in rows}


def _serialize_regularization(db: Session, r: AttendanceRegularization) -> dict:
    emp = db.get(Employee, r.employee_id)
    return {
        "id": r.id,
        "employee_id": r.employee_id,
        "employee_code": emp.code if emp else None,
        "employee_name": emp.name if emp else None,
        "department_id": emp.department_id if emp else None,
        "work_date": r.work_date.isoformat(),
        "requested_in": r.requested_in.isoformat() if r.requested_in else None,
        "requested_out": r.requested_out.isoformat() if r.requested_out else None,
        "reason": r.reason,
        "status": r.status,
        "status_label": REG_STATUS_LABEL.get(r.status, r.status),
        "decided_note": r.decided_note,
        "created_at": r.created_at.isoformat(),
        "decided_at": r.decided_at.isoformat() if r.decided_at else None,
    }


def _can_view_roster(db: Session, user: User) -> bool:
    if user.role.code in MGMT_ROLES:
        return True
    if not user.employee_id:
        return False
    emp = db.get(Employee, user.employee_id)
    if not emp or not emp.department_id:
        return False
    dept = db.get(Department, emp.department_id)
    return bool(dept and dept.head_employee_id == user.employee_id)


@router.get("/me")
def my_attendance(
    from_date: date | None = None,
    to_date: date | None = None,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    emp = _employee(db, user)
    q = select(Attendance).where(Attendance.employee_id == emp.id)
    if from_date:
        q = q.where(Attendance.work_date >= from_date)
    if to_date:
        q = q.where(Attendance.work_date <= to_date)
    rows = db.scalars(q.order_by(Attendance.work_date.desc()).limit(120)).all()
    return [_serialize(a) for a in rows]


@router.get("/today")
def today(
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """Today's attendance card for the current user."""
    emp = _employee(db, user)
    today = date.today()
    row = db.scalar(select(Attendance).where(
        Attendance.employee_id == emp.id, Attendance.work_date == today))
    return _serialize(row) if row else {"id": None, "work_date": today.isoformat(),
                                        "shift_id": None, "shift_code": None, "shift_name": None,
                                        "scheduled_in": None, "scheduled_out": None,
                                        "check_in": None, "check_out": None,
                                        "late_minutes": 0, "early_out_minutes": 0,
                                        "overtime_minutes": 0, "note": "", "source": "mobile",
                                        "bio_device_id": None, "minutes": None, "status": "absent"}


@router.get("/summary")
def summary(
    month: str | None = None,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """Monthly self-attendance rollup for the dashboard-style card."""
    emp = _employee(db, user)
    today = date.today()
    if month:
        try:
            year, mon = (int(part) for part in month.split("-", 1))
            start = date(year, mon, 1)
        except (ValueError, TypeError):
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "month must be YYYY-MM")
    else:
        start = today.replace(day=1)
    end = (start.replace(day=28) + timedelta(days=4)).replace(day=1) - timedelta(days=1)

    rows = db.scalars(select(Attendance).where(
        Attendance.employee_id == emp.id,
        Attendance.work_date >= start, Attendance.work_date <= end)).all()
    holidays = _holiday_map(db, start, end)

    # Working days elapsed: Mon–Sat, minus holidays, capped at today for the
    # current month so the denominator doesn't count the future.
    upto = min(end, today)
    working = 0
    cur = start
    while cur <= upto:
        if cur.weekday() != 6 and cur not in holidays:
            working += 1
        cur += timedelta(days=1)

    present = sum(1 for r in rows if r.check_in)
    return {
        "month": start.strftime("%Y-%m"),
        "from_date": start.isoformat(),
        "to_date": end.isoformat(),
        "working_days": working,
        "present_days": present,
        "late_days": sum(1 for r in rows if (r.late_minutes or 0) > 0),
        "early_out_days": sum(1 for r in rows if (r.early_out_minutes or 0) > 0),
        "overtime_minutes": sum(r.overtime_minutes or 0 for r in rows),
        "total_minutes": sum(r.minutes or 0 for r in rows),
        "holidays": [{"date": d.isoformat(), "name": name}
                     for d, name in sorted(holidays.items())],
    }


@router.get("/roster")
def roster(
    for_date: date | None = None,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """Department attendance for the caller's department (dept head/HR only)."""
    emp = _employee(db, user)
    if not _can_view_roster(db, user):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Only the department head / HR can view the roster")
    for_date = for_date or date.today()
    staff = db.scalars(select(Employee).where(Employee.department_id == emp.department_id)).all()
    by_id = {a.employee_id: a for a in db.scalars(
        select(Attendance).where(Attendance.work_date == for_date)).all()}
    return {
        "dept": db.get(Department, emp.department_id).name if emp.department_id else None,
        "date": for_date.isoformat(),
        "rows": [
            {
                "employee_id": s.id,
                "code": s.code,
                "name": s.name,
                "attendance": _serialize(by_id[s.id]) if s.id in by_id else None,
            }
            for s in staff
        ],
    }


@router.post("/check-in")
def check_in(
    request: Request,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    emp = _employee(db, user)
    now = datetime.now(timezone.utc)
    work_date = now.date()

    # Resolve the shift and derive the shift-aware work date (night-shift
    # punches after midnight belong to the previous day).
    shift, work_date = resolve_shift_for_punch(db, emp.id, now)

    row = db.scalar(select(Attendance).where(
        Attendance.employee_id == emp.id, Attendance.work_date == work_date))
    if row and row.check_in:
        raise HTTPException(status.HTTP_409_CONFLICT, "Already checked in today")
    if row is None:
        row = Attendance(employee_id=emp.id, work_date=work_date, source="mobile")
        db.add(row)
        db.flush()

    before = {
        "check_in": row.check_in.isoformat() if row.check_in else None,
        "check_out": row.check_out.isoformat() if row.check_out else None,
        "status": row.status,
    }

    if shift:
        row.shift_id = shift.id
        scheduled_in, scheduled_out = shift_window(shift, work_date)
        row.scheduled_in = scheduled_in
        row.scheduled_out = scheduled_out

    row.check_in = now
    row.source = "mobile"

    # Derived metrics
    late_min = 0
    if row.scheduled_in:
        late_min = max(
            0,
            _difference_minutes(row.check_in, row.scheduled_in)
            - (shift.grace_late_minutes if shift else 0),
        )
    row.late_minutes = late_min
    row.status = "late" if late_min > 0 else "present"

    db.commit()
    db.refresh(row)

    audit(db, actor=user, action="check_in", entity_type="attendance",
          entity_ref=f"{emp.code}:{work_date.isoformat()}",
          before=before,
          after={"check_in": row.check_in.isoformat(), "status": row.status,
                 "late_minutes": row.late_minutes},
          ip=request.client.host if request.client else None)
    return _serialize(row)


@router.post("/check-out")
def check_out(
    request: Request,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    emp = _employee(db, user)
    now = datetime.now(timezone.utc)

    # Resolve the shift and derive the shift-aware work date exactly as check-in
    # does, so a night-shift checkout after midnight closes the previous day's row.
    shift, work_date = resolve_shift_for_punch(db, emp.id, now)

    row = db.scalar(select(Attendance).where(
        Attendance.employee_id == emp.id, Attendance.work_date == work_date))
    if not row or not row.check_in:
        raise HTTPException(status.HTTP_409_CONFLICT, "Check in first")
    if row.check_out:
        raise HTTPException(status.HTTP_409_CONFLICT, "Already checked out today")

    before = {
        "check_in": row.check_in.isoformat() if row.check_in else None,
        "check_out": row.check_out.isoformat() if row.check_out else None,
        "status": row.status,
    }

    row.check_out = now
    row.source = "mobile"

    # Derived metrics
    early_out_min = 0
    overtime_min = 0
    if row.scheduled_out:
        early_out_min = max(
            0,
            _difference_minutes(row.scheduled_out, row.check_out)
            - (shift.grace_early_out_minutes if shift else 0),
        )
        ot = _difference_minutes(row.check_out, row.scheduled_out)
        threshold = shift.overtime_threshold_minutes if shift else 0
        if ot > threshold:
            overtime_min = ot - threshold
    row.early_out_minutes = early_out_min
    row.overtime_minutes = overtime_min
    row.status = "early_out" if early_out_min > 0 else ("present" if row.late_minutes == 0 else "late")

    db.commit()
    db.refresh(row)

    audit(db, actor=user, action="check_out", entity_type="attendance",
          entity_ref=f"{emp.code}:{work_date.isoformat()}",
          before=before,
          after={"check_out": row.check_out.isoformat(), "status": row.status,
                 "early_out_minutes": row.early_out_minutes,
                 "overtime_minutes": row.overtime_minutes},
          ip=request.client.host if request.client else None)
    return _serialize(row)

# ── Regularization (missed / wrong punch correction) ────────────────────────

class RegularizeIn(BaseModel):
    work_date: date
    check_in: str | None = None   # plant-local HH:MM
    check_out: str | None = None  # plant-local HH:MM
    reason: str = ""


class DecideIn(BaseModel):
    note: str = ""


def _can_approve(db: Session, user: User, employee_id: int) -> bool:
    if user.role.code in APPROVER_ROLES:
        return True
    if not user.employee_id:
        return False
    emp = db.get(Employee, employee_id)
    if not emp or not emp.department_id:
        return False
    dept = db.get(Department, emp.department_id)
    return bool(dept and dept.head_employee_id == user.employee_id)


def _parse_local(work_date: date, value: str | None, field: str) -> datetime | None:
    if not value:
        return None
    try:
        return local_hhmm_to_utc(work_date, value)
    except (ValueError, IndexError):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, f"{field} must be HH:MM")


@router.post("/regularize", status_code=status.HTTP_201_CREATED)
def request_regularization(
    body: RegularizeIn,
    request: Request,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    emp = _employee(db, user)
    if not body.check_in and not body.check_out:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Provide a corrected check-in or check-out")
    if body.work_date > date.today():
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Cannot regularize a future date")
    if not body.reason.strip():
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "A reason is required")

    requested_in = _parse_local(body.work_date, body.check_in, "check_in")
    requested_out = _parse_local(body.work_date, body.check_out, "check_out")
    if requested_in and requested_out and requested_out <= requested_in:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "check_out must be after check_in")

    row = AttendanceRegularization(
        employee_id=emp.id,
        work_date=body.work_date,
        requested_in=requested_in,
        requested_out=requested_out,
        reason=body.reason.strip(),
        created_by=user.id,
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    audit(db, actor=user, action="request", entity_type="attendance_regularization",
          entity_ref=str(row.id), after={"work_date": row.work_date.isoformat()},
          ip=request.client.host if request.client else None)

    head_id = None
    if emp.department_id:
        dept = db.get(Department, emp.department_id)
        if dept and dept.head_employee_id:
            head_emp = db.get(Employee, dept.head_employee_id)
            head_id = head_emp.user.id if head_emp and head_emp.user else None
    if head_id:
        notify(db, recipient_id=head_id, title="Attendance correction requested",
               body=f"{emp.name} · {row.work_date.isoformat()} · {row.reason}",
               entity_type="attendance", entity_ref=str(row.id))
    return _serialize_regularization(db, row)


@router.get("/regularizations")
def regularizations(
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    emp = _employee(db, user)
    mine = db.scalars(select(AttendanceRegularization)
                      .where(AttendanceRegularization.employee_id == emp.id)
                      .order_by(AttendanceRegularization.created_at.desc())
                      .limit(50)).all()

    can_approve = user.role.code in APPROVER_ROLES or (
        emp.department_id
        and (db.get(Department, emp.department_id).head_employee_id == emp.id
             if db.get(Department, emp.department_id) else False)
    )
    approvals: list[AttendanceRegularization] = []
    if can_approve:
        q = select(AttendanceRegularization).where(AttendanceRegularization.status == "pending")
        if user.role.code not in APPROVER_ROLES:
            staff_ids = select(Employee.id).where(Employee.department_id == emp.department_id)
            q = q.where(AttendanceRegularization.employee_id.in_(staff_ids))
        q = q.where(AttendanceRegularization.employee_id != emp.id)
        approvals = list(db.scalars(q.order_by(AttendanceRegularization.created_at)).all())

    return {
        "can_approve": can_approve,
        "mine": [_serialize_regularization(db, r) for r in mine],
        "approvals": [_serialize_regularization(db, r) for r in approvals],
    }


@router.post("/regularizations/{reg_id}/approve")
def approve_regularization(
    reg_id: int,
    body: DecideIn,
    request: Request,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    row = db.get(AttendanceRegularization, reg_id)
    if not row:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Regularization not found")
    if row.status != "pending":
        raise HTTPException(status.HTTP_409_CONFLICT, f"Already {row.status}")
    if not _can_approve(db, user, row.employee_id):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Not an approver for this request")

    shift = active_shift_for(db, row.employee_id, row.work_date)
    att = db.scalar(select(Attendance).where(
        Attendance.employee_id == row.employee_id, Attendance.work_date == row.work_date))
    if att is None:
        att = Attendance(employee_id=row.employee_id, work_date=row.work_date, source="regularized")
        db.add(att)
        db.flush()
    if shift:
        att.shift_id = shift.id
        scheduled_in, scheduled_out = shift_window(shift, row.work_date)
        att.scheduled_in = scheduled_in
        att.scheduled_out = scheduled_out
    if row.requested_in:
        att.check_in = row.requested_in
    if row.requested_out:
        att.check_out = row.requested_out
    _apply_metrics(att, shift)
    att.note = (f"Regularized: {row.reason}")[:500]

    row.status = "approved"
    row.decided_by = user.id
    row.decided_note = body.note
    row.decided_at = datetime.now(timezone.utc)
    db.commit()
    audit(db, actor=user, action="approve", entity_type="attendance_regularization",
          entity_ref=str(row.id), after={"status": "approved", "attendance_id": att.id},
          ip=request.client.host if request.client else None)
    emp = db.get(Employee, row.employee_id)
    if emp and emp.user:
        notify(db, recipient_id=emp.user.id, title="Attendance correction approved",
               body=f"{row.work_date.isoformat()} updated · {row.reason}",
               entity_type="attendance", entity_ref=str(row.id))
    return _serialize_regularization(db, row)


@router.post("/regularizations/{reg_id}/reject")
def reject_regularization(
    reg_id: int,
    body: DecideIn,
    request: Request,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    row = db.get(AttendanceRegularization, reg_id)
    if not row:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Regularization not found")
    if row.status != "pending":
        raise HTTPException(status.HTTP_409_CONFLICT, f"Already {row.status}")
    if not _can_approve(db, user, row.employee_id):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Not an approver for this request")

    row.status = "rejected"
    row.decided_by = user.id
    row.decided_note = body.note
    row.decided_at = datetime.now(timezone.utc)
    db.commit()
    audit(db, actor=user, action="reject", entity_type="attendance_regularization",
          entity_ref=str(row.id), after={"status": "rejected"},
          ip=request.client.host if request.client else None)
    emp = db.get(Employee, row.employee_id)
    if emp and emp.user:
        notify(db, recipient_id=emp.user.id, title="Attendance correction rejected",
               body=body.note or f"{row.work_date.isoformat()} correction was not approved",
               entity_type="attendance", entity_ref=str(row.id))
    return _serialize_regularization(db, row)
