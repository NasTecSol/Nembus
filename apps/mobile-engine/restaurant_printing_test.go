package mobileengine

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"testing"
	"time"

	"github.com/NasTecSol/nembus-core/printing"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

func newTestRestaurantPrintingRouter(t *testing.T) (*EngineInstance, *gin.Engine) {
	t.Helper()
	dbPath := filepath.Join(t.TempDir(), "restaurant_printing_e2e.db")
	inst, err := StartEngineInstance(dbPath, "", "", "test-local-token-m3-32bytes!!!!!")
	if err != nil {
		t.Fatalf("StartEngineInstance failed: %v", err)
	}
	t.Cleanup(func() {
		_ = inst.Stop()
	})

	gin.SetMode(gin.TestMode)
	r := gin.New()
	api := r.Group("/api")
	inst.registerRestaurantRoutes(api)
	inst.registerPrintingRoutes(api)
	return inst, r
}

func performJSONRequest(t *testing.T, r http.Handler, method, path string, body interface{}) (int, []byte) {
	t.Helper()
	var reader io.Reader
	if body != nil {
		b, err := json.Marshal(body)
		if err != nil {
			t.Fatalf("marshal request body: %v", err)
		}
		reader = bytes.NewReader(b)
	}
	req := httptest.NewRequest(method, path, reader)
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)
	return rec.Code, rec.Body.Bytes()
}

func seedRestaurantTestFixtures(t *testing.T, inst *EngineInstance) (storeID, categoryID, itemID, sideItemID, cashierID int64, sessionID string) {
	t.Helper()
	db := inst.dbConn()
	if db == nil {
		t.Fatal("db connection is nil")
	}

	res, err := db.Exec(`INSERT INTO organizations (name, code, is_active) VALUES ('Nembus Cafe Org', 'NEMBUS-CAFE', 1)`)
	if err != nil {
		t.Fatalf("seed organization: %v", err)
	}
	orgID, _ := res.LastInsertId()

	res, err = db.Exec(`INSERT INTO stores (organization_id, name, code, store_type, is_pos_enabled, is_active) VALUES (?, 'Riyadh Cafe', 'RYD-01', 'restaurant', 1, 1)`, orgID)
	if err != nil {
		t.Fatalf("seed store: %v", err)
	}
	storeID, _ = res.LastInsertId()

	res, err = db.Exec(`INSERT INTO tax_categories (name, code, tax_rate, is_inclusive, is_active) VALUES ('KSA VAT 15%', 'VAT15', 15.00, 0, 1)`)
	if err != nil {
		t.Fatalf("seed tax_category: %v", err)
	}
	taxCatID, _ := res.LastInsertId()

	res, err = db.Exec(`INSERT INTO menu_categories (store_id, name, code, display_order, is_active) VALUES (?, 'Burgers', 'BURGERS', 1, 1)`, storeID)
	if err != nil {
		t.Fatalf("seed menu_category: %v", err)
	}
	categoryID, _ = res.LastInsertId()

	res, err = db.Exec(`
		INSERT INTO menu_items (store_id, menu_category_id, name, short_name, base_price, cost_price, tax_category_id, is_available, is_active, item_type)
		VALUES (?, ?, 'Classic Wagyu Burger', 'Wagyu', 40.00, 15.00, ?, 1, 1, 'combo')
	`, storeID, categoryID, taxCatID)
	if err != nil {
		t.Fatalf("seed main menu_item: %v", err)
	}
	itemID, _ = res.LastInsertId()

	res, err = db.Exec(`
		INSERT INTO menu_items (store_id, menu_category_id, name, short_name, base_price, cost_price, tax_category_id, is_available, is_active, item_type)
		VALUES (?, ?, 'Truffle Fries', 'Fries', 12.00, 4.00, ?, 1, 1, 'standard')
	`, storeID, categoryID, taxCatID)
	if err != nil {
		t.Fatalf("seed side menu_item: %v", err)
	}
	sideItemID, _ = res.LastInsertId()

	if _, err := db.Exec(`
		INSERT INTO menu_item_modifiers (menu_item_id, modifier_name, modifier_type, price_adjustment, is_active, display_order)
		VALUES (?, 'Extra Cheese', 'addon', 5.00, 1, 1)
	`, itemID); err != nil {
		t.Fatalf("seed modifier: %v", err)
	}

	if _, err := db.Exec(`
		INSERT INTO menu_modifier_groups (store_id, name, code, selection_type, min_selections, max_selections, is_active)
		VALUES (?, 'Add-ons', 'ADDONS', 'multiple', 0, 3, 1)
	`, storeID); err != nil {
		t.Fatalf("seed modifier group: %v", err)
	}

	if _, err := db.Exec(`
		INSERT INTO menu_item_combo_components (parent_menu_item_id, component_menu_item_id, group_name, min_selection, max_selection, price_adjustment, display_order)
		VALUES (?, ?, 'Sides', 1, 1, 0.00, 1)
	`, itemID, sideItemID); err != nil {
		t.Fatalf("seed combo component: %v", err)
	}

	res, err = db.Exec(`INSERT INTO users (organization_id, username, email, password_hash, first_name, last_name, is_active) VALUES (?, 'cashier1', 'c1@nembus.sa', 'hash', 'Sara', 'Ali', 1)`, orgID)
	if err != nil {
		t.Fatalf("seed user: %v", err)
	}
	userID, _ := res.LastInsertId()

	res, err = db.Exec(`INSERT INTO cashiers (user_id, store_id, cashier_code, is_active) VALUES (?, ?, 'EMP-01', 1)`, userID, storeID)
	if err != nil {
		t.Fatalf("seed cashier: %v", err)
	}
	cashierID, _ = res.LastInsertId()

	res, err = db.Exec(`INSERT INTO pos_terminals (store_id, terminal_code, terminal_name, is_active) VALUES (?, 'TERM-01', 'Counter 1', 1)`, storeID)
	if err != nil {
		t.Fatalf("seed pos_terminal: %v", err)
	}
	terminalID, _ := res.LastInsertId()

	sessionID = uuid.NewString()
	if _, err := db.Exec(`
		INSERT INTO cashier_sessions (id, cashier_id, pos_terminal_id, session_number, status, opening_balance, expected_balance, opening_time)
		VALUES (?, ?, ?, 'SESS-001', 'open', 500.00, 500.00, CURRENT_TIMESTAMP)
	`, sessionID, cashierID, terminalID); err != nil {
		t.Fatalf("seed cashier_session: %v", err)
	}

	return storeID, categoryID, itemID, sideItemID, cashierID, sessionID
}

