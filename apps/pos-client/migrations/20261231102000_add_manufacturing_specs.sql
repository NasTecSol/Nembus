-- +goose Up

-- Create "bom_templates" table
CREATE TABLE IF NOT EXISTS "public"."bom_templates" (
  "id" uuid NOT NULL DEFAULT gen_random_uuid(),
  "organization_id" integer NOT NULL,
  "product_id" integer NOT NULL,
  "product_variant_id" integer NULL,
  "code" character varying(100) NOT NULL,
  "name" character varying(255) NOT NULL,
  "version" integer NOT NULL DEFAULT 1,
  "is_default" boolean NOT NULL DEFAULT false,
  "output_quantity" numeric(15,3) NOT NULL DEFAULT 1,
  "output_uom_id" integer NULL,
  "is_active" boolean NOT NULL DEFAULT true,
  "metadata" jsonb NOT NULL DEFAULT '{}',
  "created_by" integer NULL,
  "created_at" timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("id"),
  CONSTRAINT "bom_templates_organization_id_code_version_key" UNIQUE ("organization_id", "code", "version"),
  CONSTRAINT "bom_templates_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "public"."users" ("id") ON UPDATE NO ACTION ON DELETE SET NULL,
  CONSTRAINT "bom_templates_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations" ("id") ON UPDATE NO ACTION ON DELETE CASCADE,
  CONSTRAINT "bom_templates_output_uom_id_fkey" FOREIGN KEY ("output_uom_id") REFERENCES "public"."units_of_measure" ("id") ON UPDATE NO ACTION ON DELETE SET NULL,
  CONSTRAINT "bom_templates_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "public"."products" ("id") ON UPDATE NO ACTION ON DELETE CASCADE,
  CONSTRAINT "bom_templates_product_variant_id_fkey" FOREIGN KEY ("product_variant_id") REFERENCES "public"."product_variants" ("id") ON UPDATE NO ACTION ON DELETE CASCADE,
  CONSTRAINT "bom_templates_output_quantity_check" CHECK (output_quantity > (0)::numeric)
);
-- Create index "idx_bom_templates_default" to table: "bom_templates"
CREATE INDEX IF NOT EXISTS "idx_bom_templates_default" ON "public"."bom_templates" ("organization_id", "product_id", "is_default") WHERE (is_default = true);
-- Create index "idx_bom_templates_product" to table: "bom_templates"
CREATE INDEX IF NOT EXISTS "idx_bom_templates_product" ON "public"."bom_templates" ("organization_id", "product_id", "is_active");
-- Create "bom_lines" table
CREATE TABLE IF NOT EXISTS "public"."bom_lines" (
  "id" uuid NOT NULL DEFAULT gen_random_uuid(),
  "bom_template_id" uuid NOT NULL,
  "organization_id" integer NOT NULL,
  "component_product_id" integer NOT NULL,
  "component_variant_id" integer NULL,
  "quantity" numeric(15,3) NOT NULL,
  "uom_id" integer NULL,
  "scrap_percentage" numeric(5,2) NOT NULL DEFAULT 0,
  "is_optional" boolean NOT NULL DEFAULT false,
  "sort_order" integer NOT NULL DEFAULT 0,
  "metadata" jsonb NOT NULL DEFAULT '{}',
  "created_at" timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("id"),
  CONSTRAINT "bom_lines_bom_template_id_fkey" FOREIGN KEY ("bom_template_id") REFERENCES "public"."bom_templates" ("id") ON UPDATE NO ACTION ON DELETE CASCADE,
  CONSTRAINT "bom_lines_component_product_id_fkey" FOREIGN KEY ("component_product_id") REFERENCES "public"."products" ("id") ON UPDATE NO ACTION ON DELETE RESTRICT,
  CONSTRAINT "bom_lines_component_variant_id_fkey" FOREIGN KEY ("component_variant_id") REFERENCES "public"."product_variants" ("id") ON UPDATE NO ACTION ON DELETE SET NULL,
  CONSTRAINT "bom_lines_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations" ("id") ON UPDATE NO ACTION ON DELETE CASCADE,
  CONSTRAINT "bom_lines_uom_id_fkey" FOREIGN KEY ("uom_id") REFERENCES "public"."units_of_measure" ("id") ON UPDATE NO ACTION ON DELETE SET NULL,
  CONSTRAINT "bom_lines_quantity_check" CHECK (quantity > (0)::numeric)
);
-- Create index "idx_bom_lines_bom" to table: "bom_lines"
CREATE INDEX IF NOT EXISTS "idx_bom_lines_bom" ON "public"."bom_lines" ("bom_template_id", "sort_order");
-- Create index "idx_bom_lines_component" to table: "bom_lines"
CREATE INDEX IF NOT EXISTS "idx_bom_lines_component" ON "public"."bom_lines" ("organization_id", "component_product_id");
-- Create "spec_templates" table
CREATE TABLE IF NOT EXISTS "public"."spec_templates" (
  "id" uuid NOT NULL DEFAULT gen_random_uuid(),
  "organization_id" integer NOT NULL,
  "code" character varying(100) NOT NULL,
  "name" character varying(255) NOT NULL,
  "description" text NULL,
  "schema" jsonb NOT NULL DEFAULT '{"type": "object", "properties": {}}',
  "pricing_rules" jsonb NOT NULL DEFAULT '{}',
  "ui_schema" jsonb NOT NULL DEFAULT '{}',
  "version" integer NOT NULL DEFAULT 1,
  "is_active" boolean NOT NULL DEFAULT true,
  "metadata" jsonb NOT NULL DEFAULT '{}',
  "created_by" integer NULL,
  "created_at" timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("id"),
  CONSTRAINT "spec_templates_organization_id_code_key" UNIQUE ("organization_id", "code"),
  CONSTRAINT "spec_templates_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "public"."users" ("id") ON UPDATE NO ACTION ON DELETE SET NULL,
  CONSTRAINT "spec_templates_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations" ("id") ON UPDATE NO ACTION ON DELETE CASCADE
);
-- Create index "idx_spec_templates_org_active" to table: "spec_templates"
CREATE INDEX IF NOT EXISTS "idx_spec_templates_org_active" ON "public"."spec_templates" ("organization_id", "is_active");
-- Create "customer_spec_profiles" table
CREATE TABLE IF NOT EXISTS "public"."customer_spec_profiles" (
  "id" uuid NOT NULL DEFAULT gen_random_uuid(),
  "organization_id" integer NOT NULL,
  "customer_id" uuid NOT NULL,
  "spec_template_id" uuid NOT NULL,
  "profile_name" character varying(255) NOT NULL DEFAULT 'Default',
  "spec_values" jsonb NOT NULL DEFAULT '{}',
  "is_default" boolean NOT NULL DEFAULT false,
  "metadata" jsonb NOT NULL DEFAULT '{}',
  "created_by" integer NULL,
  "created_at" timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("id"),
  CONSTRAINT "customer_spec_profiles_organization_id_customer_id_spec_tem_key" UNIQUE ("organization_id", "customer_id", "spec_template_id", "profile_name"),
  CONSTRAINT "customer_spec_profiles_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "public"."users" ("id") ON UPDATE NO ACTION ON DELETE SET NULL,
  CONSTRAINT "customer_spec_profiles_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "public"."customers" ("id") ON UPDATE NO ACTION ON DELETE CASCADE,
  CONSTRAINT "customer_spec_profiles_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations" ("id") ON UPDATE NO ACTION ON DELETE CASCADE,
  CONSTRAINT "customer_spec_profiles_spec_template_id_fkey" FOREIGN KEY ("spec_template_id") REFERENCES "public"."spec_templates" ("id") ON UPDATE NO ACTION ON DELETE CASCADE
);
-- Create index "idx_customer_spec_profiles_customer" to table: "customer_spec_profiles"
CREATE INDEX IF NOT EXISTS "idx_customer_spec_profiles_customer" ON "public"."customer_spec_profiles" ("organization_id", "customer_id");
-- Create "product_spec_links" table
CREATE TABLE IF NOT EXISTS "public"."product_spec_links" (
  "id" uuid NOT NULL DEFAULT gen_random_uuid(),
  "organization_id" integer NOT NULL,
  "product_id" integer NOT NULL,
  "product_variant_id" integer NULL,
  "spec_template_id" uuid NOT NULL,
  "addon_service_product_id" integer NULL,
  "is_required" boolean NOT NULL DEFAULT false,
  "is_active" boolean NOT NULL DEFAULT true,
  "sort_order" integer NOT NULL DEFAULT 0,
  "metadata" jsonb NOT NULL DEFAULT '{}',
  "created_at" timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("id"),
  CONSTRAINT "uq_product_spec_links_scope" UNIQUE NULLS NOT DISTINCT ("organization_id", "product_id", "product_variant_id", "spec_template_id"),
  CONSTRAINT "product_spec_links_addon_service_product_id_fkey" FOREIGN KEY ("addon_service_product_id") REFERENCES "public"."products" ("id") ON UPDATE NO ACTION ON DELETE SET NULL,
  CONSTRAINT "product_spec_links_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations" ("id") ON UPDATE NO ACTION ON DELETE CASCADE,
  CONSTRAINT "product_spec_links_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "public"."products" ("id") ON UPDATE NO ACTION ON DELETE CASCADE,
  CONSTRAINT "product_spec_links_product_variant_id_fkey" FOREIGN KEY ("product_variant_id") REFERENCES "public"."product_variants" ("id") ON UPDATE NO ACTION ON DELETE CASCADE,
  CONSTRAINT "product_spec_links_spec_template_id_fkey" FOREIGN KEY ("spec_template_id") REFERENCES "public"."spec_templates" ("id") ON UPDATE NO ACTION ON DELETE CASCADE
);
-- Create index "idx_product_spec_links_product" to table: "product_spec_links"
CREATE INDEX IF NOT EXISTS "idx_product_spec_links_product" ON "public"."product_spec_links" ("organization_id", "product_id", "is_active");
-- Create index "idx_product_spec_links_template" to table: "product_spec_links"
CREATE INDEX IF NOT EXISTS "idx_product_spec_links_template" ON "public"."product_spec_links" ("spec_template_id");
-- Create "work_order_stages" table
CREATE TABLE IF NOT EXISTS "public"."work_order_stages" (
  "id" uuid NOT NULL DEFAULT gen_random_uuid(),
  "organization_id" integer NOT NULL,
  "code" character varying(50) NOT NULL,
  "name" character varying(120) NOT NULL,
  "description" text NULL,
  "sort_order" integer NOT NULL DEFAULT 0,
  "is_initial" boolean NOT NULL DEFAULT false,
  "is_terminal" boolean NOT NULL DEFAULT false,
  "allowed_next" jsonb NOT NULL DEFAULT '[]',
  "default_notify_customer" boolean NOT NULL DEFAULT false,
  "is_active" boolean NOT NULL DEFAULT true,
  "metadata" jsonb NOT NULL DEFAULT '{}',
  "created_at" timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("id"),
  CONSTRAINT "work_order_stages_organization_id_code_key" UNIQUE ("organization_id", "code"),
  CONSTRAINT "work_order_stages_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations" ("id") ON UPDATE NO ACTION ON DELETE CASCADE
);
-- Create index "idx_work_order_stages_org_sort" to table: "work_order_stages"
CREATE INDEX IF NOT EXISTS "idx_work_order_stages_org_sort" ON "public"."work_order_stages" ("organization_id", "sort_order");
-- Create "work_orders" table
CREATE TABLE IF NOT EXISTS "public"."work_orders" (
  "id" uuid NOT NULL DEFAULT gen_random_uuid(),
  "organization_id" integer NOT NULL,
  "store_id" integer NULL,
  "work_order_number" character varying(50) NOT NULL,
  "sales_order_id" uuid NULL,
  "sales_order_line_id" uuid NULL,
  "customer_id" uuid NULL,
  "product_id" integer NOT NULL,
  "product_variant_id" integer NULL,
  "bom_template_id" uuid NULL,
  "spec_template_id" uuid NULL,
  "customer_spec_profile_id" uuid NULL,
  "stage_id" uuid NULL,
  "stage_code" character varying(50) NOT NULL DEFAULT 'queued',
  "status" character varying(30) NOT NULL DEFAULT 'open',
  "quantity" numeric(15,3) NOT NULL DEFAULT 1,
  "uom_id" integer NULL,
  "partner_id" integer NULL,
  "service_po_id" integer NULL,
  "spec_snapshot" jsonb NOT NULL DEFAULT '{}',
  "price_adjustment" numeric(15,2) NOT NULL DEFAULT 0,
  "lead_time_days" integer NULL,
  "due_date" date NULL,
  "started_at" timestamp NULL,
  "completed_at" timestamp NULL,
  "notes" text NULL,
  "metadata" jsonb NOT NULL DEFAULT '{}',
  "created_by" integer NULL,
  "created_at" timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("id"),
  CONSTRAINT "work_orders_work_order_number_key" UNIQUE ("work_order_number"),
  CONSTRAINT "work_orders_bom_template_id_fkey" FOREIGN KEY ("bom_template_id") REFERENCES "public"."bom_templates" ("id") ON UPDATE NO ACTION ON DELETE SET NULL,
  CONSTRAINT "work_orders_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "public"."users" ("id") ON UPDATE NO ACTION ON DELETE SET NULL,
  CONSTRAINT "work_orders_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "public"."customers" ("id") ON UPDATE NO ACTION ON DELETE SET NULL,
  CONSTRAINT "work_orders_customer_spec_profile_id_fkey" FOREIGN KEY ("customer_spec_profile_id") REFERENCES "public"."customer_spec_profiles" ("id") ON UPDATE NO ACTION ON DELETE SET NULL,
  CONSTRAINT "work_orders_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations" ("id") ON UPDATE NO ACTION ON DELETE CASCADE,
  CONSTRAINT "work_orders_partner_id_fkey" FOREIGN KEY ("partner_id") REFERENCES "public"."business_partners" ("id") ON UPDATE NO ACTION ON DELETE SET NULL,
  CONSTRAINT "work_orders_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "public"."products" ("id") ON UPDATE NO ACTION ON DELETE RESTRICT,
  CONSTRAINT "work_orders_product_variant_id_fkey" FOREIGN KEY ("product_variant_id") REFERENCES "public"."product_variants" ("id") ON UPDATE NO ACTION ON DELETE SET NULL,
  CONSTRAINT "work_orders_sales_order_id_fkey" FOREIGN KEY ("sales_order_id") REFERENCES "public"."sales_orders_v2" ("id") ON UPDATE NO ACTION ON DELETE SET NULL,
  CONSTRAINT "work_orders_sales_order_line_id_fkey" FOREIGN KEY ("sales_order_line_id") REFERENCES "public"."sales_order_lines_v2" ("id") ON UPDATE NO ACTION ON DELETE SET NULL,
  CONSTRAINT "work_orders_service_po_id_fkey" FOREIGN KEY ("service_po_id") REFERENCES "public"."purchase_orders" ("id") ON UPDATE NO ACTION ON DELETE SET NULL,
  CONSTRAINT "work_orders_spec_template_id_fkey" FOREIGN KEY ("spec_template_id") REFERENCES "public"."spec_templates" ("id") ON UPDATE NO ACTION ON DELETE SET NULL,
  CONSTRAINT "work_orders_stage_id_fkey" FOREIGN KEY ("stage_id") REFERENCES "public"."work_order_stages" ("id") ON UPDATE NO ACTION ON DELETE SET NULL,
  CONSTRAINT "work_orders_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "public"."stores" ("id") ON UPDATE NO ACTION ON DELETE SET NULL,
  CONSTRAINT "work_orders_uom_id_fkey" FOREIGN KEY ("uom_id") REFERENCES "public"."units_of_measure" ("id") ON UPDATE NO ACTION ON DELETE SET NULL,
  CONSTRAINT "work_orders_quantity_check" CHECK (quantity > (0)::numeric),
  CONSTRAINT "work_orders_status_check" CHECK ((status)::text = ANY ((ARRAY['draft'::character varying, 'open'::character varying, 'in_progress'::character varying, 'completed'::character varying, 'cancelled'::character varying, 'on_hold'::character varying])::text[]))
);
-- Create index "idx_work_orders_open" to table: "work_orders"
CREATE INDEX IF NOT EXISTS "idx_work_orders_open" ON "public"."work_orders" ("organization_id", "created_at" DESC) WHERE ((status)::text = ANY ((ARRAY['draft'::character varying, 'open'::character varying, 'in_progress'::character varying, 'on_hold'::character varying])::text[]));
-- Create index "idx_work_orders_org_status" to table: "work_orders"
CREATE INDEX IF NOT EXISTS "idx_work_orders_org_status" ON "public"."work_orders" ("organization_id", "status", "stage_code");
-- Create index "idx_work_orders_partner" to table: "work_orders"
CREATE INDEX IF NOT EXISTS "idx_work_orders_partner" ON "public"."work_orders" ("organization_id", "partner_id");
-- Create index "idx_work_orders_sales_order" to table: "work_orders"
CREATE INDEX IF NOT EXISTS "idx_work_orders_sales_order" ON "public"."work_orders" ("sales_order_id");
-- Create index "idx_work_orders_sales_order_line" to table: "work_orders"
CREATE INDEX IF NOT EXISTS "idx_work_orders_sales_order_line" ON "public"."work_orders" ("sales_order_line_id");
-- Create index "idx_work_orders_service_po" to table: "work_orders"
CREATE INDEX IF NOT EXISTS "idx_work_orders_service_po" ON "public"."work_orders" ("service_po_id");
-- Create "work_order_stage_history" table
CREATE TABLE IF NOT EXISTS "public"."work_order_stage_history" (
  "id" bigserial NOT NULL,
  "organization_id" integer NOT NULL,
  "work_order_id" uuid NOT NULL,
  "from_stage_id" uuid NULL,
  "to_stage_id" uuid NULL,
  "from_stage_code" character varying(50) NULL,
  "to_stage_code" character varying(50) NOT NULL,
  "from_status" character varying(30) NULL,
  "to_status" character varying(30) NOT NULL,
  "notes" text NULL,
  "notify_customer" boolean NOT NULL DEFAULT false,
  "changed_by" integer NULL,
  "changed_at" timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "metadata" jsonb NOT NULL DEFAULT '{}',
  "created_at" timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("id"),
  CONSTRAINT "work_order_stage_history_changed_by_fkey" FOREIGN KEY ("changed_by") REFERENCES "public"."users" ("id") ON UPDATE NO ACTION ON DELETE SET NULL,
  CONSTRAINT "work_order_stage_history_from_stage_id_fkey" FOREIGN KEY ("from_stage_id") REFERENCES "public"."work_order_stages" ("id") ON UPDATE NO ACTION ON DELETE SET NULL,
  CONSTRAINT "work_order_stage_history_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations" ("id") ON UPDATE NO ACTION ON DELETE CASCADE,
  CONSTRAINT "work_order_stage_history_to_stage_id_fkey" FOREIGN KEY ("to_stage_id") REFERENCES "public"."work_order_stages" ("id") ON UPDATE NO ACTION ON DELETE SET NULL,
  CONSTRAINT "work_order_stage_history_work_order_id_fkey" FOREIGN KEY ("work_order_id") REFERENCES "public"."work_orders" ("id") ON UPDATE NO ACTION ON DELETE CASCADE
);
-- Create index "idx_wo_stage_history_org_changed" to table: "work_order_stage_history"
CREATE INDEX IF NOT EXISTS "idx_wo_stage_history_org_changed" ON "public"."work_order_stage_history" ("organization_id", "changed_at" DESC);
-- Create index "idx_wo_stage_history_work_order" to table: "work_order_stage_history"
CREATE INDEX IF NOT EXISTS "idx_wo_stage_history_work_order" ON "public"."work_order_stage_history" ("work_order_id", "changed_at" DESC);
