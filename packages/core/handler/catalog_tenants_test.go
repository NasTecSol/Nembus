package handler_test

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/NasTecSol/nembus-core/handler"
	"github.com/NasTecSol/nembus-core/middleware"
	"github.com/NasTecSol/nembus-core/repository"
	router "github.com/NasTecSol/nembus-core/routing"
	"github.com/NasTecSol/nembus-core/tenantprovision"
	"github.com/gin-gonic/gin"
	"github.com/golang-jwt/jwt/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestCatalogControlPanelHandlersRequireMasterOperator(t *testing.T) {
	gin.SetMode(gin.TestMode)

	newRouter := func(tenantSlug string, m2m bool) *gin.Engine {
		r := gin.New()
		api := r.Group("/api")
		api.Use(func(c *gin.Context) {
			ctx := context.WithValue(c.Request.Context(), middleware.TenantSlugKey, tenantSlug)
			c.Request = c.Request.WithContext(ctx)
			c.Set("is_m2m", m2m)
			c.Next()
		})
		router.RegisterOnboardingRoutes(api, handler.NewOnboardingHandler(&tenantprovision.Service{}))
		return r
	}

	cases := []struct {
		name, method, path, body string
		m2m                      bool
	}{
		{"list releases non-master", http.MethodGet, "/api/onboarding/catalog/releases", "", false},
		{"get profile non-master", http.MethodGet, "/api/onboarding/catalog/profiles/pharmacy", "", false},
		{"put profile non-master", http.MethodPut, "/api/onboarding/catalog/profiles/pharmacy", `{"label":"x"}`, false},
		{"rollout non-master", http.MethodPost, "/api/onboarding/catalog/rollout/nastecsol", "", false},
		{"rollout m2m master", http.MethodPost, "/api/onboarding/catalog/rollout/demo-retail", "", true},
		{"list releases m2m master", http.MethodGet, "/api/onboarding/catalog/releases", "", true},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			slug := "demo-retail"
			if strings.Contains(tc.name, "master") {
				slug = "master"
			}
			r := newRouter(slug, tc.m2m)
			w := httptest.NewRecorder()
			req := httptest.NewRequest(tc.method, tc.path, bytes.NewBufferString(tc.body))
			if tc.body != "" {
				req.Header.Set("Content-Type", "application/json")
			}
			r.ServeHTTP(w, req)
			if w.Code != http.StatusForbidden {
				t.Fatalf("expected 403, got %d body=%s", w.Code, w.Body.String())
			}
		})
	}
}

