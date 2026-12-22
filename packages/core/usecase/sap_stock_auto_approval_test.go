package usecase

import (
	"context"
	"encoding/json"
	"os"
	"sync"
	"testing"
	"time"

	"github.com/NasTecSol/nembus-core/repository"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestStockHoldAutoApproveEnabled(t *testing.T) {
	base := repository.ApprovalPolicy{Domain: "sap_invoice", Action: "stock_hold", IsEnabled: true, RequiresApproval: true}
	for _, tc := range []struct {
		name   string
		rules  string
		change func(*repository.ApprovalPolicy)
		want   bool
	}{
		{name: "enabled", rules: `{"auto_approve":true,"allow_adjustment_force":false}`, want: true},
		{name: "missing", rules: `{}`},
		{name: "false", rules: `{"auto_approve":false}`},
		{name: "string", rules: `{"auto_approve":"true"}`},
		{name: "invalid", rules: `{`},
		{name: "disabled", rules: `{"auto_approve":true}`, change: func(p *repository.ApprovalPolicy) { p.IsEnabled = false }},
		{name: "no approval", rules: `{"auto_approve":true}`, change: func(p *repository.ApprovalPolicy) { p.RequiresApproval = false }},
		{name: "other domain", rules: `{"auto_approve":true}`, change: func(p *repository.ApprovalPolicy) { p.Domain = "catalog" }},
		{name: "other action", rules: `{"auto_approve":true}`, change: func(p *repository.ApprovalPolicy) { p.Action = "other" }},
	} {
		t.Run(tc.name, func(t *testing.T) {
			p := base
			p.Rules = json.RawMessage(tc.rules)
			if tc.change != nil {
				tc.change(&p)
			}
			if got := stockHoldAutoApproveEnabled(p); got != tc.want {
				t.Fatalf("got %v, want %v", got, tc.want)
			}
		})
	}
}

func TestStockHoldHasEnough(t *testing.T) {
	for _, tc := range []struct {
		name  string
		items []ShortageItemInfo
		want  bool
	}{
		{name: "empty"},
		{name: "partial", items: []ShortageItemInfo{{ProductSKU: "TEA", Quantity: 5, SAPOnHand: 8}, {ProductSKU: "COFFEE", Quantity: 3, SAPOnHand: 2}}},
		{name: "exact", items: []ShortageItemInfo{{ProductSKU: "TEA", Quantity: 5, SAPOnHand: 5}, {ProductID: 2, Quantity: 3, SAPOnHand: 3}}, want: true},
		{name: "duplicate sku", items: []ShortageItemInfo{{ProductSKU: "TEA", Quantity: 3, SAPOnHand: 5}, {ProductSKU: "tea", Quantity: 3, SAPOnHand: 5}}},
		{name: "missing identity", items: []ShortageItemInfo{{Quantity: 1, SAPOnHand: 5}}},
		{name: "invalid quantity", items: []ShortageItemInfo{{ProductID: 1, Quantity: 0, SAPOnHand: 5}}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			if got := stockHoldHasEnough(tc.items); got != tc.want {
				t.Fatalf("got %v, want %v", got, tc.want)
			}
		})
	}
}

func TestStockHoldRefreshPreservesPayload(t *testing.T) {
	raw := json.RawMessage(`{"warehouse_code":"01","extra":"keep","shortage_items":[{"product_sku":"TEA","quantity":3,"sap_on_hand":0,"batch":"B1"}]}`)
	updated, changed := updateStockHoldPayloadOnHand(raw, 10, "tea", 5)
	if !changed {
		t.Fatal("expected stock update")
	}
	var payload map[string]any
	if err := json.Unmarshal(updated, &payload); err != nil {
		t.Fatal(err)
	}
	item := payload["shortage_items"].([]any)[0].(map[string]any)
	if payload["extra"] != "keep" || item["batch"] != "B1" || item["sap_on_hand"] != float64(5) {
		t.Fatalf("unexpected payload: %s", updated)
	}
}

