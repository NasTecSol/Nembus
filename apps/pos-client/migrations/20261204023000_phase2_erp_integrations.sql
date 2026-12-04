-- +goose Up
-- Phase 2: Provider-Agnostic ERP Integration Layer (erp_integrations, erp_store_mappings, erp_domain_policies, erp_entity_sync_state)

CREATE TABLE IF NOT EXISTS "public"."erp_integrations" (
    "id" serial NOT NULL,
    "organization_id" integer NOT NULL,
    "provider" character varying(50) NOT NULL DEFAULT 'sap_b1',
    "is_enabled" boolean NOT NULL DEFAULT false,
    "config_version" bigint NOT NULL DEFAULT 1,
    "downstream_interval_sec" integer NOT NULL DEFAULT 300,
    "upstream_interval_sec" integer NOT NULL DEFAULT 60,
    "reconciliation_interval_sec" integer NOT NULL DEFAULT 3600,
    "default_settings" jsonb NOT NULL DEFAULT '{}'::jsonb,
    "created_at" timestamp NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" timestamp NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY ("id"),
    CONSTRAINT "erp_integrations_organization_id_provider_key" UNIQUE ("organization_id", "provider"),
    CONSTRAINT "erp_integrations_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations" ("id") ON UPDATE NO ACTION ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS "public"."erp_store_mappings" (
    "id" serial NOT NULL,
    "erp_integration_id" integer NOT NULL,
    "store_id" integer NOT NULL,
    "is_sync_enabled" boolean NOT NULL DEFAULT true,
    "external_warehouse_code" character varying(100) NOT NULL,
    "external_branch_id" integer NULL,
    "default_customer_code" character varying(100) NULL,
    "invoice_series" integer NULL,
    "credit_memo_series" integer NULL,
    "payment_series" integer NULL,
    "cash_account" character varying(100) NULL,
    "card_account" character varying(100) NULL,
    "bank_transfer_account" character varying(100) NULL,
    "credit_card_code" integer NULL,
    "payment_method_code" integer NULL,
    "payment_accounts" jsonb NOT NULL DEFAULT '{}'::jsonb,
    "metadata" jsonb NOT NULL DEFAULT '{}'::jsonb,
    "created_at" timestamp NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" timestamp NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY ("id"),
    CONSTRAINT "erp_store_mappings_erp_integration_id_store_id_key" UNIQUE ("erp_integration_id", "store_id"),
    CONSTRAINT "erp_store_mappings_erp_integration_id_fkey" FOREIGN KEY ("erp_integration_id") REFERENCES "public"."erp_integrations" ("id") ON UPDATE NO ACTION ON DELETE CASCADE,
    CONSTRAINT "erp_store_mappings_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "public"."stores" ("id") ON UPDATE NO ACTION ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS "idx_erp_store_mappings_integration"
    ON "public"."erp_store_mappings" ("erp_integration_id");

CREATE TABLE IF NOT EXISTS "public"."erp_domain_policies" (
    "id" serial NOT NULL,
    "erp_integration_id" integer NOT NULL,
    "domain" character varying(64) NOT NULL,
    "direction" character varying(32) NOT NULL DEFAULT 'disabled',
    "conflict_policy" character varying(32) NOT NULL DEFAULT 'erp_wins',
    "options" jsonb NOT NULL DEFAULT '{}'::jsonb,
    "updated_at" timestamp NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY ("id"),
    CONSTRAINT "erp_domain_policies_erp_integration_id_domain_key" UNIQUE ("erp_integration_id", "domain"),
    CONSTRAINT "erp_domain_policies_erp_integration_id_fkey" FOREIGN KEY ("erp_integration_id") REFERENCES "public"."erp_integrations" ("id") ON UPDATE NO ACTION ON DELETE CASCADE,
    CONSTRAINT "erp_domain_policies_domain_check" CHECK (domain IN (
        'products', 'price_lists', 'customers', 'vendors',
        'stock', 'pos_invoices', 'sales_orders', 'sales_returns',
        'purchase_orders', 'goods_receipts'
    )),
    CONSTRAINT "erp_domain_policies_direction_check" CHECK (direction IN (
        'disabled', 'erp_to_nembus', 'nembus_to_erp', 'bidirectional'
    )),
    CONSTRAINT "erp_domain_policies_conflict_policy_check" CHECK (conflict_policy IN (
        'erp_wins', 'nembus_wins'
    ))
);

CREATE INDEX IF NOT EXISTS "idx_erp_domain_policies_integration"
    ON "public"."erp_domain_policies" ("erp_integration_id");

CREATE TABLE IF NOT EXISTS "public"."erp_entity_sync_state" (
    "id" bigserial NOT NULL,
    "erp_integration_id" integer NOT NULL,
    "entity_type" character varying(64) NOT NULL,
    "entity_id" character varying(64) NOT NULL,
    "external_id" character varying(128) NULL,
    "sync_status" character varying(32) NOT NULL DEFAULT 'pending_push',
    "last_direction" character varying(16) NULL,
    "payload_hash" character varying(64) NULL,
    "last_synced_at" timestamp NULL,
    "retry_count" integer NOT NULL DEFAULT 0,
    "quarantine_until" timestamp NULL,
    "last_error" text NULL,
    "updated_at" timestamp NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY ("id"),
    CONSTRAINT "erp_entity_sync_state_erp_integration_id_entity_type_entity_id_key" UNIQUE ("erp_integration_id", "entity_type", "entity_id"),
    CONSTRAINT "erp_entity_sync_state_erp_integration_id_fkey" FOREIGN KEY ("erp_integration_id") REFERENCES "public"."erp_integrations" ("id") ON UPDATE NO ACTION ON DELETE CASCADE,
    CONSTRAINT "erp_entity_sync_state_sync_status_check" CHECK (sync_status IN (
        'synced', 'pending_push', 'failed', 'quarantined'
    ))
);

CREATE INDEX IF NOT EXISTS "idx_erp_entity_sync_state_pending"
    ON "public"."erp_entity_sync_state" ("erp_integration_id", "entity_type", "sync_status")
    WHERE sync_status IN ('pending_push', 'failed');

CREATE INDEX IF NOT EXISTS "idx_erp_entity_sync_state_external"
    ON "public"."erp_entity_sync_state" ("erp_integration_id", "entity_type", "external_id")
    WHERE external_id IS NOT NULL;
