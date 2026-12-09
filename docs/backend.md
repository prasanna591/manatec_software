# Backend API & Feature Reference

Complete functional and API reference for the Manatec Digital backend
(`backend/`). Covers every router, endpoint, permission, data model, workflow,
and domain service.

- **Runtime:** FastAPI 0.115 · SQLAlchemy 2.0 · Pydantic Settings · PyJWT · bcrypt
- **DB:** SQLite by default (`sqlite:///./manatec.db`); Postgres via `DATABASE_URL`
- **Dev port:** `8099` (canonical). API is served under **`/api/v1`**
- **Auth:** OAuth2 password grant, JWT access + rotating refresh tokens
- **Scale:** 25 routers · **150** endpoints under `/api/v1` · 46 ORM models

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

Or from the repo root: `make run` (see root `Makefile`).

- On startup the `lifespan` hook (`app/main.py:50`) calls `seed.init_db()`:
  creates tables, seeds the RBAC matrix, demo users/tasks, and the
  manufacturing spine. All seeding is **idempotent**.
- Docs UI: `/docs` (Swagger), `/health`, `/`.
- Tests: `python -m pytest` (33 tests across `tests/test_phase1.py`,
  `tests/test_stores.py`, `tests/test_hr.py`). The suite is slow (real DB +
  bcrypt); allow >120 s.
- Key config (`app/config.py`): `access_token_minutes=30`,
  `refresh_expire_days=14`, `sync_interval_minutes=15`, `mock_erp_items=54`,
  `seed_demo=True`, `jwt_secret` (env `JWT_SECRET`).

---

## 2. App wiring (`app/main.py`)

- `request_id_middleware`: accepts `X-Request-ID` from the client or mints one,
  stores it on `request.state.request_id`, echoes it on every response.
- Exception handlers wrap **all** failure paths into the standard envelope
  (see §6). Registered on the Starlette base class so routing 404s are wrapped too.
- CORS: explicit dev origins (localhost/127.0.0.1 on 8099, 8081, 19000, 19006,
  5173) plus a LAN regex (`192.168.*`, `10.*`); extra origins from
  `CORS_ALLOW_ORIGINS`. Wildcard is never used (incompatible with credentials).
- Routers registered in `app/main.py:114-141` under `API = "/api/v1"`.
- `GET /health` → `{status, app, version}`; `GET /` → info.

---

## 3. Authentication & sessions

Code: `app/security.py`, `app/sessions.py`, `app/routers/auth.py`.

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

### Auth endpoints
| Method | Path | Access | Purpose |
|---|---|---|---|
| POST | `/api/v1/auth/login` | public | OAuth2 login → access + refresh + profile |
| POST | `/api/v1/auth/refresh` | refresh token | Rotate refresh token → new pair |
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

### Demo accounts (`seed.py`, dev only — password `demo123`)
| Dept | Role | Username | Name |
|---|---|---|---|
| MGMT | MGMT | manager | Meena Manager |
| COMM | COMM | commercial | Karthik Commercial |
| PLAN | PLNR | planner | Priya Planner |
| PROD | OPER | operator | Arun Operator |
| PROD | SUP | prod_sup | Suresh Supervisor |
| STOR | STORE | stores | Divya Stores |
| PURC | PUR | purchase | Ravi Purchase |
| LOGI | LOG | logistics | Lakshmi Logistics |
| QUAL | QINSP | quality | Ganesh Quality |
| ENGI | ENG | engineer | Nithya Engineer |
| HRAD | HR | hr | Anjali HR |

`seed_demo` also creates 10 demo tasks (work orders, inspections, approvals,
etc.) so the dashboard/mobile have data on first boot.

---

## 5. Data model (`app/models.py`)

46 ORM classes grouped by area:

- **Org / auth:** `Department`, `Role`, `Permission`, `Employee`, `User`,
  `RefreshSession`.
