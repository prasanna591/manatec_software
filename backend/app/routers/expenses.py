"""Expense / reimbursement claims — employee raises, dept head or HR decides."""
from __future__ import annotations

from datetime import date, datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..db import get_db
from ..models import Department, Employee, ExpenseClaim, Task, User
from ..security import has_permission, requires
from ..self_service import add_numbered, dept_head_user, employee, is_approver
from ..services import audit, notify

router = APIRouter(prefix="/expenses", tags=["expenses"])

CATEGORIES = ("travel", "food", "medical", "office", "fuel", "other")
STATUS_LABEL = {
    "pending": "Pending approval",
    "approved": "Approved",
    "rejected": "Rejected",
    "cancelled": "Cancelled",
}


class ClaimIn(BaseModel):
    category: str = Field("other", max_length=24)
    amount: float = Field(..., gt=0, le=10_000_000)
    expense_date: date
    description: str = Field("", max_length=2000)
    receipt_note: str = Field("", max_length=200)


class DecideIn(BaseModel):
    note: str = Field("", max_length=1000)


def _serialize(db: Session, c: ExpenseClaim) -> dict:
    emp = db.get(Employee, c.employee_id)
    return {
        "id": c.id,
        "claim_no": c.claim_no,
        "employee_id": c.employee_id,
        "employee_code": emp.code if emp else None,
        "employee_name": emp.name if emp else None,
        "department_id": emp.department_id if emp else None,
        "category": c.category,
        "amount": c.amount,
        "currency": c.currency,
        "expense_date": c.expense_date.isoformat(),
        "description": c.description,
        "receipt_note": c.receipt_note,
        "status": c.status,
        "status_label": STATUS_LABEL.get(c.status, c.status),
        "decided_note": c.decided_note,
        "created_at": c.created_at.isoformat(),
        "decided_at": c.decided_at.isoformat() if c.decided_at else None,
    }


@router.get("/me")
def my_claims(db: Session = Depends(get_db), user: User = Depends(requires("Expenses", "view"))):
    emp = employee(db, user)
    rows = db.scalars(select(ExpenseClaim).where(ExpenseClaim.employee_id == emp.id)
                      .order_by(ExpenseClaim.created_at.desc()).limit(100)).all()
    return [_serialize(db, c) for c in rows]


@router.get("/approvals")
def my_approvals(db: Session = Depends(get_db), user: User = Depends(requires("Expenses", "view"))):
    emp = employee(db, user)
    q = select(ExpenseClaim).where(ExpenseClaim.status == "pending")
    if not has_permission(db, user, "Expenses", "approve"):
        # A department head may decide for their own team even when the role
        # carries no company-wide approve grant.
        dept = db.get(Department, emp.department_id) if emp.department_id else None
        if not dept or dept.head_employee_id != emp.id:
            return []
        staff = select(Employee.id).where(Employee.department_id == emp.department_id)
        q = q.where(ExpenseClaim.employee_id.in_(staff))
    q = q.where(ExpenseClaim.employee_id != emp.id)
    rows = db.scalars(q.order_by(ExpenseClaim.created_at)).all()
    return [_serialize(db, c) for c in rows]


@router.post("", status_code=status.HTTP_201_CREATED)
def create_claim(
    body: ClaimIn,
    request: Request,
    db: Session = Depends(get_db),
    user: User = Depends(requires("Expenses", "create")),
):
    emp = employee(db, user)
    if body.category not in CATEGORIES:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, f"category must be one of {CATEGORIES}")
    if body.expense_date > date.today():
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Expense date cannot be in the future")
    if not body.description.strip():
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Describe what the expense was for")

    claim = add_numbered(
        db,
        ExpenseClaim,
        "claim_no",
        "EXP",
        employee_id=emp.id,
        category=body.category,
        amount=round(body.amount, 2),
        expense_date=body.expense_date,
        description=body.description.strip(),
        receipt_note=body.receipt_note.strip(),
        created_by=user.id,
    )
    audit(db, actor=user, action="create", entity_type="expense", entity_ref=claim.claim_no,
          after={"amount": claim.amount, "category": claim.category},
          ip=request.client.host if request.client else None)

    head = dept_head_user(db, emp)
    if head and head.id != user.id:
        notify(db, recipient_id=head.id, title="Expense claim pending",
               body=f"{emp.name} · {claim.category} · ₹{claim.amount:.0f}",
               entity_type="expense", entity_ref=str(claim.id))
        db.add(Task(type="approval", title="Approve expense claim",
                    description=f"{emp.name} · {claim.category} · ₹{claim.amount:.0f} · "
                                f"{claim.expense_date}",
                    source_ref=f"expense:{claim.id}", assigned_to=head.id,
                    department_id=emp.department_id, priority="normal", created_by=user.id))
        db.commit()
    return _serialize(db, claim)


