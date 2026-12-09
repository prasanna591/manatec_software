"""Helpdesk — internal support tickets (IT / HR / facilities) with a simple flow.

open → in_progress → resolved → closed, handled by dept heads / HR / management.
"""
from __future__ import annotations

from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..db import get_db
from ..models import Department, Employee, HelpdeskTicket, User
from ..security import has_permission, requires
from ..self_service import add_numbered, dept_head_user, employee
from ..services import audit, notify

router = APIRouter(prefix="/helpdesk", tags=["helpdesk"])

CATEGORIES = ("it", "hr", "facilities", "admin", "other")
PRIORITIES = ("low", "normal", "high", "urgent")
STATUS_LABEL = {
    "open": "Open",
    "in_progress": "In progress",
    "resolved": "Resolved",
    "closed": "Closed",
}


class TicketIn(BaseModel):
    category: str = Field("other", max_length=24)
    subject: str = Field(..., min_length=1, max_length=200)
    description: str = Field("", max_length=5000)
    priority: str = Field("normal", max_length=16)


class ResolveIn(BaseModel):
    resolution: str = Field(..., min_length=1, max_length=5000)


def _handler(db: Session, user: User) -> bool:
    return has_permission(db, user, "Helpdesk", "approve")


def _serialize(db: Session, t: HelpdeskTicket) -> dict:
    emp = db.get(Employee, t.employee_id)
    dept = db.get(Department, t.department_id) if t.department_id else None
    assignee = db.get(User, t.assigned_to) if t.assigned_to else None
    return {
        "id": t.id,
        "ticket_no": t.ticket_no,
        "employee_id": t.employee_id,
        "employee_code": emp.code if emp else None,
        "employee_name": emp.name if emp else None,
        "department_name": dept.name if dept else None,
        "category": t.category,
        "subject": t.subject,
        "description": t.description,
        "priority": t.priority,
        "status": t.status,
        "status_label": STATUS_LABEL.get(t.status, t.status),
        "assigned_to": t.assigned_to,
        "assigned_name": assignee.username if assignee else None,
        "resolution": t.resolution,
        "created_at": t.created_at.isoformat(),
        "updated_at": t.updated_at.isoformat() if t.updated_at else None,
        "resolved_at": t.resolved_at.isoformat() if t.resolved_at else None,
    }


@router.get("/me")
def my_tickets(db: Session = Depends(get_db), user: User = Depends(requires("Helpdesk", "view"))):
    emp = employee(db, user)
    rows = db.scalars(select(HelpdeskTicket).where(HelpdeskTicket.employee_id == emp.id)
                      .order_by(HelpdeskTicket.created_at.desc()).limit(100)).all()
    return [_serialize(db, t) for t in rows]


@router.get("/queue")
def queue(
    status_filter: str | None = None,
    db: Session = Depends(get_db),
    user: User = Depends(requires("Helpdesk", "view")),
):
    if not _handler(db, user):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Only support handlers can view the queue")
    q = select(HelpdeskTicket)
    if status_filter:
        q = q.where(HelpdeskTicket.status == status_filter)
    else:
        q = q.where(HelpdeskTicket.status.in_(("open", "in_progress")))
    rows = db.scalars(q.order_by(HelpdeskTicket.created_at)).all()
    return [_serialize(db, t) for t in rows]


