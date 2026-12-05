package mobileengine

import (
	"database/sql"
	"encoding/json"
	"fmt"
	"net/http"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestStartMobileEngineValidation(t *testing.T) {
	dbPath := filepath.Join(t.TempDir(), "mobile.db")
	t.Cleanup(func() {
		_ = StopMobileEngine()
	})

	if port, err := StartMobileEngine("", "https://cloud.example.com", "cloud.example.com:50051", "secret-token"); err == nil || port != 0 {
		t.Fatalf("expected error for empty dbPath, got port=%d err=%v", port, err)
	}

	if port, err := StartMobileEngine("   ", "https://cloud.example.com", "cloud.example.com:50051", "secret-token"); err == nil || port != 0 {
		t.Fatalf("expected error for whitespace dbPath, got port=%d err=%v", port, err)
	}

	if port, err := StartMobileEngine(dbPath, "https://cloud.example.com", "cloud.example.com:50051", ""); err == nil || port != 0 {
		t.Fatalf("expected error for empty localToken, got port=%d err=%v", port, err)
	}

	if port, err := StartMobileEngine(dbPath, "https://cloud.example.com", "cloud.example.com:50051", "   "); err == nil || port != 0 {
		t.Fatalf("expected error for whitespace localToken, got port=%d err=%v", port, err)
	}

	if IsEngineRunning() {
		t.Fatalf("expected engine not to be running after failed starts")
	}
	if got := GetEnginePort(); got != 0 {
		t.Fatalf("expected port 0 when stopped, got %d", got)
	}
}

func TestMobileEngineHealthAuthCORSAndLifecycle(t *testing.T) {
	dbPath := filepath.Join(t.TempDir(), "mobile_pos.db")
	t.Cleanup(func() {
		_ = StopMobileEngine()
	})
	const localToken = "test-local-engine-token-32bytes!"

	port, err := StartMobileEngine(dbPath, "http://127.0.0.1:8080", "127.0.0.1:50051", localToken)
	if err != nil {
		t.Fatalf("StartMobileEngine failed: %v", err)
	}
	if port <= 0 {
		t.Fatalf("expected positive ephemeral port, got %d", port)
	}
	if !IsEngineRunning() {
		t.Fatalf("expected IsEngineRunning() == true")
	}
	if got := GetEnginePort(); got != port {
		t.Fatalf("GetEnginePort() = %d, want %d", got, port)
	}

	// Duplicate start must fail cleanly while running.
	if dupPort, dupErr := StartMobileEngine(dbPath, "http://127.0.0.1:8080", "127.0.0.1:50051", localToken); dupErr == nil || dupPort != 0 {
		t.Fatalf("expected duplicate StartMobileEngine to fail, got port=%d err=%v", dupPort, dupErr)
	}

	// Seed real rows into sync_queue to verify live SQLite counts in /health.
	seedDB, err := sql.Open("sqlite", dbPath)
	if err != nil {
		t.Fatalf("open seed sqlite: %v", err)
	}
	_, err = seedDB.Exec(`
		INSERT INTO sync_queue (entity_type, entity_id, action, payload, status) VALUES
			('pos_transactions', 'tx-1', 'INSERT', '{}', 'pending'),
			('pos_transactions', 'tx-2', 'INSERT', '{}', 'pending'),
			('pos_transactions', 'tx-3', 'INSERT', '{}', 'failed'),
			('pos_transactions', 'tx-4', 'INSERT', '{}', 'synced');
	`)
	_ = seedDB.Close()
	if err != nil {
		t.Fatalf("seed sync_queue: %v", err)
	}

	client := &http.Client{Timeout: 5 * time.Second}
	healthURL := fmt.Sprintf("http://127.0.0.1:%d/health", port)

	// 1. GET /health without X-Local-Engine-Token -> 401
	resp, err := client.Get(healthURL)
	if err != nil {
		t.Fatalf("GET /health without token failed: %v", err)
	}
	assertUnauthorizedResponse(t, resp)

	// 2. GET /health with wrong X-Local-Engine-Token -> 401
	reqWrong, err := http.NewRequest(http.MethodGet, healthURL, nil)
	if err != nil {
		t.Fatalf("new request: %v", err)
	}
	reqWrong.Header.Set(localEngineTokenHeader, "wrong-token")
	respWrong, err := client.Do(reqWrong)
	if err != nil {
		t.Fatalf("GET /health with wrong token failed: %v", err)
	}
	assertUnauthorizedResponse(t, respWrong)

	// 3. GET /health with valid X-Local-Engine-Token -> 200 with real sync_queue counts
	reqValid, err := http.NewRequest(http.MethodGet, healthURL, nil)
	if err != nil {
		t.Fatalf("new request: %v", err)
	}
	reqValid.Header.Set(localEngineTokenHeader, localToken)
	reqValid.Header.Set("Origin", "capacitor://localhost")
	respValid, err := client.Do(reqValid)
	if err != nil {
		t.Fatalf("GET /health with valid token failed: %v", err)
	}
	defer respValid.Body.Close()

	if respValid.StatusCode != http.StatusOK {
		t.Fatalf("GET /health status = %d, want 200", respValid.StatusCode)
	}
	if gotOrigin := respValid.Header.Get("Access-Control-Allow-Origin"); gotOrigin != "capacitor://localhost" {
		t.Fatalf("Access-Control-Allow-Origin = %q, want %q", gotOrigin, "capacitor://localhost")
	}

	var parsed struct {
		Code    int        `json:"code"`
		Message string     `json:"message"`
		Data    healthData `json:"data"`
	}
	if err := json.NewDecoder(respValid.Body).Decode(&parsed); err != nil {
		t.Fatalf("decode /health response: %v", err)
	}
	if parsed.Code != 200 || parsed.Message != "OK" {
		t.Fatalf("unexpected envelope: code=%d message=%q", parsed.Code, parsed.Message)
	}
	if parsed.Data.Status != "ok" || !parsed.Data.DBReady {
		t.Fatalf("expected status=ok and db_ready=true, got %+v", parsed.Data)
	}
	if parsed.Data.Port != port {
		t.Fatalf("health port = %d, want %d", parsed.Data.Port, port)
	}
	if parsed.Data.SyncQueue.Pending != 2 || parsed.Data.SyncQueue.Failed != 1 {
		t.Fatalf("sync_queue counts = %+v, want pending=2 failed=1", parsed.Data.SyncQueue)
	}

	// 4. OPTIONS /health -> 204 with CORS headers
	reqOpt, err := http.NewRequest(http.MethodOptions, healthURL, nil)
	if err != nil {
		t.Fatalf("new OPTIONS request: %v", err)
	}
	reqOpt.Header.Set("Origin", "capacitor://localhost")
	reqOpt.Header.Set("Access-Control-Request-Method", "GET")
	reqOpt.Header.Set("Access-Control-Request-Headers", "X-Local-Engine-Token, Authorization")
	respOpt, err := client.Do(reqOpt)
	if err != nil {
		t.Fatalf("OPTIONS /health failed: %v", err)
	}
	_ = respOpt.Body.Close()

	if respOpt.StatusCode != http.StatusNoContent {
		t.Fatalf("OPTIONS /health status = %d, want 204", respOpt.StatusCode)
	}
	if got := respOpt.Header.Get("Access-Control-Allow-Origin"); got != "capacitor://localhost" {
		t.Fatalf("OPTIONS Access-Control-Allow-Origin = %q, want %q", got, "capacitor://localhost")
	}
	if got := respOpt.Header.Get("Access-Control-Allow-Headers"); !strings.Contains(got, localEngineTokenHeader) {
		t.Fatalf("OPTIONS Access-Control-Allow-Headers = %q, expected %q", got, localEngineTokenHeader)
	}

	// 5. StopMobileEngine cleanly stops the listener
	if err := StopMobileEngine(); err != nil {
		t.Fatalf("StopMobileEngine failed: %v", err)
	}
	if IsEngineRunning() {
		t.Fatalf("expected IsEngineRunning() == false after stop")
	}
	if got := GetEnginePort(); got != 0 {
		t.Fatalf("expected GetEnginePort() == 0 after stop, got %d", got)
	}

	// Listener should no longer accept connections on the old port.
	if respAfterStop, stopReqErr := client.Get(healthURL); stopReqErr == nil {
		_ = respAfterStop.Body.Close()
		t.Fatalf("expected connection refused after StopMobileEngine, got status %d", respAfterStop.StatusCode)
	}

	// 6. Restart cleanly (simulating iOS foreground recovery)
	newToken := "restarted-foreground-token-32b!"
	port2, err := StartMobileEngine(dbPath, "http://127.0.0.1:8080", "127.0.0.1:50051", newToken)
	if err != nil {
		t.Fatalf("restart StartMobileEngine failed: %v", err)
	}
	if port2 <= 0 || !IsEngineRunning() || GetEnginePort() != port2 {
		t.Fatalf("unexpected restarted state: port=%d running=%v getPort=%d", port2, IsEngineRunning(), GetEnginePort())
	}

	reqRestarted, err := http.NewRequest(http.MethodGet, fmt.Sprintf("http://127.0.0.1:%d/health", port2), nil)
	if err != nil {
		t.Fatalf("new restarted request: %v", err)
	}
	reqRestarted.Header.Set(localEngineTokenHeader, newToken)
	respRestarted, err := client.Do(reqRestarted)
	if err != nil {
		t.Fatalf("GET /health after restart failed: %v", err)
	}
	defer respRestarted.Body.Close()
	if respRestarted.StatusCode != http.StatusOK {
		t.Fatalf("GET /health after restart status = %d, want 200", respRestarted.StatusCode)
	}
}

func assertUnauthorizedResponse(t *testing.T, resp *http.Response) {
	t.Helper()
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusUnauthorized {
		t.Fatalf("status = %d, want 401", resp.StatusCode)
	}

	var body apiResponse
	if err := json.NewDecoder(resp.Body).Decode(&body); err != nil {
		t.Fatalf("decode 401 response: %v", err)
	}
	if body.Code != http.StatusUnauthorized || body.Message != "UNAUTHORIZED_LOCAL_ENGINE" || body.Data != nil {
		t.Fatalf("unexpected 401 body: %+v", body)
	}
}
