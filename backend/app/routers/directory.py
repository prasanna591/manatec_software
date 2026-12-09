"""Company directory — read-only employee contact list for every authenticated user."""
from __future__ import annotations

from fastapi import APIRouter, Depends, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..db import get_db
from ..models import Department, Employee, User
from ..security import requires

router = APIRouter(prefix="/directory", tags=["directory"])


@router.get("")
def directory(
    q: str = Query("", max_length=100),
    department_id: int | None = None,
    limit: int = Query(500, ge=1, le=2000),
    db: Session = Depends(get_db),
    _: User = Depends(requires("Directory", "view")),
):
    stmt = select(Employee).where(Employee.active.is_(True))
    if department_id is not None:
        stmt = stmt.where(Employee.department_id == department_id)
    if q.strip():
        needle = f"%{q.strip().lower()}%"
        stmt = stmt.where(
            Employee.name.ilike(needle)
            | Employee.code.ilike(needle)
            | Employee.email.ilike(needle)
        )
    rows = db.scalars(stmt.order_by(Employee.name).limit(limit)).all()
    depts = {d.id: d for d in db.scalars(select(Department)).all()}
    out = []
    for emp in rows:
        dept = depts.get(emp.department_id) if emp.department_id else None
        out.append({
            "employee_id": emp.id,
            "code": emp.code,
            "name": emp.name,
            "department_id": emp.department_id,
            "department_name": dept.name if dept else None,
            "email": emp.email,
            "phone": emp.phone,
            "username": emp.user.username if emp.user else None,
            "role": emp.user.role.code if emp.user and emp.user.role else None,
        })
    return out