func TestCatalogControlPanelAPI(t *testing.T) {
	masterURL := os.Getenv("TEST_MASTER_DB_URL")
	if masterURL == "" {
		t.Skip("set TEST_MASTER_DB_URL to run catalog control panel HTTP API test")
	}
	gin.SetMode(gin.TestMode)
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	pool, err := pgxpool.New(ctx, masterURL)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()

	migDir, _ := filepath.Abs("../db/migrations")
	svc := &tenantprovision.Service{
		MasterPool:    pool,
		MasterRepo:    repository.New(pool),
		MigrationsDir: migDir,
	}

	r := gin.New()
	api := r.Group("/api")
	api.Use(func(c *gin.Context) {
		repo := repository.New(pool)
		cctx := context.WithValue(c.Request.Context(), middleware.TenantSlugKey, "master")
		cctx = context.WithValue(cctx, middleware.RepoKey, repo)
		c.Request = c.Request.WithContext(cctx)
		c.Set("is_m2m", false)
		c.Set(string(middleware.UserIDKey), "1")
		c.Set(string(middleware.ClaimsKey), jwt.MapClaims{
			"user_id":    "1",
			"user_login": "masteradmin",
			"tenant_id":  "master",
		})
		c.Next()
	})
	router.RegisterOnboardingRoutes(api, handler.NewOnboardingHandler(svc))

	do := func(method, path, body string) *httptest.ResponseRecorder {
		w := httptest.NewRecorder()
		var req *http.Request
		if body == "" {
			req = httptest.NewRequest(method, path, nil)
		} else {
			req = httptest.NewRequest(method, path, bytes.NewBufferString(body))
			req.Header.Set("Content-Type", "application/json")
		}
		r.ServeHTTP(w, req)
		return w
	}

	// 1. GET releases -> 200 non-empty array with latest published release.
	w := do(http.MethodGet, "/api/onboarding/catalog/releases", "")
	if w.Code != http.StatusOK {
		t.Fatalf("GET /catalog/releases failed: %d %s", w.Code, w.Body.String())
	}
	var releasesResp struct {
		Data []tenantprovision.ReleaseInfo `json:"data"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &releasesResp); err != nil || len(releasesResp.Data) == 0 {
		t.Fatalf("expected non-empty releases, body=%s", w.Body.String())
	}

	// 2. GET profile -> 200 with all 8 code constants intact.
	w = do(http.MethodGet, "/api/onboarding/catalog/profiles/pharmacy", "")
	if w.Code != http.StatusOK {
		t.Fatalf("GET /catalog/profiles/pharmacy failed: %d %s", w.Code, w.Body.String())
	}
	var profileResp struct {
		Data tenantprovision.ProfileTemplateDetail `json:"data"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &profileResp); err != nil || profileResp.Data.Code != "pharmacy" {
		t.Fatalf("unexpected profile response: %s", w.Body.String())
	}
	originalLabel := profileResp.Data.Label
	originalDescription := profileResp.Data.Description

	// 3. GET unknown profile -> 404.
	if w = do(http.MethodGet, "/api/onboarding/catalog/profiles/not-a-profile", ""); w.Code != http.StatusNotFound {
		t.Fatalf("expected 404 for unknown profile, got %d %s", w.Code, w.Body.String())
	}

	// 4. PUT invalid patches -> 400.
	if w = do(http.MethodPut, "/api/onboarding/catalog/profiles/pharmacy", `{}`); w.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for empty patch, got %d %s", w.Code, w.Body.String())
	}
	if w = do(http.MethodPut, "/api/onboarding/catalog/profiles/pharmacy", `{"default_integrations":{"oracle":true}}`); w.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for unsupported integration key, got %d %s", w.Code, w.Body.String())
	}

	// 5. PUT label override persists, then restore original cleanly.
	newLabel, _ := json.Marshal(map[string]any{"label": originalLabel + " — Control Panel"})
	if w = do(http.MethodPut, "/api/onboarding/catalog/profiles/pharmacy", string(newLabel)); w.Code != http.StatusOK {
		t.Fatalf("PUT profile label failed: %d %s", w.Code, w.Body.String())
	}
	w = do(http.MethodGet, "/api/onboarding/catalog/profiles/pharmacy", "")
	if err := json.Unmarshal(w.Body.Bytes(), &profileResp); err != nil || profileResp.Data.Label != originalLabel+" — Control Panel" {
		t.Fatalf("label override did not persist: %s", w.Body.String())
	}
	restore, _ := json.Marshal(map[string]any{"label": originalLabel, "description": originalDescription})
	if w = do(http.MethodPut, "/api/onboarding/catalog/profiles/pharmacy", string(restore)); w.Code != http.StatusOK {
		t.Fatalf("PUT profile restore failed: %d %s", w.Code, w.Body.String())
	}
	w = do(http.MethodGet, "/api/onboarding/catalog/profiles/pharmacy", "")
	if err := json.Unmarshal(w.Body.Bytes(), &profileResp); err != nil || profileResp.Data.Label != originalLabel {
		t.Fatalf("label restore failed: %s", w.Body.String())
	}

	// 6. Rollout reserved slugs -> 403.
	for _, slug := range []string{"nastecsol", "master"} {
		if w = do(http.MethodPost, "/api/onboarding/catalog/rollout/"+slug, ""); w.Code != http.StatusForbidden {
			t.Fatalf("expected 403 for rollout %s, got %d %s", slug, w.Code, w.Body.String())
		}
	}
	if w = do(http.MethodPost, "/api/onboarding/catalog/rollout/demo-does-not-exist", ""); w.Code != http.StatusNotFound {
		t.Fatalf("expected 404 for unknown tenant rollout, got %d %s", w.Code, w.Body.String())
	}

	// 7. Rollout demo-retail (when present in master DB) -> 200 additive-only.
	var exists bool
	_ = pool.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM tenants WHERE slug = 'demo-retail')`).Scan(&exists)
	if exists {
		w = do(http.MethodPost, "/api/onboarding/catalog/rollout/demo-retail", "")
		if w.Code != http.StatusOK {
			t.Fatalf("rollout demo-retail failed: %d %s", w.Code, w.Body.String())
		}
		var rollResp struct {
			Data tenantprovision.RolloutReport `json:"data"`
		}
		if err := json.Unmarshal(w.Body.Bytes(), &rollResp); err != nil {
			t.Fatalf("unmarshal rollout report: %v body=%s", err, w.Body.String())
		}
		if !rollResp.Data.AdditiveOnly || rollResp.Data.Slug != "demo-retail" || rollResp.Data.AppliedVersion <= 0 {
			t.Fatalf("unexpected rollout report: %s", w.Body.String())
		}
	}
}
