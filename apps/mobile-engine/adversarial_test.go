package mobileengine

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"math"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/NasTecSol/nembus-mobile-engine/internal/offline"
	"github.com/google/uuid"
	"golang.org/x/crypto/bcrypt"
)

func seedAdversarialPOSMasterData(t *testing.T, inst *EngineInstance) {
	t.Helper()
	seedSQL := `
		INSERT OR IGNORE INTO organizations (id, name, code) VALUES (1, 'Nembus Retail', 'NEMBUS');
		INSERT OR IGNORE INTO stores (id, organization_id, name, code, is_pos_enabled, is_active) VALUES (1, 1, 'Riyadh Flagship', 'RYD-01', 1, 1);
		INSERT OR IGNORE INTO pos_terminals (id, store_id, terminal_code, terminal_name, is_active) VALUES (1, 1, 'POS-01', 'Front Counter 1', 1);
		INSERT OR IGNORE INTO users (id, organization_id, username, email, password_hash, first_name, last_name, is_active, tenant_id)
		VALUES (1, 1, 'adv.cashier', 'adv@nembus.sa', '', 'Tariq', 'Mansour', 1, 'riyadh-adv');
		INSERT OR IGNORE INTO cashiers (id, user_id, store_id, cashier_code, drawer_limit, discount_limit, is_active)
		VALUES (1, 1, 1, 'CASH-ADV-01', 10000, 15, 1);
		INSERT OR IGNORE INTO price_lists (id, name, code, is_default, is_active) VALUES (1, 'Retail', 'RETAIL', 1, 1);
		INSERT OR IGNORE INTO tax_categories (id, name, code, tax_rate, is_inclusive, is_active) VALUES (1, 'VAT 15%', 'VAT15', 15.0, 0, 1);
		INSERT OR IGNORE INTO products (id, organization_id, sku, name, tax_category_id, is_active, is_sellable, cost_price)
		VALUES (10, 1, 'SKU-ADV-01', 'Espresso Double', 1, 1, 1, 8.00);
		INSERT OR IGNORE INTO product_prices (product_id, price_list_id, price, is_active) VALUES (10, 1, 20.00, 1);
		INSERT OR IGNORE INTO inventory_stock (product_id, store_id, quantity_on_hand, quantity_available) VALUES (10, 1, 500, 500);
	`
	if _, err := inst.dbConn().Exec(seedSQL); err != nil {
		t.Fatalf("seed adversarial POS master data: %v", err)
	}
}

func postJSONRaw(client *http.Client, url, localToken, authBearer string, body interface{}) (int, []byte, error) {
	var bodyReader io.Reader
	if body != nil {
		b, err := json.Marshal(body)
		if err != nil {
			return 0, nil, err
		}
		bodyReader = bytes.NewReader(b)
	}
	req, err := http.NewRequest(http.MethodPost, url, bodyReader)
	if err != nil {
		return 0, nil, err
	}
	req.Header.Set(localEngineTokenHeader, localToken)
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	if authBearer != "" {
		req.Header.Set("Authorization", "Bearer "+authBearer)
	}
	resp, err := client.Do(req)
	if err != nil {
		return 0, nil, err
	}
	defer resp.Body.Close()
	raw, err := io.ReadAll(resp.Body)
	if err != nil {
		return resp.StatusCode, nil, err
	}
	return resp.StatusCode, raw, nil
}

