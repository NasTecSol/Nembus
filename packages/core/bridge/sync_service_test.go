package main

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"sync"
	"testing"

	"github.com/NasTecSol/nembus-core/grpc/syncpb"
	"github.com/google/uuid"
	_ "github.com/mattn/go-sqlite3"
	"google.golang.org/grpc"
)

type mockSyncServer struct {
	syncpb.UnimplementedSyncServiceServer
	mu       sync.Mutex
	received []*syncpb.SyncEvent
}

func (m *mockSyncServer) StreamPush(stream syncpb.SyncService_StreamPushServer) error {
	for {
		ev, err := stream.Recv()
		if err == io.EOF {
			return nil
		}
		if err != nil {
			return err
		}

		sum := sha256.Sum256(ev.PayloadJson)
		shaHex := hex.EncodeToString(sum[:])

		m.mu.Lock()
		m.received = append(m.received, ev)
		m.mu.Unlock()

		ack := &syncpb.SyncAck{
			Id:         ev.Id,
			OutboxUuid: ev.OutboxUuid,
			EntityType: ev.EntityType,
			EntityKey:  ev.EntityKey,
			Success:    ev.Sha256 == shaHex,
			Sha256:     shaHex,
		}
		if !ack.Success {
			ack.ErrorMessage = "sha mismatch"
		}
		if err := stream.Send(ack); err != nil {
			return err
		}
	}
}