@router.post("", status_code=status.HTTP_201_CREATED)
def create_ticket(
    body: TicketIn,
    request: Request,
    db: Session = Depends(get_db),
    user: User = Depends(requires("Helpdesk", "create")),
):
    emp = employee(db, user)
    if body.category not in CATEGORIES:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, f"category must be one of {CATEGORIES}")
    if body.priority not in PRIORITIES:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, f"priority must be one of {PRIORITIES}")
    if not body.subject.strip():
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "A subject is required")

    ticket = add_numbered(
        db,
        HelpdeskTicket,
        "ticket_no",
        "HD",
        employee_id=emp.id,
        department_id=emp.department_id,
        category=body.category,
        subject=body.subject.strip(),
        description=body.description.strip(),
        priority=body.priority,
        created_by=user.id,
    )
    audit(db, actor=user, action="create", entity_type="helpdesk", entity_ref=ticket.ticket_no,
          after={"category": ticket.category, "priority": ticket.priority},
          ip=request.client.host if request.client else None)

    head = dept_head_user(db, emp)
    if head and head.id != user.id:
        notify(db, recipient_id=head.id, title="New helpdesk ticket",
               body=f"{ticket.ticket_no} · {ticket.subject}",
               entity_type="helpdesk", entity_ref=str(ticket.id))
    return _serialize(db, ticket)


@router.post("/{ticket_id}/start")
def start_ticket(
    ticket_id: int,
    request: Request,
    db: Session = Depends(get_db),
    user: User = Depends(requires("Helpdesk", "view")),
):
    ticket = db.get(HelpdeskTicket, ticket_id)
    if not ticket:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Ticket not found")
    if not _handler(db, user):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Only support handlers can take a ticket")
    if ticket.status not in ("open", "in_progress"):
        raise HTTPException(status.HTTP_409_CONFLICT, f"Ticket is {ticket.status}")
    ticket.status = "in_progress"
    ticket.assigned_to = user.id
    db.commit()
    audit(db, actor=user, action="start", entity_type="helpdesk", entity_ref=ticket.ticket_no,
          after={"status": "in_progress"}, ip=request.client.host if request.client else None)
    return _serialize(db, ticket)


@router.post("/{ticket_id}/resolve")
def resolve_ticket(
    ticket_id: int,
    body: ResolveIn,
    request: Request,
    db: Session = Depends(get_db),
    user: User = Depends(requires("Helpdesk", "view")),
):
    ticket = db.get(HelpdeskTicket, ticket_id)
    if not ticket:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Ticket not found")
    if not _handler(db, user):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Only support handlers can resolve a ticket")
    if ticket.status in ("resolved", "closed"):
        raise HTTPException(status.HTTP_409_CONFLICT, f"Ticket is {ticket.status}")
    if not body.resolution.strip():
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Describe how the ticket was resolved")
    ticket.status = "resolved"
    ticket.assigned_to = ticket.assigned_to or user.id
    ticket.resolution = body.resolution.strip()
    ticket.resolved_at = datetime.now(timezone.utc)
    db.commit()
    audit(db, actor=user, action="resolve", entity_type="helpdesk", entity_ref=ticket.ticket_no,
          after={"status": "resolved"}, ip=request.client.host if request.client else None)
    emp = db.get(Employee, ticket.employee_id)
    if emp and emp.user:
        notify(db, recipient_id=emp.user.id, title="Helpdesk ticket resolved",
               body=f"{ticket.ticket_no} · {ticket.subject}",
               entity_type="helpdesk", entity_ref=str(ticket.id))
    return _serialize(db, ticket)


@router.post("/{ticket_id}/close")
def close_ticket(
    ticket_id: int,
    request: Request,
    db: Session = Depends(get_db),
    user: User = Depends(requires("Helpdesk", "view")),
):
    ticket = db.get(HelpdeskTicket, ticket_id)
    if not ticket:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Ticket not found")
    emp = employee(db, user)
    if ticket.employee_id != emp.id and not _handler(db, user):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "You cannot close this ticket")
    if ticket.status == "closed":
        raise HTTPException(status.HTTP_409_CONFLICT, "Ticket is already closed")
    if ticket.status != "resolved":
        raise HTTPException(status.HTTP_409_CONFLICT, "Only a resolved ticket can be closed")
    ticket.status = "closed"
    db.commit()
    audit(db, actor=user, action="close", entity_type="helpdesk", entity_ref=ticket.ticket_no,
          after={"status": "closed"}, ip=request.client.host if request.client else None)
    return _serialize(db, ticket)
