"""Biometric punch ingestion → automatic attendance (AGENT.md §5 `[TODO]`)."""
from __future__ import annotations

from datetime import date, datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..db import get_db
from ..models import Attendance, BiometricPunch, Employee, User
from ..schemas import AttendanceOut, BiometricPunchIn, BiometricPunchOut
from ..security import requires
from ..shift_service import compute_attendance, process_unprocessed_punches

router = APIRouter(prefix="/biometrics", tags=["biometrics"])


@router.post("/punch", response_model=BiometricPunchOut, status_code=status.HTTP_201_CREATED)
def ingest_punch(
    body: BiometricPunchIn,
    db: Session = Depends(get_db),
    actor: User = Depends(requires("Attendance", "create")),
):
    """Receive a single biometric punch and update attendance immediately."""
    punch_at = datetime.fromisoformat(body.punch_at.replace("Z", "+00:00"))
    if punch_at.tzinfo is None:
        punch_at = punch_at.replace(tzinfo=timezone.utc)
    else:
        punch_at = punch_at.astimezone(timezone.utc)

    punch = BiometricPunch(
        employee_code=body.employee_code,
        punch_at=punch_at,
        punch_type=body.punch_type,
        device_id=body.device_id,
        source=body.source,
    )
    db.add(punch)
    db.commit()
    db.refresh(punch)

    # Resolve employee and auto-compute attendance.
    emp = db.scalar(select(Employee).where(Employee.code == body.employee_code))
    if not emp:
        punch.error = f"Unknown employee code {body.employee_code}"
        punch.processed = True
        punch.processed_at = datetime.now(timezone.utc)
        db.add(punch)
        db.commit()
        db.refresh(punch)
        return punch

    try:
        row = compute_attendance(
            db,
            employee_id=emp.id,
            punch_at=punch_at,
            punch_type=body.punch_type,
            device_id=body.device_id,
            actor=actor,
        )
        punch.attendance_id = row.id
        punch.processed = True
        punch.processed_at = datetime.now(timezone.utc)
        db.add(punch)
        db.commit()
        db.refresh(punch)
    except ValueError as exc:  # permanent: no retry
        punch.error = str(exc)[:200]
        punch.processed = True
        punch.processed_at = datetime.now(timezone.utc)
        db.add(punch)
    except Exception as exc:  # transient: retry on the next batch run
        punch.error = str(exc)[:200]
        punch.processed = False
        punch.processed_at = None
        db.add(punch)
        db.commit()
        db.refresh(punch)

    return punch


@router.post("/process-batch", response_model=list[AttendanceOut])
def process_batch(
    db: Session = Depends(get_db),
    actor: User = Depends(requires("Attendance", "create")),
):
    """Process every unprocessed biometric punch in time order."""
    rows = process_unprocessed_punches(db, actor=actor)
    return rows


@router.get("/punches", response_model=list[BiometricPunchOut])
def list_punches(
    processed: bool | None = None,
    employee_code: str | None = None,
    db: Session = Depends(get_db),
    _: User = Depends(requires("Attendance", "view")),
):
    q = select(BiometricPunch).order_by(BiometricPunch.punch_at.desc())
    if processed is not None:
        q = q.where(BiometricPunch.processed == processed)
    if employee_code:
        q = q.where(BiometricPunch.employee_code == employee_code)
    return list(db.scalars(q.limit(500)).all())


@router.get("/attendance/{employee_id}", response_model=list[AttendanceOut])
def attendance_for_employee(
    employee_id: int,
    from_date: str | None = None,
    to_date: str | None = None,
    db: Session = Depends(get_db),
    _: User = Depends(requires("Attendance", "view")),
):
    emp = db.get(Employee, employee_id)
    if not emp:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Employee not found")
    q = select(Attendance).where(Attendance.employee_id == employee_id)
    try:
        parsed_from = date.fromisoformat(from_date) if from_date else None
        parsed_to = date.fromisoformat(to_date) if to_date else None
    except ValueError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Dates must be YYYY-MM-DD") from exc
    if parsed_from:
        q = q.where(Attendance.work_date >= parsed_from)
    if parsed_to:
        q = q.where(Attendance.work_date <= parsed_to)
    rows = list(
        db.scalars(q.order_by(Attendance.work_date.desc()).limit(120)).all()
    )
    return rows
