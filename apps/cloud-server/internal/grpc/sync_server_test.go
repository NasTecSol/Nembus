package grpc

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/NasTecSol/nembus-core/grpc/syncpb"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestSortBatchEventsParentFirstCheckoutOrder(t *testing.T) {
	events := []*syncpb.SyncEvent{
		{EntityType: "pos_payments", Action: "INSERT", PayloadJson: []byte(`{"id":"p1"}`)},
		{EntityType: "pos_transaction_lines", Action: "INSERT", PayloadJson: []byte(`{"id":"l1"}`)},
		{EntityType: "pos_transactions", Action: "INSERT", PayloadJson: []byte(`{"id":"t1","sales_order_id":"o1"}`)},
		{EntityType: "carts", Action: "UPDATE", PayloadJson: []byte(`{"id":"c1","converted_to_order_id":"o1"}`)},
		{EntityType: "sales_order_lines_v2", Action: "INSERT", PayloadJson: []byte(`{"id":"ol1"}`)},
		{EntityType: "sales_orders_v2", Action: "INSERT", PayloadJson: []byte(`{"id":"o1","source_cart_id":"c1"}`)},
		{EntityType: "cart_items", Action: "INSERT", PayloadJson: []byte(`{"id":"ci1"}`)},
		{EntityType: "carts", Action: "INSERT", PayloadJson: []byte(`{"id":"c1","converted_to_order_id":null}`)},
		{EntityType: "cashier_sessions", Action: "UPDATE", PayloadJson: []byte(`{"id":"s1"}`)},
	}

	sorted := sortBatchEventsParentFirst(events)
	got := make([]string, len(sorted))
	for i, ev := range sorted {
		got[i] = ev.EntityType + ":" + ev.Action
	}
	want := []string{
		"cashier_sessions:UPDATE",
		"carts:INSERT",
		"cart_items:INSERT",
		"sales_orders_v2:INSERT",
		"sales_order_lines_v2:INSERT",
		"carts:UPDATE",
		"pos_transactions:INSERT",
		"pos_transaction_lines:INSERT",
		"pos_payments:INSERT",
	}
	for i := range want {
		if got[i] != want[i] {
			t.Fatalf("unexpected order at index %d: got=%v want=%v", i, got, want)
		}
	}
}

func TestSortBatchEventsParentFirstRestaurantOrder(t *testing.T) {
	events := []*syncpb.SyncEvent{
		{EntityType: "stock_movements", Action: "INSERT", PayloadJson: []byte(`{"id":"sm1"}`)},
		{EntityType: "restaurant_order_items", Action: "INSERT", PayloadJson: []byte(`{"id":"roi1"}`)},
		{EntityType: "restaurant_orders", Action: "INSERT", PayloadJson: []byte(`{"id":"ro1","pos_transaction_id":"t1"}`)},
		{EntityType: "pos_payments", Action: "INSERT", PayloadJson: []byte(`{"id":"p1"}`)},
		{EntityType: "pos_transaction_lines", Action: "INSERT", PayloadJson: []byte(`{"id":"l1"}`)},
		{EntityType: "pos_transactions", Action: "INSERT", PayloadJson: []byte(`{"id":"t1"}`)},
		{EntityType: "cashier_sessions", Action: "UPDATE", PayloadJson: []byte(`{"id":"s1"}`)},
	}

	sorted := sortBatchEventsParentFirst(events)
	want := []string{
		"cashier_sessions",
		"pos_transactions",
		"pos_transaction_lines",
		"pos_payments",
		"restaurant_orders",
		"restaurant_order_items",
		"stock_movements",
	}
	for i, w := range want {
		if sorted[i].EntityType != w {
			t.Fatalf("index %d: got %q, want %q", i, sorted[i].EntityType, w)
		}
	}
}

type fakeBoolRow struct {
	val bool
	err error
}

func (r fakeBoolRow) Scan(dest ...any) error {
	if r.err != nil {
		return r.err
	}
	if len(dest) == 1 {
		if ptr, ok := dest[0].(*bool); ok {
			*ptr = r.val
			return nil
		}
	}
	return fmt.Errorf("unexpected scan dest %T", dest)
}

type fakeRefCheckDB struct {
	tables   map[string]bool
	existing map[string]map[string]bool
}

