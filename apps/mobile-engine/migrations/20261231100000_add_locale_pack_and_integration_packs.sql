-- +goose Up

-- Add LocalePack, fiscal/payment-method, compound-tax, integration-pack
-- entitlement, and low-stock threshold foundation.
-- Layered strictly after 20261225130000_products_insert_change_log_trigger.sql.

-- organizations: fiscal/locale metadata + opt-in integration packs
ALTER TABLE "public"."organizations"
  ADD COLUMN IF NOT EXISTS "default_currency" character varying(3) NULL DEFAULT 'SAR',
  ADD COLUMN IF NOT EXISTS "country_code" character varying(2) NULL,
  ADD COLUMN IF NOT EXISTS "timezone" character varying(64) NULL DEFAULT 'UTC',
  ADD COLUMN IF NOT EXISTS "fiscal_year_start_month" smallint NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS "locale_pack_version" character varying(64) NULL,
  ADD COLUMN IF NOT EXISTS "enabled_integrations" jsonb NOT NULL DEFAULT '[]'::jsonb;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'organizations_fiscal_year_start_month_check'
  ) THEN
    ALTER TABLE "public"."organizations"
      ADD CONSTRAINT "organizations_fiscal_year_start_month_check"
      CHECK ((fiscal_year_start_month >= 1) AND (fiscal_year_start_month <= 12));
  END IF;
END $$;

-- stock threshold support for Low-Stock Alerts
ALTER TABLE "public"."products"
  ADD COLUMN IF NOT EXISTS "reorder_level" numeric(15,3) NULL;
ALTER TABLE "public"."inventory_stock"
  ADD COLUMN IF NOT EXISTS "min_stock_level" numeric(15,3) NULL;

-- chart_of_accounts: semantic role key, multilingual labels, provenance
ALTER TABLE "public"."chart_of_accounts"
  ADD COLUMN IF NOT EXISTS "name_ar" character varying(255) NULL,
  ADD COLUMN IF NOT EXISTS "labels" jsonb NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS "system_role_key" character varying(100) NULL,
  ADD COLUMN IF NOT EXISTS "catalog_origin" character varying(50) NULL,
  ADD COLUMN IF NOT EXISTS "content_hash" character varying(128) NULL,
  ADD COLUMN IF NOT EXISTS "is_customized" boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "metadata" jsonb NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS "updated_at" timestamp NULL DEFAULT CURRENT_TIMESTAMP;
CREATE INDEX IF NOT EXISTS "idx_chart_of_accounts_org_role" ON "public"."chart_of_accounts" ("organization_id", "system_role_key");

-- tax_categories: GL/compliance/provenance/compound metadata
ALTER TABLE "public"."tax_categories"
  ADD COLUMN IF NOT EXISTS "gl_account_id" integer NULL,
  ADD COLUMN IF NOT EXISTS "gl_role_key" character varying(100) NULL,
  ADD COLUMN IF NOT EXISTS "compliance_code" character varying(50) NULL,
  ADD COLUMN IF NOT EXISTS "exemption_reason_code" character varying(100) NULL,
  ADD COLUMN IF NOT EXISTS "exemption_reason_text" text NULL,
  ADD COLUMN IF NOT EXISTS "is_compound" boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "catalog_origin" character varying(50) NULL,
  ADD COLUMN IF NOT EXISTS "content_hash" character varying(128) NULL,
  ADD COLUMN IF NOT EXISTS "is_customized" boolean NOT NULL DEFAULT false;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'fk_tax_categories_gl_account'
  ) THEN
    ALTER TABLE "public"."tax_categories"
      ADD CONSTRAINT "fk_tax_categories_gl_account"
      FOREIGN KEY ("gl_account_id") REFERENCES "public"."chart_of_accounts" ("id")
      ON UPDATE NO ACTION ON DELETE SET NULL;
  END IF;
END $$;

