-- =====================================================================
-- Master Control Plane (Catalog Releases, Templates, Provision Jobs)
-- & Organization Policy / Policy Rules / Policy Rule Defaults (§2A GAP)
-- =====================================================================

CREATE TABLE IF NOT EXISTS catalog_releases (
    id SERIAL PRIMARY KEY,
    version INTEGER UNIQUE NOT NULL,
    content_hash VARCHAR(64) NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'published' CHECK (status IN ('draft', 'published', 'archived')),
    payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    published_by VARCHAR(100) NOT NULL DEFAULT 'system',
    published_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_catalog_releases_status_version
    ON catalog_releases (status, version DESC);

CREATE TABLE IF NOT EXISTS tenant_templates (
    id SERIAL PRIMARY KEY,
    release_id INTEGER NOT NULL REFERENCES catalog_releases(id) ON DELETE CASCADE,
    code VARCHAR(50) NOT NULL,
    label VARCHAR(120) NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    module_codes JSONB NOT NULL DEFAULT '[]'::jsonb,
    store_types JSONB NOT NULL DEFAULT '[]'::jsonb,
    default_integrations JSONB NOT NULL DEFAULT '{}'::jsonb,
    domain_defaults JSONB NOT NULL DEFAULT '{}'::jsonb,
    ui_customization JSONB NOT NULL DEFAULT '{}'::jsonb,
    content_hash VARCHAR(64) NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (release_id, code)
);

CREATE TABLE IF NOT EXISTS provision_jobs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    slug VARCHAR(100) NOT NULL,
    template_code VARCHAR(50) NOT NULL,
    release_version INTEGER NOT NULL DEFAULT 1,
    database_name VARCHAR(128) NOT NULL,
    status VARCHAR(30) NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'active', 'failed', 'cancelled')),
    current_step VARCHAR(50) NOT NULL DEFAULT 'queued',
    error_message TEXT NOT NULL DEFAULT '',
    request_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    result_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    one_time_password_enc TEXT NOT NULL DEFAULT '',
    password_viewed_at TIMESTAMPTZ,
    created_by VARCHAR(100) NOT NULL DEFAULT 'system',
    attempts INTEGER NOT NULL DEFAULT 0,
    locked_by VARCHAR(100) NOT NULL DEFAULT '',
    heartbeat_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_provision_jobs_active_slug
    ON provision_jobs (slug)
    WHERE status IN ('queued', 'running');

CREATE INDEX IF NOT EXISTS idx_provision_jobs_status_created
    ON provision_jobs (status, created_at DESC);

CREATE TABLE IF NOT EXISTS provision_job_steps (
    id SERIAL PRIMARY KEY,
    job_id UUID NOT NULL REFERENCES provision_jobs(id) ON DELETE CASCADE,
    step_name VARCHAR(50) NOT NULL,
    step_order INTEGER NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'running', 'done', 'failed', 'skipped')),
    error_message TEXT NOT NULL DEFAULT '',
    started_at TIMESTAMPTZ,
    finished_at TIMESTAMPTZ,
    UNIQUE (job_id, step_name)
);

-- =====================================================================
-- §2A Confirmed GAP: Organization Policies, Policy Rules & Defaults
-- =====================================================================

CREATE TABLE IF NOT EXISTS policy_definitions (
    id SERIAL PRIMARY KEY,
    key VARCHAR(100) UNIQUE NOT NULL,
    domain VARCHAR(50) NOT NULL,
    name VARCHAR(150) NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    value_type VARCHAR(20) NOT NULL DEFAULT 'boolean' CHECK (value_type IN ('boolean', 'number', 'string', 'json')),
    default_value JSONB NOT NULL DEFAULT 'false'::jsonb,
    override_level VARCHAR(20) NOT NULL DEFAULT 'org' CHECK (override_level IN ('org', 'store')),
    catalog_origin VARCHAR(150) NOT NULL DEFAULT '',
    content_hash VARCHAR(64) NOT NULL DEFAULT '',
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS org_policies (
    id SERIAL PRIMARY KEY,
    organization_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    store_id INTEGER REFERENCES stores(id) ON DELETE CASCADE,
    policy_definition_id INTEGER NOT NULL REFERENCES policy_definitions(id) ON DELETE CASCADE,
    policy_key VARCHAR(100) NOT NULL,
    value JSONB NOT NULL,
    catalog_origin VARCHAR(150) NOT NULL DEFAULT '',
    content_hash VARCHAR(64) NOT NULL DEFAULT '',
    is_customized BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_org_policies_scope_key UNIQUE NULLS NOT DISTINCT (organization_id, store_id, policy_key)
);

CREATE TABLE IF NOT EXISTS policy_rules (
    id SERIAL PRIMARY KEY,
    organization_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    store_id INTEGER REFERENCES stores(id) ON DELETE CASCADE,
    key VARCHAR(100) NOT NULL,
    domain VARCHAR(50) NOT NULL,
    resource VARCHAR(100) NOT NULL,
    condition JSONB NOT NULL DEFAULT '{}'::jsonb,
    action VARCHAR(30) NOT NULL DEFAULT 'allow' CHECK (action IN ('allow', 'require_approval', 'block')),
    required_permission VARCHAR(100) NOT NULL DEFAULT '',
    target_role_code VARCHAR(50) NOT NULL DEFAULT '',
    is_enabled BOOLEAN NOT NULL DEFAULT true,
    catalog_origin VARCHAR(150) NOT NULL DEFAULT '',
    content_hash VARCHAR(64) NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_policy_rules_scope_key UNIQUE NULLS NOT DISTINCT (organization_id, store_id, key)
);

CREATE TABLE IF NOT EXISTS policy_rule_defaults (
    id SERIAL PRIMARY KEY,
    template_code VARCHAR(50) NOT NULL,
    rule_key VARCHAR(100) NOT NULL,
    domain VARCHAR(50) NOT NULL,
    resource VARCHAR(100) NOT NULL,
    condition JSONB NOT NULL DEFAULT '{}'::jsonb,
    action VARCHAR(30) NOT NULL DEFAULT 'allow' CHECK (action IN ('allow', 'require_approval', 'block')),
    required_permission VARCHAR(100) NOT NULL DEFAULT '',
    target_role_code VARCHAR(50) NOT NULL DEFAULT '',
    is_enabled BOOLEAN NOT NULL DEFAULT true,
    catalog_origin VARCHAR(150) NOT NULL DEFAULT '',
    content_hash VARCHAR(64) NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (template_code, rule_key)
);
