package main

import (
	"database/sql"
	"encoding/json"
	"testing"

	_ "github.com/mattn/go-sqlite3"
)

func setupCashierSessionTestDB(t *testing.T) *sql.DB {
	t.Helper()
	db, err := sql.Open("sqlite3", ":memory:")
	if err != nil {
		t.Fatalf("open sqlite: %v", err)
	}
	schema := `
	CREATE TABLE organizations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT);
	CREATE TABLE stores (id INTEGER PRIMARY KEY AUTOINCREMENT, organization_id INTEGER, name TEXT, store_type TEXT DEFAULT 'restaurant');
	CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, organization_id INTEGER, username TEXT, first_name TEXT, last_name TEXT);
	CREATE TABLE cashiers (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		user_id INTEGER NOT NULL,
		store_id INTEGER NOT NULL,
		cashier_code VARCHAR(50) NOT NULL,
		is_active BOOLEAN DEFAULT 1,
		metadata TEXT DEFAULT '{}',
		created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
	);
	CREATE TABLE pos_terminals (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		store_id INTEGER NOT NULL,
		terminal_code VARCHAR(50) NOT NULL,
		terminal_name VARCHAR(100),
		is_active BOOLEAN DEFAULT 1,
		metadata TEXT DEFAULT '{}',
		created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
		updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
	);
	CREATE TABLE cashier_sessions (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		cashier_id INTEGER NOT NULL,
		pos_terminal_id INTEGER NOT NULL,
		session_number VARCHAR(50) NOT NULL,
		opening_time TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
		closing_time TIMESTAMP,
		opening_balance DECIMAL(15,2) DEFAULT 0,
		closing_balance DECIMAL(15,2),
		expected_balance DECIMAL(15,2),
		variance DECIMAL(15,2),
		status VARCHAR(20) DEFAULT 'open',
		metadata TEXT DEFAULT '{}',
		created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
		updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
	);
	CREATE TABLE pos_transactions (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		store_id INTEGER NOT NULL,
		pos_terminal_id INTEGER,
		cashier_session_id INTEGER,
		cashier_id INTEGER,
		customer_id INTEGER,
		transaction_number VARCHAR(50),
		transaction_type VARCHAR(30) DEFAULT 'sale',
		transaction_date TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
		subtotal DECIMAL(15,2) DEFAULT 0,
		discount_amount DECIMAL(15,2) DEFAULT 0,
		tax_amount DECIMAL(15,2) DEFAULT 0,
		total_amount DECIMAL(15,2) DEFAULT 0,
		total_cost DECIMAL(15,2) DEFAULT 0,
		amount_paid DECIMAL(15,2) DEFAULT 0,
		change_given DECIMAL(15,2) DEFAULT 0,
		status VARCHAR(20) DEFAULT 'completed',
		price_list_id INTEGER,
		sales_order_id TEXT,
		source_cart_id TEXT,
		voided_by INTEGER,
		voided_at TIMESTAMP,
		notes TEXT,
		metadata TEXT DEFAULT '{}',
		created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
		updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
	);
	CREATE TABLE customers (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT);
	CREATE TABLE product_variants (id INTEGER PRIMARY KEY AUTOINCREMENT, product_id INTEGER, variant_name TEXT, sku TEXT);
	CREATE TABLE pos_transaction_lines (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		transaction_id INTEGER NOT NULL,
		product_id INTEGER,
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
		created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
		updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
	);
	CREATE TABLE pos_payments (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		transaction_id INTEGER NOT NULL,
		payment_method VARCHAR(50) NOT NULL,
		amount DECIMAL(15,2) NOT NULL,
		status VARCHAR(30) DEFAULT 'completed',
		payment_date TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
		metadata TEXT DEFAULT '{}',
		created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
	);
	CREATE TABLE products (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, sku TEXT);
	CREATE TABLE restaurant_orders (id INTEGER PRIMARY KEY AUTOINCREMENT, cashier_session_id INTEGER, pos_transaction_id INTEGER);
	CREATE TABLE sync_queue (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		entity_type TEXT NOT NULL,
		entity_id TEXT NOT NULL,
		action TEXT NOT NULL,
		payload TEXT NOT NULL,
		status TEXT DEFAULT 'pending',
		retry_count INTEGER DEFAULT 0,
		error_message TEXT,
		priority INTEGER DEFAULT 100,
		correlation_id TEXT,
		created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
		updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
	);

	INSERT INTO organizations (id, name) VALUES (1, 'Nembus Org');
	INSERT INTO stores (id, organization_id, name, store_type) VALUES (6, 1, 'Downtown Bistro', 'restaurant');
	INSERT INTO users (id, organization_id, username, first_name, last_name) VALUES (1, 1, 'ali.cashier', 'Ali', 'Khan');
	INSERT INTO cashiers (id, user_id, store_id, cashier_code) VALUES (3, 1, 6, 'CASH-03');
	INSERT INTO pos_terminals (id, store_id, terminal_code, terminal_name) VALUES (12, 6, 'TERM-12', 'Counter POS 1');
	`
	if _, err := db.Exec(schema); err != nil {
		t.Fatalf("exec schema: %v", err)
	}
	return db
}

