-- =====================================================
-- POS TRANSACTIONS
-- =====================================================

CREATE TABLE pos_transactions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id INTEGER NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    cashier_id INTEGER NOT NULL REFERENCES cashiers(id) ON DELETE CASCADE,
    cashier_session_id UUID NOT NULL REFERENCES cashier_sessions(id) ON DELETE CASCADE,
    customer_id UUID REFERENCES customers(id) ON DELETE SET NULL,
    pos_terminal_id INTEGER REFERENCES pos_terminals(id) ON DELETE SET NULL,
    transaction_number VARCHAR(50) UNIQUE NOT NULL,
    transaction_date TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    transaction_type VARCHAR(50),
    subtotal DECIMAL(15,2) DEFAULT 0,
    discount_amount DECIMAL(15,2) DEFAULT 0,
    tax_amount DECIMAL(15,2) DEFAULT 0,
    total_amount DECIMAL(15,2) DEFAULT 0,
    total_cost DECIMAL(15,2) DEFAULT 0,
    amount_paid DECIMAL(15,2) DEFAULT 0,
    change_given DECIMAL(15,2) DEFAULT 0,
    status VARCHAR(50) DEFAULT 'completed',
    price_list_id INTEGER REFERENCES price_lists(id) ON DELETE SET NULL,
    sales_order_id UUID REFERENCES sales_orders_v2(id) ON DELETE SET NULL,
    source_cart_id UUID REFERENCES carts(id) ON DELETE SET NULL,
    voided_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    voided_at TIMESTAMP,
    metadata JSONB DEFAULT '{}',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE pos_transaction_lines (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    transaction_id UUID NOT NULL REFERENCES pos_transactions(id) ON DELETE CASCADE,
    product_id INTEGER REFERENCES products(id) ON DELETE CASCADE,
    product_variant_id INTEGER REFERENCES product_variants(id) ON DELETE SET NULL,
    quantity DECIMAL(15,3) NOT NULL,
    uom_id INTEGER REFERENCES units_of_measure(id) ON DELETE SET NULL,
    unit_price NUMERIC(19,6) NOT NULL,
    discount_amount DECIMAL(15,2) DEFAULT 0,
    tax_amount DECIMAL(15,2) DEFAULT 0,
    subtotal DECIMAL(15,2) NOT NULL,
    line_total DECIMAL(15,2) DEFAULT 0,
    cost_price NUMERIC(19,6) DEFAULT 0,
    line_number INTEGER,
    serial_number VARCHAR(100),
    batch_number VARCHAR(100),
    tax_breakdown JSONB NOT NULL DEFAULT '[]'::jsonb,
    metadata JSONB DEFAULT '{}',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE pos_payments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    transaction_id UUID NOT NULL REFERENCES pos_transactions(id) ON DELETE CASCADE,
    payment_method VARCHAR(50) NOT NULL,
    payment_gateway VARCHAR(50),
    amount DECIMAL(15,2) NOT NULL,
    payment_reference VARCHAR(100),
    reference_number VARCHAR(100),
    status VARCHAR(30) DEFAULT 'completed',
    ecr_reference_id VARCHAR(100) UNIQUE,
    rrn VARCHAR(50),
    auth_code VARCHAR(50),
    tid VARCHAR(50),
    mid VARCHAR(50),
    card_scheme VARCHAR(50),
    masked_pan VARCHAR(30),
    aid VARCHAR(50),
    raw_response JSONB DEFAULT '{}',
    payment_date TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    metadata JSONB DEFAULT '{}',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- =====================================================
-- RESTAURANT MODULE TABLES
-- =====================================================

CREATE TABLE restaurant_tables (
    id                  SERIAL PRIMARY KEY,
    store_id            INTEGER     NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    table_number        VARCHAR(20) NOT NULL,
    table_name          VARCHAR(100),
    section             VARCHAR(50),
    capacity            INTEGER     DEFAULT 4,
    is_active           BOOLEAN     DEFAULT true,
    metadata            JSONB       DEFAULT '{}',
    created_at          TIMESTAMP   DEFAULT CURRENT_TIMESTAMP,
    updated_at          TIMESTAMP   DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(store_id, table_number)
);

CREATE TABLE menu_categories (
    id                  SERIAL PRIMARY KEY,
    store_id            INTEGER     NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    parent_category_id  INTEGER     REFERENCES menu_categories(id) ON DELETE SET NULL,
    name                VARCHAR(255) NOT NULL,
    code                VARCHAR(50)  NOT NULL,
    description         TEXT,
    category_level      INTEGER      DEFAULT 1,
    display_order       INTEGER      DEFAULT 0,
    icon                VARCHAR(100),
    image_url           TEXT,
    is_active           BOOLEAN      DEFAULT true,
    metadata            JSONB        DEFAULT '{}',
    created_at          TIMESTAMP    DEFAULT CURRENT_TIMESTAMP,
    updated_at          TIMESTAMP    DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(store_id, code)
);

CREATE TABLE menu_items (
    id                  SERIAL PRIMARY KEY,
    store_id            INTEGER      NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    menu_category_id    INTEGER      NOT NULL REFERENCES menu_categories(id) ON DELETE CASCADE,
    product_id          INTEGER      REFERENCES products(id) ON DELETE SET NULL,
    product_variant_id  INTEGER      REFERENCES product_variants(id) ON DELETE SET NULL,
    recipe_id           INTEGER,
    name                VARCHAR(255) NOT NULL,
    short_name          VARCHAR(50),
    description         TEXT,
    image_url           TEXT,
    base_price          NUMERIC(19,6) NOT NULL,
    cost_price          NUMERIC(19,6) DEFAULT 0,
    preparation_time_min INTEGER     DEFAULT 0,
    tax_category_id     INTEGER      REFERENCES tax_categories(id) ON DELETE SET NULL,
    is_available        BOOLEAN      DEFAULT true,
    is_active           BOOLEAN      DEFAULT true,
    display_order       INTEGER      DEFAULT 0,
    item_type           VARCHAR(20)  NOT NULL DEFAULT 'standard' CHECK (item_type IN ('standard', 'combo')),
    metadata            JSONB        DEFAULT '{}',
    created_at          TIMESTAMP    DEFAULT CURRENT_TIMESTAMP,
    updated_at          TIMESTAMP    DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE menu_item_modifiers (
    id                  SERIAL PRIMARY KEY,
    menu_item_id        INTEGER     NOT NULL REFERENCES menu_items(id) ON DELETE CASCADE,
    modifier_name       VARCHAR(100) NOT NULL,
    modifier_type       VARCHAR(30)  NOT NULL DEFAULT 'addon',
    price_adjustment    DECIMAL(15,2) DEFAULT 0,
    is_active           BOOLEAN     DEFAULT true,
    display_order       INTEGER     DEFAULT 0,
    metadata            JSONB       DEFAULT '{}',
    created_at          TIMESTAMP   DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE menu_item_combo_components (
    id                      SERIAL PRIMARY KEY,
    parent_menu_item_id    INTEGER     NOT NULL REFERENCES menu_items(id) ON DELETE CASCADE,
    component_menu_item_id INTEGER     NOT NULL REFERENCES menu_items(id) ON DELETE RESTRICT,
    group_name             VARCHAR(100) NOT NULL,
    min_selection          INTEGER     DEFAULT 1,
    max_selection          INTEGER     DEFAULT 1,
    price_adjustment       DECIMAL(15,2) DEFAULT 0.00,
    display_order          INTEGER     DEFAULT 0,
    metadata               JSONB       DEFAULT '{}',
    created_at             TIMESTAMP   DEFAULT CURRENT_TIMESTAMP
);
-- FIX #10 (P1): New menu_modifier_groups table to enforce min/max modifier selections
CREATE TABLE menu_modifier_groups (
    id                 SERIAL PRIMARY KEY,
    store_id           INTEGER NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    name               VARCHAR(100) NOT NULL,
    code               VARCHAR(50)  NOT NULL,
    selection_type     VARCHAR(20) DEFAULT 'optional' CHECK (selection_type IN ('required','optional','multiple')),
    min_selections     INTEGER DEFAULT 0,
    max_selections     INTEGER,
    is_active          BOOLEAN   DEFAULT true,
    display_order      INTEGER   DEFAULT 0,
    metadata           JSONB     DEFAULT '{}',
    created_at         TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at         TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(store_id, code),
    CONSTRAINT chk_modifier_group_selections CHECK (
        min_selections >= 0
        AND (max_selections IS NULL OR max_selections >= min_selections)
    )
);

-- FIX #14 (P1): Central promotion/coupon definition table
CREATE TABLE promotions (
    id                    SERIAL PRIMARY KEY,
    organization_id       INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    code                  VARCHAR(50) NOT NULL,
    name                  VARCHAR(255) NOT NULL,
    description           TEXT,
    promotion_type        VARCHAR(50) NOT NULL CHECK (promotion_type IN ('percentage_discount','fixed_discount','bogo','buy_x_get_y','free_item','bundle_price','points_multiplier','happy_hour','bucket_combo')),
    -- FIX #16: Action metadata for complex rules
    action_metadata       JSONB DEFAULT '{}',
    -- FIX #15: Scheduling
    valid_from            TIMESTAMP,
    valid_to              TIMESTAMP,
    schedule_json         JSONB DEFAULT '{}', -- e.g. {"days":[1,2,3],"start_time":"12:00","end_time":"14:00"}
    -- Applicability
    applies_to            VARCHAR(50) DEFAULT 'all' CHECK (applies_to IN ('all','order','category','product','customer_type','price_list')),
    target_product_ids    INTEGER[] DEFAULT '{}',
    target_category_ids   INTEGER[] DEFAULT '{}',
    -- FIX #17: customer segmentation
    target_customer_types TEXT[]    DEFAULT '{}',
    target_customer_tiers TEXT[]    DEFAULT '{}',
    min_order_amount      DECIMAL(15,2),
    min_quantity          DECIMAL(15,3),
    coupon_code           VARCHAR(50),
    usage_limit           INTEGER,
    usage_count           INTEGER DEFAULT 0,
    usage_per_customer    INTEGER,
    discount_value        DECIMAL(15,4),
    is_stackable          BOOLEAN DEFAULT false,
    is_active             BOOLEAN DEFAULT true,
    store_ids             INTEGER[] DEFAULT '{}',
    created_by            INTEGER REFERENCES users(id) ON DELETE SET NULL,
    metadata              JSONB     DEFAULT '{}',
    created_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(organization_id, code)
);

-- Dedicated restaurant promotion definition table
CREATE TABLE restaurant_promotions (
    id                       SERIAL PRIMARY KEY,
    store_id                 INTEGER NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    code                     VARCHAR(50) NOT NULL,
    name                     VARCHAR(255) NOT NULL,
    description              TEXT,
    promotion_type           VARCHAR(50) NOT NULL CHECK (promotion_type IN ('percentage_discount','fixed_discount','bogo','buy_x_get_y','free_item','bundle_price','points_multiplier','happy_hour','bucket_combo')),
    action_metadata          JSONB DEFAULT '{}',
    valid_from               TIMESTAMP,
    valid_to                 TIMESTAMP,
    schedule_json            JSONB DEFAULT '{}',
    applies_to               VARCHAR(50) DEFAULT 'all' CHECK (applies_to IN ('all','menu_category','menu_item')),
    target_menu_item_ids     INTEGER[] DEFAULT '{}',
    target_menu_category_ids INTEGER[] DEFAULT '{}',
    target_customer_types    TEXT[]    DEFAULT '{}',
    target_customer_tiers    TEXT[]    DEFAULT '{}',
    min_order_amount         DECIMAL(15,2),
    min_quantity             DECIMAL(15,3),
    coupon_code              VARCHAR(50),
    usage_limit              INTEGER,
    usage_count              INTEGER DEFAULT 0,
    usage_per_customer       INTEGER,
    discount_value           DECIMAL(15,4),
    is_stackable             BOOLEAN DEFAULT false,
    is_active                BOOLEAN DEFAULT true,
    created_by               INTEGER REFERENCES users(id) ON DELETE SET NULL,
    metadata                 JSONB     DEFAULT '{}',
    created_at               TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at               TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(store_id, code)
);




CREATE TABLE recipes (
    id                    SERIAL PRIMARY KEY,
    organization_id       INTEGER     NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    recipe_code           VARCHAR(50) NOT NULL,
    recipe_name           VARCHAR(255) NOT NULL,
    description           TEXT,
    finished_product_id   INTEGER     REFERENCES products(id) ON DELETE SET NULL,
    yield_quantity        DECIMAL(15,3) DEFAULT 1,
    yield_uom_id          INTEGER     REFERENCES units_of_measure(id) ON DELETE SET NULL,
    preparation_steps     TEXT,
    preparation_time_min  INTEGER     DEFAULT 0,
    cooking_time_min      INTEGER     DEFAULT 0,
    is_active             BOOLEAN     DEFAULT true,
    metadata              JSONB       DEFAULT '{}',
    created_at            TIMESTAMP   DEFAULT CURRENT_TIMESTAMP,
    updated_at            TIMESTAMP   DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(organization_id, recipe_code)
);

CREATE TABLE recipe_ingredients (
    id                  SERIAL PRIMARY KEY,
    recipe_id           INTEGER      NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
    product_id          INTEGER      NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    product_variant_id  INTEGER      REFERENCES product_variants(id) ON DELETE SET NULL,
    quantity            DECIMAL(15,3) NOT NULL,
    uom_id              INTEGER      REFERENCES units_of_measure(id) ON DELETE SET NULL,
    is_optional         BOOLEAN      DEFAULT false,
    is_byproduct        BOOLEAN      DEFAULT false,
    line_number         INTEGER,
    metadata            JSONB        DEFAULT '{}',
    created_at          TIMESTAMP    DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(recipe_id, product_id, product_variant_id)
);
-- FIX #13 (P1): Combo / meal deal / bundle support
CREATE TABLE combo_bundles (
    id              SERIAL PRIMARY KEY,
    store_id        INTEGER NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    code            VARCHAR(50) NOT NULL,
    name            VARCHAR(255) NOT NULL,
    description     TEXT,
    bundle_price    NUMERIC(19,6) NOT NULL,
    bundle_type     VARCHAR(30) DEFAULT 'fixed' CHECK (bundle_type IN ('fixed','build_your_own','meal_deal','bogo')),
    is_active       BOOLEAN   DEFAULT true,
    valid_from      DATE,
    valid_to        DATE,
    display_order   INTEGER   DEFAULT 0,
    metadata        JSONB     DEFAULT '{}',
    created_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(store_id, code)
);

ALTER TABLE menu_items
    ADD CONSTRAINT fk_menu_items_recipe
    FOREIGN KEY (recipe_id) REFERENCES recipes(id) ON DELETE SET NULL;

-- FIX #11 (P1): New time-based / day-of-week menu availability schedules
CREATE TABLE menu_item_availability_schedules (
    id              SERIAL PRIMARY KEY,
    menu_item_id    INTEGER NOT NULL REFERENCES menu_items(id) ON DELETE CASCADE,
    day_of_week     INTEGER CHECK (day_of_week BETWEEN 0 AND 6), -- 0=Sunday, 6=Saturday; NULL = every day
    start_time      TIME    NOT NULL,
    end_time        TIME    NOT NULL,
    is_active       BOOLEAN   DEFAULT true,
    valid_from      DATE,
    valid_to        DATE,
    metadata        JSONB     DEFAULT '{}',
    created_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT chk_schedule_times CHECK (end_time > start_time)
);    

CREATE TABLE restaurant_carts (
    id                    UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
    cart_number           VARCHAR(50)  UNIQUE,
    organization_id       INTEGER      REFERENCES organizations(id) ON DELETE CASCADE,
    store_id              INTEGER      NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    table_id              INTEGER      REFERENCES restaurant_tables(id) ON DELETE SET NULL,
    order_type            VARCHAR(30)  NOT NULL DEFAULT 'dine_in',
    customer_id           UUID         REFERENCES customers(id) ON DELETE SET NULL,
    guest_identifier      VARCHAR(255),
    guest_name            VARCHAR(255),
    guest_email           VARCHAR(255),
    guest_phone           VARCHAR(50),
    cart_status           cart_status  NOT NULL DEFAULT 'active',
    channel               VARCHAR(50)  DEFAULT 'pos',
    payment_method        VARCHAR(100),
    payment_gateway       VARCHAR(100),
    device_info           JSONB        DEFAULT '{}',
    created_by_user_id    INTEGER      REFERENCES users(id) ON DELETE SET NULL,
    cashier_id            INTEGER      REFERENCES cashiers(id) ON DELETE SET NULL,
    pos_terminal_id       INTEGER      REFERENCES pos_terminals(id) ON DELETE SET NULL,
    kiosk_session_id      UUID,
    subtotal              DECIMAL(15,2) NOT NULL DEFAULT 0.00,
    discount_amount       DECIMAL(15,2) NOT NULL DEFAULT 0.00,
    tax_amount            DECIMAL(15,2) NOT NULL DEFAULT 0.00,
    total_amount          DECIMAL(15,2) NOT NULL DEFAULT 0.00,
    coupon_code           VARCHAR(100),
    discount_code         VARCHAR(100),
    delivery_address      JSONB,
    converted_to_order_id UUID,
    converted_at          TIMESTAMP,
    last_activity_at      TIMESTAMP    DEFAULT CURRENT_TIMESTAMP,
    expires_at            TIMESTAMP,
    notes                 TEXT,
    metadata              JSONB        DEFAULT '{}',
    created_at            TIMESTAMP    DEFAULT CURRENT_TIMESTAMP,
    updated_at            TIMESTAMP    DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE restaurant_cart_items (
    id                        UUID          PRIMARY KEY DEFAULT gen_random_uuid(),
    cart_id                   UUID          NOT NULL REFERENCES restaurant_carts(id) ON DELETE CASCADE,
    organization_id           INTEGER       REFERENCES organizations(id) ON DELETE CASCADE,
    menu_item_id              INTEGER       NOT NULL REFERENCES menu_items(id) ON DELETE RESTRICT,
    quantity                  DECIMAL(15,3) NOT NULL CHECK (quantity > 0),
    unit_price                NUMERIC(19,6) NOT NULL,
    modifiers_snapshot        JSONB         DEFAULT '[]',
    modifiers_total           DECIMAL(15,2) NOT NULL DEFAULT 0.00,
    combo_components_snapshot JSONB         DEFAULT '[]',
    combo_total               DECIMAL(15,2) NOT NULL DEFAULT 0.00,
    discount_amount           DECIMAL(15,2) NOT NULL DEFAULT 0.00,
    tax_category_id           INTEGER       REFERENCES tax_categories(id) ON DELETE SET NULL,
    tax_rate                  DECIMAL(5,2)  DEFAULT 0.00,
    tax_amount                DECIMAL(15,2) NOT NULL DEFAULT 0.00,
    line_total                DECIMAL(15,2) NOT NULL,
    customization_details     JSONB         DEFAULT '{}',
    notes                     TEXT,
    metadata                  JSONB         DEFAULT '{}',
    added_at                  TIMESTAMP     DEFAULT CURRENT_TIMESTAMP,
    updated_at                TIMESTAMP     DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE restaurant_orders (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id       INTEGER      REFERENCES organizations(id) ON DELETE CASCADE,
    store_id              INTEGER      NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    table_id              INTEGER      REFERENCES restaurant_tables(id) ON DELETE SET NULL,
    cashier_id            INTEGER      REFERENCES cashiers(id) ON DELETE SET NULL,
    cashier_session_id    UUID         REFERENCES cashier_sessions(id) ON DELETE SET NULL,
    customer_id           UUID         REFERENCES customers(id) ON DELETE SET NULL,
    pos_terminal_id       INTEGER      REFERENCES pos_terminals(id) ON DELETE SET NULL,
    kiosk_session_id      UUID,
    created_by_user_id    INTEGER      REFERENCES users(id) ON DELETE SET NULL,
    source_cart_id        UUID         REFERENCES restaurant_carts(id) ON DELETE SET NULL,
    order_number          VARCHAR(50)  NOT NULL,
    order_source          VARCHAR(30)  NOT NULL DEFAULT 'counter',
    order_type            VARCHAR(30)  NOT NULL DEFAULT 'dine_in',
    status                VARCHAR(30)  NOT NULL DEFAULT 'pending',
    payment_status        VARCHAR(30)  NOT NULL DEFAULT 'unpaid',
    customer_name         VARCHAR(255),
    customer_email        VARCHAR(255),
    customer_phone        VARCHAR(50),
    delivery_address      JSONB,
    subtotal              DECIMAL(15,2) DEFAULT 0,
    discount_amount       DECIMAL(15,2) DEFAULT 0,
    tax_amount            DECIMAL(15,2) DEFAULT 0,
    total_amount          DECIMAL(15,2) DEFAULT 0,
    amount_paid           DECIMAL(15,2) DEFAULT 0,
    change_given          DECIMAL(15,2) DEFAULT 0,
    coupon_code           VARCHAR(100),
    discount_code         VARCHAR(100),
    notes                 TEXT,
    pos_transaction_id    UUID         REFERENCES pos_transactions(id) ON DELETE SET NULL,
    ordered_at            TIMESTAMP    DEFAULT CURRENT_TIMESTAMP,
    confirmed_at          TIMESTAMP,
    served_at             TIMESTAMP,
    paid_at               TIMESTAMP,
    metadata              JSONB        DEFAULT '{}',
    created_at            TIMESTAMP    DEFAULT CURRENT_TIMESTAMP,
    updated_at            TIMESTAMP    DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(store_id, order_number)
);

CREATE TABLE restaurant_order_items (
    id                        UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id                  UUID          NOT NULL REFERENCES restaurant_orders(id) ON DELETE CASCADE,
    menu_item_id              INTEGER       NOT NULL REFERENCES menu_items(id) ON DELETE CASCADE,
    menu_item_name            VARCHAR(255),
    quantity                  DECIMAL(15,3) NOT NULL DEFAULT 1,
    unit_price                NUMERIC(19,6) NOT NULL,
    modifiers_snapshot        JSONB         DEFAULT '[]',
    modifiers_total           DECIMAL(15,2) DEFAULT 0,
    combo_components_snapshot JSONB         DEFAULT '[]',
    combo_total               DECIMAL(15,2) DEFAULT 0,
    discount_amount           DECIMAL(15,2) DEFAULT 0,
    tax_category_id           INTEGER       REFERENCES tax_categories(id) ON DELETE SET NULL,
    tax_rate                  DECIMAL(5,2)  DEFAULT 0,
    tax_amount                DECIMAL(15,2) DEFAULT 0,
    subtotal                  DECIMAL(15,2) NOT NULL,
    line_total                DECIMAL(15,2) DEFAULT 0,
    line_number               INTEGER,
    notes                     TEXT,
    status                    VARCHAR(30)   DEFAULT 'pending',
    metadata                  JSONB         DEFAULT '{}',
    created_at                TIMESTAMP     DEFAULT CURRENT_TIMESTAMP,
    updated_at                TIMESTAMP     DEFAULT CURRENT_TIMESTAMP
);

-- Kitchen operations are tracked per station task, not only on the parent order.
CREATE TABLE kitchen_stations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id INTEGER NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    code VARCHAR(50) NOT NULL,
    name VARCHAR(120) NOT NULL,
    output_mode VARCHAR(16) NOT NULL DEFAULT 'display'
        CHECK (output_mode IN ('display', 'printer', 'both')),
    output_device_id TEXT,
    is_active BOOLEAN NOT NULL DEFAULT true,
    display_order INTEGER NOT NULL DEFAULT 0,
    metadata JSONB NOT NULL DEFAULT '{}',
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (store_id, code)
);

CREATE TABLE kitchen_station_menu_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id INTEGER NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    station_id UUID NOT NULL REFERENCES kitchen_stations(id) ON DELETE CASCADE,
    menu_item_id INTEGER NOT NULL REFERENCES menu_items(id) ON DELETE CASCADE,
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (station_id, menu_item_id)
);

CREATE TABLE kitchen_station_tasks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id INTEGER NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    order_id UUID NOT NULL REFERENCES restaurant_orders(id) ON DELETE CASCADE,
    order_item_id UUID NOT NULL REFERENCES restaurant_order_items(id) ON DELETE CASCADE,
    station_id UUID NOT NULL REFERENCES kitchen_stations(id) ON DELETE RESTRICT,
    submission_id UUID NOT NULL,
    item_snapshot JSONB NOT NULL DEFAULT '{}',
    quantity DECIMAL(15,3) NOT NULL DEFAULT 1,
    status VARCHAR(20) NOT NULL DEFAULT 'queued'
        CHECK (status IN ('queued', 'preparing', 'ready', 'served', 'cancelled')),
    version INTEGER NOT NULL DEFAULT 1,
    queued_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    started_at TIMESTAMP,
    ready_at TIMESTAMP,
    served_at TIMESTAMP,
    cancelled_at TIMESTAMP,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (order_item_id, station_id, submission_id)
);

CREATE INDEX idx_kitchen_station_tasks_station_status
    ON kitchen_station_tasks (station_id, status, queued_at);
CREATE INDEX idx_kitchen_station_tasks_order
    ON kitchen_station_tasks (order_id, created_at);

CREATE TABLE kitchen_station_task_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id INTEGER NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    task_id UUID NOT NULL REFERENCES kitchen_station_tasks(id) ON DELETE CASCADE,
    from_status VARCHAR(20),
    to_status VARCHAR(20) NOT NULL,
    changed_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    device_id TEXT,
    notes TEXT,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE kitchen_print_jobs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id INTEGER NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    task_id UUID NOT NULL REFERENCES kitchen_station_tasks(id) ON DELETE CASCADE,
    station_id UUID NOT NULL REFERENCES kitchen_stations(id) ON DELETE CASCADE,
    device_id TEXT NOT NULL,
    idempotency_key TEXT NOT NULL UNIQUE,
    payload JSONB NOT NULL,
    status VARCHAR(16) NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'printing', 'printed', 'failed')),
    attempts INTEGER NOT NULL DEFAULT 0,
    last_error TEXT,
    claimed_at TIMESTAMP,
    printed_at TIMESTAMP,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_kitchen_print_jobs_device_status
    ON kitchen_print_jobs (device_id, status, created_at);

-- Preserve the existing store-wide KDS experience for every existing menu item.
INSERT INTO kitchen_stations (store_id, code, name, output_mode)
SELECT s.id, 'GENERAL', 'General Kitchen', 'display'
FROM stores s
ON CONFLICT (store_id, code) DO NOTHING;

INSERT INTO kitchen_station_menu_items (store_id, station_id, menu_item_id)
SELECT mi.store_id, ks.id, mi.id
FROM menu_items mi
JOIN kitchen_stations ks ON ks.store_id = mi.store_id AND ks.code = 'GENERAL'
ON CONFLICT (station_id, menu_item_id) DO NOTHING;

CREATE TABLE restaurant_order_status_history (
    id                  BIGSERIAL PRIMARY KEY,
    restaurant_order_id UUID         NOT NULL REFERENCES restaurant_orders(id) ON DELETE CASCADE,
    store_id            INTEGER      NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    from_status         VARCHAR(30),
    to_status           VARCHAR(30)  NOT NULL,
    reason              VARCHAR(255),
    notes               TEXT,
    changed_by_user_id  INTEGER      REFERENCES users(id) ON DELETE SET NULL,
    metadata            JSONB        DEFAULT '{}',
    changed_at          TIMESTAMP    DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE waste_logs (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id            INTEGER      NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    product_id          INTEGER      REFERENCES products(id) ON DELETE SET NULL,
    menu_item_id        INTEGER      REFERENCES menu_items(id) ON DELETE SET NULL,
    recipe_id           INTEGER      REFERENCES recipes(id) ON DELETE SET NULL,
    waste_source        VARCHAR(30)  NOT NULL DEFAULT 'kitchen',
    quantity            DECIMAL(15,3) NOT NULL,
    uom_id              INTEGER      REFERENCES units_of_measure(id) ON DELETE SET NULL,
    unit_cost           NUMERIC(19,6) DEFAULT 0,
    total_cost          DECIMAL(15,2) DEFAULT 0,
    reason              TEXT,
    logged_by           INTEGER      REFERENCES users(id) ON DELETE SET NULL,
    order_id            UUID         REFERENCES restaurant_orders(id) ON DELETE SET NULL,
    wasted_at           TIMESTAMP    DEFAULT CURRENT_TIMESTAMP,
    metadata            JSONB        DEFAULT '{}',
    created_at          TIMESTAMP    DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE kiosk_sessions (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    pos_terminal_id     INTEGER      NOT NULL REFERENCES pos_terminals(id) ON DELETE CASCADE,
    store_id            INTEGER      NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    session_token       VARCHAR(255) NOT NULL UNIQUE,
    status              VARCHAR(20)  DEFAULT 'active',
    opened_at           TIMESTAMP    DEFAULT CURRENT_TIMESTAMP,
    closed_at           TIMESTAMP,
    metadata            JSONB        DEFAULT '{}',
    created_at          TIMESTAMP    DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE restaurant_carts
    ADD CONSTRAINT fk_restaurant_carts_converted_to_order
    FOREIGN KEY (converted_to_order_id) REFERENCES restaurant_orders(id) ON DELETE SET NULL;

ALTER TABLE restaurant_carts
    ADD CONSTRAINT fk_restaurant_carts_kiosk_session
    FOREIGN KEY (kiosk_session_id) REFERENCES kiosk_sessions(id) ON DELETE SET NULL;

ALTER TABLE restaurant_orders
    ADD CONSTRAINT fk_restaurant_orders_kiosk_session
    FOREIGN KEY (kiosk_session_id) REFERENCES kiosk_sessions(id) ON DELETE SET NULL;

