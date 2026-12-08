package mobileengine

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
)

type capturedUpstreamReq struct {
	Method          string
	Path            string
	RawQuery        string
	Authorization   string
	TenantID        string
	TenantSlug      string
	ContentType     string
	Accept          string
	AcceptLanguage  string
	LocalTokenFound bool
	Body            string
}

func newProxyTestRouter(cloudURL, localToken string) *gin.Engine {
	gin.SetMode(gin.TestMode)
	inst := &EngineInstance{
		cloudURL:   cloudURL,
		localToken: localToken,
		running:    true,
	}
	router := gin.New()
	router.Use(gin.Recovery())
	router.Use(localTokenAuthMiddleware(localToken))
	api := router.Group("/api")
	inst.registerProxyRoutes(router, api)
	return router
}

func TestProxyForwardsHeadersAndStripsLocalToken(t *testing.T) {
	var mu sync.Mutex
	var captured []capturedUpstreamReq

	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		bodyBytes, _ := io.ReadAll(r.Body)
		localTokenPresent := r.Header.Get(localEngineTokenHeader) != "" || r.Header.Get("x-local-engine-token") != ""
		mu.Lock()
		captured = append(captured, capturedUpstreamReq{
			Method:          r.Method,
			Path:            r.URL.Path,
			RawQuery:        r.URL.RawQuery,
			Authorization:   r.Header.Get("Authorization"),
			TenantID:        r.Header.Get("x-tenant-id"),
			TenantSlug:      r.Header.Get("x-tenant-slug"),
			ContentType:     r.Header.Get("Content-Type"),
			Accept:          r.Header.Get("Accept"),
			AcceptLanguage:  r.Header.Get("Accept-Language"),
			LocalTokenFound: localTokenPresent,
			Body:            string(bodyBytes),
		})
		mu.Unlock()

		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte(`{"code":200,"message":"UPSTREAM_OK","data":{"proxied":true}}`))
	}))
	defer upstream.Close()

	const localSecret = "super-secret-device-token-123"
	router := newProxyTestRouter(upstream.URL, localSecret)

	tests := []struct {
		name     string
		method   string
		target   string
		body     string
		wantPath string
		wantQ    string
	}{
		{
			name:     "tenants active",
			method:   http.MethodGet,
			target:   "/api/tenants/active?include=settings",
			wantPath: "/api/tenants/active",
			wantQ:    "include=settings",
		},
		{
			name:     "zatca devices",
			method:   http.MethodPost,
			target:   "/api/zatca/devices",
			body:     `{"device_name":"POS-1"}`,
			wantPath: "/api/zatca/devices",
			wantQ:    "",
		},
		{
			name:     "unmatched api fallback",
			method:   http.MethodGet,
			target:   "/api/custom/unmatched?page=2",
			wantPath: "/api/custom/unmatched",
			wantQ:    "page=2",
		},
	}

	for i, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			rec := httptest.NewRecorder()
			var bodyReader io.Reader
			if tc.body != "" {
				bodyReader = strings.NewReader(tc.body)
			}
			req := httptest.NewRequest(tc.method, tc.target, bodyReader)
			req.Header.Set(localEngineTokenHeader, localSecret)
			req.Header.Set("Authorization", "Bearer real-cloud-jwt-xyz")
			req.Header.Set("x-tenant-id", "tenant-uuid-001")
			req.Header.Set("x-tenant-slug", "store-riyadh-01")
			req.Header.Set("Content-Type", "application/json")
			req.Header.Set("Accept", "application/json")
			req.Header.Set("Accept-Language", "ar-SA")

			router.ServeHTTP(rec, req)

			if rec.Code != http.StatusOK {
				t.Fatalf("expected 200, got %d: %s", rec.Code, rec.Body.String())
			}

			mu.Lock()
			got := captured[i]
			mu.Unlock()

			if got.Path != tc.wantPath || got.RawQuery != tc.wantQ {
				t.Errorf("upstream path/query mismatch: got %s?%s want %s?%s", got.Path, got.RawQuery, tc.wantPath, tc.wantQ)
			}
			if got.Authorization != "Bearer real-cloud-jwt-xyz" {
				t.Errorf("Authorization not forwarded: got %q", got.Authorization)
			}
			if got.TenantID != "tenant-uuid-001" {
				t.Errorf("x-tenant-id not forwarded: got %q", got.TenantID)
			}
			if got.TenantSlug != "store-riyadh-01" {
				t.Errorf("x-tenant-slug not forwarded: got %q", got.TenantSlug)
			}
			if got.AcceptLanguage != "ar-SA" {
				t.Errorf("Accept-Language not forwarded: got %q", got.AcceptLanguage)
			}
			if got.Body != tc.body {
				t.Errorf("body mismatch: got %q want %q", got.Body, tc.body)
			}
			if got.LocalTokenFound {
				t.Fatalf("SECURITY VIOLATION: X-Local-Engine-Token leaked to upstream Cloud server!")
			}
		})
	}

	// Non-/api path must return 404 (not proxied).
	rec404 := httptest.NewRecorder()
	req404 := httptest.NewRequest(http.MethodGet, "/not-an-api-route", nil)
	req404.Header.Set(localEngineTokenHeader, localSecret)
	router.ServeHTTP(rec404, req404)
	if rec404.Code != http.StatusNotFound {
		t.Fatalf("expected 404 for non-/api path, got %d", rec404.Code)
	}
}

