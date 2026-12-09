"""Plant holiday calendar — read for everyone, maintained by HR / admin.

Holidays are excluded from leave day counts (see `routers/leave.py`) and shown
on the mobile shift/holiday views so the floor can plan around shutdowns.
"""
from __future__ import annotations

from datetime import date

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, field_validator
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..db import get_db
from ..models import Holiday, User
from ..security import get_current_user, requires
from ..services import audit

router = APIRouter(prefix="/holidays", tags=["holidays"])


class HolidayIn(BaseModel):
    name: str
    date: date
    kind: str = "public"
    note: str = ""

    @field_validator("kind")
    @classmethod
    def _kind(cls, value: str) -> str:
        value = value.lower()
        if value not in {"public", "festival", "optional"}:
            raise ValueError("kind must be public, festival or optional")
        return value


def _serialize(h: Holiday) -> dict:
    return {
        "id": h.id,
        "name": h.name,
        "date": h.date.isoformat(),
        "kind": h.kind,
        "note": h.note,
    }


@router.get("")
def list_holidays(
    year: int | None = None,
    db: Session = Depends(get_db),
    _: User = Depends(get_current_user),
):
    q = select(Holiday)
    if year:
        q = q.where(Holiday.date >= date(year, 1, 1), Holiday.date <= date(year, 12, 31))
    rows = db.scalars(q.order_by(Holiday.date)).all()
    return [_serialize(h) for h in rows]


@router.post("", status_code=status.HTTP_201_CREATED)
def create_holiday(
    body: HolidayIn,
    db: Session = Depends(get_db),
    actor: User = Depends(requires("Admin", "create")),
):
    if db.scalar(select(Holiday.id).where(Holiday.date == body.date)):
        raise HTTPException(status.HTTP_409_CONFLICT, "A holiday already exists on that date")
    holiday = Holiday(**body.model_dump())
    db.add(holiday)
    db.commit()
    db.refresh(holiday)
    audit(db, actor=actor, action="create", entity_type="holiday", entity_ref=str(holiday.id))
    return _serialize(holiday)


@router.put("/{holiday_id}")
def update_holiday(
    holiday_id: int,
    body: HolidayIn,
    db: Session = Depends(get_db),
    actor: User = Depends(requires("Admin", "edit")),
):
    holiday = db.get(Holiday, holiday_id)
    if not holiday:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Holiday not found")
    clash = db.scalar(select(Holiday.id).where(
        Holiday.date == body.date, Holiday.id != holiday_id))
    if clash:
        raise HTTPException(status.HTTP_409_CONFLICT, "A holiday already exists on that date")
    for field, value in body.model_dump().items():
        setattr(holiday, field, value)
    db.commit()
    db.refresh(holiday)
    audit(db, actor=actor, action="edit", entity_type="holiday", entity_ref=str(holiday.id))
    return _serialize(holiday)


@router.delete("/{holiday_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_holiday(
    holiday_id: int,
    db: Session = Depends(get_db),
    actor: User = Depends(requires("Admin", "delete")),
):
    holiday = db.get(Holiday, holiday_id)
    if not holiday:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Holiday not found")
    db.delete(holiday)
    db.commit()
    audit(db, actor=actor, action="delete", entity_type="holiday", entity_ref=str(holiday_id))