-- tax_category_components: parallel stacked tax components
CREATE TABLE IF NOT EXISTS "public"."tax_category_components" (
  "id" serial NOT NULL,
  "tax_category_id" integer NOT NULL,
  "code" character varying(50) NOT NULL,
  "name" character varying(100) NOT NULL,
  "name_ar" character varying(255) NULL,
  "rate" numeric(7,4) NOT NULL,
  "sequence" integer NOT NULL DEFAULT 1,
  "is_inclusive" boolean NOT NULL DEFAULT false,
  "applies_on" character varying(30) NOT NULL DEFAULT 'base',
  "gl_account_id" integer NULL,
  "gl_role_key" character varying(100) NULL,
  "compliance_code" character varying(50) NULL,
  "exemption_reason_code" character varying(100) NULL,
  "is_active" boolean NOT NULL DEFAULT true,
  "metadata" jsonb NULL DEFAULT '{}',
  "created_at" timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("id"),
  CONSTRAINT "tax_category_components_tax_category_id_code_key" UNIQUE ("tax_category_id", "code"),
  CONSTRAINT "tax_category_components_applies_on_check" CHECK ((applies_on)::text = ANY ((ARRAY['base'::character varying, 'base_plus_previous'::character varying])::text[])),
  CONSTRAINT "tax_category_components_tax_category_id_fkey" FOREIGN KEY ("tax_category_id") REFERENCES "public"."tax_categories" ("id") ON UPDATE NO ACTION ON DELETE CASCADE,
  CONSTRAINT "tax_category_components_gl_account_id_fkey" FOREIGN KEY ("gl_account_id") REFERENCES "public"."chart_of_accounts" ("id") ON UPDATE NO ACTION ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS "idx_tax_category_components_category" ON "public"."tax_category_components" ("tax_category_id");

-- tenant_fiscal_config: lightweight regime router
CREATE TABLE IF NOT EXISTS "public"."tenant_fiscal_config" (
  "id" serial NOT NULL,
  "organization_id" integer NOT NULL,
  "country_code" character varying(2) NOT NULL,
  "fiscal_regime" character varying(50) NOT NULL,
  "regime_config" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "is_active" boolean NOT NULL DEFAULT true,
  "catalog_origin" character varying(50) NULL,
  "content_hash" character varying(128) NULL,
  "is_customized" boolean NOT NULL DEFAULT false,
  "created_at" timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("id"),
  CONSTRAINT "tenant_fiscal_config_organization_id_fiscal_regime_key" UNIQUE ("organization_id", "fiscal_regime"),
  CONSTRAINT "tenant_fiscal_config_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations" ("id") ON UPDATE NO ACTION ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS "idx_tenant_fiscal_config_org_country" ON "public"."tenant_fiscal_config" ("organization_id", "country_code");

-- tenant_payment_methods: instrument/gateway + clearing role wiring
CREATE TABLE IF NOT EXISTS "public"."tenant_payment_methods" (
  "id" serial NOT NULL,
  "organization_id" integer NOT NULL,
  "code" character varying(50) NOT NULL,
  "name" character varying(100) NOT NULL,
  "name_ar" character varying(255) NULL,
  "labels" jsonb NULL DEFAULT '{}'::jsonb,
  "method_kind" character varying(20) NOT NULL,
  "provider" character varying(50) NULL,
  "clearing_account_id" integer NULL,
  "clearing_role_key" character varying(100) NULL,
  "is_gateway" boolean NOT NULL DEFAULT false,
  "is_enabled" boolean NOT NULL DEFAULT false,
  "is_active" boolean NOT NULL DEFAULT true,
  "display_order" integer NOT NULL DEFAULT 0,
  "config" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "catalog_origin" character varying(50) NULL,
  "content_hash" character varying(128) NULL,
  "is_customized" boolean NOT NULL DEFAULT false,
  "metadata" jsonb NULL DEFAULT '{}'::jsonb,
  "created_at" timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("id"),
  CONSTRAINT "tenant_payment_methods_organization_id_code_key" UNIQUE ("organization_id", "code"),
  CONSTRAINT "tenant_payment_methods_method_kind_check" CHECK ((method_kind)::text = ANY ((ARRAY['instrument'::character varying, 'gateway'::character varying])::text[])),
  CONSTRAINT "tenant_payment_methods_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations" ("id") ON UPDATE NO ACTION ON DELETE CASCADE,
  CONSTRAINT "tenant_payment_methods_clearing_account_id_fkey" FOREIGN KEY ("clearing_account_id") REFERENCES "public"."chart_of_accounts" ("id") ON UPDATE NO ACTION ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS "idx_tenant_payment_methods_org_kind" ON "public"."tenant_payment_methods" ("organization_id", "method_kind", "is_enabled");

-- Immutable per-line tax breakdown (sales/POS/invoice/purchasing)
ALTER TABLE "public"."sales_order_lines_v2" ADD COLUMN IF NOT EXISTS "tax_breakdown" jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE "public"."sales_order_lines" ADD COLUMN IF NOT EXISTS "tax_breakdown" jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE "public"."pos_transaction_lines" ADD COLUMN IF NOT EXISTS "tax_breakdown" jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE "public"."invoice_lines" ADD COLUMN IF NOT EXISTS "tax_breakdown" jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE "public"."purchase_order_lines" ADD COLUMN IF NOT EXISTS "tax_breakdown" jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE "public"."quote_lines" ADD COLUMN IF NOT EXISTS "tax_breakdown" jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE "public"."sales_return_lines" ADD COLUMN IF NOT EXISTS "tax_breakdown" jsonb NOT NULL DEFAULT '[]'::jsonb;

-- Seed PKR (idempotent)
INSERT INTO currencies (code, name, symbol, decimal_places, is_active)
VALUES ('PKR', 'Pakistani Rupee', '₨', 2, true)
ON CONFLICT(code) DO NOTHING;