// TestAdversarial_ConcurrentPOSTransactionsAndDoubleClose launches 8 concurrent
// goroutines posting valid POS transactions against an open cashier session
// while 2 goroutines race to close the session. Verifies zero panics/500s,
// exactly ONE 200 close (others 409), and full SQLite + sync_queue parity for
// every accepted transaction.
func TestAdversarial_ConcurrentPOSTransactionsAndDoubleClose(t *testing.T) {
	const (
		localToken       = "adv-concurrent-pos-token-32bytes!"
		txWorkers        = 8
		closeWorkers     = 2
		openingBalance   = 500.00
		txPaymentAmount  = 23.00 // 20.00 + 3.00 VAT
	)

	dbPath := filepath.Join(t.TempDir(), "adv_concurrent_pos.db")
	inst, err := StartEngineInstance(dbPath, "", "", localToken)
	if err != nil {
		t.Fatalf("StartEngineInstance failed: %v", err)
	}
	defer func() {
		if stopErr := inst.Stop(); stopErr != nil {
			t.Errorf("Stop failed: %v", stopErr)
		}
	}()

	seedAdversarialPOSMasterData(t, inst)

	baseURL := fmt.Sprintf("http://127.0.0.1:%d", inst.Port())
	client := &http.Client{Timeout: 10 * time.Second}

	// Open cashier session
	stOpen, rawOpen := doAuthedJSON(t, client, http.MethodPost, baseURL+"/api/cashier-sessions/open", localToken, map[string]interface{}{
		"cashier_id":      1,
		"pos_terminal_id": 1,
		"opening_balance": openingBalance,
	})
	if stOpen != http.StatusCreated {
		t.Fatalf("open cashier session status = %d, body = %s", stOpen, string(rawOpen))
	}
	_, _, openData := decodeEnvelope(t, rawOpen)
	sessionID := stringVal(openData["id"])
	if _, err := uuid.Parse(sessionID); err != nil {
		t.Fatalf("invalid session UUID %q: %v", sessionID, err)
	}

	type txResult struct {
		worker int
		status int
		body   []byte
		err    error
	}
	type closeResult struct {
		worker int
		status int
		body   []byte
		err    error
	}

	txResults := make([]txResult, txWorkers)
	closeResults := make([]closeResult, closeWorkers)

	startBarrier := make(chan struct{})
	var wg sync.WaitGroup

	// 8 concurrent POS transaction writers
	for i := 0; i < txWorkers; i++ {
		wg.Add(1)
		go func(idx int) {
			defer wg.Done()
			<-startBarrier
			st, raw, reqErr := postJSONRaw(client, baseURL+"/api/pos/transactions", localToken, "", map[string]interface{}{
				"store_id":           1,
				"cashier_id":         1,
				"cashier_session_id": sessionID,
				"lines": []map[string]interface{}{
					{
						"product_id": 10,
						"quantity":   1,
						"unit_price": 20.00,
						"tax_amount": 3.00,
					},
				},
				"payments": []map[string]interface{}{
					{
						"payment_method": "cash",
						"amount":         txPaymentAmount,
					},
				},
			})
			txResults[idx] = txResult{worker: idx, status: st, body: raw, err: reqErr}
		}(i)
	}

	// 2 concurrent session close racers
	for i := 0; i < closeWorkers; i++ {
		wg.Add(1)
		go func(idx int) {
			defer wg.Done()
			<-startBarrier
			st, raw, reqErr := postJSONRaw(client, baseURL+"/api/cashier-sessions/"+sessionID+"/close", localToken, "", map[string]interface{}{
				"closing_note": fmt.Sprintf("concurrent close racer #%d", idx),
			})
			closeResults[idx] = closeResult{worker: idx, status: st, body: raw, err: reqErr}
		}(i)
	}

	// Release all 10 goroutines simultaneously
	close(startBarrier)
	wg.Wait()

	// Validate close racers: strictly ONE 200 OK, all others 409 Conflict, zero 500s/errors.
	closeOKCount := 0
	closeConflictCount := 0
	var closedExpectedBal float64
	for _, r := range closeResults {
		if r.err != nil {
			t.Fatalf("close racer %d transport error: %v", r.worker, r.err)
		}
		switch r.status {
		case http.StatusOK:
			closeOKCount++
			_, _, data := decodeEnvelope(t, r.body)
			if stringVal(data["status"]) != "closed" {
				t.Fatalf("close racer %d returned 200 with non-closed status: %s", r.worker, string(r.body))
			}
			closedExpectedBal = float64Val(data["expected_balance"])
		case http.StatusConflict:
			closeConflictCount++
		default:
			t.Fatalf("close racer %d returned unexpected status %d (expected 200 or 409): %s", r.worker, r.status, string(r.body))
		}
	}
	if closeOKCount != 1 {
		t.Fatalf("expected strictly 1 close 200 OK, got %d (conflicts=%d)", closeOKCount, closeConflictCount)
	}
	if closeConflictCount != closeWorkers-1 {
		t.Fatalf("expected %d close 409 Conflicts, got %d", closeWorkers-1, closeConflictCount)
	}

	// Validate transaction workers: every response must be 201 Created or 409 Conflict (zero 500s/errors).
	acceptedTxIDs := make([]string, 0, txWorkers)
	for _, r := range txResults {
		if r.err != nil {
			t.Fatalf("tx worker %d transport error: %v", r.worker, r.err)
		}
		switch r.status {
		case http.StatusCreated:
			_, _, data := decodeEnvelope(t, r.body)
			txID := stringVal(data["id"])
			if _, err := uuid.Parse(txID); err != nil {
				t.Fatalf("tx worker %d returned invalid tx UUID %q: %v", r.worker, txID, err)
			}
			acceptedTxIDs = append(acceptedTxIDs, txID)
		case http.StatusConflict:
			// Expected when session closed before this tx began its DB transaction
		default:
			t.Fatalf("tx worker %d returned unexpected status %d (expected 201 or 409): %s", r.worker, r.status, string(r.body))
		}
	}

	db := inst.dbConn()

	// Verify exact SQLite row count in pos_transactions matches accepted 201 responses.
	var dbTxCount int
	if err := db.QueryRow(`SELECT COUNT(*) FROM pos_transactions WHERE cashier_session_id = ?`, sessionID).Scan(&dbTxCount); err != nil {
		t.Fatalf("count pos_transactions: %v", err)
	}
	if dbTxCount != len(acceptedTxIDs) {
		t.Fatalf("pos_transactions row count = %d, want %d accepted transactions", dbTxCount, len(acceptedTxIDs))
	}

	// Verify expected_balance on closed session matches openingBalance + acceptedTxCount * txPaymentAmount.
	wantExpectedBal := round2(openingBalance + float64(len(acceptedTxIDs))*txPaymentAmount)
	if math.Abs(closedExpectedBal-wantExpectedBal) > 0.001 {
		t.Fatalf("closed session expected_balance = %.2f, want %.2f (accepted=%d)", closedExpectedBal, wantExpectedBal, len(acceptedTxIDs))
	}

	// Verify every accepted transaction has matching SQLite rows + sync_queue outbox entries.
	for _, txID := range acceptedTxIDs {
		var txRows, lineRows, payRows int
		if err := db.QueryRow(`SELECT COUNT(*) FROM pos_transactions WHERE id = ?`, txID).Scan(&txRows); err != nil {
			t.Fatalf("query pos_transactions %s: %v", txID, err)
		}
		if err := db.QueryRow(`SELECT COUNT(*) FROM pos_transaction_lines WHERE transaction_id = ?`, txID).Scan(&lineRows); err != nil {
			t.Fatalf("query pos_transaction_lines %s: %v", txID, err)
		}
		if err := db.QueryRow(`SELECT COUNT(*) FROM pos_payments WHERE transaction_id = ?`, txID).Scan(&payRows); err != nil {
			t.Fatalf("query pos_payments %s: %v", txID, err)
		}
		if txRows != 1 || lineRows != 1 || payRows != 1 {
			t.Fatalf("tx %s SQLite row mismatch: tx=%d lines=%d payments=%d (want 1/1/1)", txID, txRows, lineRows, payRows)
		}

		var outboxTx, outboxLines, outboxPays int
		if err := db.QueryRow(`SELECT COUNT(*) FROM sync_queue WHERE entity_type = 'pos_transactions' AND entity_id = ? AND status = 'pending' AND outbox_uuid IS NOT NULL`, txID).Scan(&outboxTx); err != nil {
			t.Fatalf("query sync_queue pos_transactions %s: %v", txID, err)
		}
		if err := db.QueryRow(`SELECT COUNT(*) FROM sync_queue WHERE entity_type = 'pos_transaction_lines' AND correlation_id = ? AND status = 'pending' AND outbox_uuid IS NOT NULL`, txID).Scan(&outboxLines); err != nil {
			t.Fatalf("query sync_queue pos_transaction_lines %s: %v", txID, err)
		}
		if err := db.QueryRow(`SELECT COUNT(*) FROM sync_queue WHERE entity_type = 'pos_payments' AND correlation_id = ? AND status = 'pending' AND outbox_uuid IS NOT NULL`, txID).Scan(&outboxPays); err != nil {
			t.Fatalf("query sync_queue pos_payments %s: %v", txID, err)
		}
		if outboxTx != 1 || outboxLines != 1 || outboxPays != 1 {
			t.Fatalf("tx %s sync_queue outbox mismatch: tx=%d lines=%d payments=%d (want 1/1/1)", txID, outboxTx, outboxLines, outboxPays)
		}
	}

	// Verify cashier_sessions outbox has exactly 1 INSERT (open) and 1 UPDATE (close).
	var sessInserts, sessUpdates int
	if err := db.QueryRow(`SELECT COUNT(*) FROM sync_queue WHERE entity_type = 'cashier_sessions' AND entity_id = ? AND action = 'INSERT'`, sessionID).Scan(&sessInserts); err != nil {
		t.Fatalf("count cashier_sessions INSERT outbox: %v", err)
	}
	if err := db.QueryRow(`SELECT COUNT(*) FROM sync_queue WHERE entity_type = 'cashier_sessions' AND entity_id = ? AND action = 'UPDATE'`, sessionID).Scan(&sessUpdates); err != nil {
		t.Fatalf("count cashier_sessions UPDATE outbox: %v", err)
	}
	if sessInserts != 1 || sessUpdates != 1 {
		t.Fatalf("cashier_sessions outbox counts: INSERT=%d UPDATE=%d (want 1/1)", sessInserts, sessUpdates)
	}
}

