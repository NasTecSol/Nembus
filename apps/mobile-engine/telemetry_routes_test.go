package mobileengine

import (
	"bytes"
	"encoding/json"
	"fmt"
	"net/http"
	"path/filepath"
	"strings"
	"testing"
)

func TestResolveMobileInstanceIDPersists(t *testing.T) {
	dir := t.TempDir()
	first := resolveMobileInstanceID(dir)
	if !strings.HasPrefix(first, "mob-") {
		t.Fatalf("expected mob- prefix, got %q", first)
	}
	second := resolveMobileInstanceID(dir)
	if first != second {
		t.Fatalf("expected persisted instance ID %q, got %q", first, second)
	}
}

func TestTelemetryEventsEndpoint(t *testing.T) {
	token := "test-mobile-telemetry-token"
	dbPath := filepath.Join(t.TempDir(), "nembus_pos.db")
	inst, err := StartEngineInstance(dbPath, "https://nembus.nashrms.com", "127.0.0.1:50051", token)
	if err != nil {
		t.Fatalf("StartEngineInstance failed: %v", err)
	}
	defer func() {
		_ = inst.Stop()
	}()

	url := fmt.Sprintf("http://127.0.0.1:%d/api/mobile/telemetry/events", inst.Port())

	// 1. Batch of mixed events (checkout, print, screen view, UI error)
	payload := map[string]interface{}{
		"events": []map[string]interface{}{
			{
				"name":           "checkout_completed",
				"category":       "checkout",
				"status":         "ok",
				"platform":       "ios",
				"mode":           "retail",
				"payment_method": "card",
				"offline":        true,
				"tenant_slug":    "acme",
			},
			{
				"name":        "receipt_printed",
				"category":    "hardware",
				"status":      "ok",
				"platform":    "android",
				"transport":   "bluetooth",
				"duration_ms": 420.5,
			},
			{
				"name":          "unhandled_error",
				"category":      "error",
				"platform":      "ios",
				"error_type":    "TypeError",
				"error_message": "Cannot read properties of undefined",
				"screen":        "/pos/checkout",
			},
		},
	}
	body, _ := json.Marshal(payload)

	req, err := http.NewRequest(http.MethodPost, url, bytes.NewReader(body))
	if err != nil {
		t.Fatalf("new request: %v", err)
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-Local-Engine-Token", token)
	req.Header.Set("x-tenant-id", "acme")

	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatalf("POST telemetry events failed: %v", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		t.Fatalf("expected 200 OK, got %d", resp.StatusCode)
	}

	var decoded struct {
		Code int `json:"code"`
		Data struct {
			Accepted int `json:"accepted"`
		} `json:"data"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&decoded); err != nil {
		t.Fatalf("decode response: %v", err)
	}
	if decoded.Data.Accepted != 3 {
		t.Fatalf("expected 3 accepted events, got %d", decoded.Data.Accepted)
	}

	// 2. Unauthorized without token
	unauthReq, _ := http.NewRequest(http.MethodPost, url, bytes.NewReader(body))
	unauthReq.Header.Set("Content-Type", "application/json")
	unauthResp, err := http.DefaultClient.Do(unauthReq)
	if err != nil {
		t.Fatalf("unauth request failed: %v", err)
	}
	_ = unauthResp.Body.Close()
	if unauthResp.StatusCode != http.StatusUnauthorized {
		t.Fatalf("expected 401 Unauthorized, got %d", unauthResp.StatusCode)
	}

	// 3. Empty batch returns 400
	emptyReq, _ := http.NewRequest(http.MethodPost, url, strings.NewReader(`{"events":[]}`))
	emptyReq.Header.Set("Content-Type", "application/json")
	emptyReq.Header.Set("X-Local-Engine-Token", token)
	emptyResp, err := http.DefaultClient.Do(emptyReq)
	if err != nil {
		t.Fatalf("empty request failed: %v", err)
	}
	_ = emptyResp.Body.Close()
	if emptyResp.StatusCode != http.StatusBadRequest {
		t.Fatalf("expected 400 Bad Request for empty batch, got %d", emptyResp.StatusCode)
	}
}
