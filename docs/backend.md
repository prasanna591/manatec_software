# Backend API & Feature Reference

Complete functional and API reference for the Manatec Digital backend
(`backend/`). Covers every router, endpoint, permission, data model, workflow,
and domain service.

- **Runtime:** FastAPI 0.115 · SQLAlchemy 2.0 · Pydantic Settings · PyJWT · bcrypt
- **DB:** SQLite by default (`sqlite:///./manatec.db`); Postgres via `DATABASE_URL`
- **Dev port:** `8099` (canonical). API is served under **`/api/v1`**
- **Auth:** OAuth2 password grant, JWT access + rotating refresh tokens
- **Scale:** 23 router modules · **136** OpenAPI operations across **112** `/api/v1` paths · 35 ORM models

Related docs: `Manatec-FRS.md` (product spec / requirement source), `AGENT.md`
(repo + API contract), `docs/mobile-app.md` and `docs/mobile-app-pages.md`
(client), `docs/BUILD-LOG.md` (changelog).

---

## 1. Running, seeding, testing

```bash
# from backend/
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8099
```

Or from the repo root: `make backend` (see root `Makefile`; other targets: `test`, `migrate`, `openapi`, `seed`).

- On startup the `lifespan` hook (`app/main.py`) calls `seed.init_db()`:
  runs Alembic migrations (dev default), then seeds structural reference data
  only (RBAC roles/permissions, departments, shifts, holidays, department heads,
  current-year leave balances, and a bootstrap admin when the DB is fresh).
  No demo users/tasks and no mock ERP sync run at startup. Seeding is **idempotent**.
- Docs UI: `/docs` (Swagger), `/health`, `/`. **Docs endpoints are disabled
  when `APP_ENV=prod`.**
- Tests: `python -m pytest` (32 tests across `tests/test_phase1.py`,
  `tests/test_hr.py`, `tests/test_hr_features.py`, `tests/test_modules_smoke.py`,
  `tests/test_self_service.py`, `tests/test_shifts_biometrics.py`,
  `tests/test_ratelimit.py`, `tests/test_readiness.py`). `conftest.py` creates
  its own fixture users in a throwaway DB. The suite is slow (real DB + bcrypt);
  allow >120 s.
- Key config (`app/config.py`): `access_token_minutes=30`,
  `refresh_expire_days=14`, `bootstrap_admin_password` (dev fallback `admin123`),
  `run_migrations_on_startup` (must stay `false` outside dev), `app_env`
  (`dev`|`staging`|`prod`), `plant_timezone` (`Asia/Kolkata`),
  `cors_allow_origins`, `force_https`, `max_request_size`,
  `auth_rate_limit_per_minute`, `trust_forwarded_for`,
  `request_timeout_seconds`, `uploads_dir`.

### Production environment variables

| Variable | Required | Default | Notes |
|----------|----------|---------|-------|
| `APP_ENV` | Yes | `dev` | `dev` \| `staging` \| `prod` |
| `JWT_SECRET` | Yes | `dev-secret-change-me` | Rejected in staging/prod |
| `DATABASE_URL` | Yes | `sqlite:///./manatec.db` | PostgreSQL required in prod |
| `CORS_ALLOW_ORIGINS` | Yes (prod) | `` | Comma-separated HTTPS origins |
| `FORCE_HTTPS` | Yes (prod) | `false` | Must be `true` in prod |
| `BOOTSTRAP_ADMIN_PASSWORD` | Yes (non-dev fresh DB) | `` | Required outside dev when creating the first admin |
| `DB_POOL_SIZE` | No | `10` | PostgreSQL pool size |
| `DB_MAX_OVERFLOW` | No | `20` | PostgreSQL max overflow |
| `DB_POOL_TIMEOUT` | No | `30` | Pool get timeout (seconds) |
| `DB_POOL_RECYCLE` | No | `1800` | Pool recycle (seconds) |
| `MAX_REQUEST_SIZE` | No | `10485760` | Max request body (bytes) |
| `TRUST_FORWARDED_FOR` | No | `false` | Trust `X-Forwarded-For` only behind a trusted proxy |
| `REQUEST_TIMEOUT_SECONDS` | No | `30` | Request timeout |
| `UPLOADS_DIR` | No | `uploads` | Local dir for document vault / task attachments |
| `AUTH_RATE_LIMIT_PER_MINUTE` | No | `30` | Auth endpoint rate limit |

---

## 2. App wiring (`app/main.py`)

- `request_id_middleware`: accepts `X-Request-ID` from the client or mints one,
  stores it on `request.state.request_id`, echoes it on every response. Also
  logs structured access logs (method, path, status_code, duration_ms,
  request_id) and sets `Server-Timing` header.