// TestAdversarial_RapidStartStopWithActiveTriggers runs 3 rapid
// StartEngineInstance -> /health + TriggerSyncAsync() -> Stop() cycles
// back-to-back verifying clean teardown and zero deadlocks/timeouts.
func TestAdversarial_RapidStartStopWithActiveTriggers(t *testing.T) {
	const (
		localToken = "adv-rapid-lifecycle-token-32byte!"
		cycles     = 3
	)

	validJWT := makeFakeCloudJWT(t, "rapid-lifecycle-jwt")
	grpcAddr, _ := startTestSyncGRPCServer(t, validJWT)
	dbPath := filepath.Join(t.TempDir(), "adv_rapid_lifecycle.db")
	client := &http.Client{Timeout: 3 * time.Second}

	for cycle := 1; cycle <= cycles; cycle++ {
		inst, err := StartEngineInstance(dbPath, "", grpcAddr, localToken)
		if err != nil {
			t.Fatalf("cycle %d: StartEngineInstance failed: %v", cycle, err)
		}
		if !inst.IsRunning() || inst.Port() <= 0 {
			t.Fatalf("cycle %d: expected running instance with valid port, got running=%v port=%d", cycle, inst.IsRunning(), inst.Port())
		}

		// Verify /health returns 200 OK with db_ready=true
		healthURL := fmt.Sprintf("http://127.0.0.1:%d/health", inst.Port())
		stHealth, rawHealth := doAuthedJSON(t, client, http.MethodGet, healthURL, localToken, nil)
		if stHealth != http.StatusOK {
			_ = inst.Stop()
			t.Fatalf("cycle %d: GET /health status = %d, body = %s", cycle, stHealth, string(rawHealth))
		}
		_, _, healthData := decodeEnvelope(t, rawHealth)
		if ready, _ := healthData["db_ready"].(bool); !ready {
			_ = inst.Stop()
			t.Fatalf("cycle %d: expected db_ready=true, got %+v", cycle, healthData)
		}

		// Enqueue a pending outbox row and fire multiple concurrent TriggerSyncAsync calls
		// immediately before Stop() to stress-test context cancellation & WaitGroup teardown.
		_ = offline.EnqueueOutboxRecord(inst.dbConn(), "customers", fmt.Sprintf("rapid-%d", cycle), "INSERT", map[string]interface{}{
			"id":            cycle,
			"customer_code": fmt.Sprintf("CUST-RAPID-%d", cycle),
			"name":          fmt.Sprintf("Rapid Cycle %d", cycle),
		}, 10, fmt.Sprintf("corr-rapid-%d", cycle))

		inst.SetSyncAuthToken(validJWT)
		for j := 0; j < 5; j++ {
			inst.TriggerSyncAsync()
		}

		// Stop must complete promptly without deadlocks or timeouts
		stopDone := make(chan error, 1)
		go func() {
			stopDone <- inst.Stop()
		}()

		select {
		case stopErr := <-stopDone:
			if stopErr != nil {
				t.Fatalf("cycle %d: Stop() returned error: %v", cycle, stopErr)
			}
		case <-time.After(4 * time.Second):
			t.Fatalf("cycle %d: Stop() deadlocked / timed out after 4s", cycle)
		}

		if inst.IsRunning() || inst.Port() != 0 {
			t.Fatalf("cycle %d: expected stopped instance (running=false, port=0), got running=%v port=%d", cycle, inst.IsRunning(), inst.Port())
		}

		// TriggerSyncAsync after Stop must be a safe no-op
		inst.TriggerSyncAsync()
	}
}

