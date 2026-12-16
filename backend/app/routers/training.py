"""Training sessions and post-training feedback.

An admin creates a training session, then attaches a feedback form and
publishes it. Attendees receive the form on their mobile app and can submit
their responses. Admins can view all responses per session.
"""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Iterable

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..db import get_db
from ..models import (
    Employee,
    TrainingFeedbackForm,
    TrainingFeedbackResponse,
    TrainingSession,
    User,
)
from ..schemas import (
    FeedbackQuestionIn,
    TrainingFeedbackFormIn,
    TrainingFeedbackFormOut,
    TrainingFeedbackPending,
    TrainingFeedbackResponseOut,
    TrainingFeedbackSubmitIn,
    TrainingSessionIn,
    TrainingSessionOut,
)
from ..security import get_current_user, requires
from ..services import audit, notify

router = APIRouter(prefix="/training", tags=["training"])


# ── Helpers ────────────────────────────────────────────────────────────────


def _session_out(db: Session, s: TrainingSession) -> TrainingSessionOut:
    return TrainingSessionOut(
        id=s.id,
        title=s.title,
        topic=s.topic,
        trainer_name=s.trainer_name,
        scheduled_at=s.scheduled_at,
        duration_minutes=s.duration_minutes,
        location=s.location,
        attendee_codes=s.attendee_codes or [],
        status=s.status,
        notes=s.notes,
        created_by=s.created_by,
        created_at=s.created_at,
        version=s.version,
    )


def _user_ids_for_employee_codes(db: Session, codes: Iterable[str]) -> list[int]:
    rows = db.scalars(
        select(User.id).join(Employee, Employee.id == User.employee_id).where(Employee.code.in_(set(codes)))
    ).all()
    return [r for r in rows if r is not None]


def _pending_form_out(
    db: Session,
    form: TrainingFeedbackForm,
    session: TrainingSession,
) -> TrainingFeedbackPending:
    return TrainingFeedbackPending(
        form_id=form.id,
        session_id=session.id,
        title=form.title,
        instructions=form.instructions,
        questions=form.questions or [],
        session_title=session.title,
        session_topic=session.topic,
        scheduled_at=session.scheduled_at,
    )


# ── Admin: training sessions ───────────────────────────────────────────────


@router.post("/sessions", response_model=TrainingSessionOut, status_code=status.HTTP_201_CREATED)
def create_training_session(
    body: TrainingSessionIn,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(requires("Training", "create")),
):
    session = TrainingSession(
        title=body.title.strip(),
        topic=body.topic.strip(),
        trainer_name=body.trainer_name.strip(),
        scheduled_at=body.scheduled_at,
        duration_minutes=body.duration_minutes,
        location=body.location.strip(),
        attendee_codes=[c.strip() for c in body.attendee_codes if c.strip()],
        status="scheduled",
        notes=body.notes.strip(),
        created_by=actor.id,
    )
    db.add(session)
    db.commit()
    db.refresh(session)
    audit(
        db,
        actor=actor,
        action="create",
        entity_type="training_session",
        entity_ref=str(session.id),
        after={"title": session.title, "attendee_count": len(session.attendee_codes)},
        ip=request.client.host if request.client else None,
    )
    return _session_out(db, session)


@router.get("/sessions", response_model=list[TrainingSessionOut])
def list_training_sessions(
    status_filter: str | None = None,
    db: Session = Depends(get_db),
    _: User = Depends(requires("Training", "view")),
):
    q = select(TrainingSession).order_by(TrainingSession.scheduled_at.desc())
    if status_filter:
        q = q.where(TrainingSession.status == status_filter)
    rows = db.scalars(q.limit(500)).all()
    return [_session_out(db, r) for r in rows]


@router.get("/sessions/{session_id}", response_model=TrainingSessionOut)
def get_training_session(
    session_id: int,
    db: Session = Depends(get_db),
    _: User = Depends(requires("Training", "view")),
):
    s = db.get(TrainingSession, session_id)
    if not s:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Training session not found")
    return _session_out(db, s)


class SessionStatusIn(BaseModel):
    status: str


@router.post("/sessions/{session_id}/status", response_model=TrainingSessionOut)
def set_session_status(
    session_id: int,
    body: SessionStatusIn,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(requires("Training", "edit"))):
    s = db.get(TrainingSession, session_id)
    if not s:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Training session not found")
    valid = {"scheduled", "completed", "cancelled"}
    if body.status not in valid:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST, f"status must be one of {sorted(valid)}"
        )
    s.status = body.status
    db.commit()
    db.refresh(s)
    audit(
        db,
        actor=actor,
        action="status",
        entity_type="training_session",
        entity_ref=str(s.id),
        after={"status": s.status},
        ip=request.client.host if request.client else None,
    )
    return _session_out(db, s)


# ── Admin: feedback forms ──────────────────────────────────────────────────


@router.post(
    "/feedback-forms",
    response_model=TrainingFeedbackFormOut,
    status_code=status.HTTP_201_CREATED,
)
def create_feedback_form(
    body: TrainingFeedbackFormIn,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(requires("Training", "create"))):
    session = db.get(TrainingSession, body.session_id)
    if not session:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Training session not found")
    existing = db.scalar(
        select(TrainingFeedbackForm).where(TrainingFeedbackForm.session_id == body.session_id)
    )
    if existing:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            "A feedback form already exists for this session",
        )

    form = TrainingFeedbackForm(
        session_id=body.session_id,
        title=body.title.strip(),
        instructions=body.instructions.strip(),
        questions=[q.model_dump() for q in body.questions],
        is_published=body.is_published,
        created_by=actor.id,
        published_at=datetime.now(timezone.utc) if body.is_published else None,
    )
    db.add(form)
    db.commit()
    db.refresh(form)

    # Notify all attendees when published
    if body.is_published:
        user_ids = _user_ids_for_employee_codes(db, session.attendee_codes)
        for uid in user_ids:
            notify(
                db,
                recipient_id=uid,
                title=f"Feedback form: {session.title}",
                body=f"Please submit feedback for the training '{session.title}' ({session.topic}).",
                priority="high",
                entity_type="training_feedback",
                entity_ref=str(form.id),
            )

    audit(
        db,
        actor=actor,
        action="create",
        entity_type="training_feedback_form",
        entity_ref=str(form.id),
        after={"session_id": session.id, "published": body.is_published},
        ip=request.client.host if request.client else None,
    )
    return TrainingFeedbackFormOut(
        id=form.id,
        session_id=form.session_id,
        title=form.title,
        instructions=form.instructions,
        questions=form.questions or [],
        is_published=form.is_published,
        created_by=form.created_by,
        created_at=form.created_at,
        published_at=form.published_at,
    )


@router.get("/feedback-forms", response_model=list[TrainingFeedbackFormOut])
def list_feedback_forms(
    session_id: int | None = None,
    db: Session = Depends(get_db),
    _: User = Depends(requires("Training", "view")),
):
    q = select(TrainingFeedbackForm).order_by(TrainingFeedbackForm.created_at.desc())
    if session_id is not None:
        q = q.where(TrainingFeedbackForm.session_id == session_id)
    rows = db.scalars(q.limit(500)).all()
    return [
        TrainingFeedbackFormOut(
            id=r.id,
            session_id=r.session_id,
            title=r.title,
            instructions=r.instructions,
            questions=r.questions or [],
            is_published=r.is_published,
            created_by=r.created_by,
            created_at=r.created_at,
            published_at=r.published_at,
        )
        for r in rows
    ]


class FeedbackPublishIn(BaseModel):
    is_published: bool


@router.post(
    "/feedback-forms/{form_id}/publish", response_model=TrainingFeedbackFormOut
)
def publish_feedback_form(
    form_id: int,
    body: FeedbackPublishIn,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(requires("Training", "edit"))):
    form = db.get(TrainingFeedbackForm, form_id)
    if not form:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Feedback form not found")
    form.is_published = body.is_published
    if body.is_published and not form.published_at:
        form.published_at = datetime.now(timezone.utc)
    elif not body.is_published:
        form.published_at = None

    # Notify attendees when publishing
    if body.is_published:
        session = db.get(TrainingSession, form.session_id)
        if session:
            emp_ids = _employee_ids_for_codes(db, session.attendee_codes)
            for emp_id in emp_ids:
                notify(
                    db,
                    recipient_id=uid,
                    title=f"Feedback form: {session.title}",
                    body=f"Please submit feedback for the training '{session.title}' ({session.topic}).",
                    priority="high",
                    entity_type="training_feedback",
                    entity_ref=str(form.id),
                )

    db.commit()
    db.refresh(form)
    audit(
        db,
        actor=actor,
        action="publish",
        entity_type="training_feedback_form",
        entity_ref=str(form.id),
        after={"is_published": form.is_published},
        ip=request.client.host if request.client else None,
    )
    return TrainingFeedbackFormOut(
        id=form.id,
        session_id=form.session_id,
        title=form.title,
        instructions=form.instructions,
        questions=form.questions or [],
        is_published=form.is_published,
        created_by=form.created_by,
        created_at=form.created_at,
        published_at=form.published_at,
    )


# ── Employee: pending feedback & submit ────────────────────────────────────


@router.get("/feedback/pending", response_model=list[TrainingFeedbackPending])
def get_pending_feedback(
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """Return feedback forms published for sessions the employee attended
    and that they have not yet responded to."""
    emp = db.get(Employee, user.employee_id) if user.employee_id else None
    if not emp:
        return []

    emp_code = emp.code
    # Find sessions where this employee is an attendee and a published form exists
    forms = db.scalars(
        select(TrainingFeedbackForm)
        .join(TrainingSession, TrainingFeedbackForm.session_id == TrainingSession.id)
        .where(TrainingFeedbackForm.is_published.is_(True))
    ).all()

    pending: list[TrainingFeedbackPending] = []
    for form in forms:
        session = db.get(TrainingSession, form.session_id)
        if not session:
            continue
        if emp_code not in (session.attendee_codes or []):
            continue
        # Check if already responded
        already = db.scalar(
            select(TrainingFeedbackResponse).where(
                TrainingFeedbackResponse.form_id == form.id,
                TrainingFeedbackResponse.employee_id == emp.id,
            )
        )
        if already:
            continue
        pending.append(_pending_form_out(db, form, session))
    return pending


@router.post(
    "/feedback/submit",
    response_model=TrainingFeedbackResponseOut,
    status_code=status.HTTP_201_CREATED,
)
def submit_feedback(
    body: TrainingFeedbackSubmitIn,
    request: Request,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    emp = db.get(Employee, user.employee_id) if user.employee_id else None
    if not emp:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "No employee profile linked")

    form = db.get(TrainingFeedbackForm, body.form_id)
    if not form:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Feedback form not found")
    if not form.is_published:
        raise HTTPException(status.HTTP_409_CONFLICT, "Feedback form is not published")
    if form.session_id != body.session_id:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Form does not belong to this session")

    # Verify employee attended the session
    session = db.get(TrainingSession, form.session_id)
    if not session:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Training session not found")
    if emp.code not in (session.attendee_codes or []):
        raise HTTPException(
            status.HTTP_403_FORBIDDEN, "You did not attend this training session"
        )

    # Prevent duplicate response
    existing = db.scalar(
        select(TrainingFeedbackResponse).where(
            TrainingFeedbackResponse.form_id == body.form_id,
            TrainingFeedbackResponse.employee_id == emp.id,
        )
    )
    if existing:
        raise HTTPException(
            status.HTTP_409_CONFLICT, "You have already submitted feedback for this form"
        )

    response = TrainingFeedbackResponse(
        form_id=body.form_id,
        session_id=body.session_id,
        employee_id=emp.id,
        answers=body.answers,
        submitted_at=datetime.now(timezone.utc),
    )
    db.add(response)
    db.commit()
    db.refresh(response)
    audit(
        db,
        actor=user,
        action="submit",
        entity_type="training_feedback_response",
        entity_ref=str(response.id),
        after={"form_id": body.form_id, "session_id": body.session_id},
        ip=request.client.host if request.client else None,
    )
    return TrainingFeedbackResponseOut(
        id=response.id,
        form_id=response.form_id,
        session_id=response.session_id,
        employee_id=response.employee_id,
        answers=response.answers or {},
        submitted_at=response.submitted_at,
        version=response.version,
    )


# ── Admin: responses ───────────────────────────────────────────────────────


@router.get("/feedback/responses", response_model=list[TrainingFeedbackResponseOut])
def list_feedback_responses(
    session_id: int | None = None,
    form_id: int | None = None,
    db: Session = Depends(get_db),
    _: User = Depends(requires("Training", "view")),
):
    q = select(TrainingFeedbackResponse).order_by(
        TrainingFeedbackResponse.submitted_at.desc()
    )
    if session_id is not None:
        q = q.where(TrainingFeedbackResponse.session_id == session_id)
    if form_id is not None:
        q = q.where(TrainingFeedbackResponse.form_id == form_id)
    rows = db.scalars(q.limit(500)).all()
    return [
        TrainingFeedbackResponseOut(
            id=r.id,
            form_id=r.form_id,
            session_id=r.session_id,
            employee_id=r.employee_id,
            answers=r.answers or {},
            submitted_at=r.submitted_at,
            version=r.version,
        )
        for r in rows
    ]
