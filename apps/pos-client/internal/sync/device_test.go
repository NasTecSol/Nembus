package sync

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

func TestSaveDeviceIdentityAndPreserveExistingConfiguration(t *testing.T) {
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
	schema := fmt.Sprintf("device_test_%d", time.Now().UnixNano())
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
	_, err = pool.Exec(ctx, `CREATE TABLE stores(id integer PRIMARY KEY);
		CREATE TABLE pos_terminals(id integer PRIMARY KEY,store_id integer REFERENCES stores(id));
		CREATE TABLE local_device_config(id serial PRIMARY KEY,device_name text,
		store_id integer REFERENCES stores(id),pos_terminal_id integer REFERENCES pos_terminals(id),
		last_zatca_sync_at timestamptz DEFAULT '2026-01-01');
		INSERT INTO stores VALUES(1),(2); INSERT INTO pos_terminals VALUES(7,1)`)
	if err != nil {
		t.Fatal(err)
	}
	// The original parameterized multi-command Exec fails before saving anything.
	if _, err := pool.Exec(ctx, `DELETE FROM local_device_config;
		INSERT INTO local_device_config(device_name,store_id,pos_terminal_id) VALUES($1,$2,$3)`, "POS", 1, 7); err == nil {
		t.Fatal("expected original parameterized multi-statement save to fail")
	}
	device, err := ParseDeviceIdentity(`{"store_id":"1","terminal_id":"7","terminal_name":"Till 1"}`)
	if err != nil {
		t.Fatal(err)
	}
	if err := SaveDeviceIdentity(ctx, pool, device); err != nil {
		t.Fatal(err)
	}
	var originalID, storeID, terminalID int32
	var originalTimestamp time.Time
	if err := pool.QueryRow(ctx, `SELECT id,last_zatca_sync_at FROM local_device_config`).Scan(&originalID, &originalTimestamp); err != nil {
		t.Fatal(err)
	}
	device.Name = "Till renamed"
	if err := SaveDeviceIdentity(ctx, pool, device); err != nil {
		t.Fatal(err)
	}
	device.StoreID = 2
	if err := SaveDeviceIdentity(ctx, pool, device); err == nil {
		t.Fatal("accepted a terminal belonging to another store")
	}
	device.StoreID = 999
	device.TerminalID = nil
	if err := SaveDeviceIdentity(ctx, pool, device); err == nil {
		t.Fatal("accepted missing store")
	}
	var id int32
	var timestamp time.Time
	var name string
	if err := pool.QueryRow(ctx, `SELECT id,store_id,pos_terminal_id,device_name,last_zatca_sync_at FROM local_device_config`).Scan(&id, &storeID, &terminalID, &name, &timestamp); err != nil {
		t.Fatal(err)
	}
	if id != originalID || storeID != 1 || terminalID != 7 || name != "Till renamed" || !timestamp.Equal(originalTimestamp) {
		t.Fatalf("configuration changed after failed save: id=%d store=%d terminal=%d name=%s timestamp=%v", id, storeID, terminalID, name, timestamp)
	}
	var count int
	if err := pool.QueryRow(ctx, "SELECT count(*) FROM local_device_config").Scan(&count); err != nil || count != 1 {
		t.Fatalf("save created duplicates: %d %v", count, err)
	}
	if _, err := pool.Exec(ctx, `UPDATE pos_terminals SET terminal_code = 'TERM-07' WHERE id = 7`); err != nil {
		t.Fatal(err)
	}
	tID := int32(7)
	if err := SaveDeviceIdentity(ctx, pool, DeviceIdentity{StoreID: 1, TerminalID: &tID, Name: "Till renamed"}); err != nil {
		t.Fatal(err)
	}
	if gotCode := ReadLocalTerminalCode(ctx, pool); gotCode != "TERM-07" {
		t.Fatalf("ReadLocalTerminalCode = %q, want TERM-07", gotCode)
	}
	enriched := EnrichDeviceConfigJSON(ctx, pool, `{"store_id":"1","terminal_id":"7"}`)
	parsedEnriched, err := ParseDeviceIdentity(enriched)
	if err != nil || parsedEnriched.TerminalCode != "TERM-07" {
		t.Fatalf("EnrichDeviceConfigJSON(%s): parsed=%+v err=%v", enriched, parsedEnriched, err)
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

	schema := fmt.Sprintf("device_switch_test_%d", time.Now().UnixNano())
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

	// Empty local_device_config -> invalid + store 0.
	if valid, reason, err := ValidateStoredDeviceIdentity(ctx, pool); err != nil || valid || reason != "no store configured" {
		t.Fatalf("empty ValidateStoredDeviceIdentity = (%v, %q, %v), want (false, no store configured, nil)", valid, reason, err)
	}
	if bound, err := GetBoundStoreID(ctx, pool); err != nil || bound != 0 {
		t.Fatalf("empty GetBoundStoreID = (%d, %v), want (0, nil)", bound, err)
	}

	// Bind to store 1, terminal 7.
	t7 := int32(7)
	if err := SaveDeviceIdentity(ctx, pool, DeviceIdentity{StoreID: 1, TerminalID: &t7, Name: "Till 1"}); err != nil {
		t.Fatal(err)
	}
	if valid, reason, err := ValidateStoredDeviceIdentity(ctx, pool); err != nil || !valid || reason != "" {
		t.Fatalf("valid ValidateStoredDeviceIdentity = (%v, %q, %v), want (true, \"\", nil)", valid, reason, err)
	}
	if bound, err := GetBoundStoreID(ctx, pool); err != nil || bound != 1 {
		t.Fatalf("bound GetBoundStoreID = (%d, %v), want (1, nil)", bound, err)
	}

	// Outbox guard: pending, failed, and quarantined rows must block SwitchDeviceStore.
	t8 := int32(8)
	for _, status := range []string{"pending", "failed", "quarantined"} {
		if _, err := pool.Exec(ctx, `TRUNCATE sync_queue`); err != nil {
			t.Fatal(err)
		}
		if _, err := pool.Exec(ctx, `INSERT INTO sync_queue(status) VALUES ($1)`, status); err != nil {
			t.Fatal(err)
		}
		err := SwitchDeviceStore(ctx, pool, DeviceIdentity{StoreID: 2, TerminalID: &t8, Name: "Till 2"})
		if err == nil || !strings.Contains(err.Error(), "cannot switch store while 1 unsynced or quarantined outbox item(s) remain") {
			t.Fatalf("SwitchDeviceStore with %s row: err=%v, want blocked outbox error", status, err)
		}
	}

	// Only synced rows in sync_queue -> switch is allowed.
	if _, err := pool.Exec(ctx, `TRUNCATE sync_queue; INSERT INTO sync_queue(status) VALUES ('synced')`); err != nil {
		t.Fatal(err)
	}

	// Switching without a terminal must fail.
	if err := SwitchDeviceStore(ctx, pool, DeviceIdentity{StoreID: 2, TerminalID: nil, Name: "Till 2"}); err == nil {
		t.Fatal("SwitchDeviceStore without terminal: expected error, got nil")
	}

	// Switching with a terminal belonging to store 1 into store 2 must fail.
	if err := SwitchDeviceStore(ctx, pool, DeviceIdentity{StoreID: 2, TerminalID: &t7, Name: "Till 2"}); err == nil {
		t.Fatal("SwitchDeviceStore with mismatched terminal: expected error, got nil")
	}

	// Valid switch to store 2, terminal 8 succeeds.
	if err := SwitchDeviceStore(ctx, pool, DeviceIdentity{StoreID: 2, TerminalID: &t8, Name: "Till 2"}); err != nil {
		t.Fatalf("valid SwitchDeviceStore failed: %v", err)
	}
	if bound, err := GetBoundStoreID(ctx, pool); err != nil || bound != 2 {
		t.Fatalf("post-switch GetBoundStoreID = (%d, %v), want (2, nil)", bound, err)
	}
	if valid, reason, err := ValidateStoredDeviceIdentity(ctx, pool); err != nil || !valid || reason != "" {
		t.Fatalf("post-switch ValidateStoredDeviceIdentity = (%v, %q, %v), want (true, \"\", nil)", valid, reason, err)
	}

	// Stale binding detection: terminal belongs to another store.
	if _, err := pool.Exec(ctx, `UPDATE local_device_config SET pos_terminal_id = 7`); err != nil {
		t.Fatal(err)
	}
	if valid, reason, err := ValidateStoredDeviceIdentity(ctx, pool); err != nil || valid || !strings.Contains(reason, "terminal 7 does not belong to store 2") {
		t.Fatalf("mismatched terminal ValidateStoredDeviceIdentity = (%v, %q, %v)", valid, reason, err)
	}

	// Stale binding detection: store does not exist in restored database.
	if _, err := pool.Exec(ctx, `UPDATE local_device_config SET store_id = 999, pos_terminal_id = NULL`); err != nil {
		t.Fatal(err)
	}
	if valid, reason, err := ValidateStoredDeviceIdentity(ctx, pool); err != nil || valid || !strings.Contains(reason, "store 999 does not exist in restored database") {
		t.Fatalf("missing store ValidateStoredDeviceIdentity = (%v, %q, %v)", valid, reason, err)
	}

	// Restore recovery keeps sales for the terminal's real store and quarantines
	// only the other store, plus correlated children. A pending sale for the
	// currently bound store still blocks a switch. Store 133 does not.
	if _, err := pool.Exec(ctx, `
		ALTER TABLE sync_queue ADD COLUMN IF NOT EXISTS payload jsonb DEFAULT '{}'::jsonb;
		ALTER TABLE sync_queue ADD COLUMN IF NOT EXISTS correlation_id text;
		ALTER TABLE sync_queue ADD COLUMN IF NOT EXISTS last_error text;
		ALTER TABLE sync_queue ADD COLUMN IF NOT EXISTS error_class text;
		ALTER TABLE sync_queue ADD COLUMN IF NOT EXISTS quarantined_at timestamptz;
		TRUNCATE sync_queue;
		INSERT INTO sync_queue(status, payload, correlation_id) VALUES
			('pending', '{"store_id":133}', 'batch-133'),
			('pending', '{"transaction_id":"tx-133"}', 'batch-133'),
			('pending', '{"store_id":1}', 'valid-1');
	`); err != nil {
		t.Fatal(err)
	}
	if qCount, err := QuarantineStaleRestoreOutbox(ctx, pool, "no store configured", 0); err != nil || qCount != 0 {
		t.Fatalf("QuarantineStaleRestoreOutbox(keep=0) = (%d, %v), want (0, nil)", qCount, err)
	}
	qCount, err := QuarantineStaleRestoreOutbox(ctx, pool, "terminal 6 does not belong to store 133", 1)
	if err != nil || qCount != 2 {
		t.Fatalf("QuarantineStaleRestoreOutbox = (%d, %v), want (2, nil)", qCount, err)
	}
	var keptPending int64
	if err := pool.QueryRow(ctx, `SELECT COUNT(*) FROM sync_queue WHERE status = 'pending' AND correlation_id = 'valid-1'`).Scan(&keptPending); err != nil || keptPending != 1 {
		t.Fatalf("valid pending rows after quarantine = (%d, %v), want (1, nil)", keptPending, err)
	}
	if _, err := pool.Exec(ctx, `INSERT INTO sync_queue(status, payload, correlation_id) VALUES ('pending', '{"store_id":999}', 'bound-999')`); err != nil {
		t.Fatal(err)
	}
	if err := SwitchDeviceStore(ctx, pool, DeviceIdentity{StoreID: 1, TerminalID: &t7, Name: "Till 1"}); err == nil {
		t.Fatal("SwitchDeviceStore must still block while the bound store has a pending sale")
	}
	if _, err := pool.Exec(ctx, `UPDATE sync_queue SET status = 'synced' WHERE correlation_id = 'bound-999'`); err != nil {
		t.Fatal(err)
	}
	if err := SwitchDeviceStore(ctx, pool, DeviceIdentity{StoreID: 1, TerminalID: &t7, Name: "Till 1"}); err != nil {
		t.Fatalf("SwitchDeviceStore should discard store 133 and keep the destination sale: %v", err)
	}

	// DiscardMismatchedPending discards wrong-store pending rows + correlated children,
	// while still refusing to drop valid pending rows for the bound store (store 1).
	if _, err := pool.Exec(ctx, `
		TRUNCATE sync_queue;
		INSERT INTO sync_queue(status, payload, correlation_id) VALUES
			('pending', '{"store_id":133}', 'poison-133'),
			('pending', '{"order_id":"ord-133"}', 'poison-133'),
			('pending', '{"store_id":1}', 'valid-1');
	`); err != nil {
		t.Fatal(err)
	}
	if err := SwitchDeviceStoreWithOptions(ctx, pool, DeviceIdentity{StoreID: 2, TerminalID: &t8, Name: "Till 2"}, SwitchStoreOptions{DiscardMismatchedPending: true}); err == nil {
		t.Fatal("SwitchDeviceStoreWithOptions(DiscardMismatchedPending) must still block when valid bound-store pending row exists")
	}
	if _, err := pool.Exec(ctx, `UPDATE sync_queue SET status = 'synced' WHERE correlation_id = 'valid-1'`); err != nil {
		t.Fatal(err)
	}
	if err := SwitchDeviceStoreWithOptions(ctx, pool, DeviceIdentity{StoreID: 2, TerminalID: &t8, Name: "Till 2"}, SwitchStoreOptions{DiscardMismatchedPending: true}); err != nil {
		t.Fatalf("SwitchDeviceStoreWithOptions(DiscardMismatchedPending) with only mismatched rows failed: %v", err)
	}
	var discardedCount int64
	if err := pool.QueryRow(ctx, `SELECT COUNT(*) FROM sync_queue WHERE status = 'discarded'`).Scan(&discardedCount); err != nil || discardedCount != 2 {
		t.Fatalf("discarded count = (%d, %v), want (2, nil)", discardedCount, err)
	}
}
