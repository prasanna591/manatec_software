"""Expo push notifications.

Best-effort fan-out: failures are logged and swallowed so a push outage can
never break the underlying in-app notification. Tokens are registered by the
mobile client (POST /push/token) after the user grants permission.
"""
from __future__ import annotations

import logging

import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session

from .models import PushToken

log = logging.getLogger("manatec.push")

EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send"


def send_expo_push(
    db: Session,
    *,
    user_id: int,
    title: str,
    body: str | None = None,
    data: dict | None = None,
) -> None:
    try:
        tokens = db.scalars(select(PushToken.token).where(PushToken.user_id == user_id)).all()
        if not tokens:
            return
        messages = [
            {
                "to": token,
                "title": title,
                "body": body or "",
                "sound": "default",
                "data": data or {},
            }
            for token in tokens
        ]
        resp = httpx.post(EXPO_PUSH_URL, json=messages, timeout=5.0)
        resp.raise_for_status()
    except Exception:  # push is best-effort; the in-app row already landed
        log.exception("Expo push failed for user %s", user_id)
