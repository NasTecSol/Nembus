-- +goose Up

-- Add SAP Integration Control Plane.
-- Strictly opt-in: seeded only for tenants provisioned with SAP IntegrationPack.
-- Per-entity sync scope matrix, agent pairing/heartbeat, quarantine resolution.

CREATE TABLE IF NOT EXISTS "public"."sap_sync_scope_matrix" (
  "id" serial NOT NULL,
  "organization_id" integer NOT NULL,
  "entity_domain" character varying(50) NOT NULL,
  "direction" character varying(30) NOT NULL DEFAULT 'disabled',
  "mode" character varying(20) NOT NULL DEFAULT 'staging',
  "quarantine_policy" character varying(30) NOT NULL DEFAULT 'quarantine_on_error',
  "is_enabled" boolean NOT NULL DEFAULT false,
  "auto_post" boolean NOT NULL DEFAULT false,
  "approval_required" boolean NOT NULL DEFAULT false,
  "metadata" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "catalog_origin" character varying(50) NULL,
  "content_hash" character varying(128) NULL,
  "is_customized" boolean NOT NULL DEFAULT false,
  "created_at" timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("id"),
  CONSTRAINT "uq_sap_sync_scope_org_domain" UNIQUE ("organization_id", "entity_domain"),
  CONSTRAINT "chk_sap_sync_scope_direction" CHECK (direction IN ('sap_to_nembus','nembus_to_sap','bidirectional','disabled')),
  CONSTRAINT "chk_sap_sync_scope_mode" CHECK (mode IN ('staging','auto_post')),
  CONSTRAINT "chk_sap_sync_scope_quarantine" CHECK (quarantine_policy IN ('quarantine_on_error','reject','allow')),
  CONSTRAINT "sap_sync_scope_matrix_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations" ("id") ON UPDATE NO ACTION ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS "idx_sap_sync_scope_org" ON "public"."sap_sync_scope_matrix" ("organization_id");
CREATE INDEX IF NOT EXISTS "idx_sap_sync_scope_org_enabled" ON "public"."sap_sync_scope_matrix" ("organization_id", "is_enabled");

CREATE TABLE IF NOT EXISTS "public"."sap_agent_pairings" (
  "id" serial NOT NULL,
  "organization_id" integer NOT NULL,
  "agent_id" character varying(100) NOT NULL,
  "agent_name" character varying(255) NULL,
  "api_key_hash" text NOT NULL,
  "api_key_hint" character varying(16) NULL,
  "status" character varying(20) NOT NULL DEFAULT 'active',
  "last_seen_at" timestamp NULL,
  "last_manifest_at" timestamp NULL,
  "metadata" jsonb NOT NULL DEFAULT '{}',
  "created_at" timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("id"),
  CONSTRAINT "uq_sap_agent_pairing_org_agent" UNIQUE ("organization_id", "agent_id"),
  CONSTRAINT "chk_sap_agent_pairing_status" CHECK (status IN ('active','revoked')),
  CONSTRAINT "sap_agent_pairings_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations" ("id") ON UPDATE NO ACTION ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS "idx_sap_agent_pairings_org" ON "public"."sap_agent_pairings" ("organization_id");

CREATE TABLE IF NOT EXISTS "public"."sap_agent_heartbeats" (
  "id" bigserial NOT NULL,
  "organization_id" integer NOT NULL,
  "agent_id" character varying(100) NOT NULL,
  "status" character varying(30) NOT NULL DEFAULT 'unknown',
  "agent_version" character varying(50) NULL,
  "hostname" character varying(255) NULL,
  "last_error" text NULL,
  "queue_depth" integer NOT NULL DEFAULT 0,
  "details" jsonb NOT NULL DEFAULT '{}',
  "reported_at" timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "created_at" timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("id"),
  CONSTRAINT "sap_agent_heartbeats_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations" ("id") ON UPDATE NO ACTION ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS "idx_sap_agent_heartbeats_org_agent_time" ON "public"."sap_agent_heartbeats" ("organization_id", "agent_id", "reported_at" DESC);

CREATE TABLE IF NOT EXISTS "public"."sap_quarantine_events" (
  "id" bigserial NOT NULL,
  "organization_id" integer NOT NULL,
  "entity_domain" character varying(50) NOT NULL,
  "source_ref" character varying(255) NULL,
  "batch_id" character varying(100) NULL,
  "status" character varying(30) NOT NULL DEFAULT 'quarantined',
  "severity" character varying(20) NOT NULL DEFAULT 'error',
  "error_message" text NULL,
  "payload" jsonb NOT NULL DEFAULT '{}',
  "resolution_note" text NULL,
  "resolved_by" integer NULL,
  "resolved_at" timestamp NULL,
  "created_at" timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("id"),
  CONSTRAINT "sap_quarantine_events_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations" ("id") ON UPDATE NO ACTION ON DELETE CASCADE,
  CONSTRAINT "sap_quarantine_events_resolved_by_fkey" FOREIGN KEY ("resolved_by") REFERENCES "public"."users" ("id") ON UPDATE NO ACTION ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS "idx_sap_quarantine_org_status" ON "public"."sap_quarantine_events" ("organization_id", "status", "created_at" DESC);
CREATE INDEX IF NOT EXISTS "idx_sap_quarantine_org_domain" ON "public"."sap_quarantine_events" ("organization_id", "entity_domain", "created_at" DESC);
