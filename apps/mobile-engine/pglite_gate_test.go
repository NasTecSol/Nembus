package mobileengine

import (
	"bufio"
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/NasTecSol/nembus-core/middleware/manager"
	"github.com/NasTecSol/nembus-core/poshttp"
	"github.com/NasTecSol/nembus-core/repository"
	"github.com/NasTecSol/nembus-mobile-engine/internal/restore"
	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5/pgxpool"
	_ "github.com/jackc/pgx/v5/stdlib"
	"github.com/pressly/goose/v3"
	"golang.org/x/crypto/bcrypt"
)

func startPGliteSocketServer(t *testing.T) (string, func()) {
	t.Helper()
	runner := strings.TrimSpace(os.Getenv("NEMBUS_PGLITE_RUNNER"))
	if runner == "" {
		t.Skip("set NEMBUS_PGLITE_RUNNER=/path/to/server.mjs to execute the live PGlite compatibility gate")
	}

	dataDir := filepath.Join(t.TempDir(), "pgdata")
	cmd := exec.Command("node", runner, dataDir, "0")
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		t.Fatalf("stdout pipe: %v", err)
	}
	var stderr bytes.Buffer
	cmd.Stderr = &stderr

	if err := cmd.Start(); err != nil {
		t.Fatalf("start pglite runner: %v", err)
	}

	readyCh := make(chan string, 1)
	errCh := make(chan error, 1)
	go func() {
		sc := bufio.NewScanner(stdout)
		for sc.Scan() {
			line := strings.TrimSpace(sc.Text())
			if strings.HasPrefix(line, "READY ") {
				readyCh <- strings.TrimSpace(strings.TrimPrefix(line, "READY "))
				return
			}
		}
		if err := sc.Err(); err != nil {
			errCh <- err
			return
		}
		errCh <- fmt.Errorf("pglite runner exited before READY (stderr=%s)", stderr.String())
	}()

	var addr string
	select {
	case addr = <-readyCh:
	case err := <-errCh:
		_ = cmd.Process.Kill()
		t.Fatalf("pglite startup failed: %v", err)
	case <-time.After(30 * time.Second):
		_ = cmd.Process.Kill()
		t.Fatalf("timed out waiting for pglite READY (stderr=%s)", stderr.String())
	}

	cleanup := func() {
		_ = cmd.Process.Kill()
		_, _ = cmd.Process.Wait()
	}

	dsn := fmt.Sprintf("postgres://postgres:postgres@%s/template1?sslmode=disable", addr)
	return dsn, cleanup
}

