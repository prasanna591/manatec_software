"""Shift & employee-shift management (AGENT.md §5 `[TODO]`: shifts)."""
from __future__ import annotations

from datetime import date, timedelta

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..db import get_db
from ..models import Attendance, Employee, EmployeeShift, Holiday, Shift, User
from ..schemas import (
    EmployeeShiftIn,
    EmployeeShiftOut,
    ShiftIn,
    ShiftOut,
)
from ..security import get_current_user, requires
from ..services import audit
from ..shift_service import active_shift_for, shift_window

router = APIRouter(prefix="/shifts", tags=["shifts"])


# ── Shift CRUD ─────────────────────────────────────────────────────────


@router.get("", response_model=list[ShiftOut])
def list_shifts(
    db: Session = Depends(get_db),
    _: User = Depends(requires("Employees", "view")),
):
    return list(db.scalars(select(Shift).order_by(Shift.code)).all())


@router.post("", response_model=ShiftOut, status_code=status.HTTP_201_CREATED)
def create_shift(
    body: ShiftIn,
    db: Session = Depends(get_db),
    actor: User = Depends(requires("Employees", "create")),
):
    if db.scalar(select(Shift.id).where(Shift.code == body.code)):
        raise HTTPException(status.HTTP_409_CONFLICT, f"Shift code {body.code} already exists")
    shift = Shift(**body.model_dump())
    db.add(shift)
    db.commit()
    db.refresh(shift)
    audit(db, actor=actor, action="create", entity_type="shift", entity_ref=shift.code)
    return shift


@router.put("/{shift_id}", response_model=ShiftOut)
def update_shift(
    shift_id: int,
    body: ShiftIn,
    db: Session = Depends(get_db),
    actor: User = Depends(requires("Employees", "edit")),
):
    shift = db.get(Shift, shift_id)
    if not shift:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Shift not found")
    for field, value in body.model_dump().items():
        setattr(shift, field, value)
    db.commit()
    db.refresh(shift)
    audit(db, actor=actor, action="edit", entity_type="shift", entity_ref=shift.code)
    return shift


@router.delete("/{shift_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_shift(
    shift_id: int,
    db: Session = Depends(get_db),
    actor: User = Depends(requires("Admin", "delete")),
):
    shift = db.get(Shift, shift_id)
    if not shift:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Shift not found")
    db.delete(shift)
    db.commit()
    audit(db, actor=actor, action="delete", entity_type="shift", entity_ref=shift.code)


# ── Employee → shift assignment ────────────────────────────────────────


@router.get("/assignments", response_model=list[EmployeeShiftOut])
def list_assignments(
    employee_id: int | None = None,
    db: Session = Depends(get_db),
    _: User = Depends(requires("Employees", "view")),
):
    q = select(EmployeeShift)
    if employee_id is not None:
        q = q.where(EmployeeShift.employee_id == employee_id)
    return list(db.scalars(q.order_by(EmployeeShift.employee_id, EmployeeShift.effective_from)).all())


@router.get("/me")
def my_schedule(
    days: int = 14,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """The caller's own shift schedule + holidays for the next `days` days.

    Open to every authenticated employee (no `Employees:view` grant needed), so
    the mobile Shift screen works for operators. Declared before `/{shift_id}`
    so "me" isn't parsed as a numeric shift id.
    """
    emp = db.get(Employee, user.employee_id) if user.employee_id else None
    if emp is None:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "No employee profile linked to your account")
    days = max(1, min(days, 60))
    start = date.today()
    end = start + timedelta(days=days - 1)

    holidays = {h.date: h.name for h in db.scalars(
        select(Holiday).where(Holiday.date >= start, Holiday.date <= end)).all()}
    att = {a.work_date: a for a in db.scalars(
        select(Attendance).where(Attendance.employee_id == emp.id,
                                 Attendance.work_date >= start,
                                 Attendance.work_date <= end)).all()}

    out = []
    cur = start
    while cur <= end:
        shift = active_shift_for(db, emp.id, cur)
        scheduled_in = scheduled_out = None
        if shift:
            scheduled_in, scheduled_out = shift_window(shift, cur)
        a = att.get(cur)
        out.append({
            "date": cur.isoformat(),
            "weekday": cur.strftime("%A"),
            "is_holiday": cur in holidays,
            "holiday_name": holidays.get(cur),
            "is_off": shift is None and cur not in holidays,
            "shift": {
                "id": shift.id,
                "code": shift.code,
                "name": shift.name,
                "start_time": shift.start_time,
                "end_time": shift.end_time,
                "is_night_shift": shift.is_night_shift,
            } if shift else None,
            "scheduled_in": scheduled_in.isoformat() if scheduled_in else None,
            "scheduled_out": scheduled_out.isoformat() if scheduled_out else None,
            "attendance": {
                "status": a.status,
                "check_in": a.check_in.isoformat() if a.check_in else None,
                "check_out": a.check_out.isoformat() if a.check_out else None,
            } if a else None,
        })
        cur += timedelta(days=1)
    return {"from_date": start.isoformat(), "to_date": end.isoformat(), "days": out}


@router.get("/{shift_id}", response_model=ShiftOut)
def get_shift(
    shift_id: int,
    db: Session = Depends(get_db),
    _: User = Depends(requires("Employees", "view")),
):
    shift = db.get(Shift, shift_id)
    if not shift:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Shift not found")
    return shift


@router.post("/assignments", response_model=EmployeeShiftOut, status_code=status.HTTP_201_CREATED)
def assign_shift(
    body: EmployeeShiftIn,
    db: Session = Depends(get_db),
    actor: User = Depends(requires("Employees", "create")),
):
    emp = db.get(Employee, body.employee_id)
    if not emp:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Employee not found")
    shift = db.get(Shift, body.shift_id)
    if not shift:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Shift not found")
    assignment = EmployeeShift(**body.model_dump())
    db.add(assignment)
    db.commit()
    db.refresh(assignment)
    audit(
        db,
        actor=actor,
        action="create",
        entity_type="employee_shift",
        entity_ref=f"emp:{emp.code}→shift:{shift.code}",
    )
    return assignment


# ── Effective shift for an employee on a date ──────────────────────────


@router.get("/effective/{employee_id}")
def effective_shift(
    employee_id: int,
    on: date | None = None,
    db: Session = Depends(get_db),
    _: User = Depends(requires("Employees", "view")),
):
    emp = db.get(Employee, employee_id)
    if not emp:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Employee not found")
    on = on or date.today()
    from ..shift_service import active_shift_for

    shift = active_shift_for(db, employee_id, on)
    if not shift:
        return {"employee_id": employee_id, "date": on.isoformat(), "shift": None}
    scheduled_in, scheduled_out = None, None
    if shift:
        from ..shift_service import shift_window
        scheduled_in, scheduled_out = shift_window(shift, on)
    return {
        "employee_id": employee_id,
        "employee_code": emp.code,
        "date": on.isoformat(),
        "shift": {
            "id": shift.id,
            "code": shift.code,
            "name": shift.name,
            "start_time": shift.start_time,
            "end_time": shift.end_time,
            "is_night_shift": shift.is_night_shift,
        },
        "scheduled_in": scheduled_in.isoformat() if scheduled_in else None,
        "scheduled_out": scheduled_out.isoformat() if scheduled_out else None,
    }