func (f *fakeRefCheckDB) Exec(context.Context, string, ...interface{}) (pgconn.CommandTag, error) {
	return pgconn.CommandTag{}, nil
}
func (f *fakeRefCheckDB) Query(context.Context, string, ...interface{}) (pgx.Rows, error) {
	return nil, errors.New("not implemented")
}
func (f *fakeRefCheckDB) CopyFrom(context.Context, pgx.Identifier, []string, pgx.CopyFromSource) (int64, error) {
	return 0, errors.New("not implemented")
}
func (f *fakeRefCheckDB) QueryRow(_ context.Context, sql string, args ...interface{}) pgx.Row {
	if strings.Contains(sql, "to_regclass") && len(args) == 1 {
		tbl, _ := args[0].(string)
		return fakeBoolRow{val: f.tables[tbl]}
	}
	if len(args) == 1 {
		id, _ := args[0].(string)
		for tbl, ids := range f.existing {
			if strings.Contains(sql, tbl) {
				return fakeBoolRow{val: ids[id]}
			}
		}
	}
	return fakeBoolRow{val: false}
}

func TestSanitizeRestaurantOrderSyncPayload(t *testing.T) {
	ctx := context.Background()
	missingCartID := "11111111-1111-4111-8111-111111111111"
	existingCartID := "22222222-2222-4222-8222-222222222222"
	missingKioskID := "33333333-3333-4333-8333-333333333333"
	existingKioskID := "44444444-4444-4444-8444-444444444444"

	db := &fakeRefCheckDB{
		tables: map[string]bool{
			"restaurant_carts": true,
			"kiosk_sessions":   true,
		},
		existing: map[string]map[string]bool{
			"restaurant_carts": {existingCartID: true},
			"kiosk_sessions":   {existingKioskID: true},
		},
	}

	// Missing local-only references are stripped to null to avoid SQLSTATE 23503.
	raw := []byte(fmt.Sprintf(`{"id":"55555555-5555-4555-8555-555555555555","source_cart_id":%q,"kiosk_session_id":%q,"order_number":"RORD-1"}`, missingCartID, missingKioskID))
	got, err := sanitizeRestaurantOrderSyncPayload(ctx, db, raw)
	if err != nil {
		t.Fatalf("sanitize missing refs: %v", err)
	}
	var parsed map[string]json.RawMessage
	if err := json.Unmarshal(got, &parsed); err != nil {
		t.Fatalf("unmarshal sanitized: %v", err)
	}
	if string(parsed["source_cart_id"]) != "null" {
		t.Fatalf("expected missing source_cart_id to be null, got %s", parsed["source_cart_id"])
	}
	if string(parsed["kiosk_session_id"]) != "null" {
		t.Fatalf("expected missing kiosk_session_id to be null, got %s", parsed["kiosk_session_id"])
	}

	// Existing cloud references are preserved unchanged.
	rawPresent := []byte(fmt.Sprintf(`{"id":"55555555-5555-4555-8555-555555555555","source_cart_id":%q,"kiosk_session_id":%q}`, existingCartID, existingKioskID))
	gotPresent, err := sanitizeRestaurantOrderSyncPayload(ctx, db, rawPresent)
	if err != nil {
		t.Fatalf("sanitize present refs: %v", err)
	}
	if string(gotPresent) != string(rawPresent) {
		t.Fatalf("expected existing refs to be preserved, got %s", gotPresent)
	}
}

