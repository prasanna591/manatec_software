"""Overtime booking — employee requests extra hours; approval updates attendance."""
from __future__ import annotations

from datetime import date, datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..db import get_db
from ..models import Attendance, Department, Employee, OvertimeRequest, Task, User
from ..security import has_permission, requires
from ..self_service import add_numbered, dept_head_user, employee, is_approver
from ..services import audit, notify

router = APIRouter(prefix="/overtime", tags=["overtime"])

STATUS_LABEL = {
    "pending": "Pending approval",
    "approved": "Approved",
    "rejected": "Rejected",
    "cancelled": "Cancelled",
}


class OvertimeIn(BaseModel):
    work_date: date
    minutes: int = Field(..., ge=15, le=720)
    reason: str = Field("", max_length=2000)


class DecideIn(BaseModel):
    note: str = Field("", max_length=1000)


def _serialize(db: Session, r: OvertimeRequest) -> dict:
    emp = db.get(Employee, r.employee_id)
    return {
        "id": r.id,
        "req_no": r.req_no,
        "employee_id": r.employee_id,
        "employee_code": emp.code if emp else None,
        "employee_name": emp.name if emp else None,
        "department_id": emp.department_id if emp else None,
        "work_date": r.work_date.isoformat(),
        "minutes": r.minutes,
        "reason": r.reason,
        "status": r.status,
        "status_label": STATUS_LABEL.get(r.status, r.status),
        "decided_note": r.decided_note,
        "created_at": r.created_at.isoformat(),
        "decided_at": r.decided_at.isoformat() if r.decided_at else None,
    }


@router.get("/me")
def my_requests(db: Session = Depends(get_db), user: User = Depends(requires("Overtime", "view"))):
    emp = employee(db, user)
    rows = db.scalars(select(OvertimeRequest).where(OvertimeRequest.employee_id == emp.id)
                      .order_by(OvertimeRequest.work_date.desc()).limit(100)).all()
    return [_serialize(db, r) for r in rows]


@router.get("/approvals")
def my_approvals(db: Session = Depends(get_db), user: User = Depends(requires("Overtime", "view"))):
    emp = employee(db, user)
    q = select(OvertimeRequest).where(OvertimeRequest.status == "pending")
    if not has_permission(db, user, "Overtime", "approve"):
        # A department head may decide for their own team even when the role
        # carries no company-wide approve grant.
        dept = db.get(Department, emp.department_id) if emp.department_id else None
        if not dept or dept.head_employee_id != emp.id:
            return []
        staff = select(Employee.id).where(Employee.department_id == emp.department_id)
        q = q.where(OvertimeRequest.employee_id.in_(staff))
    q = q.where(OvertimeRequest.employee_id != emp.id)
    rows = db.scalars(q.order_by(OvertimeRequest.created_at)).all()
    return [_serialize(db, r) for r in rows]


@router.post("", status_code=status.HTTP_201_CREATED)
def create_request(
    body: OvertimeIn,
    request: Request,
    db: Session = Depends(get_db),
    user: User = Depends(requires("Overtime", "create")),
):
    emp = employee(db, user)
    if body.work_date > date.today():
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Overtime can only be booked for a past or today's date")
    if not body.reason.strip():
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "A reason is required")

    row = add_numbered(
        db,
        OvertimeRequest,
        "req_no",
        "OT",
        employee_id=emp.id,
        work_date=body.work_date,
        minutes=body.minutes,
        reason=body.reason.strip(),
        created_by=user.id,
    )
    audit(db, actor=user, action="create", entity_type="overtime", entity_ref=row.req_no,
          after={"minutes": row.minutes, "work_date": row.work_date.isoformat()},
          ip=request.client.host if request.client else None)

    head = dept_head_user(db, emp)
    if head and head.id != user.id:
        notify(db, recipient_id=head.id, title="Overtime request pending",
               body=f"{emp.name} · {row.minutes} min · {row.work_date}",
               entity_type="overtime", entity_ref=str(row.id))
        db.add(Task(type="approval", title="Approve overtime request",
                    description=f"{emp.name} · {row.minutes} min on {row.work_date}",
                    source_ref=f"overtime:{row.id}", assigned_to=head.id,
                    department_id=emp.department_id, priority="normal", created_by=user.id))
        db.commit()
    return _serialize(db, row)


