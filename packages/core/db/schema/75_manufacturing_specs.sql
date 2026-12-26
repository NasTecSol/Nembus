-- =====================================================
-- GENERIC MANUFACTURING: SPEC TEMPLATES, BOMs & WORK ORDERS
-- =====================================================
-- Zero domain-specific (garment/apparel) columns or logic live here.
-- All terminology, stages, spec schemas and pricing rules are data-driven
-- (seeded per tenant template, e.g. `apparel_bespoke_atelier`).
--
-- Spec snapshots captured on a sales order line are stored in the existing
-- `sales_order_lines_v2.customization_details` (JSONB) column.
-- =====================================================

-- -----------------------------------------------------
-- 1) SPEC TEMPLATES (JSON-schema driven value definitions)
-- -----------------------------------------------------
CREATE TABLE IF NOT EXISTS spec_templates (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    code VARCHAR(100) NOT NULL,
    name VARCHAR(255) NOT NULL,
    description TEXT,
    -- JSON Schema draft-07 subset describing spec fields:
    -- { "type":"object", "required":[...], "properties":{ "<key>": {"type":..., "enum":[...], "minimum":..., "maximum":...} } }
    schema JSONB NOT NULL DEFAULT '{"type":"object","properties":{}}',
    -- Generic pricing rules, e.g. { "base_price": 0, "fields": { "<key>": { "price_map": {...} } }, "lead_time_days": 0 }
    pricing_rules JSONB NOT NULL DEFAULT '{}',
    -- Optional presentation metadata (labels, ordering, terminology overrides)
    ui_schema JSONB NOT NULL DEFAULT '{}',
    version INTEGER NOT NULL DEFAULT 1,
    is_active BOOLEAN NOT NULL DEFAULT true,
    metadata JSONB NOT NULL DEFAULT '{}',
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(organization_id, code)
);

CREATE INDEX IF NOT EXISTS idx_spec_templates_org_active
    ON spec_templates (organization_id, is_active);

-- -----------------------------------------------------
-- 2) PRODUCT SPEC LINKS (product -> template + optional addon SKU)
-- -----------------------------------------------------
CREATE TABLE IF NOT EXISTS product_spec_links (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    product_variant_id INTEGER REFERENCES product_variants(id) ON DELETE CASCADE,
    spec_template_id UUID NOT NULL REFERENCES spec_templates(id) ON DELETE CASCADE,
    -- Optional addon/service SKU attached to a cart/order line when this spec is selected
    addon_service_product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
    is_required BOOLEAN NOT NULL DEFAULT false,
    is_active BOOLEAN NOT NULL DEFAULT true,
    sort_order INTEGER NOT NULL DEFAULT 0,
    metadata JSONB NOT NULL DEFAULT '{}',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_product_spec_links_scope
        UNIQUE NULLS NOT DISTINCT (organization_id, product_id, product_variant_id, spec_template_id)
);

CREATE INDEX IF NOT EXISTS idx_product_spec_links_product
    ON product_spec_links (organization_id, product_id, is_active);
CREATE INDEX IF NOT EXISTS idx_product_spec_links_template
    ON product_spec_links (spec_template_id);

-- -----------------------------------------------------
-- 3) CUSTOMER SPEC PROFILES (reusable saved spec values)
-- -----------------------------------------------------
CREATE TABLE IF NOT EXISTS customer_spec_profiles (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    spec_template_id UUID NOT NULL REFERENCES spec_templates(id) ON DELETE CASCADE,
    profile_name VARCHAR(255) NOT NULL DEFAULT 'Default',
    spec_values JSONB NOT NULL DEFAULT '{}',
    is_default BOOLEAN NOT NULL DEFAULT false,
    metadata JSONB NOT NULL DEFAULT '{}',
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(organization_id, customer_id, spec_template_id, profile_name)
);

CREATE INDEX IF NOT EXISTS idx_customer_spec_profiles_customer
    ON customer_spec_profiles (organization_id, customer_id);

-- -----------------------------------------------------
-- 4) BOM TEMPLATES (bill of materials header)
-- -----------------------------------------------------
CREATE TABLE IF NOT EXISTS bom_templates (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    product_variant_id INTEGER REFERENCES product_variants(id) ON DELETE CASCADE,
    code VARCHAR(100) NOT NULL,
    name VARCHAR(255) NOT NULL,
    version INTEGER NOT NULL DEFAULT 1,
    is_default BOOLEAN NOT NULL DEFAULT false,
    output_quantity DECIMAL(15,3) NOT NULL DEFAULT 1 CHECK (output_quantity > 0),
    output_uom_id INTEGER REFERENCES units_of_measure(id) ON DELETE SET NULL,
    is_active BOOLEAN NOT NULL DEFAULT true,
    metadata JSONB NOT NULL DEFAULT '{}',
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(organization_id, code, version)
);

CREATE INDEX IF NOT EXISTS idx_bom_templates_product
    ON bom_templates (organization_id, product_id, is_active);
CREATE INDEX IF NOT EXISTS idx_bom_templates_default
    ON bom_templates (organization_id, product_id, is_default) WHERE is_default = true;

