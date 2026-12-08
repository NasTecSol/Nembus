package mobileengine

import (
	"bytes"
	"database/sql"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/NasTecSol/nembus-mobile-engine/migrations"
	"github.com/gin-gonic/gin"
	_ "modernc.org/sqlite"
)

func openTestSQLiteWithMigrations(t *testing.T) *sql.DB {
	t.Helper()
	db, err := sql.Open("sqlite", ":memory:")
	if err != nil {
		t.Fatalf("open sqlite: %v", err)
	}
	db.SetMaxOpenConns(1)
	if _, err := db.Exec("PRAGMA foreign_keys = ON;"); err != nil {
		_ = db.Close()
		t.Fatalf("enable foreign_keys: %v", err)
	}
	if err := migrations.ApplyMigrations(db); err != nil {
		_ = db.Close()
		t.Fatalf("apply migrations: %v", err)
	}
	t.Cleanup(func() {
		_ = db.Close()
	})
	return db
}

func TestApplyPgDumpFileToSQLite(t *testing.T) {
	db := openTestSQLiteWithMigrations(t)

	// Realistic multi-table PostgreSQL pg_dump fixture with:
	// - PG preamble & comments
	// - COPY blocks with UUIDs, \N NULLs, 't'/'f' booleans, JSONB, escaped \t/\n/\r/\\
	// - Unknown Postgres-only table (must be gracefully skipped)
	// - Extra Postgres-only column on an existing table (must be gracefully ignored)
	// - Standard INSERT INTO statements with ::jsonb casts, '' escaping, NULL, and unknown table
	dumpSQL := `--
-- PostgreSQL database dump
--
SET statement_timeout = 0;
SET lock_timeout = 0;
SELECT pg_catalog.set_config('search_path', '', false);

COPY public.organizations (id, name, code, legal_name, tax_id, currency_code, is_active, metadata) FROM stdin;
1	Riyadh\tHQ\nLine2	ORG-RYD	\N	300012345600003	SAR	t	{"region":"KSA","path":"C:\\\\nembus\\\\pos","tier":1}
2	Jeddah\r\nBranch	ORG-JED	Jeddah LLC	\N	SAR	f	{"region":"West"}
\.

COPY public.pg_only_audit_events (id, event_name, payload) FROM stdin;
1	should_skip	{"ignored":true}
2	also_skip	\N
\.

COPY public.tenants (id, tenant_name, slug, db_conn_str, is_active, settings) FROM stdin;
550e8400-e29b-41d4-a716-446655440000	Store Riyadh 01	store-riyadh-01	postgres://redacted	t	{"offline_enabled":true,"currency":"SAR"}
660e8400-e29b-41d4-a716-446655440001	Store Archived	store-archived	postgres://redacted	f	{}
\.

COPY public.customers (id, organization_id, customer_code, name, email, phone, address, is_active, metadata, pg_only_extra_col) FROM stdin;
c1a2b3c4-d5e6-4f70-8a9b-0c1d2e3f4a5b	1	CUST-001	Ali\tAl-Harbi	ali@example.com	\N	King Fahd Rd\nBuilding 4	t	{"vip":true,"notes":"line1\\nline2"}	ignored_pg_value
d2b3c4d5-e6f7-4a81-9b0c-1d2e3f4a5b6c	1	CUST-002	Walk-In	\N	+966500000000	\N	f	{"vip":false}	\N
\.

INSERT INTO public.currencies (code, name, symbol, decimal_places, is_active) VALUES ('USD', 'US Dollar', '$', 2, true), ('AED', 'UAE Dirham', 'AED', 2, false);
INSERT INTO public.organizations (id, name, code, legal_name, tax_id, currency_code, is_active, metadata) VALUES (3, 'Dammam''s Hub', 'ORG-DMM', NULL, '300099999900003', 'SAR', 't', '{"east":true}'::jsonb);
INSERT INTO public.pg_only_shadow_table (id, note) VALUES (1, 'must be skipped cleanly');
`

	dumpPath := filepath.Join(t.TempDir(), "tenant_backup.sql")
	if err := os.WriteFile(dumpPath, []byte(dumpSQL), 0o600); err != nil {
		t.Fatalf("write dump fixture: %v", err)
	}

	restored, err := applyPgDumpFileToSQLite(db, dumpPath)
	if err != nil {
		t.Fatalf("applyPgDumpFileToSQLite failed: %v", err)
	}
	// Expected rows: 2 orgs (COPY) + 2 tenants (COPY) + 2 customers (COPY) + 2 currencies (INSERT) + 1 org (INSERT) = 9
	if restored != 9 {
		t.Fatalf("expected 9 records restored, got %d", restored)
	}

	// Verify PRAGMA foreign_keys was restored to ON (1).
	var fkEnabled int
	if err := db.QueryRow("PRAGMA foreign_keys;").Scan(&fkEnabled); err != nil {
		t.Fatalf("query PRAGMA foreign_keys: %v", err)
	}
	if fkEnabled != 1 {
		t.Fatalf("expected PRAGMA foreign_keys=1 after restore, got %d", fkEnabled)
	}

	// Verify organization 1: escaped \t, \n, \\, NULL legal_name, boolean 't' -> 1, JSONB preserved.
	var orgName, orgCode, orgMeta string
	var orgLegal sql.NullString
	var orgActive int
	if err := db.QueryRow(`SELECT name, code, legal_name, is_active, metadata FROM organizations WHERE id = 1`).
		Scan(&orgName, &orgCode, &orgLegal, &orgActive, &orgMeta); err != nil {
		t.Fatalf("query org 1: %v", err)
	}
	if orgName != "Riyadh\tHQ\nLine2" {
		t.Errorf("org 1 name mismatch: got %q", orgName)
	}
	if orgLegal.Valid {
		t.Errorf("expected org 1 legal_name NULL, got %q", orgLegal.String)
	}
	if orgActive != 1 {
		t.Errorf("expected org 1 is_active=1, got %d", orgActive)
	}
	var metaObj map[string]interface{}
	if err := json.Unmarshal([]byte(orgMeta), &metaObj); err != nil {
		t.Fatalf("org 1 metadata is not valid JSON (%q): %v", orgMeta, err)
	}
	if metaObj["region"] != "KSA" || metaObj["path"] != `C:\nembus\pos` {
		t.Errorf("org 1 metadata mismatch: %#v", metaObj)
	}

	// Verify organization 2: \r\n and boolean 'f' -> 0.
	var org2Name string
	var org2Active int
	if err := db.QueryRow(`SELECT name, is_active FROM organizations WHERE id = 2`).Scan(&org2Name, &org2Active); err != nil {
		t.Fatalf("query org 2: %v", err)
	}
	if org2Name != "Jeddah\r\nBranch" {
		t.Errorf("org 2 name mismatch: got %q", org2Name)
	}
	if org2Active != 0 {
		t.Errorf("expected org 2 is_active=0, got %d", org2Active)
	}

	// Verify organization 3 from INSERT INTO with '' quote escape and ::jsonb cast.
	var org3Name, org3Meta string
	var org3Legal sql.NullString
	var org3Active int
	if err := db.QueryRow(`SELECT name, legal_name, is_active, metadata FROM organizations WHERE id = 3`).
		Scan(&org3Name, &org3Legal, &org3Active, &org3Meta); err != nil {
		t.Fatalf("query org 3: %v", err)
	}
	if org3Name != "Dammam's Hub" {
		t.Errorf("org 3 name mismatch: got %q", org3Name)
	}
	if org3Legal.Valid {
		t.Errorf("expected org 3 legal_name NULL, got %q", org3Legal.String)
	}
	if org3Active != 1 {
		t.Errorf("expected org 3 is_active=1, got %d", org3Active)
	}
	if org3Meta != `{"east":true}` {
		t.Errorf("org 3 metadata mismatch: got %q", org3Meta)
	}

	// Verify UUID primary keys & booleans on tenants and customers.
	var tenantSlug string
	var tenantActive int
	if err := db.QueryRow(`SELECT slug, is_active FROM tenants WHERE id = ?`, "550e8400-e29b-41d4-a716-446655440000").
		Scan(&tenantSlug, &tenantActive); err != nil {
		t.Fatalf("query tenant UUID: %v", err)
	}
	if tenantSlug != "store-riyadh-01" || tenantActive != 1 {
		t.Errorf("tenant mismatch: slug=%q active=%d", tenantSlug, tenantActive)
	}

	var custName, custAddr string
	var custPhone sql.NullString
	var custActive int
	if err := db.QueryRow(`SELECT name, phone, address, is_active FROM customers WHERE id = ?`, "c1a2b3c4-d5e6-4f70-8a9b-0c1d2e3f4a5b").
		Scan(&custName, &custPhone, &custAddr, &custActive); err != nil {
		t.Fatalf("query customer UUID: %v", err)
	}
	if custName != "Ali\tAl-Harbi" {
		t.Errorf("customer name mismatch: got %q", custName)
	}
	if custPhone.Valid {
		t.Errorf("expected customer phone NULL, got %q", custPhone.String)
	}
	if custAddr != "King Fahd Rd\nBuilding 4" {
		t.Errorf("customer address mismatch: got %q", custAddr)
	}
	if custActive != 1 {
		t.Errorf("expected customer is_active=1, got %d", custActive)
	}

	// Verify currencies inserted via multi-row INSERT INTO.
	var aedActive int
	if err := db.QueryRow(`SELECT is_active FROM currencies WHERE code = 'AED'`).Scan(&aedActive); err != nil {
		t.Fatalf("query AED currency: %v", err)
	}
	if aedActive != 0 {
		t.Errorf("expected AED is_active=0, got %d", aedActive)
	}

	// Verify idempotency: re-applying the same dump succeeds via ON CONFLICT DO UPDATE.
	restoredAgain, err := applyPgDumpFileToSQLite(db, dumpPath)
	if err != nil {
		t.Fatalf("re-running applyPgDumpFileToSQLite failed: %v", err)
	}
	if restoredAgain != 9 {
		t.Fatalf("expected 9 records on re-apply, got %d", restoredAgain)
	}
}