// TestAdversarial_OfflineLoginToOnlineReauthDrainsOutbox verifies the full
// offline-to-online resilience lifecycle:
//  1. Online login caches bcrypt hash in SQLite.
//  2. Cloud goes offline -> offline bcrypt login returns offline:true local HMAC JWT
//     -> cashier creates POS transaction offline -> queued in sync_queue.
//  3. Offline JWT sent to POST /api/mobile/sync/now does NOT clear paused_for_auth
//     and does NOT push unauthenticated to Cloud gRPC.
//  4. Cloud comes back online -> POST /api/auth/reauth succeeds -> automatically
//     updates sync worker token -> outbox drains cleanly to mock gRPC SyncServiceServer.
func TestAdversarial_OfflineLoginToOnlineReauthDrainsOutbox(t *testing.T) {
	const (
		localToken = "adv-offline-reauth-token-32bytes!"
		username   = "cashier.resilient"
		email      = "resilient@nembus.sa"
		password   = "R3s1l13nt!POS#2026"
		tenantSlug = "jeddah-store"
	)

	initialCloudJWT := makeFakeCloudJWT(t, "initial-cloud-jwt-v1")
	reauthCloudJWT := makeFakeCloudJWT(t, "reauth-cloud-jwt-v2")

	// Mock gRPC SyncServiceServer only accepts the refreshed reauthCloudJWT
	// (simulating initialCloudJWT having expired while the device was offline).
	grpcAddr, mockGRPC := startTestSyncGRPCServer(t, reauthCloudJWT)

	var cloudOffline atomic.Bool
	var loginCounter atomic.Int32

	// Mock Cloud HTTP server that can toggle cleanly between online and hard-offline
	// (connection drop via Hijack -> EOF network error) at the exact same URL.
	cloudSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if cloudOffline.Load() {
			if hj, ok := w.(http.Hijacker); ok {
				if conn, _, err := hj.Hijack(); err == nil {
					_ = conn.Close()
					return
				}
			}
			w.WriteHeader(http.StatusServiceUnavailable)
			return
		}

		if r.URL.Path != "/api/auth/login" || r.Method != http.MethodPost {
			w.WriteHeader(http.StatusNotFound)
			return
		}
		var payload map[string]interface{}
		if err := json.NewDecoder(r.Body).Decode(&payload); err != nil {
			w.WriteHeader(http.StatusBadRequest)
			return
		}
		if payload["password"] != password {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}

		callNum := loginCounter.Add(1)
		tok := initialCloudJWT
		if callNum >= 2 {
			tok = reauthCloudJWT
		}

		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusOK)
		_ = json.NewEncoder(w).Encode(map[string]interface{}{
			"code":    200,
			"message": "OK",
			"data": map[string]interface{}{
				"token": tok,
				"user": map[string]interface{}{
					"id":              77,
					"organization_id": 1,
					"username":        username,
					"email":           email,
					"first_name":      "Noura",
					"last_name":       "Al-Otaibi",
					"role":            "cashier",
					"tenant_id":       tenantSlug,
				},
			},
		})
	}))
	defer cloudSrv.Close()

	dbPath := filepath.Join(t.TempDir(), "adv_offline_reauth.db")
	inst, err := StartEngineInstance(dbPath, cloudSrv.URL, grpcAddr, localToken)
	if err != nil {
		t.Fatalf("StartEngineInstance failed: %v", err)
	}
	defer func() {
		if stopErr := inst.Stop(); stopErr != nil {
			t.Errorf("Stop failed: %v", stopErr)
		}
	}()

	seedAdversarialPOSMasterData(t, inst)

	baseURL := fmt.Sprintf("http://127.0.0.1:%d", inst.Port())
	client := &http.Client{Timeout: 5 * time.Second}

	// Step 1: Online login -> caches bcrypt hash in SQLite.
	stOnline, rawOnline := doAuthedJSON(t, client, http.MethodPost, baseURL+"/api/auth/login", localToken, map[string]interface{}{
		"username":    username,
		"password":    password,
		"tenant_slug": tenantSlug,
	})
	if stOnline != http.StatusOK {
		t.Fatalf("Step 1 online login status = %d, body = %s", stOnline, string(rawOnline))
	}
	var cachedHash string
	if err := inst.dbConn().QueryRow(`SELECT offline_password_hash FROM users WHERE username = ?`, username).Scan(&cachedHash); err != nil {
		t.Fatalf("Step 1 query cached bcrypt hash: %v", err)
	}
	if err := bcrypt.CompareHashAndPassword([]byte(cachedHash), []byte(password)); err != nil {
		t.Fatalf("Step 1 cached hash failed bcrypt compare: %v", err)
	}

	// Step 2: Cloud goes offline -> offline bcrypt login returns offline:true local HMAC JWT
	// -> cashier opens session and creates a POS transaction offline -> queued in sync_queue.
	cloudOffline.Store(true)

	stOffline, rawOffline := doAuthedJSON(t, client, http.MethodPost, baseURL+"/api/auth/login", localToken, map[string]interface{}{
		"username":    username,
		"password":    password,
		"tenant_slug": tenantSlug,
	})
	if stOffline != http.StatusOK {
		t.Fatalf("Step 2 offline login status = %d, body = %s", stOffline, string(rawOffline))
	}
	_, _, offData := decodeEnvelope(t, rawOffline)
	if offFlag, _ := offData["offline"].(bool); !offFlag {
		t.Fatalf("Step 2 expected offline=true, got %+v", offData)
	}
	offlineJWT := stringVal(offData["token"])
	claims, err := VerifyLocalOfflineJWT(inst.dbConn(), offlineJWT)
	if err != nil {
		t.Fatalf("Step 2 VerifyLocalOfflineJWT failed: %v", err)
	}
	if claims["offline"] != true || claims["username"] != username {
		t.Fatalf("Step 2 unexpected offline JWT claims: %+v", claims)
	}

	// Open cashier session & create POS transaction while offline.
	stOpen, rawOpen := doAuthedJSON(t, client, http.MethodPost, baseURL+"/api/cashier-sessions/open", localToken, map[string]interface{}{
		"cashier_id":      1,
		"pos_terminal_id": 1,
		"opening_balance": 200.00,
	})
	if stOpen != http.StatusCreated {
		t.Fatalf("Step 2 open session offline status = %d, body = %s", stOpen, string(rawOpen))
	}
	_, _, openData := decodeEnvelope(t, rawOpen)
	sessionID := stringVal(openData["id"])

	stTx, rawTx := doAuthedJSON(t, client, http.MethodPost, baseURL+"/api/pos/transactions", localToken, map[string]interface{}{
		"store_id":           1,
		"cashier_id":         1,
		"cashier_session_id": sessionID,
		"lines": []map[string]interface{}{
			{"product_id": 10, "quantity": 2, "unit_price": 20.00, "tax_amount": 6.00},
		},
		"payments": []map[string]interface{}{
			{"payment_method": "cash", "amount": 50.00},
		},
	})
	if stTx != http.StatusCreated {
		t.Fatalf("Step 2 create POS tx offline status = %d, body = %s", stTx, string(rawTx))
	}

	// Confirm outbox has pending entries (cashier_sessions + pos_transactions + lines + payments = 4).
	var pendingBefore int
	if err := inst.dbConn().QueryRow(`SELECT COUNT(*) FROM sync_queue WHERE status = 'pending'`).Scan(&pendingBefore); err != nil {
		t.Fatalf("Step 2 count pending outbox: %v", err)
	}
	if pendingBefore != 4 {
		t.Fatalf("Step 2 expected 4 pending outbox rows, got %d", pendingBefore)
	}

	// Step 3: Offline JWT sent to POST /api/mobile/sync/now must NOT clear paused_for_auth
	// and must NOT push unauthenticated to Cloud gRPC.
	_, attemptsBeforeOfflineSync, _ := mockGRPC.snapshot()

	stSyncOff, rawSyncOff, err := postJSONRaw(client, baseURL+"/api/mobile/sync/now", localToken, offlineJWT, map[string]interface{}{
		"tenant_slug": tenantSlug,
	})
	if err != nil {
		t.Fatalf("Step 3 POST /api/mobile/sync/now transport error: %v", err)
	}
	if stSyncOff != http.StatusUnauthorized {
		t.Fatalf("Step 3 expected 401 when sending offline JWT to /api/mobile/sync/now, got %d: %s", stSyncOff, string(rawSyncOff))
	}
	_, _, syncOffStatus := decodeSyncStatusResponse(t, rawSyncOff)
	if !syncOffStatus.PausedForAuth {
		t.Fatalf("Step 3 expected paused_for_auth=true, got %+v", syncOffStatus)
	}
	if syncOffStatus.Pending != pendingBefore || syncOffStatus.Synced != 0 {
		t.Fatalf("Step 3 expected outbox untouched (pending=%d, synced=0), got %+v", pendingBefore, syncOffStatus)
	}

	receivedAfterStep3, attemptsAfterStep3, _ := mockGRPC.snapshot()
	if attemptsAfterStep3 != attemptsBeforeOfflineSync || len(receivedAfterStep3) != 0 {
		t.Fatalf("Step 3 offline JWT must NOT push unauthenticated to gRPC: attempts %d->%d, received=%d",
			attemptsBeforeOfflineSync, attemptsAfterStep3, len(receivedAfterStep3))
	}

	// Step 4: Cloud comes back online -> POST /api/auth/reauth succeeds -> automatically
	// updates sync worker token -> outbox drains cleanly to mock gRPC SyncServiceServer!
	cloudOffline.Store(false)

	stReauth, rawReauth := doAuthedJSON(t, client, http.MethodPost, baseURL+"/api/auth/reauth", localToken, map[string]interface{}{
		"username":    username,
		"password":    password,
		"tenant_slug": tenantSlug,
	})
	if stReauth != http.StatusOK {
		t.Fatalf("Step 4 POST /api/auth/reauth status = %d, body = %s", stReauth, string(rawReauth))
	}
	_, _, reauthData := decodeEnvelope(t, rawReauth)
	if stringVal(reauthData["token"]) != reauthCloudJWT {
		t.Fatalf("Step 4 expected refreshed cloud JWT %q, got %v", reauthCloudJWT, reauthData["token"])
	}

	// Wait for background sync worker (automatically triggered by reauth -> SetSyncAuthToken)
	// to drain all 4 outbox records cleanly to mock gRPC SyncServiceServer.
	deadline := time.Now().Add(5 * time.Second)
	for time.Now().Before(deadline) {
		received, _, _ := mockGRPC.snapshot()
		if len(received) >= pendingBefore {
			break
		}
		time.Sleep(25 * time.Millisecond)
	}

	receivedFinal, _, authHeaders := mockGRPC.snapshot()
	if len(receivedFinal) != pendingBefore {
		t.Fatalf("Step 4 expected %d drained gRPC events after reauth, got %d", pendingBefore, len(receivedFinal))
	}
	foundReauthHeader := false
	for _, h := range authHeaders {
		if h == "Bearer "+reauthCloudJWT {
			foundReauthHeader = true
			break
		}
	}
	if !foundReauthHeader {
		t.Fatalf("Step 4 expected gRPC StreamPush with Bearer %s, got headers=%v", reauthCloudJWT, authHeaders)
	}

	// Verify GET /api/mobile/sync/status reports pending=0, synced=4, failed=0, paused_for_auth=false.
	stFinal, rawFinal := doAuthedJSON(t, client, http.MethodGet, baseURL+"/api/mobile/sync/status", localToken, nil)
	if stFinal != http.StatusOK {
		t.Fatalf("Step 4 GET /api/mobile/sync/status status = %d, body = %s", stFinal, string(rawFinal))
	}
	_, _, finalSyncStatus := decodeSyncStatusResponse(t, rawFinal)
	if finalSyncStatus.PausedForAuth || finalSyncStatus.Pending != 0 || finalSyncStatus.Synced != pendingBefore || finalSyncStatus.Failed != 0 {
		t.Fatalf("Step 4 unexpected final sync status: %+v", finalSyncStatus)
	}
}