- `security_headers_middleware`: applies security headers to **every**
  response:
  - `X-Content-Type-Options: nosniff`
  - `X-Frame-Options: DENY`
  - `Referrer-Policy: strict-origin-when-cross-origin`
  - `Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=(), magnetometer=(), gyroscope=()`
  - `Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none';`
  - `Strict-Transport-Security: max-age=31536000; includeSubDomains; preload` (when `force_https` or non-dev)
  - `X-API-Version: v1`
- `request_size_middleware`: rejects requests with body larger than
  `MAX_REQUEST_SIZE` (default 10 MB) with 413.
- Exception handlers wrap **all** failure paths into the standard envelope
  (see §6). Registered on the Starlette base class so routing 404s are wrapped too.
- CORS: production requires explicit HTTPS origins via `CORS_ALLOW_ORIGINS`;
  dev uses localhost/LAN origins + LAN regex. Wildcard is never used
  (incompatible with credentials).
- Routers registered in `app/main.py` under `API = "/api/v1"`.
- `GET /health` → `{status, app, version, env}`; `GET /` → info.
- Docs endpoints (`/docs`, `/redoc`, `/openapi.json`) disabled when
  `APP_ENV=prod`.

---

## 3. Authentication & sessions

Code: `app/security.py`, `app/sessions.py`, `app/routers/auth.py`, `app/ratelimit.py`.

### Tokens
- **Access token:** HS256 JWT, 30 min, claims `sub`, `username`, `role`, `type="access"`, `jti`.
- **Refresh token:** 14 days, `type="refresh"`, bound to a `RefreshSession` row by `jti`.
- Only `type="access"` authenticates requests; a refresh token presented as a
  bearer is rejected.
- Passwords: bcrypt. Refresh tokens are stored only as SHA-256 hashes.

### Session lifecycle (rotation + reuse detection)
- Login mints a refresh token and a `RefreshSession` row (device, user-agent, IP).
- Every refresh **rotates**: old row is retired (`revoked_at`, `revoked_reason`,
  `replaced_by_jti`) and a new token/session is issued.
- Presenting an already-retired token (or a hash mismatch) is treated as
  **token theft** → the entire session family for that user is revoked and 401 returned.
- `logout` revokes the current session; `logout-all` revokes every session.
- Sessions list is per user, newest first.

### Rate limiting
Auth endpoints (`/auth/login`, `/auth/refresh`) are rate-limited per IP using
a sliding-window counter. Default limit: 30 requests/minute per IP
(`AUTH_RATE_LIMIT_PER_MINUTE`). Returns `429 TOO_MANY_REQUESTS` with
`Retry-After` and `X-RateLimit-*` headers when exceeded. Enforced in
staging/prod only; dev is unrestricted.

### Auth endpoints
| Method | Path | Access | Purpose |
|---|---|---|---|
| POST | `/api/v1/auth/login` | public (rate-limited) | OAuth2 login → access + refresh + profile |
| POST | `/api/v1/auth/refresh` | refresh token (rate-limited) | Rotate refresh token → new pair |
| GET | `/api/v1/auth/me` | authenticated | Current user profile, role, dept, permissions |
| GET | `/api/v1/auth/sessions` | authenticated | List active sessions/devices |
| DELETE | `/api/v1/auth/sessions/{session_id}` | authenticated (own) | Revoke one session |
| POST | `/api/v1/auth/logout` | authenticated | Revoke current session |
| POST | `/api/v1/auth/logout-all` | authenticated | Revoke all sessions |

`login` accepts form fields (`username`, `password`) — OAuth2 password flow;
`tokenUrl=/api/v1/auth/login`.

---

## 4. RBAC

Code: `app/security.py`, `app/seed.py` (`_MATRIX`), `app/models.py`.

### Model
- `Department` → `Employee` → `User` (username, bcrypt hash, `role_id`, `active`).
- `Role` has many `Permission` rows `(module, action)`. Permission strings are
  always `Module:action`.
- **Actions:** `view | create | edit | approve | export | delete` (+ `admin`).
  Letters `R/C/E/A/X/D` appear only in the seed matrix as storage shorthand —
  never in the API, UI, or errors.
- `requires(module, action)` is the dependency factory. A user whose role code
  is **`ADMIN` bypasses every check**. (`ADMIN` is distinct from FRS role `MGMT`.)
- `requires_any((m,a), ...)` accepts any one of several grants (used only for
  closing a visit: `Visits:edit` OR `Visits:approve`).

