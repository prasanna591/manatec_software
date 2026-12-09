"""Shift engine + biometric-to-attendance pipeline (AGENT.md §5 `[TODO]`).

Core ideas:
- A `Shift` defines a daily window (start/end `HH:MM`), grace periods and the
  weekdays it applies to. Night shifts cross midnight (`is_night_shift=True`).
- `EmployeeShift` assigns an employee to a shift within an effective date window.
- When a biometric punch arrives (`employee_code`, `punch_at`, IN/OUT), the
  pipeline resolves the employee, finds their active shift for that date,
  derives the `work_date` (night-shift punches after midnight belong to the
  previous day), and upserts an `Attendance` row with scheduled/actual times,
  late / early-out / overtime minutes and a derived status.
"""

from __future__ import annotations

from datetime import date, datetime, time, timedelta, timezone
from typing import Optional
from zoneinfo import ZoneInfo

from sqlalchemy import select
from sqlalchemy.orm import Session

from .config import get_settings
from .models import (
    Attendance,
    BiometricPunch,
    Employee,
    EmployeeShift,
    Shift,
    User,
)
from .services import audit


def _parse_hhmm(value: str) -> time:
    """Parse "HH:MM" into a time."""
    h, m = value.split(":")
    return time(int(h), int(m))


def local_tz() -> ZoneInfo:
    """The plant's wall-clock timezone in which shift times are defined."""
    return ZoneInfo(get_settings().plant_timezone)


def to_local(dt: datetime) -> datetime:
    """Normalize a (possibly naive UTC) datetime into the plant timezone."""
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(local_tz())


def _combine(dt: date, t: time) -> datetime:
    """Combine a plant-local date + time into a UTC datetime (stored form)."""
    return datetime.combine(dt, t, tzinfo=local_tz()).astimezone(timezone.utc)


def local_hhmm_to_utc(work_date: date, value: str) -> datetime:
    """Turn a plant-local ``HH:MM`` on ``work_date`` into a stored UTC datetime."""
    return _combine(work_date, _parse_hhmm(value))


def _applies_on(shift: Shift, d: date) -> bool:
    weekdays = {
        0: shift.applies_mon, 1: shift.applies_tue, 2: shift.applies_wed,
        3: shift.applies_thu, 4: shift.applies_fri, 5: shift.applies_sat,
        6: shift.applies_sun,
    }
    return bool(weekdays[d.weekday()])


def active_shift_for(db: Session, employee_id: int, on: date) -> Optional[Shift]:
    """Return the active shift assigned to an employee effective on `on`."""
    assignment = db.scalar(
        select(EmployeeShift)
        .where(
            EmployeeShift.employee_id == employee_id,
            EmployeeShift.effective_from <= on,
            (EmployeeShift.effective_to.is_(None)) | (EmployeeShift.effective_to >= on),
        )
        .order_by(EmployeeShift.is_primary.desc(), EmployeeShift.id)
    )
    if not assignment:
        return None
    shift = db.get(Shift, assignment.shift_id)
    if not shift or not shift.active:
        return None
    if not _applies_on(shift, on):
        return None
    return shift


def work_date_for_punch(punch_at: datetime, shift: Shift) -> date:
    """Derive the attendance work date for a punch.

    For a night shift (e.g. 22:00→06:00) a punch at 01:00 local time belongs to
    the *previous* calendar day's shift. For a day shift the work date is the
    punch's local calendar date.
    """
    local = to_local(punch_at)
    d = local.date()
    t = local.timetz().replace(tzinfo=None)
    if shift.is_night_shift:
        end_t = _parse_hhmm(shift.end_time)
        # Punch before the shift's end time on a new calendar day belongs to
        # the night shift that started the previous evening.
        if t < end_t:
            return d - timedelta(days=1)
    return d


def resolve_shift_for_punch(
    db: Session, employee_id: int, punch_at: datetime
) -> tuple[Optional[Shift], date]:
    """Resolve the shift and work date that own a punch, including after midnight.

    Shift definitions are plant-local wall-clock times, so the punch is
    normalized into the plant timezone before any calendar/weekday reasoning.
    A night shift that ends at 06:00 has no assignment on the calendar day after
    midnight when it only applies to weekdays up to Friday. Look back one day
    for an active night shift before giving up.
    """
    punch_utc = punch_at if punch_at.tzinfo else punch_at.replace(tzinfo=timezone.utc)
    local = to_local(punch_utc)
    calendar_day = local.date()
    shift = active_shift_for(db, employee_id, calendar_day)
    if shift:
        work_date = work_date_for_punch(punch_utc, shift)
        if work_date != calendar_day:
            assigned = active_shift_for(db, employee_id, work_date)
            if assigned:
                shift = assigned
        return shift, work_date

    previous_day = calendar_day - timedelta(days=1)
    previous_shift = active_shift_for(db, employee_id, previous_day)
    if previous_shift and previous_shift.is_night_shift:
        if local.timetz().replace(tzinfo=None) < _parse_hhmm(previous_shift.end_time):
            return previous_shift, previous_day
    return None, calendar_day


def shift_window(shift: Shift, work_date: date) -> tuple[datetime, datetime]:
    """Return (scheduled_in, scheduled_out) datetimes for a shift on a work date.

    Night shifts: scheduled_out lands on the next calendar day.
    """
    start_t = _parse_hhmm(shift.start_time)
    end_t = _parse_hhmm(shift.end_time)
    scheduled_in = _combine(work_date, start_t)
    if shift.is_night_shift and end_t <= start_t:
        scheduled_out = _combine(work_date + timedelta(days=1), end_t)
    else:
        scheduled_out = _combine(work_date, end_t)
    return scheduled_in, scheduled_out


