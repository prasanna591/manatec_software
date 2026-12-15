"""drop removed domain tables

Revision ID: a1b2c3d4e5f6
Revises: 123fdb2ffab5
Create Date: 2026-12-15

Removes tables for domains dropped from mobile/dashboard/backend scope:
catalog, inventory/stores, BOM/ATP, procurement, production, quotes,
quality (inspections/NCRs), machines/downtime, material requests, sales_orders model.
"""
from typing import Sequence, Union

from alembic import op


# revision identifiers, used by Alembic.
revision: str = 'a1b2c3d4e5f6'
down_revision: Union[str, Sequence[str], None] = '123fdb2ffab5'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


# Drop children before parents so FK constraints are satisfied on Postgres/SQLite.
_TABLES = [
    'po_lines',
    'purchase_orders',
    'prod_order_lines',
    'production_orders',
    'quotes',
    'bom_lines',
    'bom_headers',
    'supplier_items',
    'inventory_ledger',
    'stock_balance',
    'stock_movements',
    'material_issues',
    'material_requests',
    'purchase_requisitions',
    'transfer_orders',
    'stock_takes',
    'good_receipts',
    'inventory_stock',
    'items',
    'products',
    'families',
    'suppliers',
    'warehouses',
    'inspections',
    'ncrs',
    'machine_downtimes',
    'machines',
    'sales_orders',
]


def upgrade() -> None:
    for table in _TABLES:
        op.drop_table(table)


def downgrade() -> None:
    raise RuntimeError(
        'Irreversible migration: removed-domain tables were dropped. '
        'Restore from backup or re-run baseline on a fresh database.'
    )
