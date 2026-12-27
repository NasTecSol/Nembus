-- =====================================================
-- CUSTOMER CORE AUTHENTICATED SCHEMA
-- M5a: storefront_customer JWT isolation, OTP challenges, sessions
-- =====================================================

-- =====================================================
-- customer_addresses
-- Stores verified postal addresses for storefront customers.
-- Linked to customers.id via organization_id + customer_id.
-- =====================================================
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

-- =====================================================
-- customer_otp_challenges
-- One-time passcodes for storefront customer OTP verification via WhatsApp.
-- 5-min TTL, max 5 attempts. Each challenge is single-use after verification.
-- =====================================================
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

-- =====================================================
-- customer_sessions
-- Active session tracking for storefront customers.
-- 60-second cooldown between OTP requests per IP / customer combo.
-- =====================================================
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

-- =====================================================
-- INDEXES
-- =====================================================
CREATE INDEX IF NOT EXISTS idx_customer_addresses_org_customer ON customer_addresses(organization_id, customer_id);
CREATE INDEX IF NOT EXISTS idx_customer_addresses_primary ON customer_addresses(organization_id, customer_id, is_primary);
CREATE INDEX IF NOT EXISTS idx_customer_otp_org_customer ON customer_otp_challenges(organization_id, customer_id);
CREATE INDEX IF NOT EXISTS idx_customer_otp_expires ON customer_otp_challenges(expires_at);
CREATE INDEX IF NOT EXISTS idx_customer_sessions_org_customer ON customer_sessions(organization_id, customer_id);
CREATE INDEX IF NOT EXISTS idx_customer_sessions_token ON customer_sessions(session_token);