func openSyncTestDB(t *testing.T) *sql.DB {
	t.Helper()
	db, err := sql.Open("sqlite3", ":memory:")
	if err != nil {
		t.Fatalf("open sqlite: %v", err)
	}
	t.Cleanup(func() { _ = db.Close() })

	stmts := []string{
		`CREATE TABLE sync_queue (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			entity_type TEXT NOT NULL,
			entity_id TEXT NOT NULL,
			action TEXT NOT NULL,
			payload TEXT NOT NULL,
			status TEXT DEFAULT 'pending',
			priority INTEGER DEFAULT 0,
			retry_count INTEGER DEFAULT 0,
			max_retries INTEGER DEFAULT 5,
			last_error TEXT,
			correlation_id TEXT,
			created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
			synced_at TIMESTAMP
		);`,
		`CREATE TABLE customers (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			organization_id INTEGER NOT NULL DEFAULT 1,
			customer_code TEXT NOT NULL,
			name TEXT NOT NULL,
			phone TEXT,
			email TEXT,
			is_active INTEGER DEFAULT 1,
			metadata TEXT DEFAULT '{}',
			UNIQUE(organization_id, customer_code)
		);`,
		`CREATE TABLE cashier_sessions (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			cashier_id INTEGER NOT NULL,
			pos_terminal_id INTEGER NOT NULL,
			session_number TEXT NOT NULL,
			opening_time TEXT NOT NULL,
			closing_time TEXT,
			opening_balance REAL DEFAULT 0,
			closing_balance REAL,
			expected_balance REAL,
			variance REAL,
			status TEXT DEFAULT 'open',
			metadata TEXT DEFAULT '{}',
			created_at TEXT,
			updated_at TEXT
		);`,
		`CREATE TABLE sales_orders_v2 (
			id TEXT PRIMARY KEY,
			order_number TEXT NOT NULL,
			organization_id INTEGER NOT NULL,
			store_id INTEGER,
			customer_id INTEGER,
			order_type TEXT,
			order_status TEXT,
			payment_status TEXT,
			fulfillment_status TEXT,
			source_cart_id TEXT,
			shipping_address TEXT,
			billing_address TEXT,
			discount_codes TEXT,
			tags TEXT,
			metadata TEXT DEFAULT '{}'
		);`,
		`CREATE TABLE sales_order_lines_v2 (
			id TEXT PRIMARY KEY,
			sales_order_id TEXT NOT NULL,
			organization_id INTEGER NOT NULL,
			line_number INTEGER NOT NULL,
			product_id INTEGER NOT NULL,
			product_name TEXT NOT NULL,
			quantity_ordered REAL NOT NULL,
			unit_price REAL NOT NULL,
			line_total REAL NOT NULL,
			serial_numbers TEXT,
			metadata TEXT DEFAULT '{}'
		);`,
		`CREATE TABLE pos_transactions (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			store_id INTEGER NOT NULL,
			cashier_id INTEGER NOT NULL,
			cashier_session_id INTEGER NOT NULL,
			customer_id INTEGER,
			pos_terminal_id INTEGER,
			transaction_number TEXT NOT NULL,
			transaction_date TEXT,
			transaction_type TEXT,
			total_amount REAL,
			sales_order_id TEXT,
			source_cart_id TEXT,
			status TEXT DEFAULT 'completed',
			metadata TEXT DEFAULT '{}'
		);`,
		`CREATE TABLE pos_transaction_lines (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			transaction_id INTEGER NOT NULL,
			product_id INTEGER,
			quantity REAL,
			unit_price REAL,
			subtotal REAL,
			line_total REAL,
			metadata TEXT DEFAULT '{}'
		);`,
		`CREATE TABLE pos_payments (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			transaction_id INTEGER NOT NULL,
			payment_method TEXT NOT NULL,
			amount REAL NOT NULL,
			status TEXT DEFAULT 'completed',
			metadata TEXT DEFAULT '{}'
		);`,
		`CREATE TABLE restaurant_orders (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			store_id INTEGER NOT NULL,
			cashier_id INTEGER,
			cashier_session_id INTEGER,
			customer_id INTEGER,
			pos_transaction_id INTEGER,
			order_number TEXT NOT NULL,
			status TEXT DEFAULT 'pending',
			payment_status TEXT DEFAULT 'paid',
			source_cart_id TEXT,
			delivery_address TEXT,
			metadata TEXT DEFAULT '{}'
		);`,
		`CREATE TABLE restaurant_order_items (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			order_id INTEGER NOT NULL,
			menu_item_id INTEGER NOT NULL,
			quantity REAL NOT NULL,
			unit_price REAL NOT NULL,
			modifiers_snapshot TEXT DEFAULT '[]',
			combo_components_snapshot TEXT DEFAULT '[]',
			subtotal REAL NOT NULL,
			metadata TEXT DEFAULT '{}'
		);`,
		`CREATE TABLE stock_counts (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			count_number TEXT NOT NULL,
			store_id INTEGER NOT NULL,
			status TEXT DEFAULT 'completed',
			completed_at TEXT,
			metadata TEXT DEFAULT '{}'
		);`,
		`CREATE TABLE stock_count_lines (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			stock_count_id INTEGER NOT NULL,
			product_id INTEGER NOT NULL,
			expected_quantity REAL,
			counted_quantity REAL,
			metadata TEXT DEFAULT '{}'
		);`,
	}
	for _, stmt := range stmts {
		if _, err := db.Exec(stmt); err != nil {
			t.Fatalf("exec ddl: %v", err)
		}
	}
	return db
}

func TestGRPCTransportCredentialsSelection(t *testing.T) {
	if isLoopbackGRPCTarget("nembus.nashrms.com:50051") {
		t.Fatal("expected nembus.nashrms.com:50051 to require TLS (non-loopback)")
	}
	if !isLoopbackGRPCTarget("localhost:50051") || !isLoopbackGRPCTarget("127.0.0.1:50051") {
		t.Fatal("expected localhost/127.0.0.1 to be detected as loopback")
	}
	creds := grpcTransportCredentials("nembus.nashrms.com:50051")
	if creds.Info().SecurityProtocol != "tls" {
		t.Fatalf("expected TLS credentials for nembus.nashrms.com:50051, got %q", creds.Info().SecurityProtocol)
	}
	localCreds := grpcTransportCredentials("127.0.0.1:50051")
	if localCreds.Info().SecurityProtocol != "insecure" {
		t.Fatalf("expected insecure credentials for 127.0.0.1:50051, got %q", localCreds.Info().SecurityProtocol)
	}
}

