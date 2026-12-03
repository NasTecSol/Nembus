package main

import (
	"database/sql"
	"encoding/json"
	"path/filepath"
	"testing"

	_ "github.com/mattn/go-sqlite3"
)

func setupTestOfflineSQLite(t *testing.T) string {
	t.Helper()
	dbPath := filepath.Join(t.TempDir(), "test_nembus_offline.db")
	db, err := sql.Open("sqlite3", dbPath)
	if err != nil {
		t.Fatalf("failed to open sqlite: %v", err)
	}
	defer db.Close()

	// Seed minimal base tables mimicking an existing mobile SQLite DB (including legacy NOT NULL product_id on pos_transaction_lines to verify auto-migration!)
	schema := `
	CREATE TABLE organizations (id INTEGER PRIMARY KEY, name TEXT);
	CREATE TABLE stores (id INTEGER PRIMARY KEY, organization_id INTEGER, name TEXT, store_type TEXT);
	CREATE TABLE users (id INTEGER PRIMARY KEY, username TEXT, first_name TEXT, last_name TEXT);
	CREATE TABLE cashiers (id INTEGER PRIMARY KEY, user_id INTEGER, store_id INTEGER, cashier_code TEXT);
	CREATE TABLE pos_terminals (id INTEGER PRIMARY KEY, store_id INTEGER, terminal_name TEXT);
	CREATE TABLE cashier_sessions (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		cashier_id INTEGER,
		pos_terminal_id INTEGER,
		session_number TEXT,
		opening_balance DECIMAL(15,2) DEFAULT 0,
		expected_balance DECIMAL(15,2) DEFAULT 0,
		status TEXT DEFAULT 'open',
		updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
	);
	CREATE TABLE customers (id INTEGER PRIMARY KEY, name TEXT, email TEXT, phone TEXT);
	CREATE TABLE products (id INTEGER PRIMARY KEY, name TEXT, sku TEXT);
	CREATE TABLE product_barcodes (id INTEGER PRIMARY KEY, product_id INTEGER, barcode TEXT, is_primary BOOLEAN);
	CREATE TABLE tax_categories (id INTEGER PRIMARY KEY, name TEXT, code TEXT, tax_rate DECIMAL(5,2), is_inclusive BOOLEAN DEFAULT 0, is_active BOOLEAN DEFAULT 1);
	CREATE TABLE pos_transactions (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		store_id INTEGER NOT NULL,
		cashier_id INTEGER NOT NULL,
		cashier_session_id INTEGER NOT NULL,
		customer_id INTEGER,
		pos_terminal_id INTEGER,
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
		price_list_id INTEGER,
		sales_order_id TEXT,
		source_cart_id TEXT,
		voided_by INTEGER,
		voided_at TIMESTAMP,
		metadata TEXT DEFAULT '{}',
		created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
	);
	CREATE TABLE pos_transaction_lines (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		transaction_id INTEGER NOT NULL,
		product_id INTEGER NOT NULL,
		product_variant_id INTEGER,
		quantity DECIMAL(15,3) NOT NULL,
		uom_id INTEGER,
		unit_price DECIMAL(15,4) NOT NULL,
		discount_amount DECIMAL(15,2) DEFAULT 0,
		tax_amount DECIMAL(15,2) DEFAULT 0,
		subtotal DECIMAL(15,2) NOT NULL,
		line_total DECIMAL(15,2) DEFAULT 0,
		cost_price DECIMAL(15,2) DEFAULT 0,
		line_number INTEGER,
		serial_number VARCHAR(100),
		batch_number VARCHAR(100),
		metadata TEXT DEFAULT '{}',
		created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
	);
	CREATE TABLE pos_payments (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		transaction_id INTEGER NOT NULL,
		payment_method VARCHAR(50) NOT NULL,
		payment_gateway VARCHAR(50),
		amount DECIMAL(15,2) NOT NULL,
		payment_reference VARCHAR(100),
		reference_number VARCHAR(100),
		payment_date TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
		metadata TEXT DEFAULT '{}',
		created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
	);
	CREATE TABLE restaurant_tables (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		store_id INTEGER NOT NULL,
		table_number VARCHAR(20) NOT NULL,
		table_name VARCHAR(100),
		section VARCHAR(50),
		capacity INTEGER DEFAULT 4,
		is_active BOOLEAN DEFAULT 1,
		metadata TEXT DEFAULT '{}',
		created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
		updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
	);
	CREATE TABLE menu_categories (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		store_id INTEGER NOT NULL,
		name VARCHAR(255) NOT NULL,
		code VARCHAR(50) NOT NULL,
		description TEXT,
		display_order INTEGER DEFAULT 0,
		image_url TEXT,
		is_active BOOLEAN DEFAULT 1
	);
	CREATE TABLE menu_items (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		store_id INTEGER NOT NULL,
		menu_category_id INTEGER NOT NULL,
		product_id INTEGER,
		recipe_id INTEGER,
		name VARCHAR(255) NOT NULL,
		short_name VARCHAR(50),
		description TEXT,
		image_url TEXT,
		base_price DECIMAL(15,2) NOT NULL,
		cost_price DECIMAL(15,2) DEFAULT 0,
		preparation_time_min INTEGER DEFAULT 10,
		tax_category_id INTEGER,
		is_available BOOLEAN DEFAULT 1,
		is_active BOOLEAN DEFAULT 1,
		display_order INTEGER DEFAULT 0,
		metadata TEXT DEFAULT '{}'
	);
	CREATE TABLE menu_item_modifiers (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		menu_item_id INTEGER NOT NULL,
		modifier_name VARCHAR(100) NOT NULL,
		modifier_type VARCHAR(30) DEFAULT 'addon',
		price_adjustment DECIMAL(15,2) DEFAULT 0,
		is_active BOOLEAN DEFAULT 1,
		display_order INTEGER DEFAULT 0
	);
	CREATE TABLE restaurant_orders (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		store_id INTEGER NOT NULL,
		table_id INTEGER,
		cashier_id INTEGER,
		cashier_session_id INTEGER,
		customer_id INTEGER,
		order_number VARCHAR(50) NOT NULL,
		order_source VARCHAR(30) NOT NULL DEFAULT 'counter',
		status VARCHAR(30) NOT NULL DEFAULT 'pending',
		subtotal DECIMAL(15,2) DEFAULT 0,
		discount_amount DECIMAL(15,2) DEFAULT 0,
		tax_amount DECIMAL(15,2) DEFAULT 0,
		total_amount DECIMAL(15,2) DEFAULT 0,
		amount_paid DECIMAL(15,2) DEFAULT 0,
		change_given DECIMAL(15,2) DEFAULT 0,
		notes TEXT,
		pos_transaction_id INTEGER,
		ordered_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
		confirmed_at TIMESTAMP,
		served_at TIMESTAMP,
		paid_at TIMESTAMP,
		metadata TEXT DEFAULT '{}',
		created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
		updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
	);
	CREATE TABLE restaurant_order_items (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		order_id INTEGER NOT NULL,
		menu_item_id INTEGER NOT NULL,
		quantity DECIMAL(15,3) NOT NULL DEFAULT 1,
		unit_price DECIMAL(15,4) NOT NULL,
		modifiers_snapshot TEXT DEFAULT '[]',
		modifiers_total DECIMAL(15,2) DEFAULT 0,
		discount_amount DECIMAL(15,2) DEFAULT 0,
		tax_amount DECIMAL(15,2) DEFAULT 0,
		subtotal DECIMAL(15,2) NOT NULL,
		line_number INTEGER,
		notes TEXT,
		status VARCHAR(30) DEFAULT 'pending',
		metadata TEXT DEFAULT '{}',
		created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
		updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
	);
	CREATE TABLE promotions (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		organization_id INTEGER NOT NULL,
		code VARCHAR(50) NOT NULL,
		name VARCHAR(255) NOT NULL,
		description TEXT,
		promotion_type VARCHAR(50) NOT NULL,
		action_metadata TEXT DEFAULT '{}',
		valid_from TIMESTAMP,
		valid_to TIMESTAMP,
		applies_to VARCHAR(50) DEFAULT 'all',
		target_product_ids TEXT DEFAULT '{}',
		target_category_ids TEXT DEFAULT '{}',
		min_order_amount DECIMAL(15,2),
		coupon_code VARCHAR(50),
		usage_limit INTEGER,
		usage_count INTEGER DEFAULT 0,
		discount_value DECIMAL(15,4),
		is_active BOOLEAN DEFAULT 1
	);
	CREATE TABLE sync_queue (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		entity_type VARCHAR(50) NOT NULL,
		entity_id TEXT NOT NULL,
		action VARCHAR(20) NOT NULL,
		payload TEXT NOT NULL,
		status VARCHAR(20) DEFAULT 'pending',
		priority INTEGER DEFAULT 0,
		correlation_id VARCHAR(100),
		max_retries INTEGER DEFAULT 5,
		retry_count INTEGER DEFAULT 0,
		last_error TEXT,
		created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
		synced_at TIMESTAMP
	);
	`
	if _, err := db.Exec(schema); err != nil {
		t.Fatalf("failed to create base schema: %v", err)
	}

	// Ensure schema auto-upgrade runs cleanly
	ensureRestaurantSQLiteSchema(db)

	seed := `
	INSERT INTO organizations (id, name) VALUES (1, 'Nembus Food Group');
	INSERT INTO stores (id, organization_id, name, store_type) VALUES (6, 1, 'Nembus Bistro', 'restaurant');
	INSERT INTO users (id, username, first_name, last_name) VALUES (1, 'cashier1', 'Ali', 'Hassan'), (2, 'waiter1', 'Omar', 'Waiter');
	INSERT INTO cashiers (id, user_id, store_id, cashier_code) VALUES (1, 1, 6, 'CASH-01');
	INSERT INTO pos_terminals (id, store_id, terminal_name) VALUES (8, 6, 'POS-08');
	INSERT INTO cashier_sessions (id, cashier_id, pos_terminal_id, session_number, opening_balance, expected_balance, status)
	VALUES (1, 1, 8, 'SES-001', 100.00, 100.00, 'open');
	INSERT INTO customers (id, name, email, phone) VALUES (1, 'Walk-in Guest', 'guest@example.com', '0500000000');
	INSERT INTO tax_categories (id, name, code, tax_rate, is_inclusive, is_active) VALUES (1, 'VAT 15%', 'VAT15', 15.0, 0, 1);

	INSERT INTO restaurant_tables (id, store_id, table_number, table_name, section, capacity, is_active)
	VALUES (1, 6, 'T1', 'Table 1', 'Indoor', 4, 1);

	INSERT INTO menu_categories (id, store_id, name, code, display_order)
	VALUES (1, 6, 'Pizzas', 'PIZZA', 1), (2, 6, 'Sides & Drinks', 'SIDES', 2), (3, 6, 'Combos', 'COMBOS', 3);

	INSERT INTO menu_items (id, store_id, menu_category_id, name, base_price, cost_price, tax_category_id, item_type)
	VALUES
		(10, 6, 1, 'Margherita Pizza', 12.00, 4.00, NULL, 'standard'),
		(11, 6, 2, 'French Fries', 5.00, 1.50, NULL, 'standard'),
		(12, 6, 2, 'Cold Drink / Soft Drink', 3.00, 0.80, NULL, 'standard'),
		(13, 6, 3, 'Family Feast Deal', 22.00, 7.00, NULL, 'combo'),
		(14, 6, 1, 'Chicken Burger', 8.00, 2.50, 1, 'standard');

	INSERT INTO menu_item_combo_components (id, parent_menu_item_id, component_menu_item_id, group_name, min_selection, max_selection, price_adjustment, display_order)
	VALUES
		(1, 13, 10, 'Main Pizza Choice', 1, 1, 0.00, 1),
		(2, 13, 11, 'Fries Choice', 1, 1, 0.00, 2),
		(3, 13, 12, 'Beverage Choice', 1, 1, 0.00, 3);

	INSERT INTO restaurant_promotions (id, store_id, code, name, promotion_type, applies_to, target_menu_item_ids, coupon_code, discount_value, is_active)
	VALUES (1, 6, 'PIZZA20-PROMO', '20% Off Margherita Pizza', 'percentage_discount', 'menu_item', '{10}', 'PIZZA20', 20.0, 1);
	`
	if _, err := db.Exec(seed); err != nil {
		t.Fatalf("failed to seed data: %v", err)
	}

	dbPathMu.Lock()
	globalDBPath = dbPath
	dbPathMu.Unlock()

	return dbPath
}

func callOffline(t *testing.T, handlerName, action string, payload map[string]interface{}) map[string]interface{} {
	t.Helper()
	b, err := json.Marshal(payload)
	if err != nil {
		t.Fatalf("marshal payload: %v", err)
	}
	res := DispatchHandler(handlerName, action, b)
	return res
}

func TestOfflineRestaurantCompleteFlowMessages1To3(t *testing.T) {
	setupTestOfflineSQLite(t)

	// =========================================================================
	// MESSAGE 1: Cart New -> Add Combo Item -> Checkout with Coupon -> GetOrder
	// =========================================================================

	// 1. POST /api/restaurant/carts/new
	createCartResp := callOffline(t, "restaurant", "createNewCart", map[string]interface{}{
		"cart_number":        "",
		"organization_id":    1,
		"store_id":           6,
		"table_id":           1,
		"order_type":         "dine_in",
		"customer_id":        1,
		"guest_identifier":   "",
		"guest_name":         "Walk-in Guest",
		"guest_email":        "guest@example.com",
		"guest_phone":        "0500000000",
		"cart_status":        "active",
		"channel":            "pos",
		"payment_method":     "cash",
		"created_by_user_id": 1,
		"cashier_id":         1,
		"pos_terminal_id":    8,
		"notes":              "Table 1 test order",
		"items": []map[string]interface{}{
			{
				"menu_item_id":        10,
				"quantity":            2,
				"modifier_ids":        []int{},
				"combo_component_ids": []int{},
				"discount_amount":     0,
				"notes":               "Extra crispy",
				"status":              "pending",
			},
		},
	})
	if createCartResp["success"] != true {
		t.Fatalf("createNewCart failed: %+v", createCartResp)
	}
	cartData := createCartResp["data"].(map[string]interface{})
	cart := cartData["cart"].(map[string]interface{})
	cartID := cart["id"].(string)
	if cartID == "" {
		t.Fatalf("expected non-empty cart UUID")
	}

	// 2. POST /api/restaurant/carts/:id/items (Add Combo Item 13 with combo_component_ids [1, 2, 3])
	addComboResp := callOffline(t, "restaurant", "addCartItem", map[string]interface{}{
		"cart_id":             cartID,
		"store_id":            6,
		"menu_item_id":        13,
		"quantity":            1,
		"combo_component_ids": []int{1, 2, 3},
		"notes":               "Combo with Pizza 10, Fries 11, Cold Drink 12",
	})
	if addComboResp["success"] != true {
		t.Fatalf("addCartItem (combo) failed: %+v", addComboResp)
	}

	// 3. POST /api/restaurant/carts/:id/checkout (with coupon_code PIZZA20, payment_status unpaid, status pending)
	checkoutResp := callOffline(t, "restaurant", "checkoutCart", map[string]interface{}{
		"cart_id":            cartID,
		"order_number":       "",
		"order_source":       "table",
		"order_type":         "dine_in",
		"table_id":           1,
		"cashier_id":         1,
		"cashier_session_id": 1,
		"customer_id":        1,
		"pos_terminal_id":    8,
		"created_by_user_id": 1,
		"customer_name":      "Walk-in Guest",
		"customer_email":     "guest@example.com",
		"customer_phone":     "0500000000",
		"payment_status":     "unpaid",
		"coupon_code":        "PIZZA20",
		"discount_code":      "PIZZA20-PROMO",
		"notes":              "Send to kitchen first",
		"status":             "pending",
	})
	if checkoutResp["success"] != true {
		t.Fatalf("checkoutCart failed: %+v", checkoutResp)
	}
	checkoutData := checkoutResp["data"].(map[string]interface{})
	checkedOutOrder := checkoutData["order"].(map[string]interface{})
	orderID := checkedOutOrder["id"].(int64)

	// 4. GET /api/restaurant/orders/:order_id
	getOrderResp := callOffline(t, "restaurant", "getOrder", map[string]interface{}{"order_id": orderID})
	if getOrderResp["success"] != true {
		t.Fatalf("getOrder failed: %+v", getOrderResp)
	}
	orderPayload := getOrderResp["data"].(map[string]interface{})
	ord := orderPayload["order"].(map[string]interface{})
	ordItems := orderPayload["items"].([]map[string]interface{})

	if ord["subtotal"].(float64) != 41.20 {
		t.Fatalf("expected order subtotal 41.20, got %v", ord["subtotal"])
	}
	if ord["discount_amount"].(float64) != 4.80 {
		t.Fatalf("expected order discount_amount 4.80, got %v", ord["discount_amount"])
	}
	if ord["total_amount"].(float64) != 41.20 {
		t.Fatalf("expected order total_amount 41.20, got %v", ord["total_amount"])
	}
	if ord["status"].(string) != "pending" {
		t.Fatalf("expected order status 'pending', got %v", ord["status"])
	}
	if ord["payment_status"].(string) != "unpaid" {
		t.Fatalf("expected order payment_status 'unpaid', got %v", ord["payment_status"])
	}
	if ord["source_cart_id"].(string) != cartID {
		t.Fatalf("expected source_cart_id %s, got %v", cartID, ord["source_cart_id"])
	}
	if len(ordItems) != 2 {
		t.Fatalf("expected 2 order items, got %d", len(ordItems))
	}
	// Verify Item 1 (Margherita Pizza with PIZZA20 coupon metadata)
	item1 := ordItems[0]
	if item1["menu_item_name"].(string) != "Margherita Pizza" || item1["discount_amount"].(float64) != 4.80 || item1["line_total"].(float64) != 19.20 {
		t.Fatalf("unexpected item 1: %+v", item1)
	}
	item1Meta := item1["metadata"].(map[string]interface{})
	if item1Meta["applied_coupon_code"] != "PIZZA20" {
		t.Fatalf("expected item 1 applied_coupon_code PIZZA20, got %+v", item1Meta)
	}
	// Verify Item 2 (Family Feast Deal with 3 combo_components_snapshot entries)
	item2 := ordItems[1]
	combos := item2["combo_components_snapshot"].([]interface{})
	if item2["menu_item_name"].(string) != "Family Feast Deal" || len(combos) != 3 {
		t.Fatalf("expected Family Feast Deal with 3 combo components, got %+v", item2)
	}

	// =========================================================================
	// MESSAGE 2: Decoupled Settlement (/settle) vs KDS Status (/status)
	// =========================================================================

	// Advance KDS status: pending -> preparing -> ready
	prepResp := callOffline(t, "restaurant", "updateOrderStatus", map[string]interface{}{
		"order_id":           orderID,
		"status":             "preparing",
		"reason":             "kitchen_started",
		"changed_by_user_id": 2,
	})
	if prepResp["success"] != true {
		t.Fatalf("updateOrderStatus preparing failed: %+v", prepResp)
	}
	readyResp := callOffline(t, "restaurant", "updateOrderStatus", map[string]interface{}{
		"order_id":           orderID,
		"status":             "ready",
		"reason":             "food_ready",
		"changed_by_user_id": 2,
	})
	if readyResp["success"] != true {
		t.Fatalf("updateOrderStatus ready failed: %+v", readyResp)
	}
	readyData := readyResp["data"].(map[string]interface{})
	if readyData["status"] != "ready" || readyData["payment_status"] != "unpaid" {
		t.Fatalf("expected status=ready & payment_status=unpaid, got %+v", readyData)
	}

	// Settle bill: POST /api/restaurant/orders/:order_id/settle
	settleResp := callOffline(t, "restaurant", "settleOrder", map[string]interface{}{
		"order_id":       orderID,
		"payment_method": "cash",
		"amount_paid":    50.00,
	})
	if settleResp["success"] != true {
		t.Fatalf("settleOrder failed: %+v", settleResp)
	}
	settleData := settleResp["data"].(map[string]interface{})
	settledOrd := settleData["order"].(map[string]interface{})
	if settledOrd["status"] != "ready" {
		t.Fatalf("SETTLE MUST PRESERVE KDS STATUS 'ready', got '%v'", settledOrd["status"])
	}
	if settledOrd["payment_status"] != "paid" {
		t.Fatalf("expected payment_status 'paid', got '%v'", settledOrd["payment_status"])
	}
	if settledOrd["amount_paid"].(float64) != 50.00 || settledOrd["change_given"].(float64) != 8.80 {
		t.Fatalf("expected amount_paid=50.00 & change_given=8.80, got %v / %v", settledOrd["amount_paid"], settledOrd["change_given"])
	}
	if settledOrd["paid_at"] == nil {
		t.Fatalf("expected paid_at timestamp to be set")
	}
	posTxnID := settleData["pos_transaction_id"].(int64)
	if posTxnID <= 0 {
		t.Fatalf("expected positive pos_transaction_id")
	}

	// Waiter delivers food: PATCH /api/restaurant/orders/:order_id/status -> served
	servedResp := callOffline(t, "restaurant", "updateOrderStatus", map[string]interface{}{
		"order_id":           orderID,
		"status":             "served",
		"reason":             "food_delivered",
		"notes":              "Delivered to Table 1",
		"changed_by_user_id": 2,
	})
	if servedResp["success"] != true {
		t.Fatalf("updateOrderStatus served failed: %+v", servedResp)
	}
	servedOrd := servedResp["data"].(map[string]interface{})
	if servedOrd["status"] != "served" {
		t.Fatalf("expected status 'served', got '%v'", servedOrd["status"])
	}
	if servedOrd["payment_status"] != "paid" {
		t.Fatalf("expected payment_status 'paid' preserved after status update, got '%v'", servedOrd["payment_status"])
	}
	if servedOrd["served_at"] == nil {
		t.Fatalf("expected served_at to be populated")
	}

	// =========================================================================
	// MESSAGE 3: POS Transactions Populated Lines (by-cashier-session & :id/full)
	// =========================================================================

	// 1. GET /api/pos/transactions/by-cashier-session
	bySessResp := callOffline(t, "pos", "listTransactionsByCashierSession", map[string]interface{}{
		"cashier_id":         1,
		"cashier_session_id": 1,
	})
	if bySessResp["success"] != true {
		t.Fatalf("listTransactionsByCashierSession failed: %+v", bySessResp)
	}
	bySessData := bySessResp["data"].(map[string]interface{})
	txns := bySessData["data"].([]map[string]interface{})
	if len(txns) != 1 {
		t.Fatalf("expected 1 transaction in cashier session, got %d", len(txns))
	}
	txn := txns[0]
	if txn["transaction_type"] != "restaurant_sale" {
		t.Fatalf("expected transaction_type 'restaurant_sale', got '%v'", txn["transaction_type"])
	}
	lines := txn["lines"].([]map[string]interface{})
	if len(lines) != 2 {
		t.Fatalf("expected 2 populated lines (not empty []), got %d", len(lines))
	}
	if lines[0]["product_id"] != nil || lines[0]["product_name"] != "Margherita Pizza" {
		t.Fatalf("unexpected line 0: %+v", lines[0])
	}
	if lines[1]["product_id"] != nil || lines[1]["product_name"] != "Family Feast Deal" {
		t.Fatalf("unexpected line 1: %+v", lines[1])
	}

	// 2. GET /api/pos/transactions/:id/full
	fullResp := callOffline(t, "pos", "getTransactionFull", map[string]interface{}{
		"id": posTxnID,
	})
	if fullResp["success"] != true {
		t.Fatalf("getTransactionFull failed: %+v", fullResp)
	}
	fullLines := fullResp["data"].([]map[string]interface{})
	if len(fullLines) != 2 {
		t.Fatalf("expected 2 itemized lines in getTransactionFull, got %d", len(fullLines))
	}
	if fullLines[0]["line_id"] == nil || fullLines[0]["product_name"] != "Margherita Pizza" || fullLines[0]["sku"] != "" {
		t.Fatalf("unexpected full line 0: %+v", fullLines[0])
	}
	if fullLines[1]["line_id"] == nil || fullLines[1]["product_name"] != "Family Feast Deal" || fullLines[1]["line_total"].(float64) != 22.00 {
		t.Fatalf("unexpected full line 1: %+v", fullLines[1])
	}

	// Complete order and confirm table becomes available again
	compResp := callOffline(t, "restaurant", "updateOrderStatus", map[string]interface{}{
		"order_id": orderID,
		"status":   "completed",
	})
	if compResp["success"] != true {
		t.Fatalf("updateOrderStatus completed failed: %+v", compResp)
	}
	tablesResp := callOffline(t, "restaurant", "listTables", map[string]interface{}{"store_id": 6})
	tables := tablesResp["data"].([]map[string]interface{})
	if tables[0]["status"] != "available" || tables[0]["is_occupied"] != false {
		t.Fatalf("expected table 1 to be available once completed AND paid, got %+v", tables[0])
	}
}

func TestOfflineRestaurantTaxedChickenBurgerSettlement(t *testing.T) {
	setupTestOfflineSQLite(t)

	// Reproduces Message #3 exact numbers: Chicken Burger 8.00 + 15% VAT (1.20) = 9.20, paid 10.00, change 0.80
	cResp := callOffline(t, "restaurant", "createNewCart", map[string]interface{}{
		"store_id":   6,
		"order_type": "takeaway",
		"items": []map[string]interface{}{
			{"menu_item_id": 14, "quantity": 1},
		},
	})
	if cResp["success"] != true {
		t.Fatalf("createNewCart failed: %+v", cResp)
	}
	cartID := cResp["data"].(map[string]interface{})["cart"].(map[string]interface{})["id"].(string)

	coResp := callOffline(t, "restaurant", "checkoutCart", map[string]interface{}{
		"cart_id":            cartID,
		"order_source":       "takeaway",
		"order_type":         "takeaway",
		"cashier_id":         1,
		"cashier_session_id": 1,
		"pos_terminal_id":    8,
		"payment_status":     "paid",
		"payment_method":     "cash",
		"amount_paid":        10.00,
		"status":             "pending",
	})
	if coResp["success"] != true {
		t.Fatalf("checkoutCart paid failed: %+v", coResp)
	}
	coData := coResp["data"].(map[string]interface{})
	ord := coData["order"].(map[string]interface{})
	if ord["status"] != "pending" || ord["payment_status"] != "paid" {
		t.Fatalf("expected status=pending & payment_status=paid, got %+v", ord)
	}
	if ord["subtotal"].(float64) != 8.00 || ord["tax_amount"].(float64) != 1.20 || ord["total_amount"].(float64) != 9.20 || ord["change_given"].(float64) != 0.80 {
		t.Fatalf("unexpected totals: %+v", ord)
	}

	txnID := coData["pos_transaction_id"].(int64)
	fullResp := callOffline(t, "pos", "getTransactionFull", map[string]interface{}{"id": txnID})
	fullLines := fullResp["data"].([]map[string]interface{})
	if len(fullLines) != 1 {
		t.Fatalf("expected 1 line, got %d", len(fullLines))
	}
	ln := fullLines[0]
	if ln["product_name"] != "Chicken Burger" || ln["unit_price"].(float64) != 8.00 || ln["line_tax_amount"].(float64) != 1.20 || ln["line_total"].(float64) != 9.20 {
		t.Fatalf("unexpected chicken burger line: %+v", ln)
	}
}
