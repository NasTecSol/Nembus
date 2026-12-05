package mobileengine

import (
	"bytes"
	"database/sql"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"golang.org/x/crypto/bcrypt"
)

func doAuthedJSON(t *testing.T, client *http.Client, method, url, localToken string, body interface{}) (int, []byte) {
	t.Helper()
	var bodyReader io.Reader
	if body != nil {
		b, err := json.Marshal(body)
		if err != nil {
			t.Fatalf("marshal request body: %v", err)
		}
		bodyReader = bytes.NewReader(b)
	}
	req, err := http.NewRequest(method, url, bodyReader)
	if err != nil {
		t.Fatalf("new request %s %s: %v", method, url, err)
	}
	req.Header.Set(localEngineTokenHeader, localToken)
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	resp, err := client.Do(req)
	if err != nil {
		t.Fatalf("do request %s %s: %v", method, url, err)
	}
	defer resp.Body.Close()
	raw, err := io.ReadAll(resp.Body)
	if err != nil {
		t.Fatalf("read response %s %s: %v", method, url, err)
	}
	return resp.StatusCode, raw
}

func decodeEnvelope(t *testing.T, raw []byte) (int, string, map[string]interface{}) {
	t.Helper()
	var env struct {
		Code    int                    `json:"code"`
		Message string                 `json:"message"`
		Data    map[string]interface{} `json:"data"`
	}
	if err := json.Unmarshal(raw, &env); err != nil {
		t.Fatalf("decode envelope (%s): %v", string(raw), err)
	}
	return env.Code, env.Message, env.Data
}

