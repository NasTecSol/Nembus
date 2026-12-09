package possync

import (
	"context"
	"errors"
	"fmt"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

func TestParseDeviceIdentity(t *testing.T) {
	for _, raw := range []string{`{"store_id":"1","terminal_id":"7","terminal_code":"T07"}`, `{"store_id":1,"terminal_id":7,"terminal_code":"T07"}`} {
		device, err := ParseDeviceIdentity(raw)
		if err != nil || device.StoreID != 1 || device.TerminalID == nil || *device.TerminalID != 7 || device.TerminalCode != "T07" || device.Name != "POS Terminal" {
			t.Fatalf("parse %s: device=%+v err=%v", raw, device, err)
		}
	}
	for _, raw := range []string{`{}`, `{"app_language":"en"}`, `{"store_id":""}`} {
		if _, err := ParseDeviceIdentity(raw); !errors.Is(err, ErrDeviceConfigIncomplete) {
			t.Fatalf("incomplete config %s: %v", raw, err)
		}
	}
	for _, raw := range []string{`invalid`, `{"store_id":-1}`, `{"store_id":1.5}`, `{"store_id":1,"terminal_id":"bad"}`} {
		if _, err := ParseDeviceIdentity(raw); err == nil || errors.Is(err, ErrDeviceConfigIncomplete) {
			t.Fatalf("invalid config accepted: %s err=%v", raw, err)
		}
	}
}

func TestDeviceHelpersNilPool(t *testing.T) {
	ctx := context.Background()

	valid, _, err := ValidateStoredDeviceIdentity(ctx, nil)
	if valid || err == nil {
		t.Fatalf("ValidateStoredDeviceIdentity(nil): valid=%v err=%v, want false + error", valid, err)
	}

	if err := SwitchDeviceStore(ctx, nil, DeviceIdentity{StoreID: 1}); err == nil {
		t.Fatal("SwitchDeviceStore(nil): expected error, got nil")
	}

	storeID, err := GetBoundStoreID(ctx, nil)
	if storeID != 0 || err != nil {
		t.Fatalf("GetBoundStoreID(nil): storeID=%d err=%v, want 0, nil", storeID, err)
	}
}

func TestValidateStoredDeviceIdentityAndSwitchDeviceStore(t *testing.T) {
	dsn := os.Getenv("NEMBUS_SYNC_TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("set NEMBUS_SYNC_TEST_DATABASE_URL for PostgreSQL tests")
	}
	ctx := context.Background()
	admin, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer admin.Close()

	schema := fmt.Sprintf("mobile_device_switch_test_%d", time.Now().UnixNano())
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
		CREATE TABLE stores(id integer PRIMARY KEY);
		CREATE TABLE pos_terminals(id integer PRIMARY KEY, store_id integer REFERENCES stores(id), terminal_code text);
		CREATE TABLE local_device_config(id serial PRIMARY KEY, device_name text, store_id integer, pos_terminal_id integer);
		CREATE TABLE sync_queue(id serial PRIMARY KEY, status text NOT NULL);
		INSERT INTO stores VALUES (1), (2);
		INSERT INTO pos_terminals VALUES (7, 1, 'T-07'), (8, 2, 'T-08');
	`)
	if err != nil {
		t.Fatal(err)
	}

	if valid, reason, err := ValidateStoredDeviceIdentity(ctx, pool); err != nil || valid || reason != "no store configured" {
		t.Fatalf("empty ValidateStoredDeviceIdentity = (%v, %q, %v)", valid, reason, err)
	}
	if bound, err := GetBoundStoreID(ctx, pool); err != nil || bound != 0 {
		t.Fatalf("empty GetBoundStoreID = (%d, %v)", bound, err)
	}

	t7 := int32(7)
	if err := SaveDeviceIdentity(ctx, pool, DeviceIdentity{StoreID: 1, TerminalID: &t7, Name: "Mobile 1"}); err != nil {
		t.Fatal(err)
	}
	if valid, reason, err := ValidateStoredDeviceIdentity(ctx, pool); err != nil || !valid || reason != "" {
		t.Fatalf("valid ValidateStoredDeviceIdentity = (%v, %q, %v)", valid, reason, err)
	}
	if bound, err := GetBoundStoreID(ctx, pool); err != nil || bound != 1 {
		t.Fatalf("bound GetBoundStoreID = (%d, %v)", bound, err)
	}

	t8 := int32(8)
	for _, status := range []string{"pending", "failed", "quarantined"} {
		if _, err := pool.Exec(ctx, `TRUNCATE sync_queue`); err != nil {
			t.Fatal(err)
		}
		if _, err := pool.Exec(ctx, `INSERT INTO sync_queue(status) VALUES ($1)`, status); err != nil {
			t.Fatal(err)
		}
		err := SwitchDeviceStore(ctx, pool, DeviceIdentity{StoreID: 2, TerminalID: &t8, Name: "Mobile 2"})
		if err == nil || !strings.Contains(err.Error(), "cannot switch store while 1 unsynced or quarantined outbox item(s) remain") {
			t.Fatalf("SwitchDeviceStore with %s row: err=%v, want blocked outbox error", status, err)
		}
	}

	if _, err := pool.Exec(ctx, `TRUNCATE sync_queue; INSERT INTO sync_queue(status) VALUES ('synced')`); err != nil {
		t.Fatal(err)
	}
	if err := SwitchDeviceStore(ctx, pool, DeviceIdentity{StoreID: 2, TerminalID: nil, Name: "Mobile 2"}); err == nil {
		t.Fatal("SwitchDeviceStore without terminal: expected error, got nil")
	}
	if err := SwitchDeviceStore(ctx, pool, DeviceIdentity{StoreID: 2, TerminalID: &t7, Name: "Mobile 2"}); err == nil {
		t.Fatal("SwitchDeviceStore with mismatched terminal: expected error, got nil")
	}
	if err := SwitchDeviceStore(ctx, pool, DeviceIdentity{StoreID: 2, TerminalID: &t8, Name: "Mobile 2"}); err != nil {
		t.Fatalf("valid SwitchDeviceStore failed: %v", err)
	}
	if bound, err := GetBoundStoreID(ctx, pool); err != nil || bound != 2 {
		t.Fatalf("post-switch GetBoundStoreID = (%d, %v)", bound, err)
	}
	if _, err := pool.Exec(ctx, `
		ALTER TABLE sync_queue ADD COLUMN IF NOT EXISTS payload jsonb DEFAULT '{}'::jsonb;
		ALTER TABLE sync_queue ADD COLUMN IF NOT EXISTS correlation_id text;
		ALTER TABLE sync_queue ADD COLUMN IF NOT EXISTS last_error text;
		ALTER TABLE sync_queue ADD COLUMN IF NOT EXISTS error_class text;
		ALTER TABLE sync_queue ADD COLUMN IF NOT EXISTS quarantined_at timestamptz;
		TRUNCATE sync_queue;
		INSERT INTO sync_queue(status, payload, correlation_id) VALUES
			('pending', '{"store_id":133}', 'mob-133'),
			('pending', '{"transaction_id":"tx-133"}', 'mob-133'),
			('pending', '{"store_id":2}', 'mob-valid');
	`); err != nil {
		t.Fatal(err)
	}
	if qCount, err := QuarantineStaleRestoreOutbox(ctx, pool, "stale restore", 2); err != nil || qCount != 2 {
		t.Fatalf("QuarantineStaleRestoreOutbox = (%d, %v), want (2, nil)", qCount, err)
	}
	var kept int64
	if err := pool.QueryRow(ctx, `SELECT COUNT(*) FROM sync_queue WHERE status = 'pending' AND correlation_id = 'mob-valid'`).Scan(&kept); err != nil || kept != 1 {
		t.Fatalf("kept pending = (%d, %v), want (1, nil)", kept, err)
	}
	if err := SwitchDeviceStore(ctx, pool, DeviceIdentity{StoreID: 1, TerminalID: &t7, Name: "Mobile 1"}); err == nil {
		t.Fatal("SwitchDeviceStore must block while store 2 still has a pending sale")
	}
	if _, err := pool.Exec(ctx, `UPDATE sync_queue SET status = 'synced' WHERE correlation_id = 'mob-valid'`); err != nil {
		t.Fatal(err)
	}
	if err := SwitchDeviceStore(ctx, pool, DeviceIdentity{StoreID: 1, TerminalID: &t7, Name: "Mobile 1"}); err != nil {
		t.Fatalf("SwitchDeviceStore should discard store 133 after the valid sale is synced: %v", err)
	}
}

func TestClassifySyncErrorOwnershipPermanent(t *testing.T) {
	for _, msg := range []string{
		"server rejected: ownership violation on pos_transactions: payload store_id 133 does not match authorized store 1",
		"server rejected: store_id mismatch: event store 133 does not match authenticated terminal store 1",
		"server rejected: ownership violation on restaurant_order_items: parent order 3fb845f7 belongs to store 133, not authorized store 1",
		"terminal 6 does not belong to store 133",
	} {
		if got := ClassifySyncError(fmt.Errorf("%s", msg)); got != ErrorClassPermanent {
			t.Fatalf("ClassifySyncError(%q) = %s, want permanent", msg, got)
		}
	}
}