func TestRestaurantRoutesE2E(t *testing.T) {
	inst, r := newTestRestaurantPrintingRouter(t)
	storeID, _, itemID, _, cashierID, sessionID := seedRestaurantTestFixtures(t, inst)

	// 1. Validation: missing table_number -> 400
	status, _ := performJSONRequest(t, r, http.MethodPost, "/api/restaurant/tables", map[string]interface{}{
		"store_id": storeID,
	})
	if status != http.StatusBadRequest {
		t.Fatalf("expected 400 for missing table_number, got %d", status)
	}

	// 2. Create table, list tables, update table
	status, raw := performJSONRequest(t, r, http.MethodPost, "/api/restaurant/tables", map[string]interface{}{
		"store_id":     storeID,
		"table_number": "T-01",
		"table_name":   "Window Booth",
		"section":      "Main Hall",
		"capacity":     4,
	})
	if status != http.StatusCreated {
		t.Fatalf("create table failed (%d): %s", status, string(raw))
	}
	code, _, tableData := decodeEnvelope(t, raw)
	if code != http.StatusCreated {
		t.Fatalf("expected envelope code 201, got %d", code)
	}
	tableID := int64(tableData["id"].(float64))

	status, raw = performJSONRequest(t, r, http.MethodGet, "/api/restaurant/tables?store_id=1", nil)
	if status != http.StatusOK {
		t.Fatalf("list tables failed (%d): %s", status, string(raw))
	}
	var listTablesEnv struct {
		Code int                      `json:"code"`
		Data []map[string]interface{} `json:"data"`
	}
	if err := json.Unmarshal(raw, &listTablesEnv); err != nil || len(listTablesEnv.Data) != 1 {
		t.Fatalf("expected 1 table, got %s (err=%v)", string(raw), err)
	}

	status, raw = performJSONRequest(t, r, http.MethodPut, "/api/restaurant/tables/1", map[string]interface{}{
		"capacity": 6,
		"status":   "reserved",
	})
	if status != http.StatusOK {
		t.Fatalf("update table failed (%d): %s", status, string(raw))
	}
	_, _, updatedTable := decodeEnvelope(t, raw)
	if int(updatedTable["capacity"].(float64)) != 6 || updatedTable["status"] != "reserved" {
		t.Fatalf("unexpected updated table: %+v", updatedTable)
	}

	// 3. Menu, modifiers, combos
	status, raw = performJSONRequest(t, r, http.MethodGet, "/api/restaurant/menu?store_id=1", nil)
	if status != http.StatusOK {
		t.Fatalf("get menu failed (%d): %s", status, string(raw))
	}
	_, _, menuData := decodeEnvelope(t, raw)
	if len(menuData["categories"].([]interface{})) != 1 || len(menuData["items"].([]interface{})) != 2 {
		t.Fatalf("unexpected menu payload: %+v", menuData)
	}

	status, raw = performJSONRequest(t, r, http.MethodGet, "/api/restaurant/modifiers?store_id=1", nil)
	if status != http.StatusOK {
		t.Fatalf("list modifiers failed (%d): %s", status, string(raw))
	}
	_, _, modData := decodeEnvelope(t, raw)
	if len(modData["modifiers"].([]interface{})) != 1 || len(modData["groups"].([]interface{})) != 1 {
		t.Fatalf("unexpected modifiers payload: %+v", modData)
	}

	status, raw = performJSONRequest(t, r, http.MethodGet, "/api/restaurant/combos?store_id=1", nil)
	if status != http.StatusOK {
		t.Fatalf("list combos failed (%d): %s", status, string(raw))
	}
	var combosEnv struct {
		Code int                      `json:"code"`
		Data []map[string]interface{} `json:"data"`
	}
	if err := json.Unmarshal(raw, &combosEnv); err != nil || len(combosEnv.Data) != 1 {
		t.Fatalf("expected 1 combo component, got %s", string(raw))
	}

	// 4. Cart lifecycle + checkout -> order
	status, raw = performJSONRequest(t, r, http.MethodPost, "/api/restaurant/carts", map[string]interface{}{
		"store_id":   storeID,
		"table_id":   tableID,
		"order_type": "dine_in",
		"guest_name": "Omar",
	})
	if status != http.StatusCreated {
		t.Fatalf("create cart failed (%d): %s", status, string(raw))
	}
	_, _, cartData := decodeEnvelope(t, raw)
	cartID := cartData["id"].(string)

	// Invalid negative quantity -> 400
	status, _ = performJSONRequest(t, r, http.MethodPost, "/api/restaurant/carts/"+cartID+"/items", map[string]interface{}{
		"menu_item_id": itemID,
		"quantity":     -2,
	})
	if status != http.StatusBadRequest {
		t.Fatalf("expected 400 for negative quantity, got %d", status)
	}

	// Add valid item to cart (2 * (40 + 5) = 90.00 subtotal, 15% VAT = 13.50, total = 103.50)
	status, raw = performJSONRequest(t, r, http.MethodPost, "/api/restaurant/carts/"+cartID+"/items", map[string]interface{}{
		"menu_item_id":    itemID,
		"quantity":        2,
		"modifiers_total": 5.00,
		"notes":           "Medium well",
	})
	if status != http.StatusCreated {
		t.Fatalf("add cart item failed (%d): %s", status, string(raw))
	}

	// Checkout cart -> creates restaurant_order
	status, raw = performJSONRequest(t, r, http.MethodPost, "/api/restaurant/carts/"+cartID+"/checkout", map[string]interface{}{
		"cashier_id":         cashierID,
		"cashier_session_id": sessionID,
	})
	if status != http.StatusCreated {
		t.Fatalf("checkout cart failed (%d): %s", status, string(raw))
	}
	_, _, orderData := decodeEnvelope(t, raw)
	orderID := orderData["id"].(string)
	if orderData["status"] != "pending" || orderData["payment_status"] != "unpaid" {
		t.Fatalf("unexpected checked out order status: %+v", orderData)
	}
	if orderData["total_amount"].(float64) != 103.5 {
		t.Fatalf("expected total_amount 103.5, got %v", orderData["total_amount"])
	}

	// Converted cart cannot be mutated -> 409
	status, _ = performJSONRequest(t, r, http.MethodPut, "/api/restaurant/carts/"+cartID, map[string]interface{}{
		"notes": "Should be rejected",
	})
	if status != http.StatusConflict {
		t.Fatalf("expected 409 when updating converted cart, got %d", status)
	}

	// 5. KDS list & status transitions
	status, raw = performJSONRequest(t, r, http.MethodGet, "/api/restaurant/kds?store_id=1", nil)
	if status != http.StatusOK {
		t.Fatalf("list KDS failed (%d): %s", status, string(raw))
	}
	var kdsEnv struct {
		Code int                      `json:"code"`
		Data []map[string]interface{} `json:"data"`
	}
	if err := json.Unmarshal(raw, &kdsEnv); err != nil || len(kdsEnv.Data) != 1 {
		t.Fatalf("expected 1 KDS ticket, got %s", string(raw))
	}
	if kdsEnv.Data[0]["id"] != orderID {
		t.Fatalf("expected KDS ticket %s, got %v", orderID, kdsEnv.Data[0]["id"])
	}

	for _, nextStatus := range []string{"preparing", "ready", "served"} {
		status, raw = performJSONRequest(t, r, http.MethodPut, "/api/restaurant/kds/"+orderID+"/status", map[string]interface{}{
			"status": nextStatus,
		})
		if status != http.StatusOK {
			t.Fatalf("transition KDS to %s failed (%d): %s", nextStatus, status, string(raw))
		}
		_, _, updatedOrder := decodeEnvelope(t, raw)
		if updatedOrder["status"] != nextStatus {
			t.Fatalf("expected status %s, got %v", nextStatus, updatedOrder["status"])
		}
	}

	// Self-transition (served -> served) must fail with 400
	status, _ = performJSONRequest(t, r, http.MethodPut, "/api/restaurant/kds/"+orderID+"/status", map[string]interface{}{
		"status": "served",
	})
	if status != http.StatusBadRequest {
		t.Fatalf("expected 400 for self-transition served->served, got %d", status)
	}

	// Invalid backward transition (served -> pending) must fail with 400
	status, _ = performJSONRequest(t, r, http.MethodPut, "/api/restaurant/kds/"+orderID+"/status", map[string]interface{}{
		"status": "pending",
	})
	if status != http.StatusBadRequest {
		t.Fatalf("expected 400 for backward transition served->pending, got %d", status)
	}

	// Direct completed transition while unpaid must fail with 409
	status, _ = performJSONRequest(t, r, http.MethodPut, "/api/restaurant/orders/"+orderID+"/status", map[string]interface{}{
		"status": "completed",
	})
	if status != http.StatusConflict {
		t.Fatalf("expected 409 for completing unpaid order, got %d", status)
	}

	// 6. Settle order (insufficient payment -> 400, valid payment -> 200 preserving kitchen status)
	status, _ = performJSONRequest(t, r, http.MethodPost, "/api/restaurant/orders/"+orderID+"/settle", map[string]interface{}{
		"payment_method": "cash",
		"amount_paid":    50.00,
	})
	if status != http.StatusBadRequest {
		t.Fatalf("expected 400 for insufficient payment, got %d", status)
	}

	status, raw = performJSONRequest(t, r, http.MethodPost, "/api/restaurant/orders/"+orderID+"/settle", map[string]interface{}{
		"payment_method": "cash",
		"amount_paid":    120.00,
	})
	if status != http.StatusOK {
		t.Fatalf("settle order failed (%d): %s", status, string(raw))
	}
	_, _, settleData := decodeEnvelope(t, raw)
	settledOrder := settleData["order"].(map[string]interface{})
	if settledOrder["payment_status"] != "paid" {
		t.Fatalf("expected payment_status=paid, got %v", settledOrder["payment_status"])
	}
	if settledOrder["status"] != "served" {
		t.Fatalf("expected kitchen status preserved as 'served', got %v", settledOrder["status"])
	}
	if settledOrder["change_given"].(float64) != 16.5 {
		t.Fatalf("expected change_given=16.5, got %v", settledOrder["change_given"])
	}
	if settleData["pos_transaction_id"] == nil || settleData["pos_transaction_id"].(string) == "" {
		t.Fatalf("expected pos_transaction_id to be created and linked, got %+v", settleData)
	}

	// Verify pos_transaction_lines and pos_payments were enqueued in sync_queue
	var lineOutboxCount, paymentOutboxCount int
	if err := inst.dbConn().QueryRow(`SELECT COUNT(*) FROM sync_queue WHERE entity_type = 'pos_transaction_lines'`).Scan(&lineOutboxCount); err != nil || lineOutboxCount == 0 {
		t.Fatalf("expected pos_transaction_lines in sync_queue, got count=%d err=%v", lineOutboxCount, err)
	}
	if err := inst.dbConn().QueryRow(`SELECT COUNT(*) FROM sync_queue WHERE entity_type = 'pos_payments'`).Scan(&paymentOutboxCount); err != nil || paymentOutboxCount == 0 {
		t.Fatalf("expected pos_payments in sync_queue, got count=%d err=%v", paymentOutboxCount, err)
	}

	var balanceAfterFirstSettle float64
	if err := inst.dbConn().QueryRow(`SELECT expected_balance FROM cashier_sessions WHERE id = ?`, sessionID).Scan(&balanceAfterFirstSettle); err != nil {
		t.Fatalf("query cashier_sessions expected_balance: %v", err)
	}
	if balanceAfterFirstSettle != 603.5 {
		t.Fatalf("expected cashier_sessions.expected_balance=603.5 after first settle, got %v", balanceAfterFirstSettle)
	}

	// Double-settlement must return 409 Conflict without mutating balances or amount_paid
	status, raw = performJSONRequest(t, r, http.MethodPost, "/api/restaurant/orders/"+orderID+"/settle", map[string]interface{}{
		"payment_method": "cash",
		"amount_paid":    200.00,
	})
	if status != http.StatusConflict {
		t.Fatalf("expected 409 for double-settlement, got %d (%s)", status, string(raw))
	}
	var balanceAfterDoubleSettle float64
	if err := inst.dbConn().QueryRow(`SELECT expected_balance FROM cashier_sessions WHERE id = ?`, sessionID).Scan(&balanceAfterDoubleSettle); err != nil {
		t.Fatalf("query cashier_sessions expected_balance: %v", err)
	}
	if balanceAfterDoubleSettle != balanceAfterFirstSettle {
		t.Fatalf("expected cashier_sessions.expected_balance unchanged (%v), got %v", balanceAfterFirstSettle, balanceAfterDoubleSettle)
	}

	// Paid order cannot be cancelled or voided -> 409
	for _, blockedStatus := range []string{"cancelled", "voided"} {
		status, _ = performJSONRequest(t, r, http.MethodPut, "/api/restaurant/orders/"+orderID+"/status", map[string]interface{}{
			"status": blockedStatus,
		})
		if status != http.StatusConflict {
			t.Fatalf("expected 409 for transitioning paid order to %s, got %d", blockedStatus, status)
		}
	}

	// Paid order can transition to completed -> 200
	status, raw = performJSONRequest(t, r, http.MethodPut, "/api/restaurant/orders/"+orderID+"/status", map[string]interface{}{
		"status": "completed",
	})
	if status != http.StatusOK {
		t.Fatalf("expected 200 for completing paid order, got %d (%s)", status, string(raw))
	}
}

