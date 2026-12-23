-- +goose Up
-- Create "storefront_apps" table
CREATE TABLE IF NOT EXISTS "public"."storefront_apps" (
  "id" serial NOT NULL,
  "tenant_id" uuid NOT NULL,
  "organization_id" integer NOT NULL,
  "name" character varying(255) NOT NULL,
  "api_key_hash" character varying(64) NOT NULL,
  "api_key_prefix" character varying(20) NOT NULL,
  "scopes" text[] NOT NULL DEFAULT ARRAY['catalog:read'::text],
  "allowed_origins" text[] NOT NULL DEFAULT ARRAY[]::text[],
  "is_active" boolean NOT NULL DEFAULT true,
  "last_used_at" timestamp NULL,
  "created_at" timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("id"),
  CONSTRAINT "storefront_apps_api_key_hash_key" UNIQUE ("api_key_hash"),
  CONSTRAINT "storefront_apps_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations" ("id") ON UPDATE NO ACTION ON DELETE CASCADE,
  CONSTRAINT "storefront_apps_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants" ("id") ON UPDATE NO ACTION ON DELETE CASCADE
);
-- Create index "idx_storefront_apps_org" to table: "storefront_apps"
CREATE INDEX IF NOT EXISTS "idx_storefront_apps_org" ON "public"."storefront_apps" ("organization_id");
-- Create index "idx_storefront_apps_tenant" to table: "storefront_apps"
CREATE INDEX IF NOT EXISTS "idx_storefront_apps_tenant" ON "public"."storefront_apps" ("tenant_id", "is_active");
