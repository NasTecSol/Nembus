-- +goose Up
-- Master Catalog Studio (N8, 2026-12-22):
-- Persist per-profile UI customisation overrides edited in
-- /admin/tenants/catalog (theme preset/tokens, label overrides, feature flags,
-- landing routes, role permission matrix) so provision and additive rollout
-- stamp exactly the values the master operator published.
ALTER TABLE tenant_templates
    ADD COLUMN IF NOT EXISTS ui_customization JSONB NOT NULL DEFAULT '{}'::jsonb;