func TestProxyOfflineReturns503(t *testing.T) {
	const localSecret = "offline-test-token"

	// Create and immediately close a test server to get a guaranteed unreachable localhost URL.
	deadServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {}))
	deadURL := deadServer.URL
	deadServer.Close()

	cases := []struct {
		name     string
		cloudURL string
		path     string
	}{
		{
			name:     "empty cloudURL",
			cloudURL: "",
			path:     "/api/tenants/active",
		},
		{
			name:     "unreachable upstream",
			cloudURL: deadURL,
			path:     "/api/zatca/devices",
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			router := newProxyTestRouter(tc.cloudURL, localSecret)

			rec := httptest.NewRecorder()
			req := httptest.NewRequest(http.MethodGet, tc.path, nil)
			req.Header.Set(localEngineTokenHeader, localSecret)
			req.Header.Set("Authorization", "Bearer jwt-123")
			router.ServeHTTP(rec, req)

			if rec.Code != http.StatusServiceUnavailable {
				t.Fatalf("expected 503, got %d: %s", rec.Code, rec.Body.String())
			}

			var resp apiResponse
			if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
				t.Fatalf("decode 503 JSON: %v (body=%q)", err, rec.Body.String())
			}
			if resp.Code != http.StatusServiceUnavailable || resp.Message != "OFFLINE_REQUIRED_ONLINE" || resp.Data != nil {
				t.Fatalf("unexpected 503 payload: %+v", resp)
			}
		})
	}
}

func TestProxyZatcaOnboardTimeout(t *testing.T) {
	if got := proxyTimeoutForPath("/api/zatca/devices/onboard"); got != 300*time.Second {
		t.Errorf("expected 300s timeout for /api/zatca/devices/onboard, got %v", got)
	}
	if got := proxyTimeoutForPath("/api/zatca/devices"); got != 60*time.Second {
		t.Errorf("expected 60s timeout for /api/zatca/devices, got %v", got)
	}
	if got := proxyTimeoutForPath("/api/tenants/active"); got != 60*time.Second {
		t.Errorf("expected 60s timeout for /api/tenants/active, got %v", got)
	}
}

func TestProxyRejectsPathTraversal(t *testing.T) {
	const localSecret = "traversal-test-token"
	upstreamHit := false
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		upstreamHit = true
		w.WriteHeader(http.StatusOK)
	}))
	defer upstream.Close()

	router := newProxyTestRouter(upstream.URL, localSecret)

	badPaths := []string{
		"/api/tenants/../../secret",
		"/api/tenants/%2e%2e/%2e%2e/secret",
		"/api/%2E%2E/admin",
		"/api/../internal",
	}

	for _, p := range badPaths {
		t.Run(p, func(t *testing.T) {
			rec := httptest.NewRecorder()
			req := httptest.NewRequest(http.MethodGet, p, nil)
			req.Header.Set(localEngineTokenHeader, localSecret)
			router.ServeHTTP(rec, req)

			if rec.Code != http.StatusBadRequest {
				t.Fatalf("path %q: expected 400 Bad Request, got %d: %s", p, rec.Code, rec.Body.String())
			}
		})
	}

	if upstreamHit {
		t.Fatalf("SECURITY VIOLATION: traversal request reached upstream server")
	}
}

func TestProxyDoesNotFollowRedirects(t *testing.T) {
	const localSecret = "redirect-test-token"

	redirectTargetHit := false
	redirectTarget := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		redirectTargetHit = true
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte("should not be followed"))
	}))
	defer redirectTarget.Close()

	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Location", redirectTarget.URL+"/steal")
		w.WriteHeader(http.StatusFound)
	}))
	defer upstream.Close()

	router := newProxyTestRouter(upstream.URL, localSecret)

	rec := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodGet, "/api/tenants/active", nil)
	req.Header.Set(localEngineTokenHeader, localSecret)
	req.Header.Set("Authorization", "Bearer real-cloud-jwt")
	router.ServeHTTP(rec, req)

	if rec.Code != http.StatusFound {
		t.Fatalf("expected 302 Found returned directly, got %d: %s", rec.Code, rec.Body.String())
	}
	if loc := rec.Header().Get("Location"); loc != redirectTarget.URL+"/steal" {
		t.Fatalf("expected Location header %q, got %q", redirectTarget.URL+"/steal", loc)
	}
	if redirectTargetHit {
		t.Fatalf("SECURITY VIOLATION: proxy followed 3xx redirect to %s", redirectTarget.URL)
	}
}
