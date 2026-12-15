"""Local-disk upload storage for the document vault and task attachments."""
from __future__ import annotations

import uuid
from pathlib import Path

from fastapi import HTTPException, UploadFile, status

from .config import get_settings


def _root() -> Path:
    path = Path(get_settings().uploads_dir)
    if not path.is_absolute():
        path = Path(__file__).resolve().parent.parent / path
    path.mkdir(parents=True, exist_ok=True)
    return path


def save_upload(kind: str, upload: UploadFile) -> tuple[str, str, int]:
    """Store an uploaded file under uploads/<kind>/ with a generated name.

    Returns (storage_name, content_type, size_bytes). Size-capped by
    settings.max_request_size (10 MB default, same as the body limit).
    """
    data = upload.file.read()
    limit = get_settings().max_request_size
    if len(data) > limit:
        raise HTTPException(
            status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            f"File exceeds the {limit // (1024 * 1024)} MB upload limit",
        )
    suffix = Path(upload.filename or "").suffix.lower()[:16]
    storage_name = f"{uuid.uuid4().hex}{suffix}"
    folder = _root() / kind
    folder.mkdir(parents=True, exist_ok=True)
    (folder / storage_name).write_bytes(data)
    return storage_name, (upload.content_type or "application/octet-stream"), len(data)


def stored_path(kind: str, storage_name: str) -> Path:
    # storage_name is server-generated (uuid + sanitized suffix at save time);
    # reject anything that tries to escape the kind folder.
    safe = Path(storage_name).name
    return _root() / kind / safe


def delete_stored(kind: str, storage_name: str) -> None:
    path = stored_path(kind, storage_name)
    try:
        path.unlink(missing_ok=True)
    except OSError:
        pass
