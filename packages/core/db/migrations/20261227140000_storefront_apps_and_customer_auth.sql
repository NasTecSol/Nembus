-- =====================================================
-- Cycle 9: Storefront Apps Channel Binding + Customer Core Auth Tables
-- Covers schema additions from 16_storefront_apps.sql,
-- 50_purchasing_suppliers.sql (customers), and 76_storefront_customer_auth.sql.
-- =====================================================

-- 1) storefront_apps channel binding columns
-- Note: store_id and default_price_list_id reference tenant-DB rows (no master-DB FK).
ALTER TABLE storefront_apps
  ADD COLUMN IF NOT EXISTS store_id INTEGER,
  ADD COLUMN IF NOT EXISTS default_price_list_id INTEGER,
  ADD COLUMN IF NOT EXISTS channel_type VARCHAR(20) NOT NULL DEFAULT 'retail',
  ADD COLUMN IF NOT EXISTS default_currency VARCHAR(3) NOT NULL DEFAULT 'USD',
  ADD COLUMN IF NOT EXISTS allowed_currencies TEXT[] NOT NULL DEFAULT '{}'::TEXT[],
  ADD COLUMN IF NOT EXISTS allowed_payment_methods TEXT[] NOT NULL DEFAULT '{}'::TEXT[],
  ADD COLUMN IF NOT EXISTS whatsapp_otp_enabled BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS metadata JSONB NOT NULL DEFAULT '{}'::JSONB;

ALTER TABLE storefront_apps DROP CONSTRAINT IF EXISTS storefront_apps_store_id_fkey;
ALTER TABLE storefront_apps DROP CONSTRAINT IF EXISTS storefront_apps_default_price_list_id_fkey;

CREATE INDEX IF NOT EXISTS idx_storefront_apps_channel
  ON storefront_apps(channel_type, is_active);

CREATE INDEX IF NOT EXISTS idx_storefront_apps_currency
  ON storefront_apps(default_currency, is_active);

-- 2) customers storefront identity columns
ALTER TABLE customers
  ADD COLUMN IF NOT EXISTS email_lower VARCHAR(255) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS phone_e164 VARCHAR(25) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS origin_channel VARCHAR(50) NOT NULL DEFAULT 'online',
  ADD COLUMN IF NOT EXISTS phone_verified_at TIMESTAMP WITH TIME ZONE,
  ADD COLUMN IF NOT EXISTS last_storefront_login_at TIMESTAMP WITH TIME ZONE;

-- 3) customer_addresses, customer_otp_challenges, customer_sessions
CREATE TABLE IF NOT EXISTS customer_addresses (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    address_type VARCHAR(20) NOT NULL CHECK (address_type IN ('billing', 'shipping', 'both')),
    street TEXT,
    city VARCHAR(100),
    state VARCHAR(100),
    zip_code VARCHAR(20),
    country_code VARCHAR(3) DEFAULT 'SA',
    is_primary BOOLEAN DEFAULT false,
    is_verified BOOLEAN DEFAULT false,
    metadata JSONB DEFAULT '{}',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(organization_id, customer_id, address_type)
);

-- Ensure legacy customer_addresses tables also receive Cycle 9 storefront columns
ALTER TABLE customer_addresses
  ADD COLUMN IF NOT EXISTS organization_id INTEGER REFERENCES organizations(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS zip_code VARCHAR(20),
  ADD COLUMN IF NOT EXISTS country_code VARCHAR(3) DEFAULT 'SA',
  ADD COLUMN IF NOT EXISTS is_primary BOOLEAN DEFAULT false,
  ADD COLUMN IF NOT EXISTS is_verified BOOLEAN DEFAULT false;

CREATE TABLE IF NOT EXISTS customer_otp_challenges (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    challenge VARCHAR(10) NOT NULL,
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    max_attempts INTEGER NOT NULL DEFAULT 5,
    is_verified BOOLEAN DEFAULT false,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(organization_id, customer_id, challenge),
    CONSTRAINT chk_otp_attempts CHECK (attempts >= 0 AND attempts <= max_attempts)
);

CREATE TABLE IF NOT EXISTS customer_sessions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    session_token VARCHAR(255) NOT NULL,
    refresh_token VARCHAR(255),
    ip_address INET,
    user_agent TEXT,
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(organization_id, customer_id, session_token)
);

CREATE INDEX IF NOT EXISTS idx_customer_addresses_org_customer ON customer_addresses(organization_id, customer_id);
CREATE INDEX IF NOT EXISTS idx_customer_addresses_primary ON customer_addresses(organization_id, customer_id, is_primary);
CREATE INDEX IF NOT EXISTS idx_customer_otp_org_customer ON customer_otp_challenges(organization_id, customer_id);
CREATE INDEX IF NOT EXISTS idx_customer_otp_expires ON customer_otp_challenges(expires_at);
CREATE INDEX IF NOT EXISTS idx_customer_sessions_org_customer ON customer_sessions(organization_id, customer_id);
CREATE INDEX IF NOT EXISTS idx_customer_sessions_token ON customer_sessions(session_token);
