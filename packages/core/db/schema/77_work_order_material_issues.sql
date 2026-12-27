-- =====================================================
-- WORK ORDER MATERIAL ISSUES / RESERVATIONS LEDGER
-- =====================================================
-- Generic material planning & consumption ledger for work orders.
-- Supports reserve, issue, backflush, and return movements while
-- keeping all semantics data-driven (no domain-specific columns).

CREATE TABLE IF NOT EXISTS work_order_material_issues (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    work_order_id UUID NOT NULL REFERENCES work_orders(id) ON DELETE CASCADE,
    bom_line_id UUID REFERENCES bom_lines(id) ON DELETE SET NULL,
    product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
    product_variant_id INTEGER REFERENCES product_variants(id) ON DELETE SET NULL,
    store_id INTEGER REFERENCES stores(id) ON DELETE SET NULL,
    uom_id INTEGER REFERENCES units_of_measure(id) ON DELETE SET NULL,
    quantity_planned DECIMAL(15,3) NOT NULL DEFAULT 0 CHECK (quantity_planned >= 0),
    quantity_reserved DECIMAL(15,3) NOT NULL DEFAULT 0 CHECK (quantity_reserved >= 0),
    quantity_issued DECIMAL(15,3) NOT NULL DEFAULT 0 CHECK (quantity_issued >= 0),
    quantity_scrapped DECIMAL(15,3) NOT NULL DEFAULT 0 CHECK (quantity_scrapped >= 0),
    unit_cost DECIMAL(15,4),
    total_cost DECIMAL(15,2),
    stock_reservation_id INTEGER REFERENCES stock_reservations(id) ON DELETE SET NULL,
    stock_movement_id UUID REFERENCES stock_movements(id) ON DELETE SET NULL,
    status VARCHAR(30) NOT NULL DEFAULT 'planned'
        CHECK (status IN ('planned', 'reserved', 'partially_issued', 'issued', 'backflushed', 'cancelled')),
    issued_at TIMESTAMP,
    issued_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    notes TEXT,
    metadata JSONB NOT NULL DEFAULT '{}',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_wo_material_issues_wo
    ON work_order_material_issues (work_order_id, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_wo_material_issues_org
    ON work_order_material_issues (organization_id, status);
CREATE INDEX IF NOT EXISTS idx_wo_material_issues_product
    ON work_order_material_issues (organization_id, product_id);
