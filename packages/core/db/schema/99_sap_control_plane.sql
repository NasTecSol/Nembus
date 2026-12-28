-- =====================================================
-- SAP INTEGRATION CONTROL PLANE (Cycle 10 M8)
-- Strictly opt-in: seeded only for tenants provisioned with SAP IntegrationPack.
-- Runtime access is guarded by RequireSAPEntitlement + RequirePermission.
-- =====================================================

-- Per-entity Sync Scope Control Matrix
CREATE TABLE IF NOT EXISTS sap_sync_scope_matrix (
    id SERIAL PRIMARY KEY,
    organization_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    entity_domain VARCHAR(50) NOT NULL,
    direction VARCHAR(30) NOT NULL DEFAULT 'disabled', -- sap_to_nembus | nembus_to_sap | bidirectional | disabled
    mode VARCHAR(20) NOT NULL DEFAULT 'staging',       -- staging | auto_post
    quarantine_policy VARCHAR(30) NOT NULL DEFAULT 'quarantine_on_error', -- quarantine_on_error | reject | allow
    is_enabled BOOLEAN NOT NULL DEFAULT false,
    auto_post BOOLEAN NOT NULL DEFAULT false,
    approval_required BOOLEAN NOT NULL DEFAULT false,
    metadata JSONB NOT NULL DEFAULT '{}',
    catalog_origin VARCHAR(50),
    content_hash VARCHAR(128),
    is_customized BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_sap_sync_scope_org_domain UNIQUE (organization_id, entity_domain),
    CONSTRAINT chk_sap_sync_scope_direction CHECK (direction IN ('sap_to_nembus','nembus_to_sap','bidirectional','disabled')),
    CONSTRAINT chk_sap_sync_scope_mode CHECK (mode IN ('staging','auto_post')),
    CONSTRAINT chk_sap_sync_scope_quarantine CHECK (quarantine_policy IN ('quarantine_on_error','reject','allow'))
);

CREATE INDEX IF NOT EXISTS idx_sap_sync_scope_org ON sap_sync_scope_matrix(organization_id);
CREATE INDEX IF NOT EXISTS idx_sap_sync_scope_org_enabled ON sap_sync_scope_matrix(organization_id, is_enabled);

-- SAP agent pairing credentials (hash only; raw secret shown once at provisioning)
CREATE TABLE IF NOT EXISTS sap_agent_pairings (
    id SERIAL PRIMARY KEY,
    organization_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    agent_id VARCHAR(100) NOT NULL,
    agent_name VARCHAR(255),
    api_key_hash TEXT NOT NULL,
    api_key_hint VARCHAR(16),
    status VARCHAR(20) NOT NULL DEFAULT 'active', -- active | revoked
    last_seen_at TIMESTAMP,
    last_manifest_at TIMESTAMP,
    metadata JSONB NOT NULL DEFAULT '{}',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_sap_agent_pairing_org_agent UNIQUE (organization_id, agent_id),
    CONSTRAINT chk_sap_agent_pairing_status CHECK (status IN ('active','revoked'))
);

CREATE INDEX IF NOT EXISTS idx_sap_agent_pairings_org ON sap_agent_pairings(organization_id);

-- SAP agent heartbeats / health snapshots
CREATE TABLE IF NOT EXISTS sap_agent_heartbeats (
    id BIGSERIAL PRIMARY KEY,
    organization_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    agent_id VARCHAR(100) NOT NULL,
    status VARCHAR(30) NOT NULL DEFAULT 'unknown', -- healthy | degraded | offline | unknown
    agent_version VARCHAR(50),
    hostname VARCHAR(255),
    last_error TEXT,
    queue_depth INTEGER NOT NULL DEFAULT 0,
    details JSONB NOT NULL DEFAULT '{}',
    reported_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_sap_agent_heartbeats_org_agent_time ON sap_agent_heartbeats(organization_id, agent_id, reported_at DESC);

-- Quarantine resolution records (control-plane view over staged/import failures)
CREATE TABLE IF NOT EXISTS sap_quarantine_events (
    id BIGSERIAL PRIMARY KEY,
    organization_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    entity_domain VARCHAR(50) NOT NULL,
    source_ref VARCHAR(255),
    batch_id VARCHAR(100),
    status VARCHAR(30) NOT NULL DEFAULT 'quarantined', -- quarantined | retried | resolved | ignored
    severity VARCHAR(20) NOT NULL DEFAULT 'error',
    error_message TEXT,
    payload JSONB NOT NULL DEFAULT '{}',
    resolution_note TEXT,
    resolved_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    resolved_at TIMESTAMP,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_sap_quarantine_org_status ON sap_quarantine_events(organization_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sap_quarantine_org_domain ON sap_quarantine_events(organization_id, entity_domain, created_at DESC);