func TestDualTokenAuthOnlineCacheAndOfflineFallback(t *testing.T) {
	const (
		localToken = "tier1-auth-local-token-32bytes!!"
		username   = "cashier.ali"
		email      = "ali@nembus.sa"
		password   = "S3cur3P@ssw0rd!"
		tenantSlug = "riyadh-retail"
	)

	// Mock Cloud /api/auth/login server
	cloudSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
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
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(http.StatusUnauthorized)
			_ = json.NewEncoder(w).Encode(map[string]interface{}{
				"code":    401,
				"message": "INVALID_CLOUD_CREDENTIALS",
				"data":    nil,
			})
			return
		}
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusOK)
		_ = json.NewEncoder(w).Encode(map[string]interface{}{
			"code":    200,
			"message": "OK",
			"data": map[string]interface{}{
				"token": "cloud-jwt-token-xyz",
				"user": map[string]interface{}{
					"id":                    42,
					"organization_id":       1,
					"username":              username,
					"email":                 email,
					"first_name":            "Ali",
					"last_name":             "Al-Harbi",
					"role":                  "cashier",
					"tenant_id":             tenantSlug,
					"password_hash":         "SHOULD_BE_STRIPPED",
					"offline_password_hash": "SHOULD_ALSO_BE_STRIPPED",
				},
			},
		})
	}))
	defer cloudSrv.Close()

	dbPath := filepath.Join(t.TempDir(), "auth_e2e.db")
	inst, err := StartEngineInstance(dbPath, cloudSrv.URL, "", localToken)
	if err != nil {
		t.Fatalf("StartEngineInstance online failed: %v", err)
	}
	baseURL := fmt.Sprintf("http://127.0.0.1:%d", inst.Port())
	client := &http.Client{Timeout: 5 * time.Second}

	// 1. Online login -> 200, caches bcrypt hash in SQLite, strips password hashes
	status, raw := doAuthedJSON(t, client, http.MethodPost, baseURL+"/api/auth/login", localToken, map[string]interface{}{
		"username":    username,
		"password":    password,
		"tenant_slug": tenantSlug,
	})
	if status != http.StatusOK {
		t.Fatalf("online login status = %d, body = %s", status, string(raw))
	}
	if strings.Contains(string(raw), "password_hash") || strings.Contains(string(raw), "offline_password_hash") {
		t.Fatalf("online login response leaked password hash: %s", string(raw))
	}
	_, _, onlineData := decodeEnvelope(t, raw)
	if onlineData["token"] != "cloud-jwt-token-xyz" {
		t.Fatalf("expected cloud token passthrough, got %v", onlineData["token"])
	}

	// Verify bcrypt hash was persisted in local SQLite users table
	var storedHash, storedTenant string
	var lastLogin sql.NullString
	if err := inst.dbConn().QueryRow(`SELECT offline_password_hash, tenant_id, last_online_login_at FROM users WHERE username = ?`, username).Scan(&storedHash, &storedTenant, &lastLogin); err != nil {
		t.Fatalf("query cached user: %v", err)
	}
	if err := bcrypt.CompareHashAndPassword([]byte(storedHash), []byte(password)); err != nil {
		t.Fatalf("cached offline_password_hash failed bcrypt verification: %v", err)
	}
	if storedTenant != tenantSlug {
		t.Fatalf("stored tenant_id = %q, want %q", storedTenant, tenantSlug)
	}
	if !lastLogin.Valid || strings.TrimSpace(lastLogin.String) == "" {
		t.Fatalf("expected last_online_login_at to be populated")
	}

	// 2. Wrong password while Cloud is reachable -> Cloud 401 returned directly (no offline fallback)
	status401, _ := doAuthedJSON(t, client, http.MethodPost, baseURL+"/api/auth/login", localToken, map[string]interface{}{
		"username":    username,
		"password":    "WrongPassword!",
		"tenant_slug": tenantSlug,
	})
	if status401 != http.StatusUnauthorized {
		t.Fatalf("expected 401 from reachable Cloud for wrong password, got %d", status401)
	}

	// 3. GET /api/users -> must NEVER include password_hash or offline_password_hash
	usersStatus, usersRaw := doAuthedJSON(t, client, http.MethodGet, baseURL+"/api/users", localToken, nil)
	if usersStatus != http.StatusOK {
		t.Fatalf("GET /api/users status = %d, body = %s", usersStatus, string(usersRaw))
	}
	usersBody := string(usersRaw)
	if strings.Contains(usersBody, "password_hash") || strings.Contains(usersBody, "offline_password_hash") || strings.Contains(usersBody, storedHash) {
		t.Fatalf("GET /api/users leaked sensitive hash fields: %s", usersBody)
	}
	if !strings.Contains(usersBody, username) {
		t.Fatalf("GET /api/users missing expected user %q: %s", username, usersBody)
	}

	// Close Cloud server to simulate network offline condition!
	cloudSrv.Close()

	// 4. Offline login with correct password -> 200 with valid 3-part local HMAC JWT (offline: true)
	offStatus, offRaw := doAuthedJSON(t, client, http.MethodPost, baseURL+"/api/auth/login", localToken, map[string]interface{}{
		"username":    username,
		"password":    password,
		"tenant_slug": tenantSlug,
	})
	if offStatus != http.StatusOK {
		t.Fatalf("offline login status = %d, body = %s", offStatus, string(offRaw))
	}
	if strings.Contains(string(offRaw), "password_hash") || strings.Contains(string(offRaw), "offline_password_hash") {
		t.Fatalf("offline login leaked sensitive fields: %s", string(offRaw))
	}
	code, msg, offData := decodeEnvelope(t, offRaw)
	if code != 200 || msg != "OK" {
		t.Fatalf("unexpected offline envelope: code=%d msg=%q", code, msg)
	}
	if offlineFlag, _ := offData["offline"].(bool); !offlineFlag {
		t.Fatalf("expected offline=true in response data, got %+v", offData)
	}
	localJWT, _ := offData["token"].(string)
	if parts := strings.Split(localJWT, "."); len(parts) != 3 {
		t.Fatalf("expected 3-part JWT, got %q", localJWT)
	}

	claims, err := VerifyLocalOfflineJWT(inst.dbConn(), localJWT)
	if err != nil {
		t.Fatalf("VerifyLocalOfflineJWT failed: %v", err)
	}
	if claims["username"] != username || claims["offline"] != true || claims["tenant_id"] != tenantSlug || claims["role"] != "cashier" {
		t.Fatalf("unexpected JWT claims: %+v", claims)
	}

	// 5. Offline login with wrong password -> 401
	badOffStatus, _ := doAuthedJSON(t, client, http.MethodPost, baseURL+"/api/auth/login", localToken, map[string]interface{}{
		"username":    username,
		"password":    "WrongOfflinePassword!",
		"tenant_slug": tenantSlug,
	})
	if badOffStatus != http.StatusUnauthorized {
		t.Fatalf("offline login with wrong password status = %d, want 401", badOffStatus)
	}

	// 6. POST /api/auth/reauth while offline -> 503 OFFLINE_REQUIRED_ONLINE
	reauthStatus, reauthRaw := doAuthedJSON(t, client, http.MethodPost, baseURL+"/api/auth/reauth", localToken, map[string]interface{}{
		"username": username,
		"password": password,
	})
	if reauthStatus != http.StatusServiceUnavailable {
		t.Fatalf("reauth offline status = %d, want 503 (body=%s)", reauthStatus, string(reauthRaw))
	}
	if !strings.Contains(string(reauthRaw), "OFFLINE_REQUIRED_ONLINE") {
		t.Fatalf("expected OFFLINE_REQUIRED_ONLINE in reauth body, got %s", string(reauthRaw))
	}

	if err := inst.Stop(); err != nil {
		t.Fatalf("Stop failed: %v", err)
	}
}