func TestPGliteGate_MigrationsRestoreAndCorePOSFlows(t *testing.T) {
	gin.SetMode(gin.TestMode)
	t.Setenv("JWT_SECRET", "pglite-gate-test-secret")

	dsn, stopPGlite := startPGliteSocketServer(t)
	defer stopPGlite()

	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Minute)
	defer cancel()

	// 1. Run real desktop Goose migrations (apps/pos-client/migrations/*.sql)
	migrationsDir := filepath.Join("..", "pos-client", "migrations")
	sqlDB, err := sql.Open("pgx", dsn)
	if err != nil {
		t.Fatalf("sql.Open pgx: %v", err)
	}
	sqlDB.SetMaxOpenConns(1)
	sqlDB.SetMaxIdleConns(1)

	goose.SetBaseFS(os.DirFS(migrationsDir))
	if err := goose.SetDialect("postgres"); err != nil {
		_ = sqlDB.Close()
		t.Fatalf("goose SetDialect: %v", err)
	}
	if err := goose.Up(sqlDB, ".", goose.WithAllowMissing()); err != nil {
		_ = sqlDB.Close()
		t.Fatalf("goose.Up against PGlite failed: %v", err)
	}
	if err := sqlDB.Close(); err != nil {
		t.Fatalf("close migration sql.DB: %v", err)
	}
	t.Log("PASS: Goose Postgres migrations applied cleanly to PGlite")

	// 2. Open single-connection pgxpool (MaxConns=1) and run PatchDatabase
	poolCfg, err := pgxpool.ParseConfig(dsn)
	if err != nil {
		t.Fatalf("pgxpool.ParseConfig: %v", err)
	}
	poolCfg.MaxConns = 1
	poolCfg.MinConns = 1
	pool, err := pgxpool.NewWithConfig(ctx, poolCfg)
	if err != nil {
		t.Fatalf("pgxpool.NewWithConfig: %v", err)
	}
	defer pool.Close()

	if err := manager.PatchDatabase(ctx, pool); err != nil {
		t.Fatalf("manager.PatchDatabase against PGlite failed: %v", err)
	}
	t.Log("PASS: manager.PatchDatabase succeeded on PGlite")

	// 3. Replay a plain pg_dump snippet (SET + OWNER TO skipped + COPY ... FROM stdin via pgx CopyFrom)
	pwHash, err := bcrypt.GenerateFromPassword([]byte("Secret123!"), bcrypt.MinCost)
	if err != nil {
		t.Fatalf("bcrypt: %v", err)
	}

	plainDump := fmt.Sprintf(`--
-- PostgreSQL database dump
--
SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET default_table_access_method = heap;
ALTER TABLE public.organizations OWNER TO cloud_admin;

COPY public.organizations (id, name, code, is_active) FROM stdin;
1	Acme Retail	ACME	t
\.

COPY public.stores (id, organization_id, code, name, is_active) FROM stdin;
1	1	ST01	Main Branch	t
\.

COPY public.pos_terminals (id, store_id, terminal_code, terminal_name, is_active) FROM stdin;
1	1	TERM-01	Front Counter	t
\.

COPY public.users (id, organization_id, username, email, password_hash, first_name, last_name, is_active) FROM stdin;
1	1	cashier1	cashier1@acme.test	%s	Ali	Cashier	t
\.

COPY public.cashiers (id, user_id, store_id, cashier_code, is_active) FROM stdin;
1	1	1	EMP-001	t
\.

COPY public.units_of_measure (id, code, name, uom_type, is_active) FROM stdin;
1	EA	Each	count	t
\.

COPY public.price_lists (id, code, name, currency_code, is_default, is_active) FROM stdin;
1	STD	Standard	SAR	t	t
\.

COPY public.products (id, organization_id, sku, name, base_uom_id, is_active) FROM stdin;
1	1	SKU-100	Arabic Coffee 250g	1	t
\.

COPY public.product_prices (id, product_id, price_list_id, uom_id, price, is_active) FROM stdin;
1	1	1	1	25.00	t
\.

COPY public.product_barcodes (id, product_id, uom_id, barcode, barcode_type, is_primary) FROM stdin;
1	1	1	628100000001	EAN13	t
\.

SELECT setval('organizations_id_seq', 10, true);
SELECT setval('stores_id_seq', 10, true);
SELECT setval('pos_terminals_id_seq', 10, true);
SELECT setval('users_id_seq', 10, true);
SELECT setval('cashiers_id_seq', 10, true);
SELECT setval('units_of_measure_id_seq', 10, true);
SELECT setval('price_lists_id_seq', 10, true);
SELECT setval('products_id_seq', 10, true);
SELECT setval('product_prices_id_seq', 10, true);
SELECT setval('product_barcodes_id_seq', 10, true);
`, string(pwHash))

	stats, err := restore.ReplayPlainDump(ctx, pool, strings.NewReader(plainDump))
	if err != nil {
		t.Fatalf("ReplayPlainDump failed: %v", err)
	}
	if stats.CopyBlocksExecuted != 10 || stats.RowsCopied != 10 {
		t.Fatalf("unexpected restore stats: %+v", stats)
	}
	t.Logf("PASS: ReplayPlainDump restored %d COPY blocks (%d rows), skipped %d cloud directives",
		stats.CopyBlocksExecuted, stats.RowsCopied, stats.SkippedStatements)

	// 4. Mount shared poshttp.NewEngine with Single-Tenant Manager (bypassing Master DB)
	tenantMgr := manager.NewSingleTenantManager(pool, "acme")
	engine := poshttp.NewEngine(tenantMgr, nil, poshttp.Config{
		Env:                 "production",
		ServiceName:         "nembus-mobile-engine",
		EnableBiometrics:    false,
		EnablePublicTenants: false,
		DisableOTel:         true,
	})
	ts := httptest.NewServer(engine)
	defer ts.Close()

	doJSON := func(method, path, token string, body any) (int, []byte) {
		var r io.Reader
		if body != nil {
			b, _ := json.Marshal(body)
			r = bytes.NewReader(b)
		}
		req, err := http.NewRequestWithContext(ctx, method, ts.URL+path, r)
		if err != nil {
			t.Fatalf("new request %s %s: %v", method, path, err)
		}
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("x-tenant-id", "acme")
		if token != "" {
			req.Header.Set("Authorization", "Bearer "+token)
		}
		resp, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatalf("http %s %s: %v", method, path, err)
		}
		defer resp.Body.Close()
		raw, _ := io.ReadAll(resp.Body)
		return resp.StatusCode, raw
	}

	// Flow 1: Login
	status, raw := doJSON(http.MethodPost, "/api/auth/login", "", map[string]any{
		"user_login": "cashier1",
		"password":   "Secret123!",
	})
	if status != http.StatusOK {
		t.Fatalf("Flow 1 (Login) failed: HTTP %d body=%s", status, string(raw))
	}
	var loginResp struct {
		Data string `json:"data"`
	}
	if err := json.Unmarshal(raw, &loginResp); err != nil || loginResp.Data == "" {
		t.Fatalf("Flow 1 (Login) missing JWT token: body=%s", string(raw))
	}
	jwtToken := loginResp.Data
	t.Log("PASS: Flow 1 — Login against PGlite succeeded")

	// Flow 2: Product by barcode
	status, raw = doJSON(http.MethodGet, "/api/product-barcodes/lookup/628100000001", jwtToken, nil)
	if status != http.StatusOK || !strings.Contains(string(raw), "628100000001") {
		t.Fatalf("Flow 2 (Barcode lookup) failed: HTTP %d body=%s", status, string(raw))
	}
	t.Log("PASS: Flow 2 — Barcode lookup against PGlite succeeded")

	// Flow 3: Open cashier session
	status, raw = doJSON(http.MethodPost, "/api/cashier-sessions", jwtToken, map[string]any{
		"cashier_id":      1,
		"pos_terminal_id": 1,
		"session_number":  "SES-PGLITE-001",
		"opening_balance": "100.00",
	})
	if status != http.StatusCreated && status != http.StatusOK {
		t.Fatalf("Flow 3 (Open cashier session) failed: HTTP %d body=%s", status, string(raw))
	}
	t.Log("PASS: Flow 3 — Open cashier session against PGlite succeeded")

	// Flow 4: Create cart -> Add item -> Checkout -> Verify sync_queue outbox rows
	status, raw = doJSON(http.MethodPost, "/api/carts", jwtToken, map[string]any{
		"cart_number":        "CART-PGLITE-001",
		"organization_id":    1,
		"store_id":           1,
		"guest_identifier":   "walk-in-pglite-001",
		"cart_status":        "active",
		"cart_type":          "standard",
		"channel":            "pos",
		"payment_method":     "cash",
		"shipping_address":   map[string]any{"city": "Riyadh"},
		"billing_address":    map[string]any{"city": "Riyadh"},
		"created_by_user_id": 1,
		"cashier_id":         1,
	})
	if status != http.StatusCreated && status != http.StatusOK {
		t.Fatalf("Flow 4a (Create cart) failed: HTTP %d body=%s", status, string(raw))
	}
	var cartResp struct {
		Data struct {
			ID string `json:"id"`
		} `json:"data"`
	}
	if err := json.Unmarshal(raw, &cartResp); err != nil || cartResp.Data.ID == "" {
		t.Fatalf("Flow 4a (Create cart) missing cart ID: body=%s", string(raw))
	}
	cartID := cartResp.Data.ID

	status, raw = doJSON(http.MethodPost, "/api/carts/"+cartID+"/items", jwtToken, map[string]any{
		"organization_id": 1,
		"product_id":      1,
		"quantity":        2,
		"uom_id":          1,
		"price_list_id":   1,
	})
	if status != http.StatusOK && status != http.StatusCreated {
		t.Fatalf("Flow 4b (Add cart item) failed: HTTP %d body=%s", status, string(raw))
	}

	status, raw = doJSON(http.MethodPost, "/api/carts/"+cartID+"/checkout", jwtToken, nil)
	if status != http.StatusOK && status != http.StatusCreated {
		t.Fatalf("Flow 4c (Checkout cart) failed: HTTP %d body=%s", status, string(raw))
	}

	var syncQueueCount int
	if err := pool.QueryRow(ctx, `SELECT COUNT(*) FROM sync_queue WHERE entity_type IN ('carts', 'sales_orders_v2')`).Scan(&syncQueueCount); err != nil {
		t.Fatalf("query sync_queue: %v", err)
	}
	if syncQueueCount == 0 {
		t.Fatalf("Flow 4 (Checkout) succeeded but inserted 0 rows into sync_queue!")
	}
	t.Logf("PASS: Flow 4 — Cart checkout created order and inserted %d rows into sync_queue", syncQueueCount)

	// Flow 5: Concurrency stress test (20 parallel requests against MaxConns=1)
	var wg sync.WaitGroup
	errCh := make(chan error, 20)
	for i := 0; i < 20; i++ {
		wg.Add(1)
		go func(idx int) {
			defer wg.Done()
			path := "/api/product-barcodes/lookup/628100000001"
			if idx%2 == 1 {
				path = "/api/orders?organization_id=1"
			}
			code, body := doJSON(http.MethodGet, path, jwtToken, nil)
			if code != http.StatusOK {
				errCh <- fmt.Errorf("goroutine %d %s returned HTTP %d: %s", idx, path, code, string(body))
			}
		}(i)
	}
	wg.Wait()
	close(errCh)
	for err := range errCh {
		t.Fatal(err)
	}
	t.Log("PASS: Flow 5 — 20 concurrent HTTP requests against MaxConns=1 completed with 0 errors/deadlocks")
	_ = repository.New(pool)
}