### FRS 5.2 default permission matrix
Columns: `MGMT DH SUP PLNR OPER STORE PUR LOG QINSP ENG COMM HR ACC`.
Each cell is a set of permission letters (`-` = none).

| Module | MGMT | DH | SUP | PLNR | OPER | STORE | PUR | LOG | QINSP | ENG | COMM | HR | ACC |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Home | RC | RC | RC | RC | RC | RC | RC | RC | RC | RC | RC | RC | R |
| Dashboard | RX | RX | R | R | R | R | R | R | R | R | R | R | R |
| Orders | RX | R | R | RCE | R | R | R | R | R | R | RCE | R | R |
| Orders.Intel | R | R | - | R | - | - | R | - | - | - | R | - | - |
| Planning | R | RCEA | RCE | RCE | - | R | R | R | - | - | - | - | - |
| Production | R | RX | RCE | RC | CE | R | R | R | R | RCE | R | - | - |
| Machines | R | R | RCE | R | CE | - | - | - | - | - | - | - | - |
| Inventory | RX | RX | R | R | R | RCE | RCE | R | R | R | R | - | R |
| MaterialReq | R | RA | RCEA | RC | C | RCEA | R | - | - | RC | RC | - | - |
| Purchase | RX | RA | R | R | - | R | RCEA | - | - | - | R | - | - |
| PurchaseReq | R | R | R | RC | - | RC | RCA | - | - | RC | RC | - | - |
| Logistics | R | RA | RCE | R | - | R | - | RCEA | - | - | - | - | - |
| Quality | R | RX | R | R | R | R | R | R | RCEA | R | - | - | - |
| Engineering | R | R | R | R | - | - | - | - | - | RCEA | - | - | - |
| Quotations | R | RA | - | R | - | - | - | - | - | R | RCE | - | - |
| Customers | R | R | - | R | - | - | - | - | - | - | RCE | - | R |
| Suppliers | R | R | - | R | - | - | RCE | - | - | - | - | - | - |
| Employees | R | R | R | R | - | - | - | - | - | - | - | RCEA | R |
| Attendance | RX | RX | RCE | - | RCE | RCE | RCE | RCE | RCE | RCE | RCE | RCEA | R |
| Approvals | RA | RA | RA | RA | RA | RA | RA | RA | RA | RA | RA | RA | RA |
| Notifications | RCX | RX | RX | RX | RX | RX | RX | RX | RX | RX | RX | RCX | RX |
| Reports | RX | RX | RX | RX | RX | RX | RX | RX | RX | RX | RX | RX | RX |
| Admin | - | - | - | - | - | - | - | - | - | - | - | CEAD | - |
| Analytics | RX | RX | R | R | - | - | R | - | - | - | R | - | - |
| Robots | R | R | R | RCE | - | - | - | - | - | - | - | - | - |
| Catalog | RX | RX | R | R | R | RCE | R | R | R | RCE | RCE | - | R |
| BOM | R | RCEA | RCE | RCE | - | R | R | - | R | RCEA | - | - | - |
| Visits | RCA | RCEA | RCE | RCE | RC | RC | RCE | RCE | RC | RCE | RCE | RCE | R |
| BuyerTracking | R | R | R | - | - | - | R | R | - | - | R | R | - |
| Guests | RCEA | RCEA | RC | RC | RC | RC | RC | RCEA | RC | RC | RC | RCEA | RC |

Extra roles not in the FRS table: `STK` (`Inventory:RCE`, `Attendance:RCE`,
`Guests:RC`), `ROBOT` (none). `ADMIN` bypasses all checks.

### Bootstrap admin / test users
- Fresh DB bootstrap creates only the structural admin (`admin`). In dev the
  fallback password is `admin123`; outside dev set `BOOTSTRAP_ADMIN_PASSWORD`.
- Runtime code contains no demo-user seeding. Backend tests (`backend/conftest.py`)
  create their own throwaway users/employees/roles inside a temporary test DB
  (password `testpass123`) for workflow coverage.

---

## 5. Data model (`app/models.py`)

35 ORM classes grouped by area:

- **Org / auth:** `Department`, `Role`, `Permission`, `Employee`, `User`,
  `RefreshSession`.
- **ERP / sync:** `ERPObjCache`, `SyncJob`.
- **Cross-cutting:** `AuditLog`, `Notification`, `Task`, `IdempotencyKey`,
  `PushToken`, `Document`, `ChatMessage`, `TaskAttachment`.
- **HR / attendance:** `Shift`, `EmployeeShift`, `BiometricPunch`,
  `Attendance`, `AttendanceRegularization`, `LeaveRequest`, `LeaveBalance`,
  `Holiday`, `ExpenseClaim`, `OvertimeRequest`, `HelpdeskTicket`.
