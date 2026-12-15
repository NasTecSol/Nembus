-- +goose Up
-- Default selling tax for newly created products, scoped to the organization.
ALTER TABLE organizations
    ADD COLUMN IF NOT EXISTS default_tax_category_id INTEGER
    REFERENCES tax_categories(id) ON DELETE SET NULL;

-- Product-scoped axes preserve user-defined variant options independently of
-- the variants currently generated from those options.
CREATE TABLE IF NOT EXISTS product_variant_axes (
    id SERIAL PRIMARY KEY,
    product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    name VARCHAR(100) NOT NULL,
    sort_order INTEGER NOT NULL DEFAULT 0,
    "values" JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (product_id, name)
);

CREATE INDEX IF NOT EXISTS idx_product_variant_axes_product_sort
    ON product_variant_axes (product_id, sort_order, id);