func callCashierSession(t *testing.T, db *sql.DB, action string, req map[string]interface{}) map[string]interface{} {
	t.Helper()
	b, _ := json.Marshal(req)
	resp := handleCashierSessionOfflineAction(db, action, b)
	// Round-trip through JSON to verify exact serialization sent over FFI to Flutter
	outBytes, err := json.Marshal(resp)
	if err != nil {
		t.Fatalf("marshal resp: %v", err)
	}
	var decoded map[string]interface{}
	if err := json.Unmarshal(outBytes, &decoded); err != nil {
		t.Fatalf("unmarshal resp: %v", err)
	}
	return decoded
}

func TestOfflineCashierSessionLifecycleAndTabs(t *testing.T) {
	db := setupCashierSessionTestDB(t)
	defer db.Close()

	// 1. Open Session 1 with exact payload Flutter sends (string opening_balance)
	openResp := callCashierSession(t, db, "openCashierSession", map[string]interface{}{
		"cashier_id":      3,
		"pos_terminal_id": 12,
		"session_number":  "SES-1796202263806",
		"opening_balance": "10.00",
	})
	if openResp["success"] != true {
		t.Fatalf("expected open success, got: %+v", openResp)
	}
	s1 := openResp["data"].(map[string]interface{})
	s1ID, ok := s1["id"].(float64)
	if !ok || int64(s1ID) <= 0 {
		t.Fatalf("expected positive numeric id (never nil UUID string!), got: %T %v", s1["id"], s1["id"])
	}
	if s1["status"] != "open" {
		t.Fatalf("expected status=open, got: %v", s1["status"])
	}
	if s1["expected_balance"].(float64) != 10.0 {
		t.Fatalf("expected expected_balance=10, got: %v", s1["expected_balance"])
	}
	if s1["cashier_name"] != "Ali Khan" || s1["terminal_name"] != "Counter POS 1" {
		t.Fatalf("expected joined cashier/terminal names, got cashier=%v terminal=%v", s1["cashier_name"], s1["terminal_name"])
	}

	// 2. Record a cash sale (45.50) and card sale (30.00) on session 1
	_, err := db.Exec(`
		INSERT INTO pos_transactions (id, store_id, pos_terminal_id, cashier_session_id, cashier_id, transaction_number, subtotal, tax_amount, total_amount, amount_paid, status)
		VALUES
			(101, 6, 12, ?, 3, 'TXN-101', 45.50, 0, 45.50, 45.50, 'completed'),
			(102, 6, 12, ?, 3, 'TXN-102', 30.00, 0, 30.00, 30.00, 'completed')
	`, int64(s1ID), int64(s1ID))
	if err != nil {
		t.Fatalf("insert txns: %v", err)
	}
	_, err = db.Exec(`
		INSERT INTO pos_payments (transaction_id, payment_method, amount, status)
		VALUES (101, 'cash', 45.50, 'completed'), (102, 'card', 30.00, 'completed')
	`)
	if err != nil {
		t.Fatalf("insert payments: %v", err)
	}
	_, err = db.Exec(`
		INSERT INTO pos_transaction_lines (transaction_id, product_id, quantity, unit_price, subtotal, line_total, line_number, metadata)
		VALUES (101, NULL, 2, 22.75, 45.50, 45.50, 1, '{"menu_item_id":10,"menu_item_name":"Margherita Pizza"}')
	`)
	if err != nil {
		t.Fatalf("insert lines: %v", err)
	}

	// 3. Get Active Session -> expected_balance = 10 + 45.50 = 55.50, total_sales = 75.50
	activeResp := callCashierSession(t, db, "getActiveCashierSession", map[string]interface{}{
		"cashier_id":      3,
		"pos_terminal_id": 12,
	})
	if activeResp["success"] != true || activeResp["data"] == nil {
		t.Fatalf("expected active session, got: %+v", activeResp)
	}
	activeData := activeResp["data"].(map[string]interface{})
	if activeData["expected_balance"].(float64) != 55.50 {
		t.Fatalf("expected live expected_balance=55.50, got %v", activeData["expected_balance"])
	}
	if activeData["total_sales"].(float64) != 75.50 || activeData["cash_sales"].(float64) != 45.50 || activeData["non_cash_sales"].(float64) != 30.00 {
		t.Fatalf("unexpected sales totals: %+v", activeData)
	}

	// 4. Summary includes transactions + lines
	summaryResp := callCashierSession(t, db, "getSessionSummary", map[string]interface{}{
		"id": int64(s1ID),
	})
	if summaryResp["success"] != true {
		t.Fatalf("expected summary success, got: %+v", summaryResp)
	}
	summaryData := summaryResp["data"].(map[string]interface{})
	txns := summaryData["transactions"].([]interface{})
	if len(txns) != 2 {
		t.Fatalf("expected 2 transactions in summary, got %d", len(txns))
	}

	// 5. Close Session 1 with closing_balance=54.00 -> variance=-1.50
	closeResp := callCashierSession(t, db, "closeCashierSession", map[string]interface{}{
		"id":              int64(s1ID),
		"closing_balance": "54.00",
		"closed_by":       1,
		"closing_note":    "Shift handover",
	})
	if closeResp["success"] != true {
		t.Fatalf("expected close success, got: %+v", closeResp)
	}
	closedS1 := closeResp["data"].(map[string]interface{})
	if closedS1["status"] != "closed" {
		t.Fatalf("expected closed status, got %v", closedS1["status"])
	}
	if closedS1["variance"].(float64) != -1.50 {
		t.Fatalf("expected variance=-1.50, got %v", closedS1["variance"])
	}
	if closedS1["closing_note"] != "Shift handover" {
		t.Fatalf("expected closing_note preserved, got %v", closedS1["closing_note"])
	}

	// 6. Open Session 2 so we have 1 open + 1 closed = 2 total
	openResp2 := callCashierSession(t, db, "openCashierSession", map[string]interface{}{
		"cashier_id":      3,
		"pos_terminal_id": 12,
		"session_number":  "SES-1796202299999",
		"opening_balance": 100.0,
	})
	if openResp2["success"] != true {
		t.Fatalf("expected open session 2 success, got %+v", openResp2)
	}

	// 7. Verify tab list queries: open, closed, all
	openList := callCashierSession(t, db, "listSessions", map[string]interface{}{"status": "open", "store_id": 6})
	if len(openList["data"].([]interface{})) != 1 {
		t.Fatalf("expected 1 open session, got %d", len(openList["data"].([]interface{})))
	}
	closedList := callCashierSession(t, db, "listSessions", map[string]interface{}{"status": "closed", "store_id": 6})
	if len(closedList["data"].([]interface{})) != 1 {
		t.Fatalf("expected 1 closed session, got %d", len(closedList["data"].([]interface{})))
	}
	allList := callCashierSession(t, db, "listSessions", map[string]interface{}{"status": "all", "store_id": 6})
	if len(allList["data"].([]interface{})) != 2 {
		t.Fatalf("expected 2 total sessions in history, got %d", len(allList["data"].([]interface{})))
	}
	counts := allList["counts"].(map[string]interface{})
	if counts["open"].(float64) != 1 || counts["closed"].(float64) != 1 || counts["history"].(float64) != 2 {
		t.Fatalf("unexpected counts: %+v", counts)
	}
}
