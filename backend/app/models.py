"""Canonical data model — FRS Section 4.

Foundation (identity, RBAC, employees/departments, integration cache, audit,
notifications) plus the operational spine ported from the legacy Manatec
prototype: catalogue registry, items, inventory ledger, BOM, ATP, purchase
orders, production orders and quotes (FRS §5 Modules D–G).
"""
from __future__ import annotations

from datetime import date, datetime, timezone

from sqlalchemy import (
    JSON,
    Boolean,
    Date,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .db import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class Department(Base):
    __tablename__ = "departments"
    id: Mapped[int] = mapped_column(primary_key=True)
    code: Mapped[str] = mapped_column(String(32), unique=True, index=True)
    name: Mapped[str] = mapped_column(String(128))
    # plain int, no FK: avoids departments<->employees circular DDL (SQLite can't ALTER-add FKs)
    head_employee_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    active: Mapped[bool] = mapped_column(default=True)


class Role(Base):
    __tablename__ = "roles"
    id: Mapped[int] = mapped_column(primary_key=True)
    code: Mapped[str] = mapped_column(String(32), unique=True, index=True)
    name: Mapped[str] = mapped_column(String(128))
    permissions: Mapped[list["Permission"]] = relationship(
        back_populates="role", cascade="all, delete-orphan"
    )


class Permission(Base):
    """One row per (role, module, action). Actions: view/create/edit/approve/export/delete/admin."""
    __tablename__ = "permissions"
    __table_args__ = (UniqueConstraint("role_id", "module", "action"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    role_id: Mapped[int] = mapped_column(ForeignKey("roles.id"), index=True)
    module: Mapped[str] = mapped_column(String(64), index=True)
    action: Mapped[str] = mapped_column(String(16))
    role: Mapped[Role] = relationship(back_populates="permissions")


class Employee(Base):
    __tablename__ = "employees"
    id: Mapped[int] = mapped_column(primary_key=True)
    code: Mapped[str] = mapped_column(String(32), unique=True, index=True)
    name: Mapped[str] = mapped_column(String(128))
    department_id: Mapped[int | None] = mapped_column(ForeignKey("departments.id"), nullable=True)
    manager_id: Mapped[int | None] = mapped_column(ForeignKey("employees.id"), nullable=True)
    phone: Mapped[str | None] = mapped_column(String(32), nullable=True)
    email: Mapped[str | None] = mapped_column(String(128), nullable=True)
    active: Mapped[bool] = mapped_column(default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    user: Mapped["User | None"] = relationship(back_populates="employee", uselist=False)


class User(Base):
    __tablename__ = "users"
    id: Mapped[int] = mapped_column(primary_key=True)
    username: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    password_hash: Mapped[str] = mapped_column(String(255))
    employee_id: Mapped[int | None] = mapped_column(ForeignKey("employees.id"), nullable=True)
    role_id: Mapped[int] = mapped_column(ForeignKey("roles.id"))
    active: Mapped[bool] = mapped_column(default=True)
    last_login_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    employee: Mapped[Employee | None] = relationship(back_populates="user")
    role: Mapped[Role] = relationship()


class RefreshSession(Base):
    """One row per issued refresh token (AGENT.md §3).

    Enables refresh-token **rotation** (each refresh mints a new token and
    retires the old row via ``replaced_by_jti``), **revocation** (single device
    or every device for a user), and a **device/session list**. Only the
    SHA-256 hash of the token is stored, so a leaked DB cannot mint tokens.
    Presenting an already-rotated/revoked token is treated as theft and revokes
    the whole family (reuse detection), see ``app/sessions.py``.
    """
    __tablename__ = "refresh_sessions"
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    jti: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    token_hash: Mapped[str] = mapped_column(String(64), index=True)
    device: Mapped[str | None] = mapped_column(String(128), nullable=True)
    user_agent: Mapped[str | None] = mapped_column(String(256), nullable=True)
    ip: Mapped[str | None] = mapped_column(String(64), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    last_used_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    revoked_reason: Mapped[str | None] = mapped_column(String(32), nullable=True)
    replaced_by_jti: Mapped[str | None] = mapped_column(String(64), nullable=True)
    user: Mapped["User"] = relationship()


class ERPObjCache(Base):
    """FRS 4.3 — filtered ERP master references, never the whole ERP DB."""
    __tablename__ = "erp_obj_cache"
    __table_args__ = (UniqueConstraint("entity", "erp_key"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    entity: Mapped[str] = mapped_column(String(64), index=True)
    erp_key: Mapped[str] = mapped_column(String(64), index=True)
    snapshot: Mapped[dict] = mapped_column(JSON)
    hash: Mapped[str] = mapped_column(String(64))
    synced_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class SyncJob(Base):
    __tablename__ = "sync_jobs"
    id: Mapped[int] = mapped_column(primary_key=True)
    entity: Mapped[str] = mapped_column(String(64), index=True)
    direction: Mapped[str] = mapped_column(String(16))  # inbound | outbound
    status: Mapped[str] = mapped_column(String(16))      # ok | error
    rows: Mapped[int] = mapped_column(Integer, default=0)
    error: Mapped[str | None] = mapped_column(Text, nullable=True)
    ran_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)


class AuditLog(Base):
    """FRS 20.2 — append-only accountability trail."""
    __tablename__ = "audit_log"
    id: Mapped[int] = mapped_column(primary_key=True)
    actor_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    actor_username: Mapped[str | None] = mapped_column(String(64), nullable=True)
    action: Mapped[str] = mapped_column(String(64), index=True)
    entity_type: Mapped[str] = mapped_column(String(64), index=True)
    entity_ref: Mapped[str | None] = mapped_column(String(64), nullable=True)
    before: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    after: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    ip: Mapped[str | None] = mapped_column(String(64), nullable=True)
    at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)


class Notification(Base):
    """FRS 17.2 — infrastructure only in Phase 1; rules arrive with later modules."""
    __tablename__ = "notifications"
    id: Mapped[int] = mapped_column(primary_key=True)
    recipient_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    channel: Mapped[str] = mapped_column(String(16), default="inapp")
    priority: Mapped[str] = mapped_column(String(16), default="normal")
    title: Mapped[str] = mapped_column(String(200))
    body: Mapped[str | None] = mapped_column(Text, nullable=True)
    entity_type: Mapped[str | None] = mapped_column(String(64), nullable=True)
    entity_ref: Mapped[str | None] = mapped_column(String(64), nullable=True)
    read_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)


class Task(Base):
    """FRS 15.6 — platform-owned work item; drives mobile My Tasks + dashboard."""
    __tablename__ = "tasks"
    id: Mapped[int] = mapped_column(primary_key=True)
    type: Mapped[str] = mapped_column(String(64))            # work_order | approval | request | generic
    title: Mapped[str] = mapped_column(String(200))
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    source_ref: Mapped[str | None] = mapped_column(String(64), nullable=True)
    assigned_to: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True, index=True)
    department_id: Mapped[int | None] = mapped_column(ForeignKey("departments.id"), nullable=True)
    priority: Mapped[str] = mapped_column(String(16), default="normal")
    status: Mapped[str] = mapped_column(String(16), default="open", index=True)
    due_date: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    created_by: Mapped[int | None] = mapped_column(Integer, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)


# --- FRS 10 · STORES / INVENTORY (platform-owned operational spine) ---


class StockBalance(Base):
    """FRS 10.1 — platform-owned balance per item+warehouse.

    Seeded from the ERP cached OnHandStock at startup; every platform movement
    (GRN, issue, transfer, count adjustment) updates this ledger. The ERP remains
    read-only until the Phase 1 write-back contract lands (§18.3).
    """
    __tablename__ = "stock_balance"
    __table_args__ = (UniqueConstraint("item", "warehouse"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    item: Mapped[str] = mapped_column(String(64), index=True)
    warehouse: Mapped[str] = mapped_column(String(64), index=True)
    on_hand: Mapped[int] = mapped_column(Integer, default=0)
    reserved: Mapped[int] = mapped_column(Integer, default=0)


class StockMovement(Base):
    """FRS 10.2/10.3 — append-only ledger row per stock change."""
    __tablename__ = "stock_movements"
    id: Mapped[int] = mapped_column(primary_key=True)
    item: Mapped[str] = mapped_column(String(64), index=True)
    warehouse: Mapped[str] = mapped_column(String(64), index=True)
    delta: Mapped[int] = mapped_column(Integer)      # signed: +in / -out
    ref_type: Mapped[str] = mapped_column(String(32))  # grn | issue | transfer | count | opening
    ref_no: Mapped[str | None] = mapped_column(String(64), nullable=True)
    note: Mapped[str | None] = mapped_column(String(200), nullable=True)
    actor: Mapped[str | None] = mapped_column(String(64), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)


class GoodsReceiptNote(Base):
    """FRS 10.2 Inward / Goods Receipt. Lines stored as JSON [{item, qty}]."""
    __tablename__ = "good_receipts"
    id: Mapped[int] = mapped_column(primary_key=True)
    grn_no: Mapped[str] = mapped_column(String(32), unique=True, index=True)
    supplier_code: Mapped[str | None] = mapped_column(String(64), nullable=True)
    po_ref: Mapped[str | None] = mapped_column(String(64), nullable=True)
    warehouse: Mapped[str] = mapped_column(String(64), default="MAIN")
    note: Mapped[str | None] = mapped_column(String(200), nullable=True)
    status: Mapped[str] = mapped_column(String(16), default="posted")  # posted (erp write is a later phase)
    lines: Mapped[list] = mapped_column(JSON, default=list)
    created_by: Mapped[str | None] = mapped_column(String(64), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class MaterialIssue(Base):
    """FRS 10.3 Outward / Issue. Lines [{item, qty}] posted against stock."""
    __tablename__ = "material_issues"
    id: Mapped[int] = mapped_column(primary_key=True)
    issue_no: Mapped[str] = mapped_column(String(32), unique=True, index=True)
    warehouse: Mapped[str] = mapped_column(String(64), default="MAIN")
    issued_to: Mapped[str | None] = mapped_column(String(64), nullable=True)  # dept/employee/cost centre
    purpose: Mapped[str | None] = mapped_column(String(200), nullable=True)
    lines: Mapped[list] = mapped_column(JSON, default=list)
    created_by: Mapped[str | None] = mapped_column(String(64), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class MaterialRequest(Base):
    """FRS 10.4 — consuming departments ask; Stores fulfils.
    Lines [{item, qty, issued_qty}]; status open→partial/fulfilled/shortage, or cancelled."""
    __tablename__ = "material_requests"
    id: Mapped[int] = mapped_column(primary_key=True)
    req_no: Mapped[str] = mapped_column(String(32), unique=True, index=True)
    requester: Mapped[str | None] = mapped_column(String(64), nullable=True)
    department_id: Mapped[int | None] = mapped_column(ForeignKey("departments.id"), nullable=True)
    purpose_ref: Mapped[str | None] = mapped_column(String(64), nullable=True)  # work order / order / project
    priority: Mapped[str] = mapped_column(String(16), default="normal")
    required_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    status: Mapped[str] = mapped_column(String(16), default="open", index=True)
    lines: Mapped[list] = mapped_column(JSON, default=list)
    shortage_lines: Mapped[list | None] = mapped_column(JSON, nullable=True)
    purchase_requisition_id: Mapped[int | None] = mapped_column(ForeignKey("purchase_requisitions.id"), nullable=True)
    created_by: Mapped[str | None] = mapped_column(String(64), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    version: Mapped[int] = mapped_column(Integer, default=1, server_default="1")


class PurchaseRequisition(Base):
    """Purchase requisition created from material request shortages."""
    __tablename__ = "purchase_requisitions"
    id: Mapped[int] = mapped_column(primary_key=True)
    pr_no: Mapped[str] = mapped_column(String(32), unique=True, index=True)
    source_req_no: Mapped[str | None] = mapped_column(String(32), nullable=True)
    requester: Mapped[str | None] = mapped_column(String(64), nullable=True)
    department_id: Mapped[int | None] = mapped_column(ForeignKey("departments.id"), nullable=True)
    priority: Mapped[str] = mapped_column(String(16), default="normal")
    required_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    status: Mapped[str] = mapped_column(String(16), default="draft", index=True)  # draft/submitted/approved/po_created
    lines: Mapped[list] = mapped_column(JSON, default=list)
    created_by: Mapped[str | None] = mapped_column(String(64), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class TransferOrder(Base):
    """FRS 10.5 — move stock between warehouses. Lines [{item, qty}]."""
    __tablename__ = "transfer_orders"
    id: Mapped[int] = mapped_column(primary_key=True)
    transfer_no: Mapped[str] = mapped_column(String(32), unique=True, index=True)
    from_wh: Mapped[str] = mapped_column(String(64))
    to_wh: Mapped[str] = mapped_column(String(64))
    note: Mapped[str | None] = mapped_column(String(200), nullable=True)
    lines: Mapped[list] = mapped_column(JSON, default=list)
    created_by: Mapped[str | None] = mapped_column(String(64), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class StockTake(Base):
    """FRS 10.6 — physical count vs system. Lines [{item, book, counted, variance}]."""
    __tablename__ = "stock_takes"
    id: Mapped[int] = mapped_column(primary_key=True)
    take_no: Mapped[str] = mapped_column(String(32), unique=True, index=True)
    warehouse: Mapped[str] = mapped_column(String(64))
    status: Mapped[str] = mapped_column(String(16), default="open", index=True)  # open → reconciling? → reconciled
    lines: Mapped[list] = mapped_column(JSON, default=list)
    started_by: Mapped[str | None] = mapped_column(String(64), nullable=True)
    started_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    finished_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


# --- FRS §5 Modules D–G · MFG OPERATIONAL SPINE (ported from manatec_platform) ---


class Family(Base):
    """Product family — carries production cycle & shipping buffers."""
    __tablename__ = "families"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(200), unique=True, index=True)
    default_cycle_days: Mapped[int] = mapped_column(Integer, default=5)
    default_shipping_days: Mapped[int] = mapped_column(Integer, default=3)


class Product(Base):
    """Finished / sellable product (seeded from the manatec.net catalogue)."""
    __tablename__ = "products"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(300), index=True)
    model_code: Mapped[str] = mapped_column(String(120), default="")
    family_id: Mapped[int | None] = mapped_column(ForeignKey("families.id"), nullable=True)
    category: Mapped[str] = mapped_column(String(200), default="")
    slug: Mapped[str] = mapped_column(String(300), default="")
    url: Mapped[str] = mapped_column(String(500), default="")
    image_url: Mapped[str] = mapped_column(String(500), default="")
    price_raw: Mapped[str] = mapped_column(String(120), default="")
    price_value: Mapped[float] = mapped_column(default=0)
    status: Mapped[str] = mapped_column(String(30), default="active")  # active / eol
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class Item(Base):
    """Material / component master (single level of MRP item)."""
    __tablename__ = "items"
    id: Mapped[int] = mapped_column(primary_key=True)
    code: Mapped[str] = mapped_column(String(120), unique=True, index=True)
    description: Mapped[str] = mapped_column(String(300), default="")
    uom: Mapped[str] = mapped_column(String(20), default="pcs")
    category: Mapped[str] = mapped_column(String(120), default="")
    source_class: Mapped[str] = mapped_column(
        String(20), default="medium"
    )  # import / medium / short / fabricated
    lead_time_days_min: Mapped[int] = mapped_column(Integer, default=10)
    lead_time_days_max: Mapped[int] = mapped_column(Integer, default=20)
    min_qty: Mapped[float] = mapped_column(default=0)
    max_qty: Mapped[float] = mapped_column(default=0)
    default_supplier_id: Mapped[int | None] = mapped_column(
        ForeignKey("suppliers.id"), nullable=True
    )
    is_assembly: Mapped[bool] = mapped_column(Boolean, default=False)
    notes: Mapped[str] = mapped_column(Text, default="")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class BomHeader(Base):
    """A revision of a BOM for a finished product OR a sub-assembly item."""
    __tablename__ = "bom_headers"
    __table_args__ = (UniqueConstraint("product_id", "item_id", "rev_no", name="uq_bom_rev"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    product_id: Mapped[int | None] = mapped_column(ForeignKey("products.id"), nullable=True)
    item_id: Mapped[int | None] = mapped_column(ForeignKey("items.id"), nullable=True)
    rev_no: Mapped[int] = mapped_column(Integer, default=1)
    name: Mapped[str] = mapped_column(String(300), default="")
    status: Mapped[str] = mapped_column(String(20), default="active")  # draft/active/superseded
    effective_from: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    effective_to: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class BomLine(Base):
    """A single ingredient row of a BOM revision (child -> qty)."""
    __tablename__ = "bom_lines"
    id: Mapped[int] = mapped_column(primary_key=True)
    header_id: Mapped[int] = mapped_column(
        ForeignKey("bom_headers.id", ondelete="CASCADE"), index=True
    )
    child_item_id: Mapped[int] = mapped_column(ForeignKey("items.id"))
    qty: Mapped[float] = mapped_column(default=1)
    scrap_pct: Mapped[float] = mapped_column(default=0)
    seq: Mapped[int] = mapped_column(Integer, default=0)


class Warehouse(Base):
    __tablename__ = "warehouses"
    id: Mapped[int] = mapped_column(primary_key=True)
    code: Mapped[str] = mapped_column(String(40), unique=True)
    name: Mapped[str] = mapped_column(String(200))


class InventoryLedger(Base):
    """Every stock change is an immutable ledger row."""
    __tablename__ = "inventory_ledger"
    id: Mapped[int] = mapped_column(primary_key=True)
    item_id: Mapped[int] = mapped_column(ForeignKey("items.id"), index=True)
    warehouse_id: Mapped[int] = mapped_column(
        ForeignKey("warehouses.id"), default=1, index=True
    )
    trans_type: Mapped[str] = mapped_column(String(30), index=True)  # opening/grn/issue/adj/sale
    qty_delta: Mapped[float] = mapped_column(default=0)
    ref_type: Mapped[str] = mapped_column(String(30), default="")
    ref_id: Mapped[int] = mapped_column(Integer, default=0)
    note: Mapped[str] = mapped_column(String(300), default="")
    user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)


class InventoryStock(Base):
    """Denormalised current on-hand per item/warehouse (kept in same txn)."""
    __tablename__ = "inventory_stock"
    __table_args__ = (UniqueConstraint("item_id", "warehouse_id", name="uq_stock"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    item_id: Mapped[int] = mapped_column(ForeignKey("items.id"), index=True)
    warehouse_id: Mapped[int] = mapped_column(ForeignKey("warehouses.id"))
    on_hand: Mapped[float] = mapped_column(default=0)
    version: Mapped[int] = mapped_column(Integer, default=1, server_default="1")


class Supplier(Base):
    __tablename__ = "suppliers"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(200))
    contact: Mapped[str] = mapped_column(String(200), default="")
    lead_time_days_default: Mapped[int] = mapped_column(Integer, default=20)
    rating: Mapped[int] = mapped_column(Integer, default=3)  # 1..5
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)


class SupplierItem(Base):
    """Which suppliers provide each item + their price/lead-time/MOQ."""
    __tablename__ = "supplier_items"
    __table_args__ = (UniqueConstraint("supplier_id", "item_id", name="uq_supplier_item"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    supplier_id: Mapped[int] = mapped_column(ForeignKey("suppliers.id"))
    item_id: Mapped[int] = mapped_column(ForeignKey("items.id"), index=True)
    price: Mapped[float] = mapped_column(default=0)
    lead_time_days: Mapped[int | None] = mapped_column(Integer, nullable=True)
    moq: Mapped[float] = mapped_column(default=0)


class PurchaseOrder(Base):
    __tablename__ = "purchase_orders"
    id: Mapped[int] = mapped_column(primary_key=True)
    po_no: Mapped[str] = mapped_column(String(60), unique=True)
    supplier_id: Mapped[int] = mapped_column(ForeignKey("suppliers.id"))
    status: Mapped[str] = mapped_column(
        String(30), default="draft"
    )  # draft/issued/partial/completed/cancelled
    issue_date: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    expected_delivery_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    total_value: Mapped[float] = mapped_column(default=0)
    note: Mapped[str] = mapped_column(Text, default="")
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    version: Mapped[int] = mapped_column(Integer, default=1, server_default="1")


class PoLine(Base):
    __tablename__ = "po_lines"
    id: Mapped[int] = mapped_column(primary_key=True)
    po_id: Mapped[int] = mapped_column(
        ForeignKey("purchase_orders.id", ondelete="CASCADE"), index=True
    )
    item_id: Mapped[int] = mapped_column(ForeignKey("items.id"))
    qty: Mapped[float] = mapped_column(default=0)
    unit_price: Mapped[float] = mapped_column(default=0)
    received_qty: Mapped[float] = mapped_column(default=0)


class ProductionOrder(Base):
    __tablename__ = "production_orders"
    id: Mapped[int] = mapped_column(primary_key=True)
    order_no: Mapped[str] = mapped_column(String(60), unique=True)
    product_id: Mapped[int] = mapped_column(ForeignKey("products.id"))
    qty: Mapped[float] = mapped_column(default=0)
    due_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    status: Mapped[str] = mapped_column(
        String(30), default="planned"
    )  # planned/released/in_production/qc/packed/dispatched/cancelled
    source_quote_id: Mapped[int | None] = mapped_column(ForeignKey("quotes.id"), nullable=True)
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    version: Mapped[int] = mapped_column(Integer, default=1, server_default="1")


class ProdOrderLine(Base):
    """Material requirement for a production order (from exploded BOM × qty)."""
    __tablename__ = "prod_order_lines"
    id: Mapped[int] = mapped_column(primary_key=True)
    order_id: Mapped[int] = mapped_column(
        ForeignKey("production_orders.id", ondelete="CASCADE"), index=True
    )
    item_id: Mapped[int] = mapped_column(ForeignKey("items.id"))
    plan_qty: Mapped[float] = mapped_column(default=0)
    issued_qty: Mapped[float] = mapped_column(default=0)


class Quote(Base):
    __tablename__ = "quotes"
    id: Mapped[int] = mapped_column(primary_key=True)
    quote_no: Mapped[str] = mapped_column(String(60), unique=True)
    customer_name: Mapped[str] = mapped_column(String(200), default="")
    customer_phone: Mapped[str] = mapped_column(String(40), default="")
    product_id: Mapped[int] = mapped_column(ForeignKey("products.id"))
    qty: Mapped[float] = mapped_column(default=0)
    unit_price: Mapped[float] = mapped_column(default=0)
    total_value: Mapped[float] = mapped_column(default=0)
    promised_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    status: Mapped[str] = mapped_column(
        String(30), default="new"
    )  # new/quote_sent/confirmed/expired
    notes: Mapped[str] = mapped_column(Text, default="")
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


# --- FRS §R20 HR COMMON APP: attendance, leave, guest visits, company notices ---


class Shift(Base):
    """Shift definition — start/end time, grace windows, applicable weekdays."""
    __tablename__ = "shifts"
    id: Mapped[int] = mapped_column(primary_key=True)
    code: Mapped[str] = mapped_column(String(32), unique=True, index=True)  # GEN / MORNING / EVENING / NIGHT
    name: Mapped[str] = mapped_column(String(128))
    start_time: Mapped[str] = mapped_column(String(8))   # "HH:MM"
    end_time: Mapped[str] = mapped_column(String(8))     # "HH:MM"
    is_night_shift: Mapped[bool] = mapped_column(default=False)  # crosses midnight
    grace_late_minutes: Mapped[int] = mapped_column(default=0)
    grace_early_out_minutes: Mapped[int] = mapped_column(default=0)
    overtime_threshold_minutes: Mapped[int] = mapped_column(default=0)
    applies_mon: Mapped[bool] = mapped_column(default=True)
    applies_tue: Mapped[bool] = mapped_column(default=True)
    applies_wed: Mapped[bool] = mapped_column(default=True)
    applies_thu: Mapped[bool] = mapped_column(default=True)
    applies_fri: Mapped[bool] = mapped_column(default=True)
    applies_sat: Mapped[bool] = mapped_column(default=False)
    applies_sun: Mapped[bool] = mapped_column(default=False)
    active: Mapped[bool] = mapped_column(default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class EmployeeShift(Base):
    """Employee → shift assignment with effective date window."""
    __tablename__ = "employee_shifts"
    id: Mapped[int] = mapped_column(primary_key=True)
    employee_id: Mapped[int] = mapped_column(ForeignKey("employees.id"), index=True)
    shift_id: Mapped[int] = mapped_column(ForeignKey("shifts.id"), index=True)
    effective_from: Mapped[date] = mapped_column(Date)
    effective_to: Mapped[date | None] = mapped_column(Date, nullable=True)
    is_primary: Mapped[bool] = mapped_column(default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class BiometricPunch(Base):
    """Raw biometric punch from a terminal; processed into Attendance automatically."""
    __tablename__ = "biometric_punches"
    id: Mapped[int] = mapped_column(primary_key=True)
    employee_code: Mapped[str] = mapped_column(String(32), index=True)
    punch_at: Mapped[datetime] = mapped_column(DateTime, index=True)
    punch_type: Mapped[str] = mapped_column(String(8))  # IN | OUT
    device_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    source: Mapped[str] = mapped_column(default="biometric")  # biometric | manual | api
    processed: Mapped[bool] = mapped_column(default=False, index=True)
    processed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    error: Mapped[str | None] = mapped_column(String(200), nullable=True)
    attendance_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class Attendance(Base):
    """One row per employee per work day — check-in/check-out self-service + shift-derived."""
    __tablename__ = "attendance"
    __table_args__ = (UniqueConstraint("employee_id", "work_date", name="uq_attendance_day"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    employee_id: Mapped[int] = mapped_column(ForeignKey("employees.id"), index=True)
    work_date: Mapped[date] = mapped_column(Date, index=True)
    shift_id: Mapped[int | None] = mapped_column(ForeignKey("shifts.id"), nullable=True, index=True)
    scheduled_in: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    scheduled_out: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    check_in: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    check_out: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    late_minutes: Mapped[int] = mapped_column(default=0)
    early_out_minutes: Mapped[int] = mapped_column(default=0)
    overtime_minutes: Mapped[int] = mapped_column(default=0)
    status: Mapped[str] = mapped_column(String(16), default="absent", index=True)  # present/late/absent/half_day
    note: Mapped[str] = mapped_column(String(200), default="")
    source: Mapped[str] = mapped_column(String(16), default="mobile")  # mobile | web | seeded | biometric
    bio_device_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)

    shift: Mapped["Shift | None"] = relationship()

    @property
    def minutes(self) -> int | None:
        if not self.check_in or not self.check_out:
            return None
        start = self.check_in if self.check_in.tzinfo else self.check_in.replace(tzinfo=timezone.utc)
        end = self.check_out if self.check_out.tzinfo else self.check_out.replace(tzinfo=timezone.utc)
        return max(0, int((end - start).total_seconds() // 60))


class AttendanceRegularization(Base):
    """Request to correct a day's punches (missed check-in/out, wrong time).

    A dept head / HR approves, which updates the underlying Attendance row and
    recomputes late / early-out / overtime. Times are entered as plant-local
    ``HH:MM`` and stored on the row as UTC datetimes.
    """
    __tablename__ = "attendance_regularizations"
    id: Mapped[int] = mapped_column(primary_key=True)
    employee_id: Mapped[int] = mapped_column(ForeignKey("employees.id"), index=True)
    work_date: Mapped[date] = mapped_column(Date, index=True)
    requested_in: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    requested_out: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    reason: Mapped[str] = mapped_column(Text, default="")
    status: Mapped[str] = mapped_column(String(16), default="pending", index=True)  # pending/approved/rejected
    decided_by: Mapped[int | None] = mapped_column(Integer, nullable=True)
    decided_note: Mapped[str] = mapped_column(Text, default="")
    created_by: Mapped[int | None] = mapped_column(Integer, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    decided_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)



class LeaveRequest(Base):
    """Self-service leave with a lightweight 2-step chain: dept head → HR."""
    __tablename__ = "leave_requests"
    id: Mapped[int] = mapped_column(primary_key=True)
    employee_id: Mapped[int] = mapped_column(ForeignKey("employees.id"), index=True)
    leave_type: Mapped[str] = mapped_column(String(24), index=True)  # casual/sick/earned/other
    from_date: Mapped[date] = mapped_column(Date)
    to_date: Mapped[date] = mapped_column(Date)
    days: Mapped[float] = mapped_column(default=1)
    reason: Mapped[str] = mapped_column(Text, default="")
    status: Mapped[str] = mapped_column(String(20), default="pending_dept", index=True)
    # 2-step approval: pending_dept → pending_hr → approved / rejected / cancelled
    dept_approved_by: Mapped[int | None] = mapped_column(Integer, nullable=True)
    dept_approved_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    hr_approved_by: Mapped[int | None] = mapped_column(Integer, nullable=True)
    hr_approved_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    decided_note: Mapped[str] = mapped_column(Text, default="")
    created_by: Mapped[int | None] = mapped_column(Integer, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)

    @property
    def is_pending(self) -> bool:
        return self.status in ("pending_dept", "pending_hr")


class LeaveBalance(Base):
    """Annual entitlement vs used, per employee + leave type."""
    __tablename__ = "leave_balances"
    __table_args__ = (UniqueConstraint("employee_id", "leave_type", "year", name="uq_leave_bal"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    employee_id: Mapped[int] = mapped_column(ForeignKey("employees.id"), index=True)
    leave_type: Mapped[str] = mapped_column(String(24))
    year: Mapped[int] = mapped_column(Integer, default=0)
    allocated: Mapped[float] = mapped_column(default=0)
    used: Mapped[float] = mapped_column(default=0)


class Holiday(Base):
    """Plant holiday calendar — excluded from leave day counts and roster planning."""
    __tablename__ = "holidays"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(128))
    date: Mapped[date] = mapped_column(Date, unique=True, index=True)
    kind: Mapped[str] = mapped_column(String(16), default="public")  # public | festival | optional
    note: Mapped[str] = mapped_column(String(200), default="")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class ExpenseClaim(Base):
    """Self-service reimbursement claim with a single approver decision."""
    __tablename__ = "expense_claims"
    id: Mapped[int] = mapped_column(primary_key=True)
    claim_no: Mapped[str] = mapped_column(String(32), unique=True, index=True)
    employee_id: Mapped[int] = mapped_column(ForeignKey("employees.id"), index=True)
    category: Mapped[str] = mapped_column(String(24), default="other")
    amount: Mapped[float] = mapped_column(default=0)
    currency: Mapped[str] = mapped_column(String(8), default="INR")
    expense_date: Mapped[date] = mapped_column(Date)
    description: Mapped[str] = mapped_column(Text, default="")
    receipt_note: Mapped[str] = mapped_column(String(200), default="")
    status: Mapped[str] = mapped_column(String(16), default="pending", index=True)
    decided_by: Mapped[int | None] = mapped_column(Integer, nullable=True)
    decided_note: Mapped[str] = mapped_column(Text, default="")
    created_by: Mapped[int | None] = mapped_column(Integer, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    decided_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


class OvertimeRequest(Base):
    """An employee's request to book extra hours; approval feeds attendance OT."""
    __tablename__ = "overtime_requests"
    id: Mapped[int] = mapped_column(primary_key=True)
    req_no: Mapped[str] = mapped_column(String(32), unique=True, index=True)
    employee_id: Mapped[int] = mapped_column(ForeignKey("employees.id"), index=True)
    work_date: Mapped[date] = mapped_column(Date, index=True)
    minutes: Mapped[int] = mapped_column(default=0)
    reason: Mapped[str] = mapped_column(Text, default="")
    status: Mapped[str] = mapped_column(String(16), default="pending", index=True)
    decided_by: Mapped[int | None] = mapped_column(Integer, nullable=True)
    decided_note: Mapped[str] = mapped_column(Text, default="")
    created_by: Mapped[int | None] = mapped_column(Integer, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    decided_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


class HelpdeskTicket(Base):
    """Internal support ticket (IT / HR / facilities) raised by any employee."""
    __tablename__ = "helpdesk_tickets"
    id: Mapped[int] = mapped_column(primary_key=True)
    ticket_no: Mapped[str] = mapped_column(String(32), unique=True, index=True)
    employee_id: Mapped[int] = mapped_column(ForeignKey("employees.id"), index=True)
    department_id: Mapped[int | None] = mapped_column(
        ForeignKey("departments.id"), nullable=True)
    category: Mapped[str] = mapped_column(String(24), default="other")
    subject: Mapped[str] = mapped_column(String(200))
    description: Mapped[str] = mapped_column(Text, default="")
    priority: Mapped[str] = mapped_column(String(16), default="normal")
    status: Mapped[str] = mapped_column(String(16), default="open", index=True)
    assigned_to: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    resolution: Mapped[str] = mapped_column(Text, default="")
    created_by: Mapped[int | None] = mapped_column(Integer, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


class GuestVisit(Base):
    """Gate/security register: register a visitor, security clears, checkout on exit."""
    __tablename__ = "guest_visits"
    id: Mapped[int] = mapped_column(primary_key=True)
    visit_no: Mapped[str] = mapped_column(String(32), unique=True, index=True)
    visitor_name: Mapped[str] = mapped_column(String(128))
    phone: Mapped[str] = mapped_column(String(32), default="")
    purpose: Mapped[str] = mapped_column(String(300), default="")
    host_name: Mapped[str] = mapped_column(String(128), default="")
    department_name: Mapped[str] = mapped_column(String(128), default="")
    vehicle_no: Mapped[str] = mapped_column(String(32), default="")
    check_in: Mapped[datetime] = mapped_column(DateTime)
    check_out: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    status: Mapped[str] = mapped_column(String(16), default="pending", index=True)
    # pending → admitted → checked_out / cancelled
    security_approved_by: Mapped[int | None] = mapped_column(Integer, nullable=True)
    security_approved_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    created_by: Mapped[int | None] = mapped_column(Integer, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class CompanyNotice(Base):
    """Broadcast announcement visible to every employee (company notification)."""
    __tablename__ = "company_notices"
    id: Mapped[int] = mapped_column(primary_key=True)
    title: Mapped[str] = mapped_column(String(200))
    body: Mapped[str] = mapped_column(Text, default="")
    posted_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)


# --- COMMON · VISITS (company-wide register, FRS 14) -----------------------
#
# A visit is not a gate log: it is a workflow. Any employee may raise one, the
# host confirms it, the visitor is tracked to the gate, the meeting happens, and
# closing the visit produces an outcome plus a follow-up task. That makes
# "Supplier visit on 8 Oct" traceable instead of a line in a register.


class Visit(Base):
    """One external visitor from invitation to closed outcome.

    `visit_type` decides who is accountable for the outcome: a supplier visit is
    a sourcing conversation, a buyer visit is a commercial/technical one, and a
    vendor visit is a service or installation job. The workflow itself is shared.
    """

    __tablename__ = "visits"

    id: Mapped[int] = mapped_column(primary_key=True)
    visit_no: Mapped[str] = mapped_column(String(32), unique=True, index=True)
    visit_type: Mapped[str] = mapped_column(
        String(16), index=True
    )  # supplier/customer/buyer/vendor/guest/official/other
    visitor_name: Mapped[str] = mapped_column(String(128))
    company: Mapped[str] = mapped_column(String(160), default="", index=True)
    contact: Mapped[str] = mapped_column(String(40), default="")
    purpose: Mapped[str] = mapped_column(Text, default="")
    requirement: Mapped[str] = mapped_column(Text, default="")

    host_user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True, index=True)
    department_id: Mapped[int | None] = mapped_column(ForeignKey("departments.id"), nullable=True, index=True)

    visit_date: Mapped[date | None] = mapped_column(Date, nullable=True, index=True)
    expected_time: Mapped[str] = mapped_column(String(8), default="")

    food_arrangement: Mapped[str] = mapped_column(String(24), default="none")
    # none / refreshments / lunch / dinner / full_meals / veg_meals
    transport_required: Mapped[bool] = mapped_column(Boolean, default=False)
    vehicle_no: Mapped[str] = mapped_column(String(32), default="")
    location_note: Mapped[str] = mapped_column(String(200), default="")
    attachments: Mapped[list] = mapped_column(JSON, default=list)

    status: Mapped[str] = mapped_column(
        String(16), default="created", index=True
    )  # created→confirmed→on_the_way→arrived→meeting→follow_up→completed / cancelled

    # Buyer/visitor tracking. Coordinates are only ever surfaced to roles holding
    # `BuyerTracking:view`, so a production operator cannot read a customer's
    # whereabouts even though they can see that the visit exists.
    tracking_enabled: Mapped[bool] = mapped_column(Boolean, default=False)
    eta_minutes: Mapped[int | None] = mapped_column(Integer, nullable=True)
    latitude: Mapped[float | None] = mapped_column(Float, nullable=True)
    longitude: Mapped[float | None] = mapped_column(Float, nullable=True)
    location_note_tracking: Mapped[str] = mapped_column(String(200), default="")
    location_updated_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)

    # Outcome captured at close — drives the follow-up task.
    outcome_requirement: Mapped[bool] = mapped_column(Boolean, default=False)
    outcome_sample: Mapped[bool] = mapped_column(Boolean, default=False)
    outcome_purchase: Mapped[bool] = mapped_column(Boolean, default=False)
    outcome_followup: Mapped[bool] = mapped_column(Boolean, default=False)
    next_action: Mapped[str] = mapped_column(String(200), default="")
    followup_due: Mapped[date | None] = mapped_column(Date, nullable=True)

    notes: Mapped[str] = mapped_column(Text, default="")
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)
    confirmed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    arrived_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    meeting_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    closed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)
    version: Mapped[int] = mapped_column(Integer, default=1, server_default="1")


class VisitNote(Base):
    """Timestamped note on a visit — decisions, requirements, photos-by-link."""

    __tablename__ = "visit_notes"
    id: Mapped[int] = mapped_column(primary_key=True)
    visit_id: Mapped[int] = mapped_column(ForeignKey("visits.id", ondelete="CASCADE"), index=True)
    author_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    body: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)


# --- QUALITY · INSPECTION + NCR (FRS 11) -----------------------------------


class Inspection(Base):
    """Incoming / in-process / final inspection with a stored checklist.

    A failed check is not just a red row: it raises an NCR so the failure has an
    owner, a root cause and a corrective action, and it re-enters production as a
    task instead of disappearing when the inspector walks away.
    """

    __tablename__ = "inspections"
    __table_args__ = (UniqueConstraint("insp_no", name="uq_insp_no"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    insp_no: Mapped[str] = mapped_column(String(32), unique=True, index=True)
    kind: Mapped[str] = mapped_column(
        String(16), index=True
    )  # incoming / in_process / final
    ref_type: Mapped[str] = mapped_column(String(32), default="")  # grn / production_order / dispatch
    ref_no: Mapped[str] = mapped_column(String(64), default="", index=True)
    product_name: Mapped[str] = mapped_column(String(200), default="")
    serial_no: Mapped[str] = mapped_column(String(64), default="")
    qty: Mapped[int] = mapped_column(Integer, default=1)
    result: Mapped[str] = mapped_column(String(16), default="pending", index=True)
    # pending → pass / fail / rework
    severity: Mapped[str] = mapped_column(String(16), default="minor")  # minor/major/critical
    checklist: Mapped[list] = mapped_column(JSON, default=list)
    remarks: Mapped[str] = mapped_column(Text, default="")
    ncr_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    inspector_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    inspector_name: Mapped[str] = mapped_column(String(128), default="")
    inspected_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)


class Ncr(Base):
    """Non-conformance report: open → root cause → corrective action → rework → verify → close."""

    __tablename__ = "ncrs"

    id: Mapped[int] = mapped_column(primary_key=True)
    ncr_no: Mapped[str] = mapped_column(String(32), unique=True, index=True)
    title: Mapped[str] = mapped_column(String(200))
    issue: Mapped[str] = mapped_column(Text, default="")
    detected_at: Mapped[str] = mapped_column(String(32), default="")  # inspection stage
    ref_no: Mapped[str] = mapped_column(String(64), default="", index=True)
    severity: Mapped[str] = mapped_column(String(16), default="minor", index=True)
    status: Mapped[str] = mapped_column(
        String(16), default="open", index=True
    )  # open/investigating/corrective/rework/verification/closed/rejected
    assigned_to: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True, index=True)
    department_id: Mapped[int | None] = mapped_column(ForeignKey("departments.id"), nullable=True)
    qty_affected: Mapped[int] = mapped_column(Integer, default=0)
    root_cause: Mapped[str] = mapped_column(Text, default="")
    corrective_action: Mapped[str] = mapped_column(Text, default="")
    preventive_action: Mapped[str] = mapped_column(Text, default="")
    verification: Mapped[str] = mapped_column(Text, default="")
    due_date: Mapped[date | None] = mapped_column(Date, nullable=True, index=True)
    closed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    reinspection_id: Mapped[int | None] = mapped_column(ForeignKey("inspections.id"), nullable=True)
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)
    version: Mapped[int] = mapped_column(Integer, default=1, server_default="1")


# --- MACHINES · MACHINE SHOP (FRS 7.2) -------------------------------------


class Machine(Base):
    """A CNC / machine-shop asset. Status is what the floor actually sees."""

    __tablename__ = "machines"

    id: Mapped[int] = mapped_column(primary_key=True)
    code: Mapped[str] = mapped_column(String(32), unique=True, index=True)
    name: Mapped[str] = mapped_column(String(128))
    work_center: Mapped[str] = mapped_column(String(64), default="", index=True)
    # running/idle/setup/maintenance/down/offline
    status: Mapped[str] = mapped_column(String(16), default="idle", index=True)
    current_job: Mapped[str] = mapped_column(String(64), default="", index=True)
    part_no: Mapped[str] = mapped_column(String(64), default="")
    operator_name: Mapped[str] = mapped_column(String(128), default="")
    job_started_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    est_completion: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    utilization_pct: Mapped[float] = mapped_column(Float, default=0)
    tool_life_pct: Mapped[float] = mapped_column(Float, default=100)
    oee_pct: Mapped[float] = mapped_column(Float, default=0)
    notes: Mapped[str] = mapped_column(Text, default="")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    version: Mapped[int] = mapped_column(Integer, default=1, server_default="1")


class MachineDowntime(Base):
    """One stop event. Reasons are a fixed list so downtime analytics aggregate."""

    __tablename__ = "machine_downtimes"

    id: Mapped[int] = mapped_column(primary_key=True)
    machine_id: Mapped[int] = mapped_column(ForeignKey("machines.id", ondelete="CASCADE"), index=True)
    reason: Mapped[str] = mapped_column(String(32), index=True)
    # tool_breakage/material_unavailable/machine_fault/setup/maintenance/
    # power_failure/operator_unavailable/quality_issue/other
    started_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)
    ended_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    minutes: Mapped[int] = mapped_column(Integer, default=0)
    resolution: Mapped[str] = mapped_column(Text, default="")
    reported_by: Mapped[str] = mapped_column(String(64), default="")
    reported_role: Mapped[str] = mapped_column(String(16), default="")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class IdempotencyKey(Base):
    """Server-side idempotency cache (AGENT.md §5/§6).

    Clients send ``Idempotency-Key: <uuid>`` on mutating requests. The server
    stores the first response keyed by that uuid and replays it on duplicates,
    so a retried POST is never executed twice.
    """
    __tablename__ = "idempotency_keys"
    key: Mapped[str] = mapped_column(String(128), primary_key=True)
    status_code: Mapped[int] = mapped_column(Integer, default=202)
    response: Mapped[dict] = mapped_column(JSON, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)


class SalesOrder(Base):
    """FRS sales order — sits between a confirmed quote and a production order.

    Quote → (customer confirmation) → Sales Order → Production Order (AGENT.md §4).
    A sales order is not an invoice: accounting/invoices/payments are out of v1,
    so this stops at the production-order handoff.
    """

    __tablename__ = "sales_orders"

    id: Mapped[int] = mapped_column(primary_key=True)
    so_no: Mapped[str] = mapped_column(String(60), unique=True, index=True)
    customer_name: Mapped[str] = mapped_column(String(200), default="")
    customer_phone: Mapped[str] = mapped_column(String(40), default="")
    product_id: Mapped[int] = mapped_column(ForeignKey("products.id"), index=True)
    qty: Mapped[float] = mapped_column(default=0)
    unit_price: Mapped[float] = mapped_column(default=0)
    total_value: Mapped[float] = mapped_column(default=0)
    promised_date: Mapped[date | None] = mapped_column(Date, nullable=True)

    quote_id: Mapped[int | None] = mapped_column(ForeignKey("quotes.id"), nullable=True, index=True)
    production_order_id: Mapped[int | None] = mapped_column(
        ForeignKey("production_orders.id"), nullable=True, index=True
    )

    status: Mapped[str] = mapped_column(
        String(20), default="draft", index=True
    )  # draft → confirmed → processing → fulfilled → cancelled
    notes: Mapped[str] = mapped_column(Text, default="")
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    version: Mapped[int] = mapped_column(Integer, default=1, server_default="1")


# --- Training & Feedback (post-training evaluation) -------------------------


class TrainingSession(Base):
    """A training session run by a trainer for a group of employees.

    After the session, an admin can attach a ``TrainingFeedbackForm`` so that
    attendees receive a feedback form on their mobile app.
    """

    __tablename__ = "training_sessions"

    id: Mapped[int] = mapped_column(primary_key=True)
    title: Mapped[str] = mapped_column(String(200), index=True)
    topic: Mapped[str] = mapped_column(String(200), default="")
    trainer_name: Mapped[str] = mapped_column(String(128), default="")
    scheduled_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)
    duration_minutes: Mapped[int] = mapped_column(default=60)
    location: Mapped[str] = mapped_column(String(200), default="")
    # attendee employee codes, stored as JSON list
    attendee_codes: Mapped[list] = mapped_column(JSON, default=list)
    status: Mapped[str] = mapped_column(
        String(20), default="scheduled", index=True
    )  # scheduled → completed → cancelled
    notes: Mapped[str] = mapped_column(Text, default="")
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    version: Mapped[int] = mapped_column(Integer, default=1, server_default="1")


class TrainingFeedbackForm(Base):
    """Feedback form template attached to a training session.

    Questions are stored as JSON: [{id, question, type, required, options?}]
    type ∈ {rating, text, choice, boolean}.
    """

    __tablename__ = "training_feedback_forms"
    __table_args__ = (UniqueConstraint("session_id", name="uq_feedback_form_session"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    session_id: Mapped[int] = mapped_column(
        ForeignKey("training_sessions.id", ondelete="CASCADE"), unique=True, index=True
    )
    title: Mapped[str] = mapped_column(String(200), default="Training Feedback")
    instructions: Mapped[str] = mapped_column(Text, default="")
    # JSON array of question definitions
    questions: Mapped[list] = mapped_column(JSON, default=list)
    # When true, the form is pushed to attendees' mobile apps
    is_published: Mapped[bool] = mapped_column(default=False, index=True)
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    published_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)

    session: Mapped["TrainingSession"] = relationship()


class TrainingFeedbackResponse(Base):
    """An employee's submitted feedback for a training session."""

    __tablename__ = "training_feedback_responses"

    id: Mapped[int] = mapped_column(primary_key=True)
    form_id: Mapped[int] = mapped_column(
        ForeignKey("training_feedback_forms.id", ondelete="CASCADE"), index=True
    )
    session_id: Mapped[int] = mapped_column(
        ForeignKey("training_sessions.id", ondelete="CASCADE"), index=True
    )
    employee_id: Mapped[int] = mapped_column(ForeignKey("employees.id"), index=True)
    # JSON object mapping question id → answer value
    answers: Mapped[dict] = mapped_column(JSON, default=dict)
    submitted_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)
    version: Mapped[int] = mapped_column(Integer, default=1, server_default="1")

    __table_args__ = (
        UniqueConstraint("form_id", "employee_id", name="uq_feedback_response_employee"),
    )


# --- Biometric Device Registry (X2008 & compatible terminals) ----------------


class BiometricDevice(Base):
    """Registered biometric terminal (e.g. X2008 serial NCD8242102606).

    Tracks device metadata so punches can be attributed to a specific terminal
    and so the import pipeline knows which device a batch of records came from.
    """

    __tablename__ = "biometric_devices"

    id: Mapped[int] = mapped_column(primary_key=True)
    device_name: Mapped[str] = mapped_column(String(64), default="X2008")
    serial_number: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    mac_address: Mapped[str | None] = mapped_column(String(32), nullable=True, index=True)
    platform: Mapped[str | None] = mapped_column(String(64), nullable=True)
    face_algorithm: Mapped[str | None] = mapped_column(String(64), nullable=True)
    mcu_version: Mapped[str | None] = mapped_column(String(32), nullable=True)
    firmware_version: Mapped[str | None] = mapped_column(String(64), nullable=True)
    system_version: Mapped[str | None] = mapped_column(String(64), nullable=True)
    last_sync_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    is_active: Mapped[bool] = mapped_column(default=True, index=True)
    notes: Mapped[str] = mapped_column(Text, default="")
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    version: Mapped[int] = mapped_column(Integer, default=1, server_default="1")