func TestTier1OfflinePOSWorkflowAndOutbox(t *testing.T) {
	const localToken = "tier1-workflow-token-32bytes!!!!"
	dbPath := filepath.Join(t.TempDir(), "tier1_pos.db")

	inst, err := StartEngineInstance(dbPath, "", "", localToken)
	if err != nil {
		t.Fatalf("StartEngineInstance failed: %v", err)
	}
	defer func() { _ = inst.Stop() }()

	// Seed master data into SQLite (organization, store, terminal, user, cashier, product, barcode, price, inventory)
	db := inst.dbConn()
	seedSQL := `
		INSERT INTO organizations (id, name, code) VALUES (1, 'Nembus Retail', 'NEMBUS');
		INSERT INTO stores (id, organization_id, name, code, is_pos_enabled, is_active) VALUES (1, 1, 'Riyadh Flagship', 'RYD-01', 1, 1);
		INSERT INTO pos_terminals (id, store_id, terminal_code, terminal_name, is_active) VALUES (1, 1, 'POS-01', 'Front Counter 1', 1);
		INSERT INTO users (id, organization_id, username, email, password_hash, offline_password_hash, first_name, last_name, is_active, tenant_id)
		VALUES (1, 1, 'pos.user', 'pos@nembus.sa', 'secret-hash-never-expose', '$2a$10$secret-offline-hash', 'Omar', 'Saleh', 1, 'riyadh');
		INSERT INTO cashiers (id, user_id, store_id, cashier_code, drawer_limit, discount_limit, is_active)
		VALUES (1, 1, 1, 'CASH-01', 5000, 15, 1);
		INSERT INTO price_lists (id, name, code, is_default, is_active) VALUES (1, 'Retail', 'RETAIL', 1, 1);
		INSERT INTO tax_categories (id, name, code, tax_rate, is_inclusive, is_active) VALUES (1, 'VAT 15%', 'VAT15', 15.0, 0, 1);
		INSERT INTO products (id, organization_id, sku, name, tax_category_id, is_active, is_sellable, cost_price)
		VALUES (10, 1, 'SKU-COFFEE-01', 'Arabic Coffee 250g', 1, 1, 1, 18.00);
		INSERT INTO product_barcodes (product_id, barcode, is_primary) VALUES (10, '6281000000105', 1);
		INSERT INTO product_prices (product_id, price_list_id, price, is_active) VALUES (10, 1, 35.00, 1);
		INSERT INTO inventory_stock (product_id, store_id, quantity_on_hand, quantity_available) VALUES (10, 1, 50, 50);
	`
	if _, err := db.Exec(seedSQL); err != nil {
		t.Fatalf("seed master data: %v", err)
	}

	baseURL := fmt.Sprintf("http://127.0.0.1:%d", inst.Port())
	client := &http.Client{Timeout: 5 * time.Second}

	// Verify read endpoints: stores, terminals, users, products, barcode, cashiers, inventory-stock
	for _, ep := range []string{
		"/api/stores",
		"/api/stores/1",
		"/api/pos-terminals?store_id=1",
		"/api/products?q=Coffee",
		"/api/products/10",
		"/api/products/barcode/6281000000105",
		"/api/cashiers?store_id=1",
		"/api/inventory-stock?store_id=1",
	} {
		st, body := doAuthedJSON(t, client, http.MethodGet, baseURL+ep, localToken, nil)
		if st != http.StatusOK {
			t.Fatalf("GET %s status = %d, body = %s", ep, st, string(body))
		}
	}

	// Verify GET /api/users never exposes password hashes
	stUsers, rawUsers := doAuthedJSON(t, client, http.MethodGet, baseURL+"/api/users", localToken, nil)
	if stUsers != http.StatusOK {
		t.Fatalf("GET /api/users status = %d", stUsers)
	}
	if strings.Contains(string(rawUsers), "password_hash") || strings.Contains(string(rawUsers), "offline_password_hash") || strings.Contains(string(rawUsers), "secret-hash") {
		t.Fatalf("GET /api/users leaked password hash: %s", string(rawUsers))
	}

	// 1. Create & Update Customer (UUID + outbox)
	stCust, rawCust := doAuthedJSON(t, client, http.MethodPost, baseURL+"/api/customers", localToken, map[string]interface{}{
		"name":  "Faisal Al-Qahtani",
		"phone": "+966500000001",
	})
	if stCust != http.StatusCreated {
		t.Fatalf("POST /api/customers status = %d, body = %s", stCust, string(rawCust))
	}
	_, _, custData := decodeEnvelope(t, rawCust)
	custID := stringVal(custData["id"])
	if _, err := uuid.Parse(custID); err != nil {
		t.Fatalf("customer id %q is not a valid UUID: %v", custID, err)
	}

	stCustUpd, rawCustUpd := doAuthedJSON(t, client, http.MethodPut, baseURL+"/api/customers/"+custID, localToken, map[string]interface{}{
		"email": "faisal@example.sa",
	})
	if stCustUpd != http.StatusOK {
		t.Fatalf("PUT /api/customers/%s status = %d, body = %s", custID, stCustUpd, string(rawCustUpd))
	}

	// 2. Carts lifecycle: create cart -> add item -> delete item
	stCart, rawCart := doAuthedJSON(t, client, http.MethodPost, baseURL+"/api/carts", localToken, map[string]interface{}{
		"store_id":    1,
		"customer_id": custID,
	})
	if stCart != http.StatusCreated {
		t.Fatalf("POST /api/carts status = %d, body = %s", stCart, string(rawCart))
	}
	_, _, cartData := decodeEnvelope(t, rawCart)
	cartID := stringVal(cartData["id"])
	if _, err := uuid.Parse(cartID); err != nil {
		t.Fatalf("cart id %q is not a valid UUID", cartID)
	}
	stAddItem, rawAddItem := doAuthedJSON(t, client, http.MethodPost, baseURL+"/api/carts/"+cartID+"/items", localToken, map[string]interface{}{
		"product_id": 10,
		"quantity":   2,
		"unit_price": 35.0,
	})
	if stAddItem != http.StatusCreated {
		t.Fatalf("POST /api/carts/:id/items status = %d, body = %s", stAddItem, string(rawAddItem))
	}
	_, _, cartAfterAdd := decodeEnvelope(t, rawAddItem)
	itemID := stringVal(cartAfterAdd["added_item_id"])
	stDelItem, _ := doAuthedJSON(t, client, http.MethodDelete, baseURL+"/api/carts/"+cartID+"/items/"+itemID, localToken, nil)
	if stDelItem != http.StatusOK {
		t.Fatalf("DELETE /api/carts/:id/items/:itemId status = %d", stDelItem)
	}

	// 3. Open Cashier Session (UUID + outbox)
	stOpen, rawOpen := doAuthedJSON(t, client, http.MethodPost, baseURL+"/api/cashier-sessions/open", localToken, map[string]interface{}{
		"cashier_id":      1,
		"pos_terminal_id": 1,
		"opening_balance": 500.00,
	})
	if stOpen != http.StatusCreated {
		t.Fatalf("POST /api/cashier-sessions/open status = %d, body = %s", stOpen, string(rawOpen))
	}
	_, _, openData := decodeEnvelope(t, rawOpen)
	sessionID := stringVal(openData["id"])
	if _, err := uuid.Parse(sessionID); err != nil {
		t.Fatalf("cashier session id %q is not a valid UUID: %v", sessionID, err)
	}

	// Verify GET /api/cashier-sessions/active returns this session
	stActive, rawActive := doAuthedJSON(t, client, http.MethodGet, baseURL+"/api/cashier-sessions/active?cashier_id=1", localToken, nil)
	if stActive != http.StatusOK {
		t.Fatalf("GET /api/cashier-sessions/active status = %d", stActive)
	}
	_, _, activeData := decodeEnvelope(t, rawActive)
	if stringVal(activeData["id"]) != sessionID {
		t.Fatalf("active session id = %q, want %q", activeData["id"], sessionID)
	}

	// 4. Create POS Transaction with line + payment (UUIDs + atomic outbox)
	stTx, rawTx := doAuthedJSON(t, client, http.MethodPost, baseURL+"/api/pos/transactions", localToken, map[string]interface{}{
		"store_id":           1,
		"cashier_id":         1,
		"cashier_session_id": sessionID,
		"customer_id":        custID,
		"lines": []map[string]interface{}{
			{
				"product_id": 10,
				"quantity":   2,
				"unit_price": 35.00,
				"tax_amount": 10.50,
			},
		},
		"payments": []map[string]interface{}{
			{
				"payment_method": "cash",
				"amount":         100.00,
			},
		},
	})
	if stTx != http.StatusCreated {
		t.Fatalf("POST /api/pos/transactions status = %d, body = %s", stTx, string(rawTx))
	}
	_, _, txData := decodeEnvelope(t, rawTx)
	txID := stringVal(txData["id"])
	if _, err := uuid.Parse(txID); err != nil {
		t.Fatalf("pos_transaction id %q is not a valid UUID: %v", txID, err)
	}
	if float64Val(txData["total_amount"]) != 80.50 {
		t.Fatalf("pos_transaction total_amount = %v, want 80.50", txData["total_amount"])
	}
	if float64Val(txData["change_given"]) != 19.50 {
		t.Fatalf("pos_transaction change_given = %v, want 19.50", txData["change_given"])
	}

	// 5. Create Stock Count -> Add Line -> Complete (UUIDs + atomic outbox)
	stSC, rawSC := doAuthedJSON(t, client, http.MethodPost, baseURL+"/api/stock-counts", localToken, map[string]interface{}{
		"store_id":   1,
		"count_type": "cycle",
	})
	if stSC != http.StatusCreated {
		t.Fatalf("POST /api/stock-counts status = %d, body = %s", stSC, string(rawSC))
	}
	_, _, scData := decodeEnvelope(t, rawSC)
	stockCountID := stringVal(scData["id"])
	if _, err := uuid.Parse(stockCountID); err != nil {
		t.Fatalf("stock_count id %q is not a valid UUID: %v", stockCountID, err)
	}

	stSCLine, rawSCLine := doAuthedJSON(t, client, http.MethodPost, baseURL+"/api/stock-counts/"+stockCountID+"/lines", localToken, map[string]interface{}{
		"product_id":       10,
		"counted_quantity": 48,
	})
	if stSCLine != http.StatusCreated {
		t.Fatalf("POST /api/stock-counts/:id/lines status = %d, body = %s", stSCLine, string(rawSCLine))
	}
	_, _, scLineData := decodeEnvelope(t, rawSCLine)
	scLineID := stringVal(scLineData["id"])
	if _, err := uuid.Parse(scLineID); err != nil {
		t.Fatalf("stock_count_line id %q is not a valid UUID: %v", scLineID, err)
	}
	if float64Val(scLineData["variance"]) != -2 {
		t.Fatalf("stock_count_line variance = %v, want -2 (48 - 50)", scLineData["variance"])
	}

	stSCComp, rawSCComp := doAuthedJSON(t, client, http.MethodPut, baseURL+"/api/stock-counts/"+stockCountID+"/complete", localToken, map[string]interface{}{})
	if stSCComp != http.StatusOK {
		t.Fatalf("PUT /api/stock-counts/:id/complete status = %d, body = %s", stSCComp, string(rawSCComp))
	}
	_, _, scCompData := decodeEnvelope(t, rawSCComp)
	if scCompData["status"] != "completed" {
		t.Fatalf("stock_count status = %v, want completed", scCompData["status"])
	}

	// 6. Close Cashier Session (atomic outbox)
	stClose, rawClose := doAuthedJSON(t, client, http.MethodPost, baseURL+"/api/cashier-sessions/"+sessionID+"/close", localToken, map[string]interface{}{
		"closing_balance": 600.00,
		"closing_note":    "End of shift",
	})
	if stClose != http.StatusOK {
		t.Fatalf("POST /api/cashier-sessions/:id/close status = %d, body = %s", stClose, string(rawClose))
	}
	_, _, closeData := decodeEnvelope(t, rawClose)
	if closeData["status"] != "closed" {
		t.Fatalf("closed session status = %v, want closed", closeData["status"])
	}
	if float64Val(closeData["expected_balance"]) != 600.00 {
		t.Fatalf("expected_balance = %v, want 600.00 (500 opening + 100 cash payment)", closeData["expected_balance"])
	}

	// 7. Verify sync_queue has pending outbox rows for every mutated entity type!
	requiredEntities := []string{
		"customers",
		"cashier_sessions",
		"pos_transactions",
		"pos_transaction_lines",
		"pos_payments",
		"stock_counts",
		"stock_count_lines",
	}
	for _, et := range requiredEntities {
		var cnt int
		if err := db.QueryRow(`SELECT COUNT(*) FROM sync_queue WHERE entity_type = ? AND status = 'pending' AND outbox_uuid IS NOT NULL`, et).Scan(&cnt); err != nil {
			t.Fatalf("query sync_queue for %s: %v", et, err)
		}
		if cnt == 0 {
			t.Fatalf("expected at least 1 pending sync_queue row for entity_type=%q, got 0", et)
		}
	}

	// 8. Validation & state-transition guards:
	// 8a. Double-close cashier session -> 409 Conflict
	stDoubleClose, rawDoubleClose := doAuthedJSON(t, client, http.MethodPost, baseURL+"/api/cashier-sessions/"+sessionID+"/close", localToken, map[string]interface{}{
		"closing_balance": 600.00,
	})
	if stDoubleClose != http.StatusConflict {
		t.Fatalf("double-close cashier session status = %d, want 409 (body=%s)", stDoubleClose, string(rawDoubleClose))
	}

	// 8b. Creating POS transaction on closed session -> 409 Conflict
	stClosedTx, rawClosedTx := doAuthedJSON(t, client, http.MethodPost, baseURL+"/api/pos/transactions", localToken, map[string]interface{}{
		"store_id":           1,
		"cashier_id":         1,
		"cashier_session_id": sessionID,
		"lines": []map[string]interface{}{
			{"product_id": 10, "quantity": 1, "unit_price": 35.00},
		},
	})
	if stClosedTx != http.StatusConflict {
		t.Fatalf("POS tx on closed session status = %d, want 409 (body=%s)", stClosedTx, string(rawClosedTx))
	}

	// 8c. Double-complete stock count -> 409 Conflict
	stDoubleComp, rawDoubleComp := doAuthedJSON(t, client, http.MethodPut, baseURL+"/api/stock-counts/"+stockCountID+"/complete", localToken, map[string]interface{}{})
	if stDoubleComp != http.StatusConflict {
		t.Fatalf("double-complete stock count status = %d, want 409 (body=%s)", stDoubleComp, string(rawDoubleComp))
	}

	// 8d. Negative opening_balance -> 400 Bad Request
	stNegOpen, rawNegOpen := doAuthedJSON(t, client, http.MethodPost, baseURL+"/api/cashier-sessions/open", localToken, map[string]interface{}{
		"cashier_id":      1,
		"pos_terminal_id": 1,
		"opening_balance": -50.00,
	})
	if stNegOpen != http.StatusBadRequest {
		t.Fatalf("negative opening_balance status = %d, want 400 (body=%s)", stNegOpen, string(rawNegOpen))
	}

	// Open a fresh session to test negative quantity on POS transaction -> 400 Bad Request
	stOpen2, rawOpen2 := doAuthedJSON(t, client, http.MethodPost, baseURL+"/api/cashier-sessions/open", localToken, map[string]interface{}{
		"cashier_id":      1,
		"pos_terminal_id": 1,
		"opening_balance": 100.00,
	})
	if stOpen2 != http.StatusCreated {
		t.Fatalf("open second session status = %d, body = %s", stOpen2, string(rawOpen2))
	}
	_, _, open2Data := decodeEnvelope(t, rawOpen2)
	sessionID2 := stringVal(open2Data["id"])

	// 8e. Negative quantity on POS transaction -> 400 Bad Request
	stNegQty, rawNegQty := doAuthedJSON(t, client, http.MethodPost, baseURL+"/api/pos/transactions", localToken, map[string]interface{}{
		"store_id":           1,
		"cashier_id":         1,
		"cashier_session_id": sessionID2,
		"lines": []map[string]interface{}{
			{"product_id": 10, "quantity": -2, "unit_price": 35.00},
		},
	})
	if stNegQty != http.StatusBadRequest {
		t.Fatalf("negative quantity POS tx status = %d, want 400 (body=%s)", stNegQty, string(rawNegQty))
	}

	// 8f. Negative quantity on order -> 400 Bad Request
	stNegOrd, rawNegOrd := doAuthedJSON(t, client, http.MethodPost, baseURL+"/api/orders", localToken, map[string]interface{}{
		"store_id": 1,
		"lines": []map[string]interface{}{
			{"product_id": 10, "quantity": -1, "unit_price": 35.00},
		},
	})
	if stNegOrd != http.StatusBadRequest {
		t.Fatalf("negative quantity order status = %d, want 400 (body=%s)", stNegOrd, string(rawNegOrd))
	}

	// 8g. Negative counted_quantity on stock count line -> 400 Bad Request
	stNegSC, rawNegSC := doAuthedJSON(t, client, http.MethodPost, baseURL+"/api/stock-counts/"+stockCountID+"/lines", localToken, map[string]interface{}{
		"product_id":       10,
		"counted_quantity": -5,
	})
	if stNegSC != http.StatusBadRequest {
		t.Fatalf("negative counted_quantity status = %d, want 400 (body=%s)", stNegSC, string(rawNegSC))
	}
}