func TestPrintESCPOSGeneratesReceiptAndZATCAQR(t *testing.T) {
	_, r := newTestRestaurantPrintingRouter(t)

	zatcaPayload := base64.StdEncoding.EncodeToString([]byte("ZATCA-PHASE2-SIGNED-TLV-PAYLOAD-TEST"))
	qty := 2.0
	price := 45.00

	status, raw := performJSONRequest(t, r, http.MethodPost, "/api/mobile/print/escpos", map[string]interface{}{
		"store_name":      "Nembus Riyadh Cafe",
		"vat_number":      "300000000000003",
		"invoice_number":  "INV-2026-0001",
		"invoice_uuid":    uuid.NewString(),
		"timestamp":       "2026-12-05T09:00:00Z",
		"items":           []map[string]interface{}{{"name": "Wagyu Burger", "quantity": qty, "unit_price": price}},
		"subtotal":        90.00,
		"tax":             13.50,
		"total":           103.50,
		"payment_method":  "MADA",
		"zatca_qr_base64": zatcaPayload,
	})
	if status != http.StatusOK {
		t.Fatalf("print escpos failed (%d): %s", status, string(raw))
	}

	code, msg, data := decodeEnvelope(t, raw)
	if code != http.StatusOK || msg != "OK" {
		t.Fatalf("unexpected envelope: code=%d msg=%q", code, msg)
	}

	b64, ok := data["escpos_base64"].(string)
	if !ok || b64 == "" {
		t.Fatalf("expected non-empty escpos_base64, got %+v", data)
	}
	decoded, err := base64.StdEncoding.DecodeString(b64)
	if err != nil {
		t.Fatalf("decode escpos_base64: %v", err)
	}
	if int(data["byte_length"].(float64)) != len(decoded) {
		t.Fatalf("byte_length mismatch: got %v want %d", data["byte_length"], len(decoded))
	}

	if !bytes.HasPrefix(decoded, printing.CmdInit()) {
		t.Fatal("expected ESC/POS init header")
	}
	for _, needle := range []string{"Nembus Riyadh Cafe", "300000000000003", "INV-2026-0001", "Wagyu Burger", zatcaPayload} {
		if !bytes.Contains(decoded, []byte(needle)) {
			t.Fatalf("expected ESC/POS output to contain %q", needle)
		}
	}
	if !bytes.Contains(decoded, []byte{printing.GS, '(', 'k'}) {
		t.Fatal("expected ZATCA QR ESC/POS command (GS ( k)")
	}
	if !bytes.Contains(decoded, printing.CmdCut()) {
		t.Fatal("expected ESC/POS paper cut command")
	}

	// Verify local ZATCA Phase-1 TLV generation when zatca_qr_base64 is omitted
	status, raw = performJSONRequest(t, r, http.MethodPost, "/api/mobile/print/escpos", map[string]interface{}{
		"store_name":     "Nembus Jeddah",
		"vat_number":     "310000000000003",
		"invoice_number": "INV-2026-0002",
		"timestamp":      "2026-12-05T09:05:00Z",
		"items":          []map[string]interface{}{{"name": "Arabic Coffee", "quantity": 1, "unit_price": 20.0}},
		"subtotal":       20.0,
		"tax":            3.0,
		"total":          23.0,
	})
	if status != http.StatusOK {
		t.Fatalf("print escpos auto-TLV failed (%d): %s", status, string(raw))
	}
	_, _, tlvData := decodeEnvelope(t, raw)
	tlvBytes, err := base64.StdEncoding.DecodeString(tlvData["escpos_base64"].(string))
	if err != nil {
		t.Fatalf("decode auto-TLV escpos_base64: %v", err)
	}
	expectedAutoTLV := encodeZATCAPhase1TLV("Nembus Jeddah", "310000000000003", "2026-12-05T09:05:00Z", 23.0, 3.0)
	if !bytes.Contains(tlvBytes, []byte(expectedAutoTLV)) {
		t.Fatal("expected locally encoded ZATCA Phase-1 TLV base64 in ESC/POS stream")
	}

	// Verify wrapped { "receipt": { ... } } payload shape returns 200
	status, raw = performJSONRequest(t, r, http.MethodPost, "/api/mobile/print/escpos", map[string]interface{}{
		"receipt": map[string]interface{}{
			"store_name":      "Nembus Wrapped Cafe",
			"vat_number":      "300000000000003",
			"invoice_number":  "INV-2026-WRAP-01",
			"timestamp":       "2026-12-05T09:10:00Z",
			"items":           []map[string]interface{}{{"name": "Espresso", "quantity": 1, "unit_price": 15.0}},
			"subtotal":        15.0,
			"tax":             2.25,
			"total":           17.25,
			"zatca_qr_base64": zatcaPayload,
		},
	})
	if status != http.StatusOK {
		t.Fatalf("wrapped print escpos failed (%d): %s", status, string(raw))
	}
	_, _, wrappedData := decodeEnvelope(t, raw)
	wrappedBytes, err := base64.StdEncoding.DecodeString(wrappedData["escpos_base64"].(string))
	if err != nil {
		t.Fatalf("decode wrapped escpos_base64: %v", err)
	}
	if !bytes.Contains(wrappedBytes, []byte("Nembus Wrapped Cafe")) || !bytes.Contains(wrappedBytes, []byte("INV-2026-WRAP-01")) {
		t.Fatal("expected wrapped receipt payload to render store name and invoice number")
	}
}