// Run against a disposable PostgreSQL database with permission to create schemas.
func TestStockHoldAutoApprovalPostgres(t *testing.T) {
	dsn := os.Getenv("NEMBUS_STOCK_HOLD_TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("set NEMBUS_STOCK_HOLD_TEST_DATABASE_URL for PostgreSQL integration tests")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	admin, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	schema := "stock_hold_" + uuid.NewString()[:8]
	quoted := pgx.Identifier{schema}.Sanitize()
	if _, err = admin.Exec(ctx, "CREATE SCHEMA "+quoted); err != nil {
		admin.Close()
		t.Fatal(err)
	}
	t.Cleanup(func() { _, _ = admin.Exec(context.Background(), "DROP SCHEMA "+quoted+" CASCADE"); admin.Close() })
	cfg, err := pgxpool.ParseConfig(dsn)
	if err != nil {
		t.Fatal(err)
	}
	cfg.ConnConfig.RuntimeParams["search_path"] = schema
	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	_, err = pool.Exec(ctx, `
		CREATE TABLE stores (id int PRIMARY KEY, organization_id int NOT NULL);
		CREATE TABLE pos_transactions (id uuid PRIMARY KEY, store_id int, metadata jsonb DEFAULT '{}', updated_at timestamp DEFAULT now(),
			CHECK (NOT (metadata ? 'fail' AND metadata->>'sap_sync_state' = 'approved_pending_upload')));
		CREATE TABLE sales_orders_v2 (id uuid PRIMARY KEY, organization_id int, store_id int, metadata jsonb DEFAULT '{}', updated_at timestamp DEFAULT now());
		CREATE TABLE approval_policies (id serial PRIMARY KEY, organization_id int, domain text, action text, is_enabled bool, requires_approval bool,
			required_permission text, rules jsonb, created_at timestamp DEFAULT now(), updated_at timestamp DEFAULT now());
		CREATE TABLE approval_requests (id bigserial PRIMARY KEY, organization_id int, domain text, action text, entity_type text, entity_id text,
			status text DEFAULT 'pending', requested_by int, required_permission text, summary text, payload jsonb, submission_notes text,
			decision_notes text, reviewed_by int, reviewed_at timestamp, metadata jsonb DEFAULT '{}', created_at timestamp DEFAULT now(), updated_at timestamp DEFAULT now());
		CREATE TABLE approval_request_logs (id bigserial PRIMARY KEY, approval_request_id bigint, user_id int, action text, notes text, metadata jsonb, created_at timestamp DEFAULT now());
		INSERT INTO stores VALUES (1, 1), (2, 1);
		INSERT INTO approval_policies (organization_id, domain, action, is_enabled, requires_approval, required_permission, rules)
		VALUES (1, 'sap_invoice', 'stock_hold', true, true, 'review', '{"auto_approve":true}');`)
	if err != nil {
		t.Fatal(err)
	}
	uc := NewSAPMigrationUseCase(pool)
	newHold := func(store int32, warehouse string, sales, fail bool) int64 {
		t.Helper()
		entity := uuid.New()
		payload := SAPInvoiceStockPayload{StoreID: store, WarehouseCode: warehouse, ShortageItems: []ShortageItemInfo{{ProductSKU: "TEA", Quantity: 5, SAPOnHand: 0}}}
		entityType := "pos_transaction"
		if sales {
			entityType = "sales_order_v2"
			payload.SalesOrderID = entity.String()
			_, err = pool.Exec(ctx, `INSERT INTO sales_orders_v2 (id, organization_id, store_id) VALUES ($1, 1, $2)`, entity, store)
		} else {
			payload.TransactionID = entity
			meta := `{}`
			if fail {
				meta = `{"fail":true}`
			}
			_, err = pool.Exec(ctx, `INSERT INTO pos_transactions (id, store_id, metadata) VALUES ($1, $2, $3)`, entity, store, meta)
		}
		if err != nil {
			t.Fatal(err)
		}
		raw, err := json.Marshal(payload)
		if err != nil {
			t.Fatal(err)
		}
		var id int64
		err = pool.QueryRow(ctx, `INSERT INTO approval_requests (organization_id, domain, action, entity_type, entity_id, required_permission, summary, payload)
			VALUES (1, 'sap_invoice', 'stock_hold', $1, $2, 'review', 'hold', $3) RETURNING id`, entityType, entity.String(), raw).Scan(&id)
		if err != nil {
			t.Fatal(err)
		}
		return id
	}
	refresh := func(store int64, code string, qty float64) {
		t.Helper()
		tx, err := pool.Begin(ctx)
		if err != nil {
			t.Fatal(err)
		}
		if err := refreshPendingStockHoldOnHand(ctx, tx, 1, store, 10, code, "TEA", qty); err != nil {
			_ = tx.Rollback(ctx)
			t.Fatal(err)
		}
		if err := tx.Commit(ctx); err != nil {
			t.Fatal(err)
		}
		uc.reviewPendingStockHolds(ctx, 1, store, code)
	}
	status := func(id int64) string {
		t.Helper()
		var s string
		if err := pool.QueryRow(ctx, `SELECT status FROM approval_requests WHERE id=$1`, id).Scan(&s); err != nil {
			t.Fatal(err)
		}
		return s
	}
	assertStatus := func(id int64, want string) {
		t.Helper()
		if got := status(id); got != want {
			t.Fatalf("request %d: got %s want %s", id, got, want)
		}
	}
	id := newHold(1, "01", false, false)
	refresh(2, "02", 10)
	assertStatus(id, "pending")
	refresh(1, "02", 10)
	assertStatus(id, "pending")
	refresh(1, "01", 4)
	assertStatus(id, "pending")
	refresh(1, "01", 5)
	assertStatus(id, "approved")
	refresh(1, "01", 5)
	assertStatus(id, "approved")
	var logs int
	if err := pool.QueryRow(ctx, `SELECT count(*) FROM approval_request_logs WHERE approval_request_id=$1 AND action='approved' AND user_id IS NULL`, id).Scan(&logs); err != nil || logs != 1 {
		t.Fatalf("approval logs=%d err=%v", logs, err)
	}
	var state string
	if err := pool.QueryRow(ctx, `SELECT p.metadata->>'sap_sync_state' FROM pos_transactions p JOIN approval_requests a ON a.entity_id=p.id::text WHERE a.id=$1`, id).Scan(&state); err != nil || state != "approved_pending_upload" {
		t.Fatalf("state=%s err=%v", state, err)
	}
	if _, err := pool.Exec(ctx, `UPDATE approval_policies SET rules='{}'`); err != nil {
		t.Fatal(err)
	}
	manual := newHold(1, "01", true, false)
	refresh(1, "01", 8)
	assertStatus(manual, "pending")
	if _, err := pool.Exec(ctx, `UPDATE approval_policies SET rules='{"auto_approve":true}'`); err != nil {
		t.Fatal(err)
	}
	var wg sync.WaitGroup
	for i := 0; i < 2; i++ {
		wg.Add(1)
		go func() { defer wg.Done(); _, _ = uc.reviewStockHold(ctx, 1, 1, "01", manual) }()
	}
	wg.Wait()
	assertStatus(manual, "approved")
	if err := pool.QueryRow(ctx, `SELECT count(*) FROM approval_request_logs WHERE approval_request_id=$1 AND action='approved'`, manual).Scan(&logs); err != nil || logs != 1 {
		t.Fatalf("sales approval logs=%d err=%v", logs, err)
	}
	failed := newHold(1, "01", false, true)
	refresh(1, "01", 10)
	assertStatus(failed, "pending")
	if err := pool.QueryRow(ctx, `SELECT count(*) FROM approval_request_logs WHERE approval_request_id=$1 AND action='auto_approve_failed'`, failed).Scan(&logs); err != nil || logs != 1 {
		t.Fatalf("failure logs=%d err=%v", logs, err)
	}
	if _, err := pool.Exec(ctx, `UPDATE approval_requests SET status='processing' WHERE id=$1`, failed); err != nil {
		t.Fatal(err)
	}
	uc.reviewPendingStockHolds(ctx, 1, 1, "01")
	assertStatus(failed, "processing")
}
