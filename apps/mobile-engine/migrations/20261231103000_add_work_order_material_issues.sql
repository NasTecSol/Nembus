-- +goose Up

-- Add work_order_material_issues ledger and allow work_order stock reservations.
ALTER TABLE "public"."stock_reservations" DROP CONSTRAINT IF EXISTS "stock_reservations_reference_type_check";
ALTER TABLE "public"."stock_reservations"
  ADD CONSTRAINT "stock_reservations_reference_type_check"
  CHECK (reference_type IN ('sales_order', 'pos_transaction', 'cart', 'transfer', 'manual', 'work_order'));

CREATE TABLE IF NOT EXISTS "public"."work_order_material_issues" (
  "id" uuid NOT NULL DEFAULT gen_random_uuid(),
  "organization_id" integer NOT NULL,
  "work_order_id" uuid NOT NULL,
  "bom_line_id" uuid NULL,
  "product_id" integer NOT NULL,
  "product_variant_id" integer NULL,
  "store_id" integer NULL,
  "uom_id" integer NULL,
  "quantity_planned" numeric(15,3) NOT NULL DEFAULT 0,
  "quantity_reserved" numeric(15,3) NOT NULL DEFAULT 0,
  "quantity_issued" numeric(15,3) NOT NULL DEFAULT 0,
  "quantity_scrapped" numeric(15,3) NOT NULL DEFAULT 0,
  "unit_cost" numeric(15,4) NULL,
  "total_cost" numeric(15,2) NULL,
  "stock_reservation_id" integer NULL,
  "stock_movement_id" uuid NULL,
  "status" character varying(30) NOT NULL DEFAULT 'planned',
  "issued_at" timestamp NULL,
  "issued_by" integer NULL,
  "notes" text NULL,
  "metadata" jsonb NOT NULL DEFAULT '{}',
  "created_at" timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("id"),
  CONSTRAINT "work_order_material_issues_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations" ("id") ON UPDATE NO ACTION ON DELETE CASCADE,
  CONSTRAINT "work_order_material_issues_work_order_id_fkey" FOREIGN KEY ("work_order_id") REFERENCES "public"."work_orders" ("id") ON UPDATE NO ACTION ON DELETE CASCADE,
  CONSTRAINT "work_order_material_issues_bom_line_id_fkey" FOREIGN KEY ("bom_line_id") REFERENCES "public"."bom_lines" ("id") ON UPDATE NO ACTION ON DELETE SET NULL,
  CONSTRAINT "work_order_material_issues_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "public"."products" ("id") ON UPDATE NO ACTION ON DELETE RESTRICT,
  CONSTRAINT "work_order_material_issues_product_variant_id_fkey" FOREIGN KEY ("product_variant_id") REFERENCES "public"."product_variants" ("id") ON UPDATE NO ACTION ON DELETE SET NULL,
  CONSTRAINT "work_order_material_issues_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "public"."stores" ("id") ON UPDATE NO ACTION ON DELETE SET NULL,
  CONSTRAINT "work_order_material_issues_uom_id_fkey" FOREIGN KEY ("uom_id") REFERENCES "public"."units_of_measure" ("id") ON UPDATE NO ACTION ON DELETE SET NULL,
  CONSTRAINT "work_order_material_issues_stock_reservation_id_fkey" FOREIGN KEY ("stock_reservation_id") REFERENCES "public"."stock_reservations" ("id") ON UPDATE NO ACTION ON DELETE SET NULL,
  CONSTRAINT "work_order_material_issues_stock_movement_id_fkey" FOREIGN KEY ("stock_movement_id") REFERENCES "public"."stock_movements" ("id") ON UPDATE NO ACTION ON DELETE SET NULL,
  CONSTRAINT "work_order_material_issues_issued_by_fkey" FOREIGN KEY ("issued_by") REFERENCES "public"."users" ("id") ON UPDATE NO ACTION ON DELETE SET NULL,
  CONSTRAINT "work_order_material_issues_status_check" CHECK (status IN ('planned', 'reserved', 'partially_issued', 'issued', 'backflushed', 'cancelled')),
  CONSTRAINT "work_order_material_issues_quantity_planned_check" CHECK (quantity_planned >= 0),
  CONSTRAINT "work_order_material_issues_quantity_reserved_check" CHECK (quantity_reserved >= 0),
  CONSTRAINT "work_order_material_issues_quantity_issued_check" CHECK (quantity_issued >= 0),
  CONSTRAINT "work_order_material_issues_quantity_scrapped_check" CHECK (quantity_scrapped >= 0)
);

CREATE INDEX IF NOT EXISTS "idx_wo_material_issues_wo" ON "public"."work_order_material_issues" ("work_order_id", "created_at");
CREATE INDEX IF NOT EXISTS "idx_wo_material_issues_org" ON "public"."work_order_material_issues" ("organization_id", "status");
CREATE INDEX IF NOT EXISTS "idx_wo_material_issues_product" ON "public"."work_order_material_issues" ("organization_id", "product_id");
