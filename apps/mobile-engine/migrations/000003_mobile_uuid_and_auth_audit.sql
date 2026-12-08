-- M0 Sprint-1126 UUID, Offline Auth Cache, and Sync Contract Audit Migration
-- Strictly additive & idempotent on fresh SQLite databases.

-- 1. Offline authentication cache & multi-tenant scoping on users
--    (Hashes are stored locally for offline bcrypt verification only; never expose via API responses.)
ALTER TABLE users ADD COLUMN offline_password_hash TEXT NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN offline_pin_hash TEXT NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN tenant_id TEXT NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN last_online_login_at TIMESTAMP;

CREATE INDEX IF NOT EXISTS idx_users_tenant_username
    ON users(tenant_id, username);

-- 2. Transactional outbox hardening columns on sync_queue (parity with desktop POS & syncpb)
ALTER TABLE sync_queue ADD COLUMN outbox_uuid TEXT;
ALTER TABLE sync_queue ADD COLUMN error_class VARCHAR(32);
ALTER TABLE sync_queue ADD COLUMN next_attempt_at TIMESTAMP;
ALTER TABLE sync_queue ADD COLUMN quarantined_at TIMESTAMP;

CREATE UNIQUE INDEX IF NOT EXISTS idx_sync_queue_outbox_uuid
    ON sync_queue(outbox_uuid)
    WHERE outbox_uuid IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_sync_queue_correlation
    ON sync_queue(correlation_id, id)
    WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS idx_sync_queue_ready
    ON sync_queue(status, next_attempt_at ASC, priority DESC, id ASC)
    WHERE status = 'pending';

-- 3. Terminal gRPC sync authentication & tenant identity on local_device_config
ALTER TABLE local_device_config ADD COLUMN sync_token TEXT;
ALTER TABLE local_device_config ADD COLUMN device_id TEXT;
ALTER TABLE local_device_config ADD COLUMN tenant_slug VARCHAR(100);