- **Gate / visits / notices:** `GuestVisit`, `Visit`, `VisitNote`,
  `CompanyNotice`.
- **Training:** `TrainingSession`, `TrainingFeedbackForm`,
  `TrainingFeedbackResponse`.
- **Biometric devices:** `BiometricDevice`.

Conventions: all timestamps are stored **UTC** (`utcnow()` helper in models);
clients render `Asia/Kolkata`/`en-IN`/INR. `services.as_utc()` normalizes
SQLite's naive datetimes.

---

## 6. Error contract (`app/errors.py`)

Every failure returns:
```json
{
  "success": false,
  "detail": "<human message>",
  "error": {
    "code": "DENIED",
    "message": "<human message>",
    "required_permission": "Purchase:approve",
    "current": { "…": "…" },
    "retryable": false
  },
  "meta": { "request_id": "<12-hex>", "version": "v1" }
}
```
- `detail` is the legacy field; `error.code` is the stable machine code.
- `required_permission` only on `DENIED`; `current` only on `CONFLICT`
  (server truth) and on `VALIDATION` (carries `errors`).
- Status → code: `400/422 → VALIDATION`, `401 → UNAUTH`, `403 → DENIED`,
  `404 → NOT_FOUND`, `409 → CONFLICT`, `429 → RATE_LIMITED`, `500 → SERVER`,
  `503 → UNAVAILABLE`.
- Plain `HTTPException` anywhere is auto-wrapped; routers use `ApiError` when
  they need extras.

> **Permission column note:** the tables below list the guard each endpoint
> actually uses — `authenticated` for `Depends(get_current_user)`. Some modules
> are enforced in the handler (department scoping, ownership) rather than by a
> `requires(...)` dependency.

---

## 7. Admin & audit

### Admin (`routers/admin.py`)
Org administration: departments, employees, users, roles. Reads/writes are
gated by the **`Employees`** module; deletes use **`Admin:delete`**.

| Method | Path | Permission | Purpose |
|---|---|---|---|
| GET | `/api/v1/admin/departments` | `Employees:view` | List departments |
| POST | `/api/v1/admin/departments` | `Employees:create` | Create department |
| PUT | `/api/v1/admin/departments/{department_id}` | `Employees:edit` | Update department |
| DELETE | `/api/v1/admin/departments/{department_id}` | `Admin:delete` | Delete department |
| GET | `/api/v1/admin/employees` | `Employees:view` | List employees |
| POST | `/api/v1/admin/employees` | `Employees:create` | Create employee |
| PUT | `/api/v1/admin/employees/{employee_id}` | `Employees:edit` | Update employee |
| DELETE | `/api/v1/admin/employees/{employee_id}` | `Admin:delete` | Delete employee |
| GET | `/api/v1/admin/employees/import-template` | `Employees:view` | Download CSV import template |
| POST | `/api/v1/admin/employees/import` | `Employees:create` | Bulk-import employees (+ optional logins) |
| GET | `/api/v1/admin/users` | `Employees:view` | List users |
| POST | `/api/v1/admin/users` | `Employees:create` | Create user |
| PUT | `/api/v1/admin/users/{user_id}` | `Employees:edit` | Edit user / role / password |
| DELETE | `/api/v1/admin/users/{user_id}` | `Admin:delete` | Deactivate user (soft delete) |
| GET | `/api/v1/admin/roles` | `Employees:view` | List roles |
| GET | `/api/v1/admin/roles/{code}/permissions` | `Employees:view` | Role permission set |

`POST /admin/employees/import` accepts CSV/XLSX (≤2000 rows), provisions
employees and, when `username`+`role_code` are present, creates logins. Generated
passwords are returned **once** and never stored in clear. Deleting a department
or employee returns `409 CONFLICT` while it is still referenced.

### Audit (`routers/audit.py`)
| Method | Path | Permission | Purpose |
|---|---|---|---|
| GET | `/api/v1/audit` | `Admin:view` | Filterable audit trail (actor, action, entity, time) |

`AuditLog` rows are written by mutations across the app (`services.audit`).

---

## 8. Dashboard, tasks, notifications, announcements, search

### Dashboard (`routers/dashboard.py`)
All endpoints require only an authenticated user; departments/employees scoping
is applied in the handler.

| Method | Path | Permission | Purpose |
|---|---|---|---|
| GET | `/api/v1/dashboard/overview` | authenticated | Headline KPIs |
| GET | `/api/v1/dashboard/departments` | authenticated | Per-department breakdown |
| GET | `/api/v1/dashboard/activities` | authenticated | Recent activity feed (`limit`) |
| GET | `/api/v1/dashboard/employees` | authenticated | Employee/attendance snapshot |

