"""Export the FastAPI OpenAPI document for TypeScript code generation.

Usage (from repo root):
    python backend/scripts/export_openapi.py
    # or: make openapi

Writes backend/openapi.json, which `npm run gen:api` in mobile/ and
dashboard/ turns into src/api/generated/openapi.d.ts. Importing the app does
not touch the database (no lifespan/seed runs), so this is safe to run in CI.
"""

from __future__ import annotations

import json
import os
import sys
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))
os.chdir(BACKEND_DIR)

from app.main import app  # noqa: E402

OUTPUT = BACKEND_DIR / "openapi.json"


def main() -> None:
    spec = app.openapi()
    OUTPUT.write_text(json.dumps(spec, indent=2) + "\n", encoding="utf-8")
    print(f"wrote {OUTPUT} ({len(spec.get('paths', {}))} paths)")


if __name__ == "__main__":
    main()