-- 4. Sync watermarks for change_log seq (__change_log__) and per-entity delta pull
CREATE TABLE IF NOT EXISTS sync_watermarks (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    entity_type     VARCHAR(50) NOT NULL,
    store_id        INTEGER REFERENCES stores(id) ON DELETE CASCADE,
    last_sync_at    TIMESTAMP NOT NULL DEFAULT '1970-01-01 00:00:00',
    metadata        TEXT DEFAULT '{}',
    UNIQUE(entity_type, store_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_sync_watermarks_global
    ON sync_watermarks(entity_type) WHERE store_id IS NULL;

-- 5. Missing PullEntityTypes() tables & FK dependencies from sprint-1126 core schema
CREATE TABLE IF NOT EXISTS currencies (
    code            VARCHAR(3) PRIMARY KEY,
    name            VARCHAR(50) NOT NULL,
    symbol          VARCHAR(10) NOT NULL,
    decimal_places  INTEGER DEFAULT 2,
    is_active       BOOLEAN DEFAULT true,
    created_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

INSERT OR IGNORE INTO currencies (code, name, symbol, decimal_places, is_active)
VALUES ('SAR', 'Saudi Riyal', 'SAR', 2, 1);

CREATE TABLE IF NOT EXISTS payment_terms (
    id                  INTEGER PRIMARY KEY AUTOINCREMENT,
    organization_id     INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    code                VARCHAR(50) UNIQUE NOT NULL,
    name                VARCHAR(100) NOT NULL,
    due_days            INTEGER NOT NULL DEFAULT 0,
    discount_days       INTEGER DEFAULT 0,
    discount_percentage DECIMAL(5,2) DEFAULT 0.00,
    late_fee_percentage DECIMAL(5,2) DEFAULT 0.00,
    is_active           BOOLEAN DEFAULT true,
    created_at          TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at          TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS business_partners (
    id                  INTEGER PRIMARY KEY AUTOINCREMENT,
    organization_id     INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    code                VARCHAR(50) UNIQUE NOT NULL,
    name                VARCHAR(255) NOT NULL,
    partner_role        VARCHAR(20) NOT NULL CHECK (partner_role IN ('supplier','vendor','customer','special_customer','corporate_group')),
    tax_id              VARCHAR(50),
    currency_code       VARCHAR(3) REFERENCES currencies(code) DEFAULT 'SAR',
    credit_limit        DECIMAL(15,2) DEFAULT 0.00,
    outstanding_balance DECIMAL(15,2) DEFAULT 0.00,
    payment_terms_id    INTEGER REFERENCES payment_terms(id) ON DELETE SET NULL,
    sales_rep_user_id   INTEGER REFERENCES users(id) ON DELETE SET NULL,
    is_active           BOOLEAN DEFAULT true,
    metadata            TEXT DEFAULT '{}',
    created_at          TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at          TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS partner_addresses (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    partner_id      INTEGER NOT NULL REFERENCES business_partners(id) ON DELETE CASCADE,
    address_name    VARCHAR(100) NOT NULL,
    address_type    VARCHAR(20) NOT NULL CHECK (address_type IN ('bill_to','ship_to','both','billing','shipping')),
    street          TEXT,
    city            VARCHAR(100),
    state           VARCHAR(100),
    zip_code        VARCHAR(20),
    country_code    VARCHAR(3) DEFAULT 'SA',
    is_default      BOOLEAN DEFAULT false,
    created_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(partner_id, address_type, address_name)
);

CREATE TABLE IF NOT EXISTS user_biometric_templates (
    id                  TEXT PRIMARY KEY,
    organization_id     INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    user_id             INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    finger_index        INTEGER NOT NULL CHECK (finger_index BETWEEN 1 AND 10),
    fmd_format          VARCHAR(50) NOT NULL DEFAULT 'ISO_19794_2_2005',
    fmd_base64          TEXT NOT NULL,
    quality_score       INTEGER CHECK (quality_score BETWEEN 1 AND 5),
    reader_serial       VARCHAR(128),
    enrolled_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    is_active           BOOLEAN NOT NULL DEFAULT true,
    metadata            TEXT DEFAULT '{}',
    created_at          TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at          TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(user_id, finger_index)
);

CREATE INDEX IF NOT EXISTS idx_user_biometric_templates_user
    ON user_biometric_templates(user_id);

CREATE TABLE IF NOT EXISTS printing_templates (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    organization_id INTEGER NOT NULL,
    name            VARCHAR(120) NOT NULL,
    type            VARCHAR(32) NOT NULL DEFAULT 'receipt',
    language        VARCHAR(16) NOT NULL DEFAULT 'en',
    config          TEXT NOT NULL DEFAULT '{}',
    is_active       BOOLEAN NOT NULL DEFAULT true,
    is_default      BOOLEAN NOT NULL DEFAULT false,
    version         INTEGER NOT NULL DEFAULT 1,
    created_at      TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(organization_id, id),
    UNIQUE(organization_id, name, type, language)
);

CREATE TABLE IF NOT EXISTS store_receipt_settings (
    id                  INTEGER PRIMARY KEY AUTOINCREMENT,
    store_id            INTEGER NOT NULL,
    organization_id     INTEGER NOT NULL,
    type                VARCHAR(32) NOT NULL DEFAULT 'receipt',
    language            VARCHAR(16) NOT NULL DEFAULT 'en',
    default_template_id INTEGER,
    updated_at          TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(store_id, type, language),
    FOREIGN KEY (organization_id, default_template_id)
        REFERENCES printing_templates (organization_id, id) ON DELETE RESTRICT
);

-- 6. Additive sprint-1126 parity columns on synced domain tables
ALTER TABLE cashiers ADD COLUMN updated_at TIMESTAMP;

ALTER TABLE cashier_sessions ADD COLUMN opened_by_supervisor_id INTEGER REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE cashier_sessions ADD COLUMN closed_by_supervisor_id INTEGER REFERENCES users(id) ON DELETE SET NULL;

ALTER TABLE customers ADD COLUMN loyalty_tier VARCHAR(20) DEFAULT 'bronze';

ALTER TABLE pos_payments ADD COLUMN ecr_reference_id VARCHAR(100);
ALTER TABLE pos_payments ADD COLUMN auth_code VARCHAR(50);
ALTER TABLE pos_payments ADD COLUMN rrn VARCHAR(50);
ALTER TABLE pos_payments ADD COLUMN card_scheme VARCHAR(50);
ALTER TABLE pos_payments ADD COLUMN masked_pan VARCHAR(30);
ALTER TABLE pos_payments ADD COLUMN aid VARCHAR(50);
ALTER TABLE pos_payments ADD COLUMN tid VARCHAR(50);
ALTER TABLE pos_payments ADD COLUMN mid VARCHAR(50);
ALTER TABLE pos_payments ADD COLUMN raw_response TEXT DEFAULT '{}';

ALTER TABLE stock_counts ADD COLUMN updated_at TIMESTAMP;
ALTER TABLE stock_count_lines ADD COLUMN updated_at TIMESTAMP;
ALTER TABLE stock_movements ADD COLUMN updated_at TIMESTAMP;
ALTER TABLE sales_return_lines ADD COLUMN updated_at TIMESTAMP;

ALTER TABLE products ADD COLUMN cost_price DECIMAL(15,4) DEFAULT 0;

ALTER TABLE product_barcodes ADD COLUMN uom_id INTEGER REFERENCES units_of_measure(id) ON DELETE SET NULL;
ALTER TABLE product_barcodes ADD COLUMN updated_at TIMESTAMP;

ALTER TABLE pos_terminals ADD COLUMN sync_token_hash VARCHAR(64);
ALTER TABLE pos_terminals ADD COLUMN token_issued_at TIMESTAMP;
