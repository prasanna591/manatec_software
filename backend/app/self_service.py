"""Shared helpers for the HR self-service modules (expenses, overtime, helpdesk).

These modules all follow the same shape: the employee raises a record, their
department head / HR decides it, and the applicant is notified. Keeping the
approver rule in one place means the three flows can never drift apart.
"""
from __future__ import annotations

from fastapi import HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from .models import Department, Employee, User
from .security import has_permission


def employee(db: Session, user: User) -> Employee:
    emp = db.get(Employee, user.employee_id) if user.employee_id else None
    if emp is None:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "No employee profile linked to your account")
    return emp


def dept_head_user(db: Session, emp: Employee) -> User | None:
    if not emp.department_id:
        return None
    dept = db.get(Department, emp.department_id)
    if not dept or not dept.head_employee_id:
        return None
    head = db.get(Employee, dept.head_employee_id)
    return head.user if head and head.user else None


def is_approver(db: Session, user: User, employee_id: int, module: str) -> bool:
    """The role's ``module:approve`` grant, or the applicant's department head."""
    if has_permission(db, user, module, "approve"):
        return True
    emp = db.get(Employee, employee_id)
    if not emp or not emp.department_id or not user.employee_id:
        return False
    dept = db.get(Department, emp.department_id)
    return bool(dept and dept.head_employee_id == user.employee_id)


def next_no(db: Session, model, prefix: str) -> str:
    """Sequential document number, e.g. EXP0007. Uses max(id) so deletions don't collide."""
    last = db.scalar(select(func.max(model.id))) or 0
    return f"{prefix}{last + 1:04d}"


def add_numbered(db: Session, model, no_field: str, prefix: str, **fields):
    """Insert a row with a generated document number, retrying a concurrent clash.

    Two requests can read the same ``max(id)`` before either commits; the unique
    index then rejects one. Recompute and retry instead of returning a 500.
    """
    for attempt in range(3):
        row = model(**{no_field: next_no(db, model, prefix)}, **fields)
        db.add(row)
        try:
            db.commit()
        except IntegrityError:
            db.rollback()
            if attempt == 2:
                raise HTTPException(
                    status.HTTP_409_CONFLICT,
                    "Could not allocate a document number, please retry",
                )
        else:
            db.refresh(row)
            return row
    raise AssertionError("unreachable")