// TestAdversarial_OversizedESCPOSAndSSRFRejected verifies that:
//   - >512 KB escpos_base64 payloads are rejected with 400 or 413
//   - SSRF LAN print hosts (169.254.169.254 cloud metadata, 127.0.0.1 loopback, ::1, 0.0.0.0)
//     are strictly rejected with 400 PRINTER_HOST_NOT_ALLOWED.
func TestAdversarial_OversizedESCPOSAndSSRFRejected(t *testing.T) {
	const localToken = "adv-print-ssrf-token-32bytes!!!!"

	// Ensure production SSRF posture (loopback disabled).
	prevLoopback := allowLoopbackPrinterForTest
	allowLoopbackPrinterForTest = false
	t.Cleanup(func() {
		allowLoopbackPrinterForTest = prevLoopback
	})

	dbPath := filepath.Join(t.TempDir(), "adv_print_ssrf.db")
	inst, err := StartEngineInstance(dbPath, "", "", localToken)
	if err != nil {
		t.Fatalf("StartEngineInstance failed: %v", err)
	}
	defer func() {
		if stopErr := inst.Stop(); stopErr != nil {
			t.Errorf("Stop failed: %v", stopErr)
		}
	}()

	baseURL := fmt.Sprintf("http://127.0.0.1:%d", inst.Port())
	client := &http.Client{Timeout: 5 * time.Second}

	// 1a. 520 KB raw (>512 KB decoded limit, <1 MB HTTP body limit) -> 400 ESCPOS_PAYLOAD_TOO_LARGE
	oversized520KB := bytes.Repeat([]byte("A"), 520*1024)
	st520, raw520 := doAuthedJSON(t, client, http.MethodPost, baseURL+"/api/mobile/print/lan", localToken, map[string]interface{}{
		"host":          "192.168.1.50",
		"port":          9100,
		"escpos_base64": base64.StdEncoding.EncodeToString(oversized520KB),
	})
	if st520 != http.StatusBadRequest && st520 != http.StatusRequestEntityTooLarge {
		t.Fatalf("520KB escpos_base64 status = %d, want 400 or 413 (body=%s)", st520, string(raw520))
	}

	// 1b. 900 KB raw (~1.2 MB base64, >1 MB HTTP MaxBytesReader limit) -> 413 REQUEST_BODY_TOO_LARGE
	oversized900KB := bytes.Repeat([]byte("B"), 900*1024)
	st900, raw900 := doAuthedJSON(t, client, http.MethodPost, baseURL+"/api/mobile/print/lan", localToken, map[string]interface{}{
		"host":          "192.168.1.50",
		"port":          9100,
		"escpos_base64": base64.StdEncoding.EncodeToString(oversized900KB),
	})
	if st900 != http.StatusBadRequest && st900 != http.StatusRequestEntityTooLarge {
		t.Fatalf("900KB escpos_base64 status = %d, want 400 or 413 (body=%s)", st900, string(raw900))
	}

	// 2. SSRF LAN print targets must strictly return 400 PRINTER_HOST_NOT_ALLOWED.
	validSmallESCPOS := base64.StdEncoding.EncodeToString([]byte("\x1b@Hello\n"))
	ssrfHosts := []string{
		"169.254.169.254", // AWS/GCP/Azure IMDS link-local
		"127.0.0.1",       // IPv4 loopback
		"::1",             // IPv6 loopback
		"0.0.0.0",         // Unspecified address
	}
	for _, host := range ssrfHosts {
		t.Run("ssrf_"+host, func(t *testing.T) {
			st, raw := doAuthedJSON(t, client, http.MethodPost, baseURL+"/api/mobile/print/lan", localToken, map[string]interface{}{
				"host":          host,
				"port":          9100,
				"escpos_base64": validSmallESCPOS,
			})
			if st != http.StatusBadRequest {
				t.Fatalf("SSRF host %q status = %d, want 400 (body=%s)", host, st, string(raw))
			}
			if !strings.Contains(string(raw), "PRINTER_HOST_NOT_ALLOWED") {
				t.Fatalf("SSRF host %q expected PRINTER_HOST_NOT_ALLOWED, got %s", host, string(raw))
			}
		})
	}
}