func TestCheckoutParentsBeforePOS(t *testing.T) {
	dsn := os.Getenv("NEMBUS_SYNC_TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("set NEMBUS_SYNC_TEST_DATABASE_URL to run PostgreSQL integration tests")
	}
	ctx := context.Background()
	admin, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer admin.Close()
	schema := fmt.Sprintf("sync_test_%d", time.Now().UnixNano())
	if _, err := admin.Exec(ctx, "CREATE SCHEMA "+schema); err != nil {
		t.Fatal(err)
	}
	defer func() { _, _ = admin.Exec(ctx, "DROP SCHEMA "+schema+" CASCADE") }()
	cfg, err := pgxpool.ParseConfig(dsn)
	if err != nil {
		t.Fatal(err)
	}
	cfg.ConnConfig.RuntimeParams["search_path"] = schema
	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	_, err = pool.Exec(ctx, `
		CREATE TABLE carts (id uuid PRIMARY KEY);
		CREATE TABLE sales_orders_v2 (id uuid PRIMARY KEY, source_cart_id uuid REFERENCES carts(id));
		CREATE TABLE cashier_sessions (id uuid PRIMARY KEY, pos_terminal_id integer);
		CREATE TABLE pos_transactions (id uuid PRIMARY KEY, store_id integer, pos_terminal_id integer, cashier_session_id uuid REFERENCES cashier_sessions(id),
			sales_order_id uuid REFERENCES sales_orders_v2(id), source_cart_id uuid REFERENCES carts(id), total_amount numeric);
		CREATE TABLE pos_transaction_lines (id uuid PRIMARY KEY, transaction_id uuid REFERENCES pos_transactions(id));
		CREATE TABLE pos_payments (id uuid PRIMARY KEY, transaction_id uuid REFERENCES pos_transactions(id), amount numeric);
	`)
	if err != nil {
		t.Fatal(err)
	}
	s := &SyncServer{}
	upsert := func(table, payload string) error {
		return s.upsertEntityJSON(ctx, pool, table, "INSERT", []byte(payload))
	}
	if err := upsert("cashier_sessions", `{"id":"00000000-0000-0000-0000-000000000010","pos_terminal_id":1}`); err != nil {
		t.Fatal(err)
	}
	transaction := `{"id":"00000000-0000-0000-0000-000000000020","store_id":1,"pos_terminal_id":1,"cashier_session_id":"00000000-0000-0000-0000-000000000010","sales_order_id":"00000000-0000-0000-0000-000000000002","source_cart_id":"00000000-0000-0000-0000-000000000001","total_amount":10}`
	// Reproduce the real queue error even with an already synced session.
	err = upsert("pos_transactions", transaction)
	var pgErr *pgconn.PgError
	if !errors.As(err, &pgErr) || pgErr.Code != "23503" || pgErr.ConstraintName != "pos_transactions_sales_order_id_fkey" {
		t.Fatalf("expected original sales-order FK error, got %v", err)
	}
	for _, event := range []struct{ table, payload string }{
		{"carts", `{"id":"00000000-0000-0000-0000-000000000001"}`},
		{"sales_orders_v2", `{"id":"00000000-0000-0000-0000-000000000002","source_cart_id":"00000000-0000-0000-0000-000000000001"}`},
		{"pos_transactions", transaction},
		{"pos_transaction_lines", `{"id":"00000000-0000-0000-0000-000000000030","transaction_id":"00000000-0000-0000-0000-000000000020"}`},
		{"pos_payments", `{"id":"00000000-0000-0000-0000-000000000040","transaction_id":"00000000-0000-0000-0000-000000000020","amount":10}`},
	} {
		for attempt := 0; attempt < 2; attempt++ {
			if err := upsert(event.table, event.payload); err != nil {
				t.Fatalf("%s: %v", event.table, err)
			}
		}
	}
	var count int
	if err := pool.QueryRow(ctx, "SELECT count(*) FROM pos_payments WHERE transaction_id='00000000-0000-0000-0000-000000000020' AND amount=10").Scan(&count); err != nil || count != 1 {
		t.Fatalf("payment was not persisted exactly once: count=%d err=%v", count, err)
	}
	// An invalid retry must fail, rather than being acknowledged by DO NOTHING.
	if err := upsert("pos_payments", `{"id":"00000000-0000-0000-0000-000000000040","transaction_id":"00000000-0000-0000-0000-000000000999","amount":20}`); err == nil {
		t.Fatal("invalid conflicting update was silently accepted")
	}
}