### Tasks (`routers/tasks.py`)
Personal work queue. Types: `work_order, material_request, inspection, planning,
purchase, dispatch, approval, engineering, generic`. Priorities: `low, normal,
high, urgent`.

| Method | Path | Permission | Purpose |
|---|---|---|---|
| GET | `/api/v1/tasks/my` | authenticated | My tasks (filters: type, status, priority) |
| GET | `/api/v1/tasks` | `Dashboard:view` | Department/team task board |
| POST | `/api/v1/tasks/{task_id}/status` | authenticated | Update status/progress |
| GET | `/api/v1/tasks/{task_id}/attachments` | authenticated (assignee/creator/manager) | List task attachments |
| POST | `/api/v1/tasks/{task_id}/attachments` | authenticated (assignee/creator/manager) | Upload photo/file (multipart) |
| GET | `/api/v1/tasks/{task_id}/attachments/{attachment_id}/download` | authenticated (scoped) | Download attachment |
| DELETE | `/api/v1/tasks/{task_id}/attachments/{attachment_id}` | authenticated (scoped) | Delete attachment |

Task visibility and attachment access are scoped to the assignee, creator, or
(department-scoped where known) manager — enforced in the handler.

### Notifications (`routers/notifications.py`)
| Method | Path | Permission | Purpose |
|---|---|---|---|
| GET | `/api/v1/notifications/my` | authenticated | List my notifications |
| GET | `/api/v1/notifications/unread-count` | authenticated | Badge count |
| POST | `/api/v1/notifications/{notification_id}/read` | authenticated | Mark one read |

`notify(db, recipient_id, title, body, priority)` (`services.py`) inserts rows
from any mutation; mobile reads unread via a local store synced from the count.

### Announcements (`routers/announcements.py`)
Company notices. Reading needs only an authenticated session; posting is
`Notifications:create` (MGMT + HR) — the deliberate exception where posting is a
plain grant, not role-gated.

| Method | Path | Permission | Purpose |
|---|---|---|---|
| GET | `/api/v1/announcements` | authenticated | List notices (latest 50) |
| POST | `/api/v1/announcements` | `Notifications:create` | Publish (`CompanyNotice`) |

### Search (`routers/search.py`)
| Method | Path | Permission | Purpose |
|---|---|---|---|
| GET | `/api/v1/search` | authenticated | Cross-entity search (items, orders, suppliers, quotes…) |

---

## 9. Biometric devices

### Biometric Devices (`routers/biometrics.py`, `app/shift_service.py`)
Biometric punch ingestion from terminals (e.g. X2008 serial NCD8242102606)
and automatic attendance computation.

| Method | Path | Permission | Purpose |
|---|---|---|---|
| POST | `/api/v1/biometrics/punch` | `Attendance:create` | Ingest single punch → auto-compute attendance |
| POST | `/api/v1/biometrics/process-batch` | `Attendance:create` | Process all unprocessed punches |
| GET | `/api/v1/biometrics/punches` | `Attendance:view` | List punches (filter by processed/employee) |
| GET | `/api/v1/biometrics/attendance/{employee_id}` | `Attendance:view` | Attendance history for employee |
| POST | `/api/v1/biometrics/devices` | `Attendance:create` | Register biometric terminal |
| GET | `/api/v1/biometrics/devices` | `Attendance:view` | List all devices |
| GET | `/api/v1/biometrics/devices/{serial_number}` | `Attendance:view` | Get device by serial |
| POST | `/api/v1/biometrics/devices/{serial_number}/sync` | `Attendance:create` | Mark device as synced |
| POST | `/api/v1/biometrics/import` | `Attendance:create` | Import Excel/CSV punch data |
| GET | `/api/v1/biometrics/status-map` | `Attendance:view` | Legacy status → backend status mapping |

Device model fields: `device_name`, `serial_number` (unique), `mac_address`,
`platform`, `face_algorithm`, `mcu_version`, `firmware_version`,
`system_version`, `last_sync_at`, `is_active`, `notes`.

Import format (Excel/CSV, case-insensitive columns): `Employee`, `Name`,
`Log Date` (YYYY-MM-DD), `In Time` (HH:MM), `Out Time` (HH:MM), `Worked Hrs`,
`OT Hrs`, `Late Hrs`, `Log Status`, `Adjustments`.

Legacy status mapping:
- `present` / `Present (Onduty)` / `Onduty` → `present`
- `Absent (Half)` / `Workoff` / `Holiday` → `absent`

---

## 10. Shifts

### Shifts (`routers/shifts.py`)
Shift definitions and employee assignments; `GET /shifts/me` is the caller's
upcoming schedule with holiday flags. Shift windows are plant-local `HH:MM`
(`PLANT_TIMEZONE`, default `Asia/Kolkata`); night shifts map punches after
midnight to the previous work date.

| Method | Path | Permission | Purpose |
|---|---|---|---|
| GET | `/api/v1/shifts` | `Employees:view` | List shift definitions |
| POST | `/api/v1/shifts` | `Employees:create` | Create shift |
| PUT | `/api/v1/shifts/{shift_id}` | `Employees:edit` | Update shift |
| DELETE | `/api/v1/shifts/{shift_id}` | `Admin:delete` | Delete shift |
| GET | `/api/v1/shifts/assignments` | `Employees:view` | Employee shift assignments |
| POST | `/api/v1/shifts/assignments` | `Employees:create` | Assign employee to shift |
| GET | `/api/v1/shifts/me` | authenticated | My schedule (`?days=`, default 14) |
| GET | `/api/v1/shifts/{shift_id}` | `Employees:view` | Shift detail |
| GET | `/api/v1/shifts/effective/{employee_id}` | `Employees:view` | Effective shift for an employee |

## 11. Common app: push, documents, chat

All endpoints require an authenticated user; ownership/scoping is enforced in
the handlers.

### Push tokens (`routers/push.py`)
| Method | Path | Permission | Purpose |
|---|---|---|---|
| POST | `/api/v1/push/token` | authenticated | Register an Expo push token (user-scoped; blocks token hijack across users) |
| DELETE | `/api/v1/push/token` | authenticated | Revoke a push token (sign-out / toggle off) |

`services.notify()` sends best-effort Expo push to the recipient's registered
tokens after writing the in-app notification.

### Documents vault (`routers/documents.py`)
| Method | Path | Permission | Purpose |
|---|---|---|---|
| GET | `/api/v1/documents` | authenticated | List documents (optional `?category=`) |
| POST | `/api/v1/documents` | authenticated | Upload (multipart: file, title, category, is_public) |
| GET | `/api/v1/documents/{document_id}/download` | authenticated | Stream document file |
| DELETE | `/api/v1/documents/{document_id}` | authenticated | Delete document |

Files are stored under `UPLOADS_DIR` (default `uploads/`) via `app/uploads.py`.

### Team chat (`routers/chat.py`)
| Method | Path | Permission | Purpose |
|---|---|---|---|
| GET | `/api/v1/chat/conversations` | authenticated | Conversations (latest message + unread count) |
| GET | `/api/v1/chat/conversations/{user_id}/messages` | authenticated | Thread with another active user (marks read) |
| POST | `/api/v1/chat/messages` | authenticated | Send a direct message (`recipient_id`, `body`) |

---

## 12. HR, guests, visits

### Attendance (`routers/attendance.py`)
All endpoints require only an authenticated user; the roster additionally checks
department head / HR in the handler (`_can_view_roster`).

| Method | Path | Permission | Purpose |
|---|---|---|---|
| GET | `/api/v1/attendance/me` | authenticated | My attendance records (`from_date`/`to_date`) |
| GET | `/api/v1/attendance/today` | authenticated | Today's status |
| GET | `/api/v1/attendance/roster` | authenticated (dept head/HR) | Department roster |
| POST | `/api/v1/attendance/check-in` | authenticated | Punch in (409 if already in) |
| POST | `/api/v1/attendance/check-out` | authenticated | Punch out (409 if not checked in) |

### Leave (`routers/leave.py`)
All leave endpoints require only an authenticated user; approval authority is
enforced in the handler.

| Method | Path | Permission | Purpose |
|---|---|---|---|
| GET | `/api/v1/leave/me` | authenticated | My leave requests |
| GET | `/api/v1/leave/balances` | authenticated | Balances (`LeaveBalance`) |
| POST | `/api/v1/leave/apply` | authenticated | Apply for leave |
| GET | `/api/v1/leave/approvals` | authenticated | Requests awaiting my approval |
| POST | `/api/v1/leave/{leave_id}/approve` | authenticated | Approve |
| POST | `/api/v1/leave/{leave_id}/reject` | authenticated | Reject |

### Guests / gate register (`routers/guests.py`)
Every employee may register + see their own (`RC`); security (MGMT/DH/HR/LOG)
also admits/checks out and sees all (`A` + `E`). Admits are permission-based,
never role-based.

| Method | Path | Permission | Purpose |
|---|---|---|---|
| GET | `/api/v1/guests` | `Guests:view` | Register (scoped; security sees all) |
| POST | `/api/v1/guests` | `Guests:create` | Register a guest |
| POST | `/api/v1/guests/{visit_id}/admit` | `Guests:approve` | Admit |
| POST | `/api/v1/guests/{visit_id}/checkout` | `Guests:approve` | Check out |
| POST | `/api/v1/guests/{visit_id}/cancel` | authenticated | Cancel |

### Visits (`routers/visits.py`)
Company-wide service: any employee raises a visit (`RC`), the host department
works it, management approves the closed outcome. Buyer location is gated
separately by `BuyerTracking` so the production floor cannot read a live position.

| Method | Path | Permission | Purpose |
|---|---|---|---|
| GET | `/api/v1/visits` | `Visits:view` | Visits (scoped) |
| GET | `/api/v1/visits/summary` | `Visits:view` | Visit KPIs |
| GET | `/api/v1/visits/buyers/tracking` | `BuyerTracking:view` | Buyer live positions |
| GET | `/api/v1/visits/{visit_id}` | `Visits:view` | Detail + notes |
| POST | `/api/v1/visits` | `Visits:create` | Raise a visit |
| POST | `/api/v1/visits/{visit_id}/status` | `Visits:edit` | Change status |
| POST | `/api/v1/visits/{visit_id}/location` | `Visits:edit` | Update location |
| POST | `/api/v1/visits/{visit_id}/notes` | `Visits:edit` | Add note |
| POST | `/api/v1/visits/{visit_id}/close` | `Visits:edit` **OR** `Visits:approve` | Close (`requires_any`) |

`requires_any` lives only at `routers/visits.py:518` — the sole endpoint where two
different grants legitimately perform the same action.

### Holidays (`routers/holidays.py`)
Plant holiday calendar — read for everyone, maintained by Admin.

| Method | Path | Permission | Purpose |
|---|---|---|---|
| GET | `/api/v1/holidays` | authenticated | List holidays (optional `?year=`) |
| POST | `/api/v1/holidays` | `Admin:create` | Create holiday |
| PUT | `/api/v1/holidays/{holiday_id}` | `Admin:edit` | Update holiday |
| DELETE | `/api/v1/holidays/{holiday_id}` | `Admin:delete` | Delete holiday |

### Expenses (`routers/expenses.py`)
Employee expense claims with dept-head/HR approval.

| Method | Path | Permission | Purpose |
|---|---|---|---|
| GET | `/api/v1/expenses/me` | `Expenses:view` | My claims |
| GET | `/api/v1/expenses/approvals` | `Expenses:view` | Claims awaiting my approval |
| POST | `/api/v1/expenses` | `Expenses:create` | Create claim |
| POST | `/api/v1/expenses/{claim_id}/approve` | `Expenses:view` (approver) | Approve |
| POST | `/api/v1/expenses/{claim_id}/reject` | `Expenses:view` (approver) | Reject |
| POST | `/api/v1/expenses/{claim_id}/cancel` | `Expenses:view` | Cancel own pending claim |

### Overtime (`routers/overtime.py`)
Employee overtime requests with dept-head/HR approval; approved minutes fold into attendance.

| Method | Path | Permission | Purpose |
|---|---|---|---|
| GET | `/api/v1/overtime/me` | `Overtime:view` | My requests |
| GET | `/api/v1/overtime/approvals` | `Overtime:view` | Requests awaiting my approval |
| POST | `/api/v1/overtime` | `Overtime:create` | Create request (15–720 min) |
| POST | `/api/v1/overtime/{req_id}/approve` | `Overtime:view` (approver) | Approve → folds into attendance OT |
| POST | `/api/v1/overtime/{req_id}/reject` | `Overtime:view` (approver) | Reject |
| POST | `/api/v1/overtime/{req_id}/cancel` | `Overtime:view` | Cancel own pending request |

### Helpdesk (`routers/helpdesk.py`)
Internal support tickets (IT / HR / facilities): open → in_progress → resolved → closed.

| Method | Path | Permission | Purpose |
|---|---|---|---|
| GET | `/api/v1/helpdesk/me` | `Helpdesk:view` | My tickets |
| GET | `/api/v1/helpdesk/queue` | `Helpdesk:approve` | Open / in-progress queue |
| POST | `/api/v1/helpdesk` | `Helpdesk:create` | Create ticket |
| POST | `/api/v1/helpdesk/{ticket_id}/start` | `Helpdesk:view` (handler) | Take ticket (→ in_progress) |
| POST | `/api/v1/helpdesk/{ticket_id}/resolve` | `Helpdesk:view` (handler) | Resolve (+ resolution text) |
| POST | `/api/v1/helpdesk/{ticket_id}/close` | authenticated (owner or handler) | Close (only when resolved) |