@router.post("/{claim_id}/approve")
def approve_claim(
    claim_id: int,
    body: DecideIn,
    request: Request,
    db: Session = Depends(get_db),
    user: User = Depends(requires("Expenses", "view")),
):
    claim = db.get(ExpenseClaim, claim_id)
    if not claim:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Claim not found")
    if claim.status != "pending":
        raise HTTPException(status.HTTP_409_CONFLICT, f"Already {claim.status}")
    if not is_approver(db, user, claim.employee_id, "Expenses"):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Not an approver for this claim")
    claim.status = "approved"
    claim.decided_by = user.id
    claim.decided_note = body.note
    claim.decided_at = datetime.now(timezone.utc)
    _close_task(db, claim.id)
    db.commit()
    audit(db, actor=user, action="approve", entity_type="expense", entity_ref=claim.claim_no,
          after={"status": "approved"}, ip=request.client.host if request.client else None)
    _notify_applicant(db, claim, "Expense claim approved",
                      f"{claim.claim_no} · ₹{claim.amount:.0f} approved")
    return _serialize(db, claim)


@router.post("/{claim_id}/reject")
def reject_claim(
    claim_id: int,
    body: DecideIn,
    request: Request,
    db: Session = Depends(get_db),
    user: User = Depends(requires("Expenses", "view")),
):
    claim = db.get(ExpenseClaim, claim_id)
    if not claim:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Claim not found")
    if claim.status != "pending":
        raise HTTPException(status.HTTP_409_CONFLICT, f"Already {claim.status}")
    if not is_approver(db, user, claim.employee_id, "Expenses"):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Not an approver for this claim")
    claim.status = "rejected"
    claim.decided_by = user.id
    claim.decided_note = body.note
    claim.decided_at = datetime.now(timezone.utc)
    _close_task(db, claim.id)
    db.commit()
    audit(db, actor=user, action="reject", entity_type="expense", entity_ref=claim.claim_no,
          after={"status": "rejected"}, ip=request.client.host if request.client else None)
    _notify_applicant(db, claim, "Expense claim rejected",
                      body.note or f"{claim.claim_no} was not approved")
    return _serialize(db, claim)


@router.post("/{claim_id}/cancel")
def cancel_claim(
    claim_id: int,
    request: Request,
    db: Session = Depends(get_db),
    user: User = Depends(requires("Expenses", "view")),
):
    claim = db.get(ExpenseClaim, claim_id)
    if not claim:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Claim not found")
    emp = employee(db, user)
    if claim.employee_id != emp.id:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "You can only cancel your own claims")
    if claim.status != "pending":
        raise HTTPException(status.HTTP_409_CONFLICT, f"Cannot cancel a {claim.status} claim")
    claim.status = "cancelled"
    _close_task(db, claim.id)
    db.commit()
    audit(db, actor=user, action="cancel", entity_type="expense", entity_ref=claim.claim_no,
          after={"status": "cancelled"}, ip=request.client.host if request.client else None)
    return _serialize(db, claim)


def _close_task(db: Session, claim_id: int) -> None:
    task = db.scalar(select(Task).where(Task.source_ref == f"expense:{claim_id}",
                                        Task.type == "approval"))
    if task:
        task.status = "done"


def _notify_applicant(db: Session, claim: ExpenseClaim, title: str, body: str) -> None:
    emp = db.get(Employee, claim.employee_id)
    if emp and emp.user:
        notify(db, recipient_id=emp.user.id, title=title, body=body,
               entity_type="expense", entity_ref=str(claim.id))
