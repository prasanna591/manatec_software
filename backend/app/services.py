"""Shared helpers: audit trail (FRS 20.2), notification creation (FRS 17.2),
and idempotency / optimistic concurrency (AGENT.md §5/§6)."""
from __future__ import annotations

from datetime import datetime, timezone

from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from .models import AuditLog, IdempotencyKey, Notification, User, utcnow


def as_utc(dt: datetime | None) -> datetime | None:
    """Tag a stored timestamp as UTC when it comes back naive.

    SQLite has no timezone type, so a `DateTime` column round-trips without
    `tzinfo`. Comparing that against an aware `datetime.now(timezone.utc)`
    raises, so every elapsed-time calculation goes through this. Same convention
    as `routers/attendance.py::_utc`.
    """
    if dt is None:
        return None
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def idempotency_check(db: Session, key: str | None) -> dict | None:
    """Return a cached response for a completed idempotency key, else None.

    A brand-new key is marked "pending" (202) so a duplicate arriving while the
    first request is in flight is rejected with 409. A completed key replays
    its stored response. Pending keys older than 60s are treated as abandoned
    (e.g. request failed before storing a response) and may be retried.
    """
    if not key:
        return None
    row = db.get(IdempotencyKey, key)
    if row is None:
        db.add(IdempotencyKey(key=key, status_code=202, response={"detail": "processing"}))
        db.commit()
        return None
    if row.status_code == 202:
        age = (utcnow() - as_utc(row.created_at)).total_seconds() if row.created_at else 999
        if age <= 60:
            return {"__idempotency_conflict__": True}
        # stale pending (abandoned) — allow retry by refreshing marker
        row.created_at = utcnow()
        db.commit()
        return None
    return row.response


def idempotency_store(db: Session, key: str | None, status_code: int, response: dict) -> None:
    """Persist (or overwrite) the final response for an idempotency key."""
    if not key:
        return
    row = db.get(IdempotencyKey, key)
    if row:
        row.status_code = status_code
        row.response = response
    else:
        db.add(IdempotencyKey(key=key, status_code=status_code, response=response))
    db.commit()


def require_version(db: Session, entity, client_version: int | None, entity_type: str) -> None:
    """Reject a mutation with 409 + current state when the client's version is stale."""
    if client_version is None:
        return
    if entity.version != client_version:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            f"{entity_type} was updated by another user",
            headers={"X-Required-Permission": ""},
        )


def audit(
    db: Session,
    *,
    actor: User | None,
    action: str,
    entity_type: str,
    entity_ref: str | None = None,
    before: dict | None = None,
    after: dict | None = None,
    ip: str | None = None,
) -> AuditLog:
    row = AuditLog(
        actor_id=actor.id if actor else None,
        actor_username=actor.username if actor else None,
        action=action,
        entity_type=entity_type,
        entity_ref=entity_ref,
        before=before,
        after=after,
        ip=ip,
    )
    db.add(row)
    db.commit()
    return row


def notify(
    db: Session,
    *,
    recipient_id: int,
    title: str,
    body: str | None = None,
    priority: str = "normal",
    entity_type: str | None = None,
    entity_ref: str | None = None,
    channel: str = "inapp",
) -> Notification:
    row = Notification(
        recipient_id=recipient_id,
        title=title,
        body=body,
        priority=priority,
        entity_type=entity_type,
        entity_ref=entity_ref,
        channel=channel,
    )
    db.add(row)
    db.commit()
    try:
        from .push import send_expo_push

        send_expo_push(
            db,
            user_id=recipient_id,
            title=title,
            body=body,
            data={"entity_type": entity_type, "entity_ref": entity_ref},
        )
    except Exception:
        pass
    return row