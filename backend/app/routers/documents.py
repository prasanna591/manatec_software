"""Document vault (feature 5): upload, list, download, delete.

Visibility: owners see their own files; `is_public` files are visible to every
authenticated user. Deletes are owner-only (or Admin). Bytes live on disk via
app/uploads.py — swap storage backend there for S3 in multi-node deploys.
"""
from __future__ import annotations

from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile, status
from fastapi.responses import FileResponse
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from ..db import get_db
from ..models import Document, User
from ..security import get_current_user
from ..services import audit
from ..uploads import delete_stored, save_upload, stored_path

router = APIRouter(prefix="/documents", tags=["documents"])

KIND = "documents"


def _serialize(d: Document) -> dict:
    return {
        "id": d.id,
        "title": d.title,
        "category": d.category,
        "file_name": d.file_name,
        "content_type": d.content_type,
        "size_bytes": d.size_bytes,
        "owner_id": d.owner_id,
        "is_public": d.is_public,
        "created_at": d.created_at.isoformat(),
    }


def _visible(db: Session, user: User):
    return db.scalars(
        select(Document)
        .where(or_(Document.owner_id == user.id, Document.is_public.is_(True)))
        .order_by(Document.created_at.desc())
        .limit(200)
    ).all()


@router.get("")
def list_documents(
    category: str | None = None,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    rows = _visible(db, user)
    if category:
        rows = [d for d in rows if d.category == category]
    return [_serialize(d) for d in rows]


@router.post("", status_code=status.HTTP_201_CREATED)
def upload_document(
    request: Request,
    file: UploadFile = File(...),
    title: str | None = Form(default=None),
    category: str = Form(default="general"),
    is_public: bool = Form(default=False),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    storage_name, content_type, size = save_upload(KIND, file)
    doc = Document(
        title=(title or file.filename or "Untitled document")[:200],
        category=(category or "general")[:64],
        file_name=(file.filename or storage_name)[:255],
        content_type=content_type,
        size_bytes=size,
        storage_name=storage_name,
        owner_id=user.id,
        is_public=is_public,
    )
    db.add(doc)
    db.commit()
    db.refresh(doc)
    audit(db, actor=user, action="upload", entity_type="document", entity_ref=str(doc.id),
          after={"title": doc.title, "category": doc.category},
          ip=request.client.host if request.client else None)
    return _serialize(doc)


@router.get("/{document_id}/download")
def download_document(
    document_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    doc = db.get(Document, document_id)
    if doc is None or not (doc.owner_id == user.id or doc.is_public):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Document not found")
    path = stored_path(KIND, doc.storage_name)
    return FileResponse(path, filename=doc.file_name, media_type=doc.content_type)


@router.delete("/{document_id}")
def delete_document(
    document_id: int,
    request: Request,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    doc = db.get(Document, document_id)
    if doc is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Document not found")
    if doc.owner_id != user.id and user.role.code != "ADMIN":
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Only the owner can delete this document")
    delete_stored(KIND, doc.storage_name)
    db.delete(doc)
    db.commit()
    audit(db, actor=user, action="delete", entity_type="document", entity_ref=str(document_id),
          ip=request.client.host if request.client else None)
    return {"ok": True}
