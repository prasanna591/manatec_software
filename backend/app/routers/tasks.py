from __future__ import annotations

from fastapi import APIRouter, Depends, File, HTTPException, Request, UploadFile, status
from fastapi.responses import FileResponse
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..db import get_db
from ..models import Task, TaskAttachment, User
from ..security import get_current_user, requires
from ..services import audit
from ..uploads import delete_stored, save_upload, stored_path

router = APIRouter(prefix="/tasks", tags=["tasks"])

VALID_STATUS = {"open", "in_progress", "done", "cancelled"}


def _serialize(t: Task) -> dict:
    return {
        "id": t.id,
        "type": t.type,
        "title": t.title,
        "description": t.description,
        "source_ref": t.source_ref,
        "priority": t.priority,
        "status": t.status,
        "due_date": t.due_date.isoformat() if t.due_date else None,
        "assigned_to": t.assigned_to,
        "department_id": t.department_id,
    }


@router.get("/my")
def my_tasks(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    rows = db.scalars(
        select(Task)
        .where(Task.assigned_to == user.id)
        .order_by(Task.status, Task.due_date.is_(None), Task.due_date)
    ).all()
    return [_serialize(t) for t in rows]


@router.get("")
def all_tasks(
    department_id: int | None = None,
    db: Session = Depends(get_db),
    _: User = Depends(requires("Dashboard", "view")),
):
    q = select(Task).order_by(Task.status, Task.due_date.is_(None), Task.due_date)
    if department_id:
        q = q.where(Task.department_id == department_id)
    return [_serialize(t) for t in db.scalars(q).all()]


class StatusIn(BaseModel):
    status: str


@router.post("/{task_id}/status")
def set_status(
    task_id: int,
    body: StatusIn,
    request: Request,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    if body.status not in VALID_STATUS:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, f"status must be one of {VALID_STATUS}")
    task = db.get(Task, task_id)
    if not task:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Task not found")
    if not _can_manage_task(task, user):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Not your task")
    before = {"status": task.status}
    task.status = body.status
    db.commit()
    audit(db, actor=user, action="status_change", entity_type="task", entity_ref=str(task.id),
          before=before, after={"status": task.status},
          ip=request.client.host if request.client else None)
    return _serialize(task)


# --- Task attachments (feature 17: photo/document updates on a task) ---

ATTACH_KIND = "task-attachments"


def _is_manager(user: User) -> bool:
    return user.role.code in ("ADMIN", "MGMT", "DH", "SUP")


def _can_manage_task(task: Task, user: User) -> bool:
    if task.assigned_to == user.id or task.created_by == user.id:
        return True
    if not _is_manager(user):
        return False
    # Managers may handle unassigned work; scoped to their department when known.
    if task.department_id is None or user.employee is None:
        return True
    return user.employee.department_id == task.department_id


def _can_view_task(task: Task, user: User) -> bool:
    if _can_manage_task(task, user):
        return True
    if _is_manager(user):
        if task.department_id is None or user.employee is None:
            return True
        return user.employee.department_id == task.department_id
    return False


def _serialize_attachment(a: TaskAttachment) -> dict:
    return {
        "id": a.id,
        "task_id": a.task_id,
        "uploaded_by": a.uploaded_by,
        "file_name": a.file_name,
        "content_type": a.content_type,
        "size_bytes": a.size_bytes,
        "created_at": a.created_at.isoformat(),
    }


@router.get("/{task_id}/attachments")
def list_attachments(task_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    task = db.get(Task, task_id)
    if task is None or not _can_view_task(task, user):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Task not found")
    rows = db.scalars(
        select(TaskAttachment)
        .where(TaskAttachment.task_id == task_id)
        .order_by(TaskAttachment.created_at.desc())
    ).all()
    return [_serialize_attachment(a) for a in rows]


@router.post("/{task_id}/attachments", status_code=status.HTTP_201_CREATED)
def upload_attachment(
    task_id: int,
    request: Request,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    task = db.get(Task, task_id)
    if task is None or not _can_view_task(task, user):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Task not found")
    storage_name, content_type, size = save_upload(ATTACH_KIND, file)
    att = TaskAttachment(
        task_id=task_id,
        uploaded_by=user.id,
        file_name=(file.filename or storage_name)[:255],
        content_type=content_type,
        size_bytes=size,
        storage_name=storage_name,
    )
    db.add(att)
    db.commit()
    db.refresh(att)
    audit(db, actor=user, action="attach", entity_type="task", entity_ref=str(task_id),
          after={"file_name": att.file_name},
          ip=request.client.host if request.client else None)
    return _serialize_attachment(att)


@router.get("/{task_id}/attachments/{attachment_id}/download")
def download_attachment(
    task_id: int,
    attachment_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    task = db.get(Task, task_id)
    att = db.get(TaskAttachment, attachment_id)
    if task is None or att is None or att.task_id != task_id or not _can_view_task(task, user):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Attachment not found")
    return FileResponse(
        stored_path(ATTACH_KIND, att.storage_name),
        filename=att.file_name,
        media_type=att.content_type,
    )


@router.delete("/{task_id}/attachments/{attachment_id}")
def delete_attachment(
    task_id: int,
    attachment_id: int,
    request: Request,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    att = db.get(TaskAttachment, attachment_id)
    if att is None or att.task_id != task_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Attachment not found")
    if att.uploaded_by != user.id and user.role.code not in ("ADMIN", "MGMT"):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Only the uploader can delete this attachment")
    delete_stored(ATTACH_KIND, att.storage_name)
    db.delete(att)
    db.commit()
    audit(db, actor=user, action="detach", entity_type="task", entity_ref=str(task_id),
          ip=request.client.host if request.client else None)
    return {"ok": True}