### Directory (`routers/directory.py`)
Read-only employee contact list for every authenticated user.

| Method | Path | Permission | Purpose |
|---|---|---|---|
| GET | `/api/v1/directory` | `Directory:view` | Search employees (q, department_id) |

### Training & Feedback (`routers/training.py`)
Training sessions and post-training feedback. Admins create sessions and
feedback forms; attendees receive published forms on their mobile app and
submit responses.

| Method | Path | Permission | Purpose |
|---|---|---|---|
| POST | `/api/v1/training/sessions` | `Training:create` | Create training session |
| GET | `/api/v1/training/sessions` | `Training:view` | List sessions (filter by status) |
| GET | `/api/v1/training/sessions/{session_id}` | `Training:view` | Session detail |
| POST | `/api/v1/training/sessions/{session_id}/status` | `Training:edit` | Change session status |
| POST | `/api/v1/training/feedback-forms` | `Training:create` | Create feedback form |
| GET | `/api/v1/training/feedback-forms` | `Training:view` | List forms (filter by session) |
| POST | `/api/v1/training/feedback-forms/{form_id}/publish` | `Training:edit` | Publish/unpublish form |
| GET | `/api/v1/training/feedback/pending` | authenticated | Pending forms for current employee |
| POST | `/api/v1/training/feedback/submit` | authenticated | Submit feedback response |
| GET | `/api/v1/training/feedback/responses` | `Training:view` | List responses (filter by session/form) |

Training session fields: `title`, `topic`, `trainer_name`, `scheduled_at`,
`duration_minutes`, `location`, `attendee_codes` (JSON array), `status`
(`scheduled`/`completed`/`cancelled`), `notes`.

Feedback form fields: `session_id`, `title`, `instructions`, `questions`
(JSON array: `{id, question, type, required, options}`), `is_published`.

Feedback response fields: `form_id`, `session_id`, `employee_id`, `answers`
(JSON object mapping question id → answer value), `submitted_at`.

---

## 13. Workflows & status transitions

- **Leave:** applied → approved / rejected (working days only; Sundays and
  holidays excluded from the count). Cancelling twice returns 409.
- **Regularization:** raised (pending) → approved / rejected; approval writes
  the fixed attendance row.
- **Expense / overtime / helpdesk:** raised (pending) → approved/rejected or
  resolved → closed; overtime approval folds minutes into attendance OT.
- **Visit:** raised → status/location/notes → closed (host `edit` or management
  `approve`).
- **Guest:** registered → admitted → checked out / cancelled.
- **Training:** session scheduled → completed/cancelled; feedback form
  published → attendees submit responses.

## 14. Domain services

- `services.py` — shared helpers: `notify` (with best-effort Expo push),
  `audit`, `as_utc`, `require_version`, idempotency check/store.
- `sessions.py` — refresh-token rotation, revocation, reuse detection.
- `security.py` — bcrypt, JWT, `requires(module, action)` RBAC.
- `self_service.py`, `workflows.py`, `shift_service.py` — HR/attendance/shift
  domain logic.
- `uploads.py` — multipart upload validation for documents/task attachments.
- `push.py` — Expo push delivery (best-effort).
- `csv_upload.py` — CSV/XLSX parsing for the admin employee import.
- `erp/` — mock ERP adapter + sync jobs (`mock_erp.py`, `sync.py`); available
  for integration but not run at startup.

## 15. Known gaps / quirks

- **SQLite datetimes are naive**; run values through `as_utc()` before comparing
  to `utcnow()`.
- Many read endpoints (dashboard, attendance, leave, notifications, announcements,
  search) use `get_current_user` only, with scoping/authority checks inside the
  handler rather than a `requires(...)` guard — review the handler before
  assuming a module permission gates them.
- Some routers raise plain `HTTPException` (auto-wrapped) rather than `ApiError`;
  extras like `required_permission`/`current` appear only where `ApiError` is used.
- `ADMIN` role bypasses RBAC entirely and is **not** the FRS `MGMT` role.
- No demo accounts/tasks are seeded at runtime. For a fresh non-dev DB set a
  strong `BOOTSTRAP_ADMIN_PASSWORD`, `JWT_SECRET`, and PostgreSQL `DATABASE_URL`; keep a
  real `JWT_SECRET` plus a tightened `CORS_ALLOW_ORIGINS`.
- Test suite is slow (>120 s); it hits a real DB and bcrypt.