func TestTier1CartAuthoritativePricingAndCheckoutLifecycle(t *testing.T) {
	const localToken = "tier1-cart-checkout-token-32b!!!"
	dbPath := filepath.Join(t.TempDir(), "tier1_cart_checkout.db")

	inst, err := StartEngineInstance(dbPath, "", "", localToken)
	if err != nil {
		t.Fatalf("StartEngineInstance failed: %v", err)
	}
	defer func() { _ = inst.Stop() }()

	db := inst.dbConn()
	seedSQL := `
		INSERT INTO organizations (id, name, code) VALUES (1, 'Nembus Retail', 'NEMBUS');
		INSERT INTO stores (id, organization_id, name, code, is_pos_enabled, is_active) VALUES (1, 1, 'Riyadh Flagship', 'RYD-01', 1, 1);
		INSERT INTO pos_terminals (id, store_id, terminal_code, terminal_name, is_active) VALUES (1, 1, 'POS-01', 'Front Counter 1', 1);
		INSERT INTO users (id, organization_id, username, email, password_hash, offline_password_hash, first_name, last_name, is_active, tenant_id)
		VALUES (1, 1, 'cashier02', 'cashier02@nembus.sa', 'secret', 'secret', 'Cashier', 'Two', 1, 'ebt');
		INSERT INTO cashiers (id, user_id, store_id, cashier_code, drawer_limit, discount_limit, is_active)
		VALUES (1, 1, 1, 'CASH-02', 5000, 15, 1);
		INSERT INTO units_of_measure (id, code, name, uom_type, is_active) VALUES (3, 'PCS', 'Piece', 'unit', 1);
		INSERT INTO price_lists (id, name, code, is_default, is_active) VALUES (1, 'Retail', 'RETAIL', 1, 1);
		INSERT INTO tax_categories (id, name, code, tax_rate, is_inclusive, is_active) VALUES (1, 'VAT 15%', 'VAT15', 15.0, 0, 1);
		INSERT INTO products (id, organization_id, sku, name, base_uom_id, tax_category_id, is_active, is_sellable, cost_price)
		VALUES (11, 1, 'SKU-549', 'Premium Espresso Machine', 3, 1, 1, 1, 300.00);
		INSERT INTO product_prices (product_id, price_list_id, uom_id, price, is_active) VALUES (11, 1, 3, 549.00, 1);
	`
	if _, err := db.Exec(seedSQL); err != nil {
		t.Fatalf("seed cart test data: %v", err)
	}

	baseURL := fmt.Sprintf("http://127.0.0.1:%d", inst.Port())
	client := &http.Client{Timeout: 5 * time.Second}

	// 1. Create cart matching Angular CartApiService payload (customer_id = null, cart_status = active)
	stCreate, rawCreate := doAuthedJSON(t, client, http.MethodPost, baseURL+"/api/carts", localToken, map[string]interface{}{
		"cart_number":        "CART-POS01-20261205-ABCDEF",
		"cart_status":        "active",
		"cart_type":          "standard",
		"cashier_id":         1,
		"channel":            "pos",
		"created_by_user_id": 1,
		"customer_id":        nil,
		"guest_identifier":   "guest-1796472000",
		"organization_id":    1,
		"pos_terminal_id":    1,
		"store_id":           1,
		"metadata":           map[string]interface{}{"customer_name": "Walk-in Guest"},
	})
	if stCreate != http.StatusCreated {
		t.Fatalf("POST /api/carts status = %d, body = %s", stCreate, string(rawCreate))
	}
	_, _, createdData := decodeEnvelope(t, rawCreate)
	cartID := stringVal(createdData["id"])
	if _, err := uuid.Parse(cartID); err != nil {
		t.Fatalf("cart id %q invalid UUID", cartID)
	}

	// 2. Add item WITHOUT unit_price or tax_amount (Angular CartApiService.addItemToCart contract)
	stAdd, rawAdd := doAuthedJSON(t, client, http.MethodPost, baseURL+"/api/carts/"+cartID+"/items", localToken, map[string]interface{}{
		"organization_id": 1,
		"price_list_id":   1,
		"product_id":      11,
		"quantity":        1,
		"uom_id":          3,
	})
	if stAdd != http.StatusCreated {
		t.Fatalf("POST /api/carts/:id/items status = %d, body = %s", stAdd, string(rawAdd))
	}
	_, _, addData := decodeEnvelope(t, rawAdd)
	itemID := stringVal(addData["item_id"])
	if itemID == "" || itemID == cartID {
		t.Fatalf("expected distinct item_id in add response, got item_id=%q cart_id=%q", itemID, cartID)
	}

	// 3. GET /api/carts/:id must return nested data.cart + enriched data.items with authoritative price & VAT
	stGet, rawGet := doAuthedJSON(t, client, http.MethodGet, baseURL+"/api/carts/"+cartID, localToken, nil)
	if stGet != http.StatusOK {
		t.Fatalf("GET /api/carts/:id status = %d, body = %s", stGet, string(rawGet))
	}
	_, _, getData := decodeEnvelope(t, rawGet)
	nestedCart, ok := getData["cart"].(map[string]interface{})
	if !ok {
		t.Fatalf("expected nested data.cart object, got %T (%s)", getData["cart"], string(rawGet))
	}
	if float64Val(nestedCart["subtotal"]) != 549.00 {
		t.Fatalf("cart subtotal = %v, want 549.00", nestedCart["subtotal"])
	}
	if float64Val(nestedCart["tax_amount"]) != 82.35 {
		t.Fatalf("cart tax_amount = %v, want 82.35 (15%% of 549)", nestedCart["tax_amount"])
	}
	if float64Val(nestedCart["total_amount"]) != 631.35 {
		t.Fatalf("cart total_amount = %v, want 631.35", nestedCart["total_amount"])
	}
	itemsSlice, _ := getData["items"].([]interface{})
	if len(itemsSlice) != 1 {
		t.Fatalf("expected 1 cart item, got %d", len(itemsSlice))
	}
	firstItem := itemsSlice[0].(map[string]interface{})
	if float64Val(firstItem["unit_price"]) != 549.00 || stringVal(firstItem["product_name"]) != "Premium Espresso Machine" {
		t.Fatalf("unexpected enriched cart item: %+v", firstItem)
	}

	// 4. PATCH /api/cart-items/:itemId/quantity with string delta "+1.00" -> qty=2, subtotal=1098, tax=164.70, total=1262.70
	stQty, rawQty := doAuthedJSON(t, client, http.MethodPatch, baseURL+"/api/cart-items/"+itemID+"/quantity", localToken, map[string]interface{}{
		"delta_quantity": "1.00",
	})
	if stQty != http.StatusOK {
		t.Fatalf("PATCH /api/cart-items/:itemId/quantity status = %d, body = %s", stQty, string(rawQty))
	}
	_, _, qtyData := decodeEnvelope(t, rawQty)
	qtyCart := qtyData["cart"].(map[string]interface{})
	if float64Val(qtyCart["subtotal"]) != 1098.00 || float64Val(qtyCart["tax_amount"]) != 164.70 || float64Val(qtyCart["total_amount"]) != 1262.70 {
		t.Fatalf("unexpected totals after delta +1: subtotal=%v tax=%v total=%v", qtyCart["subtotal"], qtyCart["tax_amount"], qtyCart["total_amount"])
	}

	// 5. Park cart as draft -> verify drafts/by-cashier and by-number -> revert to active
	stDraft, rawDraft := doAuthedJSON(t, client, http.MethodPut, baseURL+"/api/carts/"+cartID+"/status", localToken, map[string]interface{}{
		"cart_status": "draft",
	})
	if stDraft != http.StatusOK {
		t.Fatalf("PUT /api/carts/:id/status status = %d, body = %s", stDraft, string(rawDraft))
	}
	stByCashier, rawByCashier := doAuthedJSON(t, client, http.MethodGet, baseURL+"/api/carts/drafts/by-cashier/1", localToken, nil)
	if stByCashier != http.StatusOK || !strings.Contains(string(rawByCashier), cartID) {
		t.Fatalf("GET /api/carts/drafts/by-cashier/1 status = %d, body = %s", stByCashier, string(rawByCashier))
	}
	stByNum, rawByNum := doAuthedJSON(t, client, http.MethodGet, baseURL+"/api/carts/by-number/CART-POS01-20261205-ABCDEF", localToken, nil)
	if stByNum != http.StatusOK || !strings.Contains(string(rawByNum), cartID) {
		t.Fatalf("GET /api/carts/by-number status = %d, body = %s", stByNum, string(rawByNum))
	}
	stActive, _ := doAuthedJSON(t, client, http.MethodPut, baseURL+"/api/carts/"+cartID+"/status", localToken, map[string]interface{}{
		"cart_status": "active",
	})
	if stActive != http.StatusOK {
		t.Fatalf("revert cart to active status = %d", stActive)
	}

	// 6. Checkout cart -> POST /api/carts/:id/checkout -> 201 Created with order_id + id
	stCheckout, rawCheckout := doAuthedJSON(t, client, http.MethodPost, baseURL+"/api/carts/"+cartID+"/checkout", localToken, map[string]interface{}{})
	if stCheckout != http.StatusCreated {
		t.Fatalf("POST /api/carts/:id/checkout status = %d, body = %s", stCheckout, string(rawCheckout))
	}
	_, _, checkoutData := decodeEnvelope(t, rawCheckout)
	orderID := stringVal(checkoutData["order_id"])
	if orderID == "" || orderID != stringVal(checkoutData["id"]) {
		t.Fatalf("expected matching id and order_id in checkout response, got %+v", checkoutData)
	}
	if float64Val(checkoutData["total_amount"]) != 1262.70 {
		t.Fatalf("checkout total_amount = %v, want 1262.70", checkoutData["total_amount"])
	}

	// 7. Complete order 3-step sequence (PUT payment-status -> PUT fulfillment-status -> PUT status)
	stPay, rawPay := doAuthedJSON(t, client, http.MethodPut, baseURL+"/api/orders/"+orderID+"/payment-status", localToken, map[string]interface{}{
		"payment_status":  "paid",
		"paid_amount":     "1262.70",
		"payment_method":  "cash",
		"payment_gateway": "pos",
		"amount_tendered": "1300.00",
		"change_given":    "37.30",
	})
	if stPay != http.StatusOK {
		t.Fatalf("PUT /api/orders/:id/payment-status status = %d, body = %s", stPay, string(rawPay))
	}
	stFulfill, rawFulfill := doAuthedJSON(t, client, http.MethodPut, baseURL+"/api/orders/"+orderID+"/fulfillment-status", localToken, map[string]interface{}{
		"fulfillment_status": "fulfilled",
	})
	if stFulfill != http.StatusOK {
		t.Fatalf("PUT /api/orders/:id/fulfillment-status status = %d, body = %s", stFulfill, string(rawFulfill))
	}
	stOrdStatus, rawOrdStatus := doAuthedJSON(t, client, http.MethodPut, baseURL+"/api/orders/"+orderID+"/status", localToken, map[string]interface{}{
		"order_status": "fulfilled",
	})
	if stOrdStatus != http.StatusOK {
		t.Fatalf("PUT /api/orders/:id/status status = %d, body = %s", stOrdStatus, string(rawOrdStatus))
	}

	// Verify order lines and outbox sync events persisted
	var lineCnt, outboxCnt int
	if err := db.QueryRow(`SELECT COUNT(*) FROM sales_order_lines_v2 WHERE sales_order_id = ?`, orderID).Scan(&lineCnt); err != nil || lineCnt != 1 {
		t.Fatalf("expected 1 order line, got %d (err=%v)", lineCnt, err)
	}
	if err := db.QueryRow(`SELECT COUNT(*) FROM sync_queue WHERE correlation_id = ? AND status = 'pending'`, orderID).Scan(&outboxCnt); err != nil || outboxCnt < 2 {
		t.Fatalf("expected >= 2 pending outbox rows for order %s, got %d (err=%v)", orderID, outboxCnt, err)
	}
}