-- -----------------------------------------------------
-- 5) BOM LINES (components)
-- -----------------------------------------------------
CREATE TABLE IF NOT EXISTS bom_lines (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    bom_template_id UUID NOT NULL REFERENCES bom_templates(id) ON DELETE CASCADE,
    organization_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    component_product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
    component_variant_id INTEGER REFERENCES product_variants(id) ON DELETE SET NULL,
    quantity DECIMAL(15,3) NOT NULL CHECK (quantity > 0),
    uom_id INTEGER REFERENCES units_of_measure(id) ON DELETE SET NULL,
    scrap_percentage DECIMAL(5,2) NOT NULL DEFAULT 0,
    is_optional BOOLEAN NOT NULL DEFAULT false,
    sort_order INTEGER NOT NULL DEFAULT 0,
    metadata JSONB NOT NULL DEFAULT '{}',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_bom_lines_bom
    ON bom_lines (bom_template_id, sort_order);
CREATE INDEX IF NOT EXISTS idx_bom_lines_component
    ON bom_lines (organization_id, component_product_id);

-- -----------------------------------------------------
-- 6) WORK ORDER STAGES (tenant-configurable pipeline)
-- -----------------------------------------------------
CREATE TABLE IF NOT EXISTS work_order_stages (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    code VARCHAR(50) NOT NULL,
    name VARCHAR(120) NOT NULL,
    description TEXT,
    sort_order INTEGER NOT NULL DEFAULT 0,
    is_initial BOOLEAN NOT NULL DEFAULT false,
    is_terminal BOOLEAN NOT NULL DEFAULT false,
    -- Optional allow-list of next stage codes; empty/NULL means any active stage
    allowed_next JSONB NOT NULL DEFAULT '[]',
    default_notify_customer BOOLEAN NOT NULL DEFAULT false,
    is_active BOOLEAN NOT NULL DEFAULT true,
    metadata JSONB NOT NULL DEFAULT '{}',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(organization_id, code)
);

CREATE INDEX IF NOT EXISTS idx_work_order_stages_org_sort
    ON work_order_stages (organization_id, sort_order);

-- -----------------------------------------------------
-- 7) WORK ORDERS (generic production job linked to sales order)
-- -----------------------------------------------------
CREATE TABLE IF NOT EXISTS work_orders (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    store_id INTEGER REFERENCES stores(id) ON DELETE SET NULL,
    work_order_number VARCHAR(50) UNIQUE NOT NULL,
    sales_order_id UUID REFERENCES sales_orders_v2(id) ON DELETE SET NULL,
    sales_order_line_id UUID REFERENCES sales_order_lines_v2(id) ON DELETE SET NULL,
    customer_id UUID REFERENCES customers(id) ON DELETE SET NULL,
    product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
    product_variant_id INTEGER REFERENCES product_variants(id) ON DELETE SET NULL,
    bom_template_id UUID REFERENCES bom_templates(id) ON DELETE SET NULL,
    spec_template_id UUID REFERENCES spec_templates(id) ON DELETE SET NULL,
    customer_spec_profile_id UUID REFERENCES customer_spec_profiles(id) ON DELETE SET NULL,
    stage_id UUID REFERENCES work_order_stages(id) ON DELETE SET NULL,
    stage_code VARCHAR(50) NOT NULL DEFAULT 'queued',
    status VARCHAR(30) NOT NULL DEFAULT 'open'
        CHECK (status IN ('draft', 'open', 'in_progress', 'completed', 'cancelled', 'on_hold')),
    quantity DECIMAL(15,3) NOT NULL DEFAULT 1 CHECK (quantity > 0),
    uom_id INTEGER REFERENCES units_of_measure(id) ON DELETE SET NULL,
    -- Assigned execution partner (workshop / supplier / business partner)
    partner_id INTEGER REFERENCES business_partners(id) ON DELETE SET NULL,
    -- Draft/subcontract Service PO created for the assigned partner
    service_po_id INTEGER REFERENCES purchase_orders(id) ON DELETE SET NULL,
    -- Captured spec values/measurements snapshot at order confirmation time
    spec_snapshot JSONB NOT NULL DEFAULT '{}',
    price_adjustment DECIMAL(15,2) NOT NULL DEFAULT 0,
    lead_time_days INTEGER,
    due_date DATE,
    started_at TIMESTAMP,
    completed_at TIMESTAMP,
    notes TEXT,
    metadata JSONB NOT NULL DEFAULT '{}',
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_work_orders_org_status
    ON work_orders (organization_id, status, stage_code);
CREATE INDEX IF NOT EXISTS idx_work_orders_sales_order
    ON work_orders (sales_order_id);
CREATE INDEX IF NOT EXISTS idx_work_orders_sales_order_line
    ON work_orders (sales_order_line_id);
CREATE INDEX IF NOT EXISTS idx_work_orders_partner
    ON work_orders (organization_id, partner_id);
CREATE INDEX IF NOT EXISTS idx_work_orders_service_po
    ON work_orders (service_po_id);
CREATE INDEX IF NOT EXISTS idx_work_orders_open
    ON work_orders (organization_id, created_at DESC)
    WHERE status IN ('draft', 'open', 'in_progress', 'on_hold');

-- -----------------------------------------------------
-- 8) WORK ORDER STAGE HISTORY (audit trail of transitions)
-- -----------------------------------------------------
CREATE TABLE IF NOT EXISTS work_order_stage_history (
    id BIGSERIAL PRIMARY KEY,
    organization_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    work_order_id UUID NOT NULL REFERENCES work_orders(id) ON DELETE CASCADE,
    from_stage_id UUID REFERENCES work_order_stages(id) ON DELETE SET NULL,
    to_stage_id UUID REFERENCES work_order_stages(id) ON DELETE SET NULL,
    from_stage_code VARCHAR(50),
    to_stage_code VARCHAR(50) NOT NULL,
    from_status VARCHAR(30),
    to_status VARCHAR(30) NOT NULL,
    notes TEXT,
    notify_customer BOOLEAN NOT NULL DEFAULT false,
    changed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    changed_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    metadata JSONB NOT NULL DEFAULT '{}',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_wo_stage_history_work_order
    ON work_order_stage_history (work_order_id, changed_at DESC);
CREATE INDEX IF NOT EXISTS idx_wo_stage_history_org_changed
    ON work_order_stage_history (organization_id, changed_at DESC);