func TestDrainOutboxGRPC_NormalizesUUIDsOrderingAndPayloads(t *testing.T) {
	db := openSyncTestDB(t)

	// Mock Cloud REST server returning an existing Cloud UUID for CUST-223032
	cloudCustomerUUID := "11111111-2222-4333-8444-555555555555"
	httpSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/api/customers/code/CUST-223032" {
			w.Header().Set("Content-Type", "application/json")
			_ = json.NewEncoder(w).Encode(map[string]interface{}{
				"status": 200,
				"data": map[string]interface{}{
					"id":            cloudCustomerUUID,
					"customer_code": "CUST-223032",
				},
			})
			return
		}
		http.NotFound(w, r)
	}))
	defer httpSrv.Close()

	// Seed local SQLite rows with integer IDs (mirroring mobile offline behavior)
	_, err := db.Exec(`INSERT INTO customers (id, organization_id, customer_code, name, is_active) VALUES (7, 1, 'CUST-223032', 'Offline Cust', 1)`)
	if err != nil {
		t.Fatalf("seed customer: %v", err)
	}
	_, err = db.Exec(`INSERT INTO cashier_sessions (id, cashier_id, pos_terminal_id, session_number, opening_time, opening_balance, status, metadata)
		VALUES (3, 2, 5, 'SES-100', '2026-12-03T08:00:00Z', 100.0, 'closed', '{"shift":"morning"}')`)
	if err != nil {
		t.Fatalf("seed cashier_session: %v", err)
	}

	orderUUID := uuid.New().String()
	orderLineUUID := uuid.New().String()
	_, err = db.Exec(`INSERT INTO sales_orders_v2 (id, order_number, organization_id, store_id, customer_id, order_type, order_status, payment_status, fulfillment_status, source_cart_id, shipping_address, billing_address, discount_codes, tags, metadata)
		VALUES (?, 'ORD-1', 1, 2, 7, 'pos_sale', 'fulfilled', 'paid', 'fulfilled', 'local-cart-uuid', 'Main Store Checkout', 'Main Store Checkout', '', '[]', '{}')`, orderUUID)
	if err != nil {
		t.Fatalf("seed sales_order: %v", err)
	}
	_, err = db.Exec(`INSERT INTO sales_order_lines_v2 (id, sales_order_id, organization_id, line_number, product_id, product_name, quantity_ordered, unit_price, line_total, serial_numbers, metadata)
		VALUES (?, ?, 1, 1, 10, 'Coffee', 2, 15.0, 30.0, '', '{}')`, orderLineUUID, orderUUID)
	if err != nil {
		t.Fatalf("seed sales_order_line: %v", err)
	}
	_, err = db.Exec(`INSERT INTO pos_transactions (id, store_id, cashier_id, cashier_session_id, customer_id, pos_terminal_id, transaction_number, transaction_date, transaction_type, total_amount, sales_order_id, source_cart_id, status, metadata)
		VALUES (11, 2, 2, 3, 7, 5, 'TXN-ORD-1', '2026-12-03T08:05:00Z', 'sale', 30.0, ?, 'local-cart-uuid', 'completed', '{"note":"ok"}')`, orderUUID)
	if err != nil {
		t.Fatalf("seed pos_transaction: %v", err)
	}
	_, err = db.Exec(`INSERT INTO pos_transaction_lines (id, transaction_id, product_id, quantity, unit_price, subtotal, line_total, metadata)
		VALUES (21, 11, 10, 2, 15.0, 30.0, 30.0, '{}')`)
	if err != nil {
		t.Fatalf("seed pos_transaction_line: %v", err)
	}
	_, err = db.Exec(`INSERT INTO pos_payments (id, transaction_id, payment_method, amount, status, metadata)
		VALUES (31, 11, 'cash', 30.0, 'completed', '{}')`)
	if err != nil {
		t.Fatalf("seed pos_payment: %v", err)
	}
	_, err = db.Exec(`INSERT INTO restaurant_orders (id, store_id, cashier_id, cashier_session_id, customer_id, pos_transaction_id, order_number, status, payment_status, source_cart_id, delivery_address, metadata)
		VALUES (41, 2, 2, 3, 7, 11, 'RORD-1', 'preparing', 'paid', 'local-rcart', '', '{}')`)
	if err != nil {
		t.Fatalf("seed restaurant_order: %v", err)
	}
	_, err = db.Exec(`INSERT INTO restaurant_order_items (id, order_id, menu_item_id, quantity, unit_price, modifiers_snapshot, combo_components_snapshot, subtotal, metadata)
		VALUES (51, 41, 88, 1, 30.0, '[{"name":"Extra Shot"}]', '[]', 30.0, '{}')`)
	if err != nil {
		t.Fatalf("seed restaurant_order_item: %v", err)
	}
	_, err = db.Exec(`INSERT INTO stock_counts (id, count_number, store_id, status, completed_at, metadata)
		VALUES (61, 'SC-1', 2, 'completed', '2026-12-03T08:10:00Z', '{}')`)
	if err != nil {
		t.Fatalf("seed stock_count: %v", err)
	}
	_, err = db.Exec(`INSERT INTO stock_count_lines (id, stock_count_id, product_id, expected_quantity, counted_quantity, metadata)
		VALUES (71, 61, 10, 5, 4, '{}')`)
	if err != nil {
		t.Fatalf("seed stock_count_line: %v", err)
	}

	// Intentionally enqueue in reverse / scrambled order AND with partial payloads & unsupported entity
	_ = EnqueueOutboxRecord(db, "cashiers", "2", "INSERT", map[string]interface{}{"id": 2}, 30, "c")
	_ = EnqueueOutboxRecord(db, "restaurant_order_items", "51", "INSERT", map[string]interface{}{"id": 51, "order_id": 41, "menu_item_id": 88, "quantity": 1, "unit_price": 30.0, "modifiers_snapshot": `[{"name":"Extra Shot"}]`, "subtotal": 30.0}, 25, "r")
	_ = EnqueueOutboxRecord(db, "restaurant_orders", "41", "UPDATE", map[string]interface{}{"id": 41, "pos_transaction_id": 11, "cashier_session_id": 3, "customer_id": 7, "store_id": 2, "order_number": "RORD-1"}, 24, "r")
	_ = EnqueueOutboxRecord(db, "pos_payments", "31", "INSERT", map[string]interface{}{"id": 31, "transaction_id": 11, "payment_method": "cash", "amount": 30.0}, 10, "t")
	_ = EnqueueOutboxRecord(db, "pos_transaction_lines", "21", "INSERT", map[string]interface{}{"id": 21, "transaction_id": 11, "product_id": 10, "quantity": 2, "unit_price": 15.0, "subtotal": 30.0}, 10, "t")
	_ = EnqueueOutboxRecord(db, "pos_transactions", "11", "INSERT", map[string]interface{}{"id": 11, "store_id": 2, "cashier_id": 2, "cashier_session_id": 3, "customer_id": 7, "sales_order_id": orderUUID, "transaction_number": "TXN-ORD-1"}, 10, "t")
	_ = EnqueueOutboxRecord(db, "sales_order_lines_v2", orderLineUUID, "INSERT", map[string]interface{}{"id": orderLineUUID, "sales_order_id": orderUUID, "organization_id": 1, "line_number": 1, "product_id": 10, "product_name": "Coffee", "quantity_ordered": 2, "unit_price": 15.0, "line_total": 30.0, "serial_numbers": ""}, 8, "o")
	_ = EnqueueOutboxRecord(db, "sales_orders_v2", orderUUID, "INSERT", map[string]interface{}{"id": orderUUID, "order_number": "ORD-1", "organization_id": 1, "store_id": 2, "customer_id": 7, "order_type": "pos_sale", "source_cart_id": "local-cart", "shipping_address": "Store Checkout", "billing_address": "Store Checkout", "discount_codes": "", "tags": ""}, 8, "o")
	// Partial cashier_sessions UPDATE (missing cashier_id / pos_terminal_id / opening_time)
	_ = EnqueueOutboxRecord(db, "cashier_sessions", "3", "UPDATE", map[string]interface{}{"id": 3, "status": "closed", "closing_balance": 130.0}, 20, "s")
	// Legacy stock_counts payload with count_id instead of id
	_ = EnqueueOutboxRecord(db, "stock_counts", "61", "UPDATE", map[string]interface{}{"count_id": 61, "count_number": "SC-1", "store_id": 2, "status": "completed", "lines": []interface{}{}}, 5, "sc")
	_ = EnqueueOutboxRecord(db, "stock_count_lines", "71", "INSERT", map[string]interface{}{"id": 71, "stock_count_id": 61, "product_id": 10, "counted_quantity": 4}, 4, "sc")

	// Start local loopback gRPC mock server
	lis, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("listen: %v", err)
	}
	srv := grpc.NewServer()
	mockSrv := &mockSyncServer{}
	syncpb.RegisterSyncServiceServer(srv, mockSrv)
	go func() { _ = srv.Serve(lis) }()
	defer srv.Stop()

	svc := NewSyncService(context.Background(), db, lis.Addr().String(), "ebt", 2)
	svc.SetHTTPConfig(httpSrv.URL, "test-token")

	res := svc.DrainOutboxGRPC()
	if res["success"] != true {
		t.Fatalf("expected DrainOutboxGRPC success=true, got %+v", res)
	}
	if res["pushed_count"] != 10 {
		t.Fatalf("expected 10 pushed items (excluding unsupported cashiers), got %+v", res)
	}

	// Verify exact topological order
	wantOrder := []string{
		"cashier_sessions",
		"sales_orders_v2",
		"sales_order_lines_v2",
		"pos_transactions",
		"pos_transaction_lines",
		"pos_payments",
		"restaurant_orders",
		"restaurant_order_items",
		"stock_counts",
		"stock_count_lines",
	}
	if len(mockSrv.received) != len(wantOrder) {
		t.Fatalf("received %d events, want %d", len(mockSrv.received), len(wantOrder))
	}

	byType := map[string]map[string]interface{}{}
	for i, ev := range mockSrv.received {
		if ev.EntityType != wantOrder[i] {
			t.Fatalf("event[%d] entity_type=%q, want %q", i, ev.EntityType, wantOrder[i])
		}
		if _, err := uuid.Parse(ev.EntityKey); err != nil {
			t.Fatalf("event %s has non-UUID EntityKey %q: %v", ev.EntityType, ev.EntityKey, err)
		}
		if _, err := uuid.Parse(ev.OutboxUuid); err != nil {
			t.Fatalf("event %s has non-UUID OutboxUuid %q: %v", ev.EntityType, ev.OutboxUuid, err)
		}
		if ev.DeviceId == "" {
			t.Fatalf("event %s missing DeviceId", ev.EntityType)
		}
		var m map[string]interface{}
		if err := json.Unmarshal(ev.PayloadJson, &m); err != nil {
			t.Fatalf("unmarshal payload for %s: %v", ev.EntityType, err)
		}
		byType[ev.EntityType] = m
	}

	// 1. Cashier session UPDATE was enriched with cashier_id, pos_terminal_id, opening_time, and JSONB metadata object
	sess := byType["cashier_sessions"]
	if sess["cashier_id"] == nil || sess["pos_terminal_id"] == nil || sess["opening_time"] == nil {
		t.Fatalf("cashier_sessions UPDATE missing enriched required fields: %+v", sess)
	}
	if _, ok := sess["metadata"].(map[string]interface{}); !ok {
		t.Fatalf("cashier_sessions metadata should be JSON object, got %T", sess["metadata"])
	}
	sessUUID := sess["id"].(string)

	// 2. Sales order resolved CUST-223032 to exact Cloud UUID, fixed order_type, nullified source_cart_id, wrapped JSONB addresses
	order := byType["sales_orders_v2"]
	if order["customer_id"] != cloudCustomerUUID {
		t.Fatalf("sales_orders_v2 customer_id=%v, want %s", order["customer_id"], cloudCustomerUUID)
	}
	if order["order_type"] != "standard" {
		t.Fatalf("sales_orders_v2 order_type=%v, want standard", order["order_type"])
	}
	if order["source_cart_id"] != nil {
		t.Fatalf("sales_orders_v2 source_cart_id should be nil, got %v", order["source_cart_id"])
	}
	if _, ok := order["shipping_address"].(map[string]interface{}); !ok {
		t.Fatalf("sales_orders_v2 shipping_address must be JSON object, got %T", order["shipping_address"])
	}
	if order["discount_codes"] != nil || order["tags"] != nil {
		t.Fatalf("empty text[] fields should normalize to nil, got discount_codes=%v tags=%v", order["discount_codes"], order["tags"])
	}

	// 3. POS transaction references exact same cashier_session UUID and customer Cloud UUID
	txn := byType["pos_transactions"]
	txnUUID := txn["id"].(string)
	if txn["cashier_session_id"] != sessUUID {
		t.Fatalf("pos_transactions cashier_session_id=%v, want %s", txn["cashier_session_id"], sessUUID)
	}
	if txn["customer_id"] != cloudCustomerUUID {
		t.Fatalf("pos_transactions customer_id=%v, want %s", txn["customer_id"], cloudCustomerUUID)
	}
	if byType["pos_transaction_lines"]["transaction_id"] != txnUUID {
		t.Fatalf("pos_transaction_lines transaction_id mismatch: %v != %s", byType["pos_transaction_lines"]["transaction_id"], txnUUID)
	}
	if byType["pos_payments"]["transaction_id"] != txnUUID {
		t.Fatalf("pos_payments transaction_id mismatch: %v != %s", byType["pos_payments"]["transaction_id"], txnUUID)
	}

	// 4. Restaurant order references exact same pos_transaction UUID & cashier_session UUID, and items reference order UUID with JSON array modifiers
	rOrder := byType["restaurant_orders"]
	rOrderUUID := rOrder["id"].(string)
	if rOrder["pos_transaction_id"] != txnUUID {
		t.Fatalf("restaurant_orders pos_transaction_id=%v, want %s", rOrder["pos_transaction_id"], txnUUID)
	}
	if rOrder["cashier_session_id"] != sessUUID {
		t.Fatalf("restaurant_orders cashier_session_id=%v, want %s", rOrder["cashier_session_id"], sessUUID)
	}
	rItem := byType["restaurant_order_items"]
	if rItem["order_id"] != rOrderUUID {
		t.Fatalf("restaurant_order_items order_id=%v, want %s", rItem["order_id"], rOrderUUID)
	}
	if _, ok := rItem["modifiers_snapshot"].([]interface{}); !ok {
		t.Fatalf("restaurant_order_items modifiers_snapshot should be JSON array, got %T", rItem["modifiers_snapshot"])
	}

	// 5. Stock count normalized legacy count_id -> UUID id and line references same stock_count UUID
	sc := byType["stock_counts"]
	scUUID := sc["id"].(string)
	if _, hasLegacy := sc["count_id"]; hasLegacy {
		t.Fatalf("stock_counts should strip legacy count_id field")
	}
	if byType["stock_count_lines"]["stock_count_id"] != scUUID {
		t.Fatalf("stock_count_lines stock_count_id=%v, want %s", byType["stock_count_lines"]["stock_count_id"], scUUID)
	}

	// 6. All queue items are now synced
	status := svc.GetSyncQueueStatus()
	if status["pending_count"] != 0 || status["failed_count"] != 0 {
		t.Fatalf("expected 0 pending and 0 failed after sync, got %+v", status)
	}
}