- **ERP / sync:** `ERPObjCache`, `SyncJob`.
- **Cross-cutting:** `AuditLog`, `Notification`, `Task`.
- **Stores / inventory:** `StockBalance`, `StockMovement`, `GoodsReceiptNote`,
  `MaterialIssue`, `MaterialRequest`, `PurchaseRequisition`, `TransferOrder`,
  `StockTake`, `InventoryLedger`, `InventoryStock`, `Warehouse`.
- **Catalogue / BOM:** `Family`, `Product`, `Item`, `ItemSubstitute`,
  `BomHeader`, `BomLine`.
- **Procurement:** `Supplier`, `SupplierItem`, `PurchaseOrder`, `PoLine`.
- **Production:** `ProductionOrder`, `ProdOrderLine`.
- **Sales:** `Quote`.
- **HR:** `Attendance`, `LeaveRequest`, `LeaveBalance`.
- **Gate / visits:** `GuestVisit`, `Visit`, `VisitNote`.
- **Announcements:** `CompanyNotice`.
- **Quality:** `Inspection`, `Ncr`.
- **Machines:** `Machine`, `MachineDowntime`.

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

## 7. ERP integration & admin

### Integration (`routers/integration.py`, `app/erp/`)
Mirrors an external ERP into the local cache with idempotent sync jobs.

| Method | Path | Permission | Purpose |
|---|---|---|---|
| GET | `/api/v1/integration/entities` | `Admin:view` | List syncable ERP entities |
| POST | `/api/v1/integration/sync` | `Admin:create` | Trigger a sync job |
| GET | `/api/v1/integration/health` | `Admin:view` | ERP connectivity health |
| GET | `/api/v1/integration/cache/{entity}` | `Admin:view` | Read cached ERP objects |

`SyncJob` tracks status/timestamps; `ERPObjCache` stores raw objects. Default
stock sync cadence is 15 min (`sync_interval_minutes`); the mock dataset has 54
items (`mock_erp_items`).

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

## 9. Catalogue, BOM, ATP

### Catalogue (`routers/catalog.py`)
Master data for products, families, categories, items, suppliers. Ported from
the legacy `manatec_platform`.

| Method | Path | Permission | Purpose |
|---|---|---|---|
| GET | `/api/v1/catalog/families` | `Catalog:view` | Product families |
| GET | `/api/v1/catalog/categories` | `Catalog:view` | Categories |
| GET | `/api/v1/catalog/products` | `Catalog:view` | Products |
| GET | `/api/v1/catalog/products/{product_id}` | `Catalog:view` | Product detail |
| POST | `/api/v1/catalog/products` | `Catalog:create` | Create product |
| GET | `/api/v1/catalog/items` | `Catalog:view` | Item master (SKU, UoM, lead time) |
| GET | `/api/v1/catalog/items/{item_id}` | `Catalog:view` | Item detail |
| POST | `/api/v1/catalog/items` | `Catalog:create` | Create item |
| GET | `/api/v1/catalog/suppliers` | `Catalog:view` | Suppliers list |
| POST | `/api/v1/catalog/suppliers` | `Catalog:create` | Create supplier |

### BOM (`routers/bom.py`, `app/bom_service.py`)
Multi-level bills of materials with revisions.

| Method | Path | Permission | Purpose |
|---|---|---|---|
| GET | `/api/v1/bom/products` | `BOM:view` | Products with BOMs |
| GET | `/api/v1/bom/products/{product_id}` | `BOM:view` | Active BOM header + lines |
| GET | `/api/v1/bom/products/{product_id}/explode` | `BOM:view` | Explode to leaf components |
| POST | `/api/v1/bom/products/{product_id}/lines` | `BOM:edit` | Add a BOM line |
| DELETE | `/api/v1/bom/lines/{line_id}` | `BOM:edit` | Remove a line |
| POST | `/api/v1/bom/products/{product_id}/revisions` | `BOM:create` | Create a new revision |
| POST | `/api/v1/bom/revisions/{header_id}/activate` | `BOM:approve` | Activate a revision |

