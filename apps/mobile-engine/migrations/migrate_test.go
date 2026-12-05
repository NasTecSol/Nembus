package migrations

import (
	"database/sql"
	"strings"
	"testing"

	_ "modernc.org/sqlite"
)

func openTestSQLiteDB(t *testing.T) *sql.DB {
	t.Helper()
	db, err := sql.Open("sqlite", ":memory:")
	if err != nil {
		t.Fatalf("open in-memory sqlite db: %v", err)
	}
	t.Cleanup(func() {
		_ = db.Close()
	})
	if _, err := db.Exec(`PRAGMA foreign_keys = ON;`); err != nil {
		t.Fatalf("enable foreign keys: %v", err)
	}
	return db
}

func TestApplyMigrations_FreshAndIdempotent(t *testing.T) {
	db := openTestSQLiteDB(t)

	// 1. First run on fresh DB
	if err := ApplyMigrations(db); err != nil {
		t.Fatalf("first ApplyMigrations failed: %v", err)
	}

	// Verify all 3 migrations recorded
	var count int
	if err := db.QueryRow(`SELECT COUNT(*) FROM schema_migrations`).Scan(&count); err != nil {
		t.Fatalf("count schema_migrations: %v", err)
	}
	if count != 3 {
		t.Fatalf("expected 3 applied migrations, got %d", count)
	}

	// 2. Second run must be completely idempotent
	if err := ApplyMigrations(db); err != nil {
		t.Fatalf("second ApplyMigrations (idempotency check) failed: %v", err)
	}

	if err := db.QueryRow(`SELECT COUNT(*) FROM schema_migrations`).Scan(&count); err != nil {
		t.Fatalf("re-count schema_migrations: %v", err)
	}
	if count != 3 {
		t.Fatalf("expected 3 applied migrations after idempotent re-run, got %d", count)
	}
}

func TestApplyMigrations_UUIDContractsAndAuthAudit(t *testing.T) {
	db := openTestSQLiteDB(t)
	if err := ApplyMigrations(db); err != nil {
		t.Fatalf("ApplyMigrations failed: %v", err)
	}

	// Verify all 15 M1-migrated push-synced tables have TEXT (UUID) primary keys.
	uuidTables := []string{
		"user_biometric_templates",
		"cashier_sessions",
		"stock_movements",
		"stock_counts",
		"stock_count_lines",
		"customers",
		"pos_transactions",
		"pos_transaction_lines",
		"pos_payments",
		"restaurant_orders",
		"restaurant_order_items",
		"waste_logs",
		"kiosk_sessions",
		"sales_returns",
		"sales_return_lines",
	}
	for _, tbl := range uuidTables {
		colType := getColumnType(t, db, tbl, "id")
		if !strings.EqualFold(colType, "TEXT") {
			t.Errorf("table %s.id expected TEXT (UUID), got %q", tbl, colType)
		}
	}

	// Verify key UUID foreign key columns are TEXT.
	uuidFKs := [][2]string{
		{"pos_transactions", "cashier_session_id"},
		{"pos_transactions", "customer_id"},
		{"pos_transaction_lines", "transaction_id"},
		{"pos_payments", "transaction_id"},
		{"restaurant_orders", "cashier_session_id"},
		{"restaurant_orders", "customer_id"},
		{"restaurant_orders", "pos_transaction_id"},
		{"restaurant_order_items", "order_id"},
		{"stock_count_lines", "stock_count_id"},
		{"stock_movements", "reference_id"},
		{"sales_returns", "original_transaction_id"},
		{"sales_return_lines", "return_id"},
		{"sales_return_lines", "original_line_id"},
	}
	for _, pair := range uuidFKs {
		colType := getColumnType(t, db, pair[0], pair[1])
		if !strings.EqualFold(colType, "TEXT") {
			t.Errorf("column %s.%s expected TEXT (UUID FK), got %q", pair[0], pair[1], colType)
		}
	}

	// Verify offline auth cache & tenant columns exist on users.
	for _, col := range []string{"offline_password_hash", "offline_pin_hash", "tenant_id", "last_online_login_at"} {
		if typ := getColumnType(t, db, "users", col); typ == "" {
			t.Errorf("expected users.%s column to exist", col)
		}
	}

	// Verify sync_queue hardening columns & sync_watermarks table exist.
	for _, col := range []string{"outbox_uuid", "error_class", "next_attempt_at", "quarantined_at"} {
		if typ := getColumnType(t, db, "sync_queue", col); typ == "" {
			t.Errorf("expected sync_queue.%s column to exist", col)
		}
	}
	if typ := getColumnType(t, db, "sync_watermarks", "entity_type"); typ == "" {
		t.Errorf("expected sync_watermarks table to exist")
	}

	// Verify both POS views query cleanly.
	for _, view := range []string{"vw_restaurant_menu", "vw_active_restaurant_orders"} {
		rows, err := db.Query("SELECT * FROM " + view + " LIMIT 1")
		if err != nil {
			t.Errorf("query view %s failed: %v", view, err)
			continue
		}
		_ = rows.Close()
	}
}

func getColumnType(t *testing.T, db *sql.DB, table, column string) string {
	t.Helper()
	rows, err := db.Query("PRAGMA table_info(" + table + ")")
	if err != nil {
		t.Fatalf("PRAGMA table_info(%s): %v", table, err)
	}
	defer func() { _ = rows.Close() }()

	for rows.Next() {
		var (
			cid       int
			name      string
			colType   string
			notNull   int
			dfltValue sql.NullString
			pk        int
		)
		if err := rows.Scan(&cid, &name, &colType, &notNull, &dfltValue, &pk); err != nil {
			t.Fatalf("scan table_info(%s): %v", table, err)
		}
		if name == column {
			return colType
		}
	}
	if err := rows.Err(); err != nil {
		t.Fatalf("iterate table_info(%s): %v", table, err)
	}
	return ""
}
