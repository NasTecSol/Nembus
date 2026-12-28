-- =====================================================
-- LOCALE / FISCAL / PAYMENT METHOD PACK (Cycle 10 M2)
-- =====================================================

CREATE TABLE IF NOT EXISTS tenant_fiscal_config (
    id SERIAL PRIMARY KEY,
    organization_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    country_code VARCHAR(2) NOT NULL,
    fiscal_regime VARCHAR(50) NOT NULL, -- e.g. zatca, fbr
    regime_config JSONB NOT NULL DEFAULT '{}'::jsonb,
    is_active BOOLEAN NOT NULL DEFAULT true,
    catalog_origin VARCHAR(50),
    content_hash VARCHAR(128),
    is_customized BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (organization_id, fiscal_regime)
);

CREATE INDEX IF NOT EXISTS idx_tenant_fiscal_config_org_country
    ON tenant_fiscal_config(organization_id, country_code);

CREATE TABLE IF NOT EXISTS tenant_payment_methods (
    id SERIAL PRIMARY KEY,
    organization_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    code VARCHAR(50) NOT NULL,
    name VARCHAR(100) NOT NULL,
    name_ar VARCHAR(255),
    labels JSONB DEFAULT '{}'::jsonb,
    method_kind VARCHAR(20) NOT NULL CHECK (method_kind IN ('instrument', 'gateway')),
    provider VARCHAR(50), -- e.g. cash, bank_transfer, geidea, mada, jazzcash
    clearing_account_id INTEGER REFERENCES chart_of_accounts(id) ON DELETE SET NULL,
    clearing_role_key VARCHAR(100),
    is_gateway BOOLEAN NOT NULL DEFAULT false,
    is_enabled BOOLEAN NOT NULL DEFAULT false, -- gateways disabled by default; provisioner enables instruments explicitly
    is_active BOOLEAN NOT NULL DEFAULT true,
    display_order INTEGER NOT NULL DEFAULT 0,
    config JSONB NOT NULL DEFAULT '{}'::jsonb, -- masked/public config only; secrets live elsewhere
    catalog_origin VARCHAR(50),
    content_hash VARCHAR(128),
    is_customized BOOLEAN NOT NULL DEFAULT false,
    metadata JSONB DEFAULT '{}'::jsonb,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (organization_id, code)
);

CREATE INDEX IF NOT EXISTS idx_tenant_payment_methods_org_kind
    ON tenant_payment_methods(organization_id, method_kind, is_enabled);

-- tax_category_components (moved here so chart_of_accounts FK resolves after 50_purchasing_suppliers.sql)
CREATE TABLE IF NOT EXISTS tax_category_components (
    id SERIAL PRIMARY KEY,
    tax_category_id INTEGER NOT NULL REFERENCES tax_categories(id) ON DELETE CASCADE,
    code VARCHAR(50) NOT NULL,
    name VARCHAR(100) NOT NULL,
    name_ar VARCHAR(255),
    rate DECIMAL(7,4) NOT NULL,
    sequence INTEGER NOT NULL DEFAULT 1,
    is_inclusive BOOLEAN NOT NULL DEFAULT false,
    applies_on VARCHAR(30) NOT NULL DEFAULT 'base' CHECK (applies_on IN ('base', 'base_plus_previous')),
    gl_account_id INTEGER REFERENCES chart_of_accounts(id) ON DELETE SET NULL,
    gl_role_key VARCHAR(100),
    compliance_code VARCHAR(50),
    exemption_reason_code VARCHAR(100),
    is_active BOOLEAN NOT NULL DEFAULT true,
    metadata JSONB DEFAULT '{}',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (tax_category_id, code)
);

CREATE INDEX IF NOT EXISTS idx_tax_category_components_category ON tax_category_components(tax_category_id);

-- Deferred FK (chart_of_accounts defined in 50_purchasing_suppliers.sql)
ALTER TABLE tax_categories
    ADD CONSTRAINT fk_tax_categories_gl_account
    FOREIGN KEY (gl_account_id) REFERENCES chart_of_accounts(id) ON DELETE SET NULL;