### ATP — Available-to-Promise (`routers/atp.py`, `app/atp_service.py`)
Both endpoints are gated by `BOM:view`.

| Method | Path | Permission | Purpose |
|---|---|---|---|
| GET | `/api/v1/atp/buildable` | `BOM:view` | How many of a product are buildable now |
| POST | `/api/v1/atp/what-if` | `BOM:view` | What-if availability for qty + date |

---

## 10. Stores & inventory

### Stores (`routers/stores.py`, `app/stores_service.py`)
Goods receipt, issue, transfer, material requests, stock takes.

| Method | Path | Permission | Purpose |
|---|---|---|---|
| GET | `/api/v1/stores/warehouses` | `Inventory:view` | Warehouse list |
| GET | `/api/v1/stores/stock` | `Inventory:view` | Stock balances |
| GET | `/api/v1/stores/transactions` | `Inventory:view` | Transaction log |
| GET | `/api/v1/stores/summary` | `Inventory:view` | Stores KPIs |
| GET | `/api/v1/stores/grn` | `Inventory:view` | Goods receipt notes |
| POST | `/api/v1/stores/grn` | `Inventory:create` | Create GRN |
| GET | `/api/v1/stores/issues` | `Inventory:view` | Material issues |
| POST | `/api/v1/stores/issues` | `Inventory:create` | Create issue |
| GET | `/api/v1/stores/material-requests` | `MaterialReq:view` | Material requests |
| POST | `/api/v1/stores/material-requests` | `MaterialReq:create` | Raise material request |
| POST | `/api/v1/stores/material-requests/{req_id}/fulfil` | `MaterialReq:edit` | Fulfil → stock out |
| POST | `/api/v1/stores/material-requests/{req_id}/cancel` | `MaterialReq:edit` | Cancel |
| GET | `/api/v1/stores/transfers` | `Inventory:view` | Transfer orders |
| POST | `/api/v1/stores/transfers` | `Inventory:create` | Create transfer |
| GET | `/api/v1/stores/stock-takes` | `Inventory:view` | Stock takes |
| POST | `/api/v1/stores/stock-takes` | `Inventory:create` | Create stock take |
| POST | `/api/v1/stores/stock-takes/{take_id}/count` | `Inventory:edit` | Record count |
| POST | `/api/v1/stores/stock-takes/{take_id}/reconcile` | `Inventory:edit` | Reconcile → adjustments |

### Inventory (`routers/inventory.py`)
| Method | Path | Permission | Purpose |
|---|---|---|---|
| GET | `/api/v1/inventory/stock` | `Inventory:view` | Stock balances |
| GET | `/api/v1/inventory/stock/{ref}` | `Inventory:view` | Balance detail + movements |
| POST | `/api/v1/inventory/movement` | `Inventory:edit` | Post a stock movement |
| GET | `/api/v1/inventory/ledger` | `Inventory:view` | Inventory ledger |

**Stock math:** posted GRNs/issues/transfers/movements/reconciliations write
`StockMovement` + `InventoryLedger` rows and update `InventoryStock`/
`StockBalance` transactionally; negative stock is guarded.

---

## 11. Procurement, imports, analyzer

