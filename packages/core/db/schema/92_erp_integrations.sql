-- =====================================================
-- PROVIDER-AGNOSTIC ERP INTEGRATION LAYER
-- Keeps core domain tables 100% ERP-agnostic for non-ERP tenants.
-- =====================================================

CREATE TABLE erp_integrations (
    id SERIAL PRIMARY KEY,
    organization_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    provider VARCHAR(50) NOT NULL DEFAULT 'sap_b1',
    is_enabled BOOLEAN NOT NULL DEFAULT false,
    config_version BIGINT NOT NULL DEFAULT 1,
    downstream_interval_sec INTEGER NOT NULL DEFAULT 300,
    upstream_interval_sec INTEGER NOT NULL DEFAULT 60,
    reconciliation_interval_sec INTEGER NOT NULL DEFAULT 3600,
    default_settings JSONB NOT NULL DEFAULT '{}',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (organization_id, provider)
);

CREATE TABLE erp_store_mappings (
    id SERIAL PRIMARY KEY,
    erp_integration_id INTEGER NOT NULL REFERENCES erp_integrations(id) ON DELETE CASCADE,
    store_id INTEGER NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    is_sync_enabled BOOLEAN NOT NULL DEFAULT true,
    external_warehouse_code VARCHAR(100) NOT NULL,
    external_branch_id INTEGER,
    default_customer_code VARCHAR(100),
    invoice_series INTEGER,
    credit_memo_series INTEGER,
    payment_series INTEGER,
    cash_account VARCHAR(100),
    card_account VARCHAR(100),
    bank_transfer_account VARCHAR(100),
    credit_card_code INTEGER,
    payment_method_code INTEGER,
    payment_accounts JSONB NOT NULL DEFAULT '{}',
    metadata JSONB NOT NULL DEFAULT '{}',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (erp_integration_id, store_id)
);

CREATE INDEX idx_erp_store_mappings_integration ON erp_store_mappings (erp_integration_id);

CREATE TABLE erp_domain_policies (
    id SERIAL PRIMARY KEY,
    erp_integration_id INTEGER NOT NULL REFERENCES erp_integrations(id) ON DELETE CASCADE,
    domain VARCHAR(64) NOT NULL CHECK (domain IN (
        'products', 'price_lists', 'customers', 'vendors',
        'stock', 'pos_invoices', 'sales_orders', 'sales_returns',
        'purchase_orders', 'goods_receipts'
    )),
    direction VARCHAR(32) NOT NULL DEFAULT 'disabled' CHECK (direction IN (
        'disabled', 'erp_to_nembus', 'nembus_to_erp', 'bidirectional'
    )),
    conflict_policy VARCHAR(32) NOT NULL DEFAULT 'erp_wins' CHECK (conflict_policy IN (
        'erp_wins', 'nembus_wins'
    )),
    options JSONB NOT NULL DEFAULT '{}',
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (erp_integration_id, domain)
);

CREATE INDEX idx_erp_domain_policies_integration ON erp_domain_policies (erp_integration_id);

CREATE TABLE erp_entity_sync_state (
    id BIGSERIAL PRIMARY KEY,
    erp_integration_id INTEGER NOT NULL REFERENCES erp_integrations(id) ON DELETE CASCADE,
    entity_type VARCHAR(64) NOT NULL,
    entity_id VARCHAR(64) NOT NULL,
    external_id VARCHAR(128),
    sync_status VARCHAR(32) NOT NULL DEFAULT 'pending_push' CHECK (sync_status IN (
        'synced', 'pending_push', 'failed', 'quarantined'
    )),
    last_direction VARCHAR(16),
    payload_hash VARCHAR(64),
    last_synced_at TIMESTAMP,
    retry_count INTEGER NOT NULL DEFAULT 0,
    quarantine_until TIMESTAMP,
    last_error TEXT,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (erp_integration_id, entity_type, entity_id)
);

CREATE INDEX idx_erp_entity_sync_state_pending
    ON erp_entity_sync_state (erp_integration_id, entity_type, sync_status)
    WHERE sync_status IN ('pending_push', 'failed');

CREATE INDEX idx_erp_entity_sync_state_external
    ON erp_entity_sync_state (erp_integration_id, entity_type, external_id)
    WHERE external_id IS NOT NULL;
