package mobileengine

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"testing"
)

func TestCloudTenantProxyEndpoints(t *testing.T) {
	// Mock cloud server matching https://nembus.nashrms.com/api/tenants/*
	var gotMasterHeader string
	mockCloud := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotMasterHeader = r.Header.Get("x-tenant-id")
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		switch r.URL.Path {
		case "/api/tenants/active":
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write([]byte(`{"statusCode":200,"message":"active tenants fetched successfully","data":[{"id":"1","tenant_name":"Cheezious","slug":"cheezious","is_active":true}]}`))
		case "/api/tenants/cheezious":
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write([]byte(`{"statusCode":200,"message":"tenant fetched successfully","data":{"id":"1","tenant_name":"Cheezious","slug":"cheezious","is_active":true}}`))
		default:
			w.WriteHeader(http.StatusNotFound)
			_, _ = w.Write([]byte(`{"statusCode":404,"message":"tenant not found","data":null}`))
		}
	}))
	defer mockCloud.Close()

	token := "test-local-token-123"
	inst, err := StartEngineInstance(filepath.Join(t.TempDir(), "test.db"), mockCloud.URL, "", token)
	if err != nil {
		t.Fatalf("StartEngineInstance failed: %v", err)
	}
	defer func() { _ = inst.Stop() }()

	baseURL := "http://127.0.0.1:" + itoa(inst.Port())

	doReq := func(path string) (*http.Response, []byte) {
		t.Helper()
		req, err := http.NewRequest(http.MethodGet, baseURL+path, nil)
		if err != nil {
			t.Fatalf("NewRequest(%s): %v", path, err)
		}
		req.Header.Set("X-Local-Engine-Token", token)
		req.Header.Set("Origin", "http://localhost")
		resp, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatalf("Do(%s): %v", path, err)
		}
		defer resp.Body.Close()
		body, _ := io.ReadAll(resp.Body)
		return resp, body
	}

	// 1. Direct slug lookup -> 200
	resp, body := doReq("/api/mobile/cloud/tenants/cheezious")
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("expected 200 for direct slug lookup, got %d: %s", resp.StatusCode, string(body))
	}
	if gotMasterHeader != "masterdb" {
		t.Fatalf("expected x-tenant-id=masterdb forwarded to cloud, got %q", gotMasterHeader)
	}

	// 1b. Direct slug lookup with iOS BiDi U+200F (RLM) prefix -> sanitized -> 200
	resp, body = doReq("/api/mobile/cloud/tenants/%E2%80%8Fcheezious")
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("expected 200 for BiDi-prefixed slug lookup, got %d: %s", resp.StatusCode, string(body))
	}

	// 2. Partial/unknown slug lookup -> 404 (triggers frontend fallback to /active)
	resp, body = doReq("/api/mobile/cloud/tenants/Cheez")
	if resp.StatusCode != http.StatusNotFound {
		t.Fatalf("expected 404 for partial slug lookup, got %d: %s", resp.StatusCode, string(body))
	}

	// 3. Active tenants proxy -> 200 with tenant list
	resp, body = doReq("/api/mobile/cloud/tenants/active")
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("expected 200 for /api/mobile/cloud/tenants/active, got %d: %s", resp.StatusCode, string(body))
	}
	var parsed struct {
		Data []map[string]any `json:"data"`
	}
	if err := json.Unmarshal(body, &parsed); err != nil || len(parsed.Data) != 1 {
		t.Fatalf("expected 1 active tenant in response, err=%v body=%s", err, string(body))
	}

	// 4. Direct /api/tenants/active (called by TenantService.getActiveTenants() / SignInComponent)
	resp, body = doReq("/api/tenants/active")
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("expected 200 for /api/tenants/active, got %d: %s", resp.StatusCode, string(body))
	}
	if err := json.Unmarshal(body, &parsed); err != nil || len(parsed.Data) != 1 {
		t.Fatalf("expected 1 active tenant from /api/tenants/active, err=%v body=%s", err, string(body))
	}
}

func itoa(n int) string {
	if n == 0 {
		return "0"
	}
	var buf [20]byte
	i := len(buf)
	for n > 0 {
		i--
		buf[i] = byte('0' + n%10)
		n /= 10
	}
	return string(buf[i:])
}