func TestCustomerCreationSyncPreservesIdentity(t *testing.T) {
	dsn := os.Getenv("NEMBUS_SYNC_TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("set NEMBUS_SYNC_TEST_DATABASE_URL to run PostgreSQL integration tests")
	}
	ctx := context.Background()
	admin, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer admin.Close()
	schema := fmt.Sprintf("customer_sync_test_%d", time.Now().UnixNano())
	if _, err := admin.Exec(ctx, "CREATE SCHEMA "+schema); err != nil {
		t.Fatal(err)
	}
	defer func() { _, _ = admin.Exec(ctx, "DROP SCHEMA "+schema+" CASCADE") }()
	cfg, err := pgxpool.ParseConfig(dsn)
	if err != nil {
		t.Fatal(err)
	}
	cfg.ConnConfig.RuntimeParams["search_path"] = schema
	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	if _, err := pool.Exec(ctx, `CREATE TABLE customers (
		id uuid PRIMARY KEY, organization_id integer NOT NULL,
		customer_code text NOT NULL, name text NOT NULL,
		UNIQUE (organization_id, customer_code))`); err != nil {
		t.Fatal(err)
	}
	s := &SyncServer{}
	const cust101 = "00000000-0000-0000-0000-000000000101"
	const cust102 = "00000000-0000-0000-0000-000000000102"
	created := []byte(`{"id":"` + cust101 + `","organization_id":1,"customer_code":"POS-101","name":"From POS"}`)
	if err := s.upsertEntityJSON(ctx, pool, "customers", "INSERT", created); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `UPDATE customers SET name='Edited in cloud' WHERE id='`+cust101+`'::uuid`); err != nil {
		t.Fatal(err)
	}
	// Retrying creation acknowledges the same identity without reverting a
	// cloud-side edit made after the first successful push.
	if err := s.upsertEntityJSON(ctx, pool, "customers", "INSERT", created); err != nil {
		t.Fatal(err)
	}
	var name string
	if err := pool.QueryRow(ctx, `SELECT name FROM customers WHERE id='`+cust101+`'::uuid`).Scan(&name); err != nil || name != "Edited in cloud" {
		t.Fatalf("customer creation retry changed cloud data: name=%q err=%v", name, err)
	}
	if err := s.upsertEntityJSON(ctx, pool, "customers", "INSERT", []byte(`{"id":"`+cust101+`","organization_id":1,"customer_code":"OTHER","name":"Collision"}`)); err == nil || !strings.Contains(err.Error(), "ID collision") {
		t.Fatalf("expected customer ID collision, got %v", err)
	}
	if err := s.upsertEntityJSON(ctx, pool, "customers", "INSERT", []byte(`{"id":"`+cust102+`","organization_id":1,"customer_code":"POS-101","name":"Duplicate"}`)); err == nil {
		t.Fatal("duplicate customer code was accepted under a different ID")
	}
	if err := s.upsertEntityJSON(ctx, pool, "customers", "UPDATE", created); err == nil {
		t.Fatal("unexpected customer update was accepted")
	}
}

func TestUpsertAcceptedEntityTypes(t *testing.T) {
	s := &SyncServer{}
	ctx := context.Background()

	// Empty payload check
	err := s.upsertEntityJSON(ctx, nil, "sales_returns", "INSERT", []byte{})
	if err == nil || !strings.Contains(err.Error(), "empty sync payload for sales_returns") {
		t.Fatalf("expected empty payload error, got %v", err)
	}

	// Unsupported table check
	err = s.upsertEntityJSON(ctx, nil, "unknown_table_foo", "INSERT", []byte(`{"id":1}`))
	if err == nil || !strings.Contains(err.Error(), "unsupported entity type for upsert: unknown_table_foo") {
		t.Fatalf("expected unsupported entity type error, got %v", err)
	}

	// Ensure sales_returns, sales_return_lines, stock_movements, and notification_events are accepted as valid tables
	for _, table := range []string{"sales_returns", "sales_return_lines", "stock_movements", "notification_events"} {
		err := s.upsertEntityJSON(ctx, nil, table, "INSERT", []byte(`{"id":1}`))
		// With nil pool, it should pass the validTables check and fail on getTableUpdateClause
		if err != nil && strings.Contains(err.Error(), "unsupported entity type for upsert") {
			t.Errorf("entity type %s was rejected as unsupported by upsertEntityJSON", table)
		}
	}
}

