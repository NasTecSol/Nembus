-- =====================================================
-- HEADLESS STOREFRONT APPS (Track F / N4)
-- =====================================================
-- API keys for external storefront apps that attach to Nembus APIs.
-- Keys are stored only as SHA-256 hex digests (never plaintext).

CREATE TABLE IF NOT EXISTS storefront_apps (
    id SERIAL PRIMARY KEY,
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    organization_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    name VARCHAR(255) NOT NULL,
    api_key_hash VARCHAR(64) NOT NULL UNIQUE,
    api_key_prefix VARCHAR(20) NOT NULL,
    scopes TEXT[] NOT NULL DEFAULT ARRAY['catalog:read']::TEXT[],
    allowed_origins TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    is_active BOOLEAN NOT NULL DEFAULT true,
    last_used_at TIMESTAMP,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_storefront_apps_tenant
    ON storefront_apps(tenant_id, is_active);

CREATE INDEX IF NOT EXISTS idx_storefront_apps_org
    ON storefront_apps(organization_id);