### Procurement (`routers/procurement.py`, `app/procurement_service.py`)
| Method | Path | Permission | Purpose |
|---|---|---|---|
| POST | `/api/v1/procurement/buy-list` | `Purchase:view` | Build a buy list from shortages |
| GET | `/api/v1/procurement/purchase-orders` | `Purchase:view` | Purchase orders |
| GET | `/api/v1/procurement/purchase-orders/{po_id}` | `Purchase:view` | PO detail + lines |
| POST | `/api/v1/procurement/purchase-orders` | `Purchase:create` | Create PO |
| POST | `/api/v1/procurement/purchase-orders/{po_id}/issue` | `Purchase:approve` | Issue/approve PO |
| POST | `/api/v1/procurement/purchase-orders/{po_id}/receive` | `Purchase:edit` | Receive against PO |
| POST | `/api/v1/procurement/purchase-orders/{po_id}/cancel` | `Purchase:edit` | Cancel PO |
| GET | `/api/v1/procurement/purchase-requisitions` | `PurchaseReq:view` | Purchase requisitions |
| GET | `/api/v1/procurement/purchase-requisitions/{pr_id}` | `PurchaseReq:view` | PR detail |
| POST | `/api/v1/procurement/purchase-requisitions/{pr_id}/submit` | `PurchaseReq:create` | Submit PR |
| POST | `/api/v1/procurement/purchase-requisitions/{pr_id}/approve` | `PurchaseReq:approve` | Approve PR |
| POST | `/api/v1/procurement/purchase-requisitions/{pr_id}/create-po` | `Purchase:create` | Convert PR → PO |

### Imports (`routers/imports.py`, `app/csv_upload.py`)
Bulk ingest with validation (pandas + openpyxl/xlsxwriter). Note the routes are
singular (`/import/…`), not `/imports/…`.

| Method | Path | Permission | Purpose |
|---|---|---|---|
| POST | `/api/v1/import/bom` | `Catalog:create` | Import BOMs |
| POST | `/api/v1/import/inventory` | `Inventory:create` | Import opening inventory |

### Analyzer (`routers/analyzer.py`, `app/analyzer_service.py`)
Quoted-part analysis: parses an uploaded part list / drawing and matches
catalogue. Gated by the **`Reports`** module.

| Method | Path | Permission | Purpose |
|---|---|---|---|
| POST | `/api/v1/analyzer/analyze` | `Reports:view` | Analyze a quote part list |
| POST | `/api/v1/analyzer/export` | `Reports:export` | Export analysis results |

---

## 12. Production, quotes, quality, machines

### Production (`routers/production.py`, `app/production_service.py`)
| Method | Path | Permission | Purpose |
|---|---|---|---|
| GET | `/api/v1/production/orders` | `Production:view` | Production orders |
| GET | `/api/v1/production/orders/{order_id}` | `Production:view` | Order + operations |
| GET | `/api/v1/production/orders/{order_id}/transitions` | `Production:view` | Allowed next statuses |
| POST | `/api/v1/production/orders` | `Production:create` | Create production order |
| POST | `/api/v1/production/orders/{order_id}/release` | `Production:edit` | Release to floor |
| POST | `/api/v1/production/orders/{order_id}/issue-material` | `Production:edit` | Issue material to order |
| POST | `/api/v1/production/orders/{order_id}/status` | `Production:edit` | Advance status |

### Quotes (`routers/quotes.py`, `app/quote_service.py`)
| Method | Path | Permission | Purpose |
|---|---|---|---|
| GET | `/api/v1/quotes` | `Quotations:view` | Quotations |
| POST | `/api/v1/quotes` | `Quotations:create` | Create quote |
| POST | `/api/v1/quotes/{quote_id}/confirm` | `Quotations:approve` | Confirm/approve |

### Quality (`routers/quality.py`)
| Method | Path | Permission | Purpose |
|---|---|---|---|
| GET | `/api/v1/quality/summary` | `Quality:view` | Quality KPIs |
| GET | `/api/v1/quality/inspections` | `Quality:view` | Inspections |
| POST | `/api/v1/quality/inspections` | `Quality:create` | Create inspection |
| POST | `/api/v1/quality/inspections/{insp_id}/submit` | `Quality:edit` | Submit result |
| GET | `/api/v1/quality/ncrs` | `Quality:view` | Non-conformance reports |
| POST | `/api/v1/quality/ncrs` | `Quality:create` | Raise NCR |
| GET | `/api/v1/quality/ncrs/{ncr_id}` | `Quality:view` | NCR detail |
| POST | `/api/v1/quality/ncrs/{ncr_id}/stage` | `Quality:edit` | Advance NCR stage |

### Machines (`routers/machines.py`)
| Method | Path | Permission | Purpose |
|---|---|---|---|
| GET | `/api/v1/machines` | `Machines:view` | Machine register |
| GET | `/api/v1/machines/work-centers` | `Machines:view` | Work centers |
| GET | `/api/v1/machines/summary` | `Machines:view` | Shop KPIs |
| GET | `/api/v1/machines/downtime` | `Machines:view` | Downtime log |
| POST | `/api/v1/machines` | `Machines:create` | Add machine |
| POST | `/api/v1/machines/{machine_id}/status` | `Machines:edit` | Set status |
| POST | `/api/v1/machines/{machine_id}/job` | `Machines:edit` | Assign/start job |
| POST | `/api/v1/machines/{machine_id}/downtime` | `Machines:create` | Log downtime |
| POST | `/api/v1/machines/downtime/{stop_id}/resolve` | `Machines:edit` | Resolve downtime |

---

## 13. HR, guests, visits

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

---

## 14. Workflows & status transitions

- **Purchase requisition:** draft → submitted → approved → converted (PO).
- **Purchase order:** draft → issued → received; cancellable before receipt.
- **Production order:** planned → released → in-progress (`issue-material`,
  `status`) → completed. Allowed transitions exposed at
  `/production/orders/{id}/transitions`.
- **Material request:** raised → fulfilled (stock out) or cancelled.
- **Stock takes:** created → counted → reconciled (writes adjustments).
- **Stock documents (GRN/issue/transfer/movement):** created → stock-affecting;
  guarded against negative stock.
- **Quote:** created → confirmed.
- **Inspection:** created → submitted; failure can spawn an **NCR** → staged.
- **Leave:** applied → approved / rejected.
- **Visit:** raised → status/location/notes → closed (host `edit` or management `approve`).
- **Guest:** registered → admitted → checked out / cancelled.

## 15. Domain services

- `services.py` — shared helpers: `notify`, `audit`, `as_utc`, serializers.
- `procurement_service.py` — buy list, shortage→PO, PR→PO conversion.
- `production_service.py` — operation sequencing, status transitions, WIP.
- `quote_service.py` — quote line pricing/rollup, confirm.
- `stores_service.py` — GRN/issue/transfer/stock-take posting, stock movement math.
- `atp_service.py` — buildable quantity and what-if projection.
- `bom_service.py` — multi-level explode, revisions, cost rollup.
- `leadtime.py` — effective lead-time calculations (purchase + production).
- `analyzer_service.py` — quoted-part parsing/matching.
- `csv_upload.py` — CSV/XLSX parsing + validation for imports/admin onboarding.
- `erp/` — external ERP adapter + mock dataset (`mock_erp_items=54`).

## 16. Known gaps / quirks

- **SQLite datetimes are naive**; run values through `as_utc()` before comparing
  to `utcnow()`.
- Many read endpoints (dashboard, attendance, leave, notifications, announcements,
  search) use `get_current_user` only, with scoping/authority checks inside the
  handler rather than a `requires(...)` guard — review the handler before
  assuming a module permission gates them.
- Some routers raise plain `HTTPException` (auto-wrapped) rather than `ApiError`;
  extras like `required_permission`/`current` appear only where `ApiError` is used.
- `ADMIN` role bypasses RBAC entirely and is **not** the FRS `MGMT` role.
- Import routes are singular (`/api/v1/import/bom`, `/api/v1/import/inventory`),
  not `/imports/…`.
- Demo accounts and `seed_demo` are dev-only; disable in production and set a
  real `JWT_SECRET` plus a tightened `CORS_ALLOW_ORIGINS`.
- Test suite is slow (>120 s); it hits a real DB and bcrypt.
