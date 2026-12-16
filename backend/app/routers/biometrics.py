"""Biometric punch ingestion → automatic attendance (AGENT.md §5 `[TODO]`)."""
from __future__ import annotations

import io
from datetime import date, datetime, time, timezone

import pandas as pd
from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..db import get_db
from ..models import (
    Attendance,
    BiometricDevice,
    BiometricPunch,
    Employee,
    User,
)
from ..schemas import (
    AttendanceOut,
    BiometricDeviceIn,
    BiometricDeviceOut,
    BiometricPunchImportResult,
    BiometricPunchImportRow,
    BiometricPunchIn,
    BiometricPunchOut,
    map_legacy_status,
)
from ..security import requires
from ..shift_service import compute_attendance, process_unprocessed_punches

router = APIRouter(prefix="/biometrics", tags=["biometrics"])


# --- Device registry --------------------------------------------------------


@router.post(
    "/devices",
    response_model=BiometricDeviceOut,
    status_code=status.HTTP_201_CREATED,
)
def register_device(
    body: BiometricDeviceIn,
    db: Session = Depends(get_db),
    actor: User = Depends(requires("Attendance", "create")),
):
    """Register a biometric terminal (e.g. X2008 serial NCD8242102606)."""
    if db.scalar(select(BiometricDevice.id).where(BiometricDevice.serial_number == body.serial_number)):
        raise HTTPException(status.HTTP_409_CONFLICT, f"Device {body.serial_number} already registered")
    device = BiometricDevice(
        device_name=body.device_name,
        serial_number=body.serial_number.strip(),
        mac_address=body.mac_address.strip() if body.mac_address else None,
        platform=body.platform.strip() if body.platform else None,
        face_algorithm=body.face_algorithm.strip() if body.face_algorithm else None,
        mcu_version=body.mcu_version.strip() if body.mcu_version else None,
        firmware_version=body.firmware_version.strip() if body.firmware_version else None,
        system_version=body.system_version.strip() if body.system_version else None,
        notes=body.notes.strip(),
        created_by=actor.id,
    )
    db.add(device)
    db.commit()
    db.refresh(device)
    return device


@router.get("/devices", response_model=list[BiometricDeviceOut])
def list_devices(
    db: Session = Depends(get_db),
    _: User = Depends(requires("Attendance", "view")),
):
    """List all registered biometric devices."""
    rows = db.scalars(select(BiometricDevice).order_by(BiometricDevice.created_at.desc())).all()
    return rows


@router.get("/devices/{serial_number}", response_model=BiometricDeviceOut)
def get_device(
    serial_number: str,
    db: Session = Depends(get_db),
    _: User = Depends(requires("Attendance", "view")),
):
    """Get a single registered device by serial number."""
    device = db.scalar(select(BiometricDevice).where(BiometricDevice.serial_number == serial_number))
    if not device:
        raise HTTPException(status.HTTP_404_NOT_FOUND, f"Device {serial_number} not found")
    return device


@router.post("/devices/{serial_number}/sync", response_model=BiometricDeviceOut)
def mark_device_sync(
    serial_number: str,
    db: Session = Depends(get_db),
    actor: User = Depends(requires("Attendance", "create")),
):
    """Mark a device as recently synced (called after a successful import/push)."""
    device = db.scalar(select(BiometricDevice).where(BiometricDevice.serial_number == serial_number))
    if not device:
        raise HTTPException(status.HTTP_404_NOT_FOUND, f"Device {serial_number} not found")
    device.last_sync_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(device)
    return device


# --- Punch ingestion --------------------------------------------------------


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
        db.commit()
        db.refresh(punch)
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


# --- Excel / CSV import -----------------------------------------------------


def _parse_hhmm(value: str | None) -> time | None:
    """Parse 'HH:MM' or 'HH:MM:SS' into a time."""
    if not value or not str(value).strip():
        return None
    s = str(value).strip()
    for fmt in ("%H:%M:%S", "%H:%M"):
        try:
            return datetime.strptime(s, fmt).time()
        except ValueError:
            continue
    return None


def _parse_iso_date(value: str | None) -> date | None:
    """Parse 'YYYY-MM-DD' into a date."""
    if not value or not str(value).strip():
        return None
    try:
        return datetime.strptime(str(value).strip(), "%Y-%m-%d").date()
    except ValueError:
        return None