def _status_for(late_min: int, early_out_min: int, has_in: bool, has_out: bool) -> str:
    if not has_in:
        return "absent"
    if not has_out:
        return "present"  # still open
    if late_min > 0:
        return "late"
    if early_out_min > 0:
        return "early_out"
    return "present"


def compute_attendance(
    db: Session,
    employee_id: int,
    punch_at: datetime,
    punch_type: str,
    device_id: Optional[str] = None,
    actor: Optional[User] = None,
) -> Attendance:
    """Process a single biometric punch into an Attendance row.

    Idempotent per (employee, work_date): an existing row is updated rather
    than duplicated. Returns the Attendance row.
    """
    if punch_type not in {"IN", "OUT"}:
        raise ValueError(f"Unsupported punch type: {punch_type}")
    emp = db.get(Employee, employee_id)
    if emp is None:
        raise ValueError(f"Employee {employee_id} not found")

    # Normalize to UTC so a punch carrying a local offset is not stored as if
    # its wall-clock were UTC (that would skew late/early/overtime by the offset).
    punch_utc = (
        punch_at.replace(tzinfo=timezone.utc)
        if punch_at.tzinfo is None
        else punch_at.astimezone(timezone.utc)
    )

    # Resolve the active shift and work date for this punch.
    shift, work_date = resolve_shift_for_punch(db, employee_id, punch_utc)

    # Upsert the attendance row for this (employee, work_date).
    row = db.scalar(
        select(Attendance).where(
            Attendance.employee_id == employee_id,
            Attendance.work_date == work_date,
        )
    )
    created = row is None
    if created:
        row = Attendance(
            employee_id=employee_id,
            work_date=work_date,
            source="biometric",
            bio_device_id=device_id,
            status="absent",
        )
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

    if punch_type == "IN":
        row.check_in = punch_utc
        row.bio_device_id = device_id or row.bio_device_id
    elif punch_type == "OUT":
        row.check_out = punch_utc

    # --- derived metrics ---
    late_min = 0
    early_out_min = 0
    overtime_min = 0

    if row.check_in and row.scheduled_in:
        late_min = max(
            0,
            int((row.check_in - row.scheduled_in).total_seconds() // 60)
            - (shift.grace_late_minutes if shift else 0),
        )
    if row.check_out and row.scheduled_out:
        early_out_min = max(
            0,
            int((row.scheduled_out - row.check_out).total_seconds() // 60)
            - (shift.grace_early_out_minutes if shift else 0),
        )
        ot = int((row.check_out - row.scheduled_out).total_seconds() // 60)
        if ot > (shift.overtime_threshold_minutes if shift else 0):
            overtime_min = ot - (shift.overtime_threshold_minutes if shift else 0)

    row.late_minutes = late_min
    row.early_out_minutes = early_out_min
    row.overtime_minutes = overtime_min
    row.status = _status_for(late_min, early_out_min, bool(row.check_in), bool(row.check_out))

    db.commit()
    db.refresh(row)

    audit(
        db,
        actor=actor,
        action=f"attendance_{punch_type.lower()}",
        entity_type="attendance",
        entity_ref=f"{emp.code}:{work_date.isoformat()}",
        before=before,
        after={
            "check_in": row.check_in.isoformat() if row.check_in else None,
            "check_out": row.check_out.isoformat() if row.check_out else None,
            "status": row.status,
            "late_minutes": row.late_minutes,
            "early_out_minutes": row.early_out_minutes,
            "overtime_minutes": row.overtime_minutes,
        },
        ip=None,
    )
    return row


def process_unprocessed_punches(db: Session, actor: User | None = None) -> list[Attendance]:
    """Process every unprocessed BiometricPunch in punch-time order.

    Returns the list of Attendance rows touched. Punches that fail (unknown
    employee, etc.) are marked with an error and skipped.
    """
    punches = db.scalars(
        select(BiometricPunch)
        .where(BiometricPunch.processed.is_(False))
        .order_by(BiometricPunch.punch_at.asc())
    ).all()

    touched: list[Attendance] = []
    for punch in punches:
        try:
            emp = db.scalar(select(Employee).where(Employee.code == punch.employee_code))
            if not emp:
                punch.error = f"Unknown employee code {punch.employee_code}"
                punch.processed = True
                punch.processed_at = datetime.now(timezone.utc)
                db.add(punch)
                continue
            row = compute_attendance(
                db,
                employee_id=emp.id,
                punch_at=punch.punch_at,
                punch_type=punch.punch_type,
                device_id=punch.device_id,
                actor=actor,
            )
            punch.attendance_id = row.id
            punch.processed = True
            punch.processed_at = datetime.now(timezone.utc)
            db.add(punch)
            touched.append(row)
        except ValueError as exc:  # permanent: bad punch type / missing employee
            punch.error = str(exc)[:200]
            punch.processed = True
            punch.processed_at = datetime.now(timezone.utc)
            db.add(punch)
        except Exception as exc:  # transient: keep it retryable on the next run
            punch.error = str(exc)[:200]
            punch.processed = False
            punch.processed_at = None
            db.add(punch)
    db.commit()
    return touched