@router.post("/{req_id}/approve")
def approve_request(
    req_id: int,
    body: DecideIn,
    request: Request,
    db: Session = Depends(get_db),
    user: User = Depends(requires("Overtime", "view")),
):
    row = db.get(OvertimeRequest, req_id)
    if not row:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Overtime request not found")
    if row.status != "pending":
        raise HTTPException(status.HTTP_409_CONFLICT, f"Already {row.status}")
    if not is_approver(db, user, row.employee_id, "Overtime"):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Not an approver for this request")

    row.status = "approved"
    row.decided_by = user.id
    row.decided_note = body.note
    row.decided_at = datetime.now(timezone.utc)

    # Fold every approved request for the day into attendance so multiple
    # approved entries add up rather than the last one winning.
    total = db.scalar(select(func.coalesce(func.sum(OvertimeRequest.minutes), 0)).where(
        OvertimeRequest.employee_id == row.employee_id,
        OvertimeRequest.work_date == row.work_date,
        OvertimeRequest.status == "approved"))
    att = db.scalar(select(Attendance).where(
        Attendance.employee_id == row.employee_id,
        Attendance.work_date == row.work_date))
    if att is not None and (total or 0) > (att.overtime_minutes or 0):
        att.overtime_minutes = int(total)

    _close_task(db, row.id)
    db.commit()
    audit(db, actor=user, action="approve", entity_type="overtime", entity_ref=row.req_no,
          after={"status": "approved", "minutes": row.minutes},
          ip=request.client.host if request.client else None)
    _notify_applicant(db, row, "Overtime approved",
                      f"{row.req_no} · {row.minutes} min on {row.work_date}")
    return _serialize(db, row)


@router.post("/{req_id}/reject")
def reject_request(
    req_id: int,
    body: DecideIn,
    request: Request,
    db: Session = Depends(get_db),
    user: User = Depends(requires("Overtime", "view")),
):
    row = db.get(OvertimeRequest, req_id)
    if not row:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Overtime request not found")
    if row.status != "pending":
        raise HTTPException(status.HTTP_409_CONFLICT, f"Already {row.status}")
    if not is_approver(db, user, row.employee_id, "Overtime"):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Not an approver for this request")
    row.status = "rejected"
    row.decided_by = user.id
    row.decided_note = body.note
    row.decided_at = datetime.now(timezone.utc)
    _close_task(db, row.id)
    db.commit()
    audit(db, actor=user, action="reject", entity_type="overtime", entity_ref=row.req_no,
          after={"status": "rejected"}, ip=request.client.host if request.client else None)
    _notify_applicant(db, row, "Overtime rejected",
                      body.note or f"{row.req_no} was not approved")
    return _serialize(db, row)


@router.post("/{req_id}/cancel")
def cancel_request(
    req_id: int,
    request: Request,
    db: Session = Depends(get_db),
    user: User = Depends(requires("Overtime", "view")),
):
    row = db.get(OvertimeRequest, req_id)
    if not row:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Overtime request not found")
    emp = employee(db, user)
    if row.employee_id != emp.id:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "You can only cancel your own requests")
    if row.status != "pending":
        raise HTTPException(status.HTTP_409_CONFLICT, f"Cannot cancel a {row.status} request")
    row.status = "cancelled"
    _close_task(db, row.id)
    db.commit()
    audit(db, actor=user, action="cancel", entity_type="overtime", entity_ref=row.req_no,
          after={"status": "cancelled"}, ip=request.client.host if request.client else None)
    return _serialize(db, row)


def _close_task(db: Session, req_id: int) -> None:
    task = db.scalar(select(Task).where(Task.source_ref == f"overtime:{req_id}",
                                        Task.type == "approval"))
    if task:
        task.status = "done"


def _notify_applicant(db: Session, row: OvertimeRequest, title: str, body: str) -> None:
    emp = db.get(Employee, row.employee_id)
    if emp and emp.user:
        notify(db, recipient_id=emp.user.id, title=title, body=body,
               entity_type="overtime", entity_ref=str(row.id))