func TestApplyPgDumpCloneRoutesValidation(t *testing.T) {
	gin.SetMode(gin.TestMode)
	db := openTestSQLiteWithMigrations(t)

	inst := &EngineInstance{
		db:         db,
		localToken: "secret-local-token",
		running:    true,
	}
	t.Cleanup(func() { cleanupCloneState(inst) })

	router := gin.New()
	api := router.Group("/api")
	inst.registerCloneRoutes(api)

	// 1. GET /api/mobile/clone/status returns idle initially.
	rec := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodGet, "/api/mobile/clone/status", nil)
	router.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200 for clone status, got %d: %s", rec.Code, rec.Body.String())
	}
	var statusResp struct {
		Code    int         `json:"code"`
		Message string      `json:"message"`
		Data    CloneStatus `json:"data"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &statusResp); err != nil {
		t.Fatalf("decode status response: %v", err)
	}
	if statusResp.Data.Status != "idle" {
		t.Fatalf("expected initial clone status 'idle', got %q", statusResp.Data.Status)
	}

	// 2. POST /api/mobile/clone with empty tenant_slug returns 400.
	rec2 := httptest.NewRecorder()
	req2 := httptest.NewRequest(http.MethodPost, "/api/mobile/clone", bytes.NewBufferString(`{"tenant_slug":"   "}`))
	req2.Header.Set("Content-Type", "application/json")
	router.ServeHTTP(rec2, req2)
	if rec2.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for empty tenant_slug, got %d: %s", rec2.Code, rec2.Body.String())
	}
}

func TestApplyPgDumpTruncatedCopyRollsBack(t *testing.T) {
	db := openTestSQLiteWithMigrations(t)

	// Truncated COPY block: missing closing `\.` sentinel.
	truncatedDump := `-- PostgreSQL database dump
COPY public.organizations (id, name, code, legal_name, tax_id, currency_code, is_active, metadata) FROM stdin;
1	Riyadh HQ	ORG-RYD	\N	300012345600003	SAR	t	{}
2	Jeddah Branch	ORG-JED	\N	300012345600004	SAR	t	{}
`
	dumpPath := filepath.Join(t.TempDir(), "truncated_backup.sql")
	if err := os.WriteFile(dumpPath, []byte(truncatedDump), 0o600); err != nil {
		t.Fatalf("write truncated dump fixture: %v", err)
	}

	_, err := applyPgDumpFileToSQLite(db, dumpPath)
	if err == nil {
		t.Fatalf("expected error for truncated COPY block, got nil")
	}
	if !strings.Contains(err.Error(), "unterminated COPY block") {
		t.Fatalf("expected unterminated COPY block error, got: %v", err)
	}

	// Verify transaction rolled back cleanly (0 rows committed).
	var count int
	if err := db.QueryRow(`SELECT COUNT(*) FROM organizations`).Scan(&count); err != nil {
		t.Fatalf("query organizations count: %v", err)
	}
	if count != 0 {
		t.Fatalf("expected 0 organizations after rollback, got %d", count)
	}

	// Verify PRAGMA foreign_keys was restored to ON (1).
	var fkEnabled int
	if err := db.QueryRow("PRAGMA foreign_keys;").Scan(&fkEnabled); err != nil {
		t.Fatalf("query PRAGMA foreign_keys: %v", err)
	}
	if fkEnabled != 1 {
		t.Fatalf("expected PRAGMA foreign_keys=1 after rollback, got %d", fkEnabled)
	}
}