@router.post("/import", response_model=BiometricPunchImportResult)
def import_punches(
    file: UploadFile = File(...),
    device_serial: str | None = None,
    db: Session = Depends(get_db),
    actor: User = Depends(requires("Attendance", "create")),
):
    """Import attendance punches from the legacy Roadmap Excel/CSV export.

    Expected columns (case-insensitive):
      Employee, Name, Log Date, In Time, Out Time, Worked Hrs, OT Hrs,
      Late Hrs, Log Status, Adjustments

    Each row creates IN and/or OUT BiometricPunch rows which are then
    processed through compute_attendance (shift-aware work date, late/early/OT).
    """
    filename = file.filename or ""
    is_csv = filename.lower().endswith(".csv")

    try:
        contents = file.file.read()
    except Exception as exc:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, f"Cannot read file: {exc}") from exc

    try:
        if is_csv:
            df = pd.read_csv(io.BytesIO(contents), dtype=str)
        else:
            df = pd.read_excel(io.BytesIO(contents), dtype=str)
    except Exception as exc:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, f"Cannot parse file: {exc}") from exc

    # Normalize column names (strip, lower-case)
    df.columns = [str(c).strip().lower() for c in df.columns]

    required_cols = {"employee", "log date"}
    missing = required_cols - set(df.columns)
    if missing:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            f"Missing required columns: {', '.join(sorted(missing))}",
        )

    # Resolve device
    device = None
    if device_serial:
        device = db.scalar(select(BiometricDevice).where(BiometricDevice.serial_number == device_serial))
        if not device:
            raise HTTPException(status.HTTP_404_NOT_FOUND, f"Device {device_serial} not found")

    # Build employee lookup by code
    emp_rows = db.scalars(select(Employee.code, Employee.id)).all()
    emp_by_code = {str(c): i for c, i in emp_rows}

    total = len(df)
    imported = 0
    skipped = 0
    errors: list[dict] = []

    for idx, row in df.iterrows():
        row_num = idx + 2  # header is row 1
        emp_code = str(row.get("employee", "")).strip() if row.get("employee") else ""
        if not emp_code:
            skipped += 1
            errors.append({"row": row_num, "error": "Missing employee code"})
            continue

        emp_id = emp_by_code.get(emp_code)
        if not emp_id:
            skipped += 1
            errors.append({"row": row_num, "error": f"Unknown employee code {emp_code}"})
            continue

        log_date = _parse_iso_date(row.get("log date"))
        if not log_date:
            skipped += 1
            errors.append({"row": row_num, "error": f"Invalid log date {row.get('log date')}"})
            continue

        in_time = _parse_hhmm(row.get("in time"))
        out_time = _parse_hhmm(row.get("out time"))

        # Map legacy status
        legacy_status = str(row.get("log status", "")).strip()
        backend_status = map_legacy_status(legacy_status)

        # Create IN punch
        if in_time:
            punch_in = BiometricPunch(
                employee_code=emp_code,
                punch_at=datetime.combine(log_date, in_time, tzinfo=timezone.utc),
                punch_type="IN",
                device_id=device_serial or "legacy-import",
                source="legacy-import",
            )
            db.add(punch_in)
            db.flush()
            try:
                compute_attendance(
                    db,
                    employee_id=emp_id,
                    punch_at=punch_in.punch_at,
                    punch_type="IN",
                    device_id=device_serial or "legacy-import",
                    actor=actor,
                )
                punch_in.processed = True
                punch_in.processed_at = datetime.now(timezone.utc)
            except Exception as exc:
                punch_in.error = str(exc)[:200]
                punch_in.processed = False
                punch_in.processed_at = None
            imported += 1

        # Create OUT punch
        if out_time:
            punch_out = BiometricPunch(
                employee_code=emp_code,
                punch_at=datetime.combine(log_date, out_time, tzinfo=timezone.utc),
                punch_type="OUT",
                device_id=device_serial or "legacy-import",
                source="legacy-import",
            )
            db.add(punch_out)
            db.flush()
            try:
                compute_attendance(
                    db,
                    employee_id=emp_id,
                    punch_at=punch_out.punch_at,
                    punch_type="OUT",
                    device_id=device_serial or "legacy-import",
                    actor=actor,
                )
                punch_out.processed = True
                punch_out.processed_at = datetime.now(timezone.utc)
            except Exception as exc:
                punch_out.error = str(exc)[:200]
                punch_out.processed = False
                punch_out.processed_at = None
            imported += 1

        # Store the legacy status as a note on the attendance record if available
        # (compute_attendance already upserts the attendance row)
        if legacy_status and backend_status != "absent":
            att = db.scalar(
                select(Attendance).where(
                    Attendance.employee_id == emp_id,
                    Attendance.work_date == log_date,
                )
            )
            if att:
                att.status = backend_status
                att.note = (att.note or "") + f" | legacy:{legacy_status}"

    db.commit()
    return BiometricPunchImportResult(
        total_rows=total,
        imported=imported,
        skipped=skipped,
        errors=errors[:50],  # cap error list
    )


@router.get("/status-map")
def get_status_map(
    _: User = Depends(requires("Attendance", "view")),
):
    """Return the legacy Roadmap → backend attendance status mapping."""
    return {"mapping": map_legacy_status.__globals__["LEGACY_STATUS_MAP"]}