func TestPGliteHostLoopbackAuthAndSyncStatus(t *testing.T) {
	gin.SetMode(gin.TestMode)

	dsn, stopPGlite := startPGliteSocketServer(t)
	defer stopPGlite()

	host, err := StartPGliteEngineInstance(PGliteHostConfig{
		DSN:          dsn,
		TenantSlug:   "acme",
		LocalToken:   "test-local-token-123",
		MigrationsFS: os.DirFS(filepath.Join("..", "pos-client", "migrations")),
	})
	if err != nil {
		t.Fatalf("StartPGliteEngineInstance: %v", err)
	}
	defer func() { _ = host.Stop() }()

	baseURL := fmt.Sprintf("http://127.0.0.1:%d", host.Port())

	// 1. /health works without token
	resp, err := http.Get(baseURL + "/health")
	if err != nil || resp.StatusCode != http.StatusOK {
		t.Fatalf("GET /health failed: resp=%v err=%v", resp, err)
	}
	_ = resp.Body.Close()

	// 2. /api/mobile/sync/status rejects missing X-Local-Engine-Token
	resp, err = http.Get(baseURL + "/api/mobile/sync/status")
	if err != nil || resp.StatusCode != http.StatusUnauthorized {
		t.Fatalf("expected 401 without local token, got resp=%v err=%v", resp, err)
	}
	_ = resp.Body.Close()

	// 3. /api/mobile/sync/status succeeds with valid X-Local-Engine-Token + Capacitor Origin
	req, _ := http.NewRequest(http.MethodGet, baseURL+"/api/mobile/sync/status", nil)
	req.Header.Set("X-Local-Engine-Token", "test-local-token-123")
	req.Header.Set("Origin", "capacitor://localhost")
	resp, err = http.DefaultClient.Do(req)
	if err != nil {
		t.Fatalf("GET /api/mobile/sync/status: %v", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		body, _ := io.ReadAll(resp.Body)
		t.Fatalf("expected 200, got %d body=%s", resp.StatusCode, string(body))
	}
	if got := resp.Header.Get("Access-Control-Allow-Origin"); got != "capacitor://localhost" {
		t.Fatalf("expected Capacitor CORS header, got %q", got)
	}
}