func TestSyncServerUpsertReturnsAndMovements(t *testing.T) {
	dsn := os.Getenv("NEMBUS_SYNC_TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("set NEMBUS_SYNC_TEST_DATABASE_URL to run PostgreSQL integration tests")
	}
	ctx := context.Background()
	admin, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer admin.Close()
	schema := fmt.Sprintf("returns_movements_test_%d", time.Now().UnixNano())
	if _, err := admin.Exec(ctx, "CREATE SCHEMA "+schema); err != nil {
		t.Fatal(err)
	}
	defer func() { _, _ = admin.Exec(ctx, "DROP SCHEMA "+schema+" CASCADE") }()
	cfg, err := pgxpool.ParseConfig(dsn)
	if err != nil {
		t.Fatal(err)
	}
	cfg.ConnConfig.RuntimeParams["search_path"] = schema
	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()

	_, err = pool.Exec(ctx, `
		CREATE TABLE sales_returns (
			id uuid PRIMARY KEY,
			store_id integer,
			return_number text,
			status text,
			subtotal numeric,
			total_refund_amount numeric,
			created_at timestamp DEFAULT now(),
			updated_at timestamp DEFAULT now()
		);
		CREATE TABLE sales_return_lines (
			id uuid PRIMARY KEY,
			return_id uuid REFERENCES sales_returns(id),
			quantity numeric,
			refund_amount numeric,
			created_at timestamp DEFAULT now(),
			updated_at timestamp DEFAULT now()
		);
		CREATE TABLE stock_movements (
			id uuid PRIMARY KEY,
			movement_type text,
			quantity numeric,
			status text,
			created_at timestamp DEFAULT now(),
			updated_at timestamp DEFAULT now()
		);
	`)
	if err != nil {
		t.Fatal(err)
	}

	s := &SyncServer{}
	upsert := func(table, payload string) error {
		return s.upsertEntityJSON(ctx, pool, table, "INSERT", []byte(payload))
	}

	const retUUID = "00000000-0000-0000-0000-000000000100"
	const lineUUID = "00000000-0000-0000-0000-000000000200"
	const smUUID = "00000000-0000-0000-0000-000000000300"

	// 1. Upsert sales_returns
	retPayload := `{"id":"` + retUUID + `","store_id":1,"return_number":"RET-001","status":"pending","subtotal":50.00,"total_refund_amount":57.50}`
	if err := upsert("sales_returns", retPayload); err != nil {
		t.Fatalf("upsert sales_returns: %v", err)
	}

	// 2. Upsert sales_return_lines
	linePayload := `{"id":"` + lineUUID + `","return_id":"` + retUUID + `","quantity":1.000,"refund_amount":57.50}`
	if err := upsert("sales_return_lines", linePayload); err != nil {
		t.Fatalf("upsert sales_return_lines: %v", err)
	}

	// 3. Upsert stock_movements
	smPayload := `{"id":"` + smUUID + `","movement_type":"waste","quantity":-1.000,"status":"completed"}`
	if err := upsert("stock_movements", smPayload); err != nil {
		t.Fatalf("upsert stock_movements: %v", err)
	}

	// Verify records in database
	var retCount, lineCount, smCount int
	if err := pool.QueryRow(ctx, "SELECT count(*) FROM sales_returns WHERE id='"+retUUID+"'::uuid AND status='pending'").Scan(&retCount); err != nil || retCount != 1 {
		t.Fatalf("sales_returns not inserted correctly: count=%d, err=%v", retCount, err)
	}
	if err := pool.QueryRow(ctx, "SELECT count(*) FROM sales_return_lines WHERE id='"+lineUUID+"'::uuid AND return_id='"+retUUID+"'::uuid").Scan(&lineCount); err != nil || lineCount != 1 {
		t.Fatalf("sales_return_lines not inserted correctly: count=%d, err=%v", lineCount, err)
	}
	if err := pool.QueryRow(ctx, "SELECT count(*) FROM stock_movements WHERE id='"+smUUID+"'::uuid AND movement_type='waste'").Scan(&smCount); err != nil || smCount != 1 {
		t.Fatalf("stock_movements not inserted correctly: count=%d, err=%v", smCount, err)
	}

	// Update existing record via upsert (idempotent / on conflict)
	retUpdate := `{"id":"` + retUUID + `","store_id":1,"return_number":"RET-001","status":"completed","subtotal":50.00,"total_refund_amount":57.50}`
	if err := upsert("sales_returns", retUpdate); err != nil {
		t.Fatalf("upsert sales_returns update: %v", err)
	}
	var newStatus string
	if err := pool.QueryRow(ctx, "SELECT status FROM sales_returns WHERE id='"+retUUID+"'::uuid").Scan(&newStatus); err != nil || newStatus != "completed" {
		t.Fatalf("sales_returns status not updated: status=%s, err=%v", newStatus, err)
	}
}
