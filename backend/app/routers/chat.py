"""Team direct messages (feature 6).

Conversations are pairwise 1:1 threads. The conversation list is the active
directory (so messaging works before the first message) enriched with the
latest message + unread count per counterpart. Opening a thread marks
incoming messages read. Sends fan out an in-app notification (+ Expo push).
"""
from __future__ import annotations

from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, Field
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from ..db import get_db
from ..models import ChatMessage, Employee, User
from ..security import get_current_user
from ..services import notify

router = APIRouter(prefix="/chat", tags=["chat"])


def _user_brief(u: User) -> dict:
    emp: Employee | None = u.employee
    return {
        "id": u.id,
        "username": u.username,
        "name": emp.name if emp else u.username,
        "code": emp.code if emp else u.username,
        "role": u.role.name if u.role else None,
    }


def _serialize(m: ChatMessage) -> dict:
    return {
        "id": m.id,
        "sender_id": m.sender_id,
        "recipient_id": m.recipient_id,
        "body": m.body,
        "read_at": m.read_at.isoformat() if m.read_at else None,
        "created_at": m.created_at.isoformat(),
    }


class MessageIn(BaseModel):
    recipient_id: int
    body: str = Field(..., min_length=1, max_length=4000)


@router.get("/conversations")
def conversations(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    people = db.scalars(
        select(User).where(User.active.is_(True), User.id != user.id).order_by(User.username)
    ).all()
    out = []
    for other in people:
        msgs = db.scalars(
            select(ChatMessage)
            .where(
                or_(
                    (ChatMessage.sender_id == user.id) & (ChatMessage.recipient_id == other.id),
                    (ChatMessage.sender_id == other.id) & (ChatMessage.recipient_id == user.id),
                )
            )
            .order_by(ChatMessage.created_at.desc())
            .limit(50)
        ).all()
        unread = sum(1 for m in msgs if m.sender_id == other.id and m.read_at is None)
        last = msgs[0] if msgs else None
        out.append(
            {
                "user": _user_brief(other),
                "last_message": _serialize(last) if last else None,
                "unread_count": unread,
            }
        )
    # Most recently active conversations first; untouched directory people after.
    out.sort(key=lambda c: (c["last_message"] is None, -(c["last_message"]["id"] if c["last_message"] else 0)))
    return out


@router.get("/conversations/{user_id}/messages")
def thread(user_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    other = db.get(User, user_id)
    if other is None or not other.active:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "User not found")
    msgs = db.scalars(
        select(ChatMessage)
        .where(
            or_(
                (ChatMessage.sender_id == user.id) & (ChatMessage.recipient_id == user_id),
                (ChatMessage.sender_id == user_id) & (ChatMessage.recipient_id == user.id),
            )
        )
        .order_by(ChatMessage.created_at)
        .limit(200)
    ).all()
    now = datetime.now(timezone.utc)
    changed = False
    for m in msgs:
        if m.recipient_id == user.id and m.read_at is None:
            m.read_at = now
            changed = True
    if changed:
        db.commit()
    return [_serialize(m) for m in msgs]


@router.post("/messages", status_code=status.HTTP_201_CREATED)
def send(
    body: MessageIn,
    request: Request,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    if body.recipient_id == user.id:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Cannot message yourself")
    recipient = db.get(User, body.recipient_id)
    if recipient is None or not recipient.active:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Recipient not found")
    msg = ChatMessage(sender_id=user.id, recipient_id=body.recipient_id, body=body.body.strip())
    db.add(msg)
    db.commit()
    db.refresh(msg)
    sender_name = user.employee.name if user.employee else user.username
    notify(
        db,
        recipient_id=recipient.id,
        title=f"Message from {sender_name}",
        body=body.body.strip()[:140],
        entity_type="chat",
        entity_ref=str(user.id),
    )
    return _serialize(msg)