func TestPrintLANStreamsExactBytesAndHandlesErrors(t *testing.T) {
	_, r := newTestRestaurantPrintingRouter(t)

	// Start mock TCP thermal printer on loopback ephemeral port
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("listen mock printer: %v", err)
	}
	defer ln.Close()

	tcpAddr := ln.Addr().(*net.TCPAddr)
	receivedCh := make(chan []byte, 1)
	go func() {
		conn, acceptErr := ln.Accept()
		if acceptErr != nil {
			receivedCh <- nil
			return
		}
		defer conn.Close()
		_ = conn.SetReadDeadline(time.Now().Add(5 * time.Second))
		data, _ := io.ReadAll(conn)
		receivedCh <- data
	}()

	zatcaPayload := base64.StdEncoding.EncodeToString([]byte("ZATCA-LAN-PRINTER-QR-TEST"))
	receiptReq := &escposReceiptRequest{
		StoreName:     "Nembus LAN Kitchen",
		VATNumber:     "300000000000003",
		InvoiceNumber: "LAN-001",
		Items: []printReceiptItem{
			{Name: "Shawarma Plate", Quantity: ptrFloat(1), UnitPrice: ptrFloat(35.0)},
		},
		Subtotal:      35.0,
		Tax:           5.25,
		Total:         40.25,
		PaymentMethod: "CASH",
		ZATCAQRBase64: zatcaPayload,
	}

	expectedBytes, errCode := buildReceiptESCPOS(receiptReq)
	if errCode != "" {
		t.Fatalf("buildReceiptESCPOS failed: %s", errCode)
	}

	// SSRF guard: metadata IP (169.254.169.254) and loopback (127.0.0.1) must return 400 in production mode
	allowLoopbackPrinterForTest = false
	for _, blockedHost := range []string{"169.254.169.254", "127.0.0.1"} {
		status, raw := performJSONRequest(t, r, http.MethodPost, "/api/mobile/print/lan", map[string]interface{}{
			"host":          blockedHost,
			"port":          9100,
			"escpos_base64": base64.StdEncoding.EncodeToString(expectedBytes),
		})
		if status != http.StatusBadRequest {
			t.Fatalf("expected 400 for SSRF-blocked host %s, got %d (%s)", blockedHost, status, string(raw))
		}
	}

	allowLoopbackPrinterForTest = true
	t.Cleanup(func() {
		allowLoopbackPrinterForTest = false
	})

	status, raw := performJSONRequest(t, r, http.MethodPost, "/api/mobile/print/lan", map[string]interface{}{
		"host":          "127.0.0.1",
		"port":          tcpAddr.Port,
		"escpos_base64": base64.StdEncoding.EncodeToString(expectedBytes),
	})
	if status != http.StatusOK {
		t.Fatalf("print lan failed (%d): %s", status, string(raw))
	}
	_, _, lanData := decodeEnvelope(t, raw)
	if int(lanData["bytes_written"].(float64)) != len(expectedBytes) {
		t.Fatalf("bytes_written mismatch: got %v want %d", lanData["bytes_written"], len(expectedBytes))
	}

	select {
	case got := <-receivedCh:
		if !bytes.Equal(got, expectedBytes) {
			t.Fatalf("TCP printer received mismatched bytes: got %d bytes, want %d bytes", len(got), len(expectedBytes))
		}
	case <-time.After(5 * time.Second):
		t.Fatal("timed out waiting for mock TCP printer to receive bytes")
	}

	// Invalid host -> 400
	status, _ = performJSONRequest(t, r, http.MethodPost, "/api/mobile/print/lan", map[string]interface{}{
		"host":          "invalid host!!",
		"port":          9100,
		"escpos_base64": base64.StdEncoding.EncodeToString(expectedBytes),
	})
	if status != http.StatusBadRequest {
		t.Fatalf("expected 400 for invalid host, got %d", status)
	}

	// Invalid port -> 400
	status, _ = performJSONRequest(t, r, http.MethodPost, "/api/mobile/print/lan", map[string]interface{}{
		"host":          "127.0.0.1",
		"port":          70000,
		"escpos_base64": base64.StdEncoding.EncodeToString(expectedBytes),
	})
	if status != http.StatusBadRequest {
		t.Fatalf("expected 400 for invalid port, got %d", status)
	}

	// Closed port -> 502
	closedLn, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("listen closed port probe: %v", err)
	}
	closedPort := closedLn.Addr().(*net.TCPAddr).Port
	_ = closedLn.Close()

	status, raw = performJSONRequest(t, r, http.MethodPost, "/api/mobile/print/lan", map[string]interface{}{
		"host":    "127.0.0.1",
		"port":    closedPort,
		"receipt": receiptReq,
	})
	if status != http.StatusBadGateway {
		t.Fatalf("expected 502 for closed port, got %d (%s)", status, string(raw))
	}
}

func ptrFloat(v float64) *float64 {
	return &v
}
