"""Expo push-token registration (feature 1)."""
from __future__ import annotations

from fastapi import APIRouter, Depends, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..db import get_db
from ..models import PushToken, User
from ..security import get_current_user

router = APIRouter(prefix="/push", tags=["push"])


class TokenIn(BaseModel):
    token: str = Field(..., min_length=10, max_length=255)
    platform: str | None = Field(default=None, max_length=32)


@router.post("/token", status_code=status.HTTP_201_CREATED)
def register_token(body: TokenIn, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    row = db.scalar(select(PushToken).where(PushToken.token == body.token))
    if row is None:
        db.add(PushToken(user_id=user.id, token=body.token, platform=body.platform))
    elif row.user_id != user.id:
        # Do not transfer a token between accounts; clients must unregister first.
        return {"ok": True}
    else:
        row.platform = body.platform or row.platform
    db.commit()
    return {"ok": True}


@router.delete("/token")
def unregister_token(body: TokenIn, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    row = db.scalar(
        select(PushToken).where(PushToken.token == body.token, PushToken.user_id == user.id)
    )
    if row is not None:
        db.delete(row)
        db.commit()
    return {"ok": True}
