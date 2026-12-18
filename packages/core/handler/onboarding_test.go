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
	"time"

	"github.com/NasTecSol/nembus-core/handler"
	"github.com/NasTecSol/nembus-core/middleware"
	"github.com/NasTecSol/nembus-core/repository"
	router "github.com/NasTecSol/nembus-core/routing"
	"github.com/NasTecSol/nembus-core/tenantprovision"
	"github.com/gin-gonic/gin"
	"github.com/golang-jwt/jwt/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestOnboardingAPIAsyncJobAndSecurityGuards(t *testing.T) {
	masterURL := os.Getenv("TEST_MASTER_DB_URL")
	if masterURL == "" {
		t.Skip("set TEST_MASTER_DB_URL to run onboarding HTTP API test")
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
	svc.StartWorker(ctx)

	r := gin.New()
	api := r.Group("/api")
	api.Use(func(c *gin.Context) {
		repo := repository.New(pool)
		ctx := context.WithValue(c.Request.Context(), middleware.TenantSlugKey, "master")
		ctx = context.WithValue(ctx, middleware.RepoKey, repo)
		c.Request = c.Request.WithContext(ctx)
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

	// 1. GET /api/onboarding/profiles from master DB
	w := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodGet, "/api/onboarding/profiles", nil)
	r.ServeHTTP(w, req)
	if w.Code != http.StatusOK || !strings.Contains(w.Body.String(), "coffee_shop") {
		t.Fatalf("GET /profiles failed: code=%d body=%s", w.Code, w.Body.String())
	}

	// 2. Reserved slug nastecsol -> 403
	body := `{"tenant_name":"Nastecsol","slug":"nastecsol","profile":"retail","admin_username":"admin"}`
	w = httptest.NewRecorder()
	req = httptest.NewRequest(http.MethodPost, "/api/onboarding/provision", bytes.NewBufferString(body))
	req.Header.Set("Content-Type", "application/json")
	r.ServeHTTP(w, req)
	if w.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for nastecsol, got %d body=%s", w.Code, w.Body.String())
	}

	// 3. Existing slug demo-retail -> 409 Conflict
	body = `{"tenant_name":"Dup","slug":"demo-retail","profile":"retail","admin_username":"admin"}`
	w = httptest.NewRecorder()
	req = httptest.NewRequest(http.MethodPost, "/api/onboarding/provision", bytes.NewBufferString(body))
	req.Header.Set("Content-Type", "application/json")
	r.ServeHTTP(w, req)
	if w.Code != http.StatusConflict {
		t.Fatalf("expected 409 for existing slug demo-retail, got %d body=%s", w.Code, w.Body.String())
	}

	// 4. POST /publish blocked in ENV=production -> 403
	t.Setenv("ENV", "production")
	w = httptest.NewRecorder()
	req = httptest.NewRequest(http.MethodPost, "/api/onboarding/publish", nil)
	r.ServeHTTP(w, req)
	if w.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for /publish in production, got %d", w.Code)
	}
	t.Setenv("ENV", "development")

	// 5. Async API provision -> 202 {job_id} -> poll until active -> reveal one-time password -> reset
	slug := "demo-api-job"
	_, _ = pool.Exec(ctx, `DELETE FROM tenants WHERE slug = $1`, slug)
	_, _ = pool.Exec(ctx, `DELETE FROM provision_jobs WHERE slug = $1`, slug)

	body = `{"tenant_name":"Demo API Job","slug":"demo-api-job","profile":"retail","stores":[{"name":"Main","code":"MAIN","store_type":"retail"}],"admin_username":"admin","policy_preset":"standard"}`
	w = httptest.NewRecorder()
	req = httptest.NewRequest(http.MethodPost, "/api/onboarding/provision", bytes.NewBufferString(body))
	req.Header.Set("Content-Type", "application/json")
	r.ServeHTTP(w, req)
	if w.Code != http.StatusAccepted {
		t.Fatalf("expected 202 Accepted, got %d body=%s", w.Code, w.Body.String())
	}

	var resp struct {
		Data struct {
			JobID string `json:"job_id"`
		} `json:"data"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &resp); err != nil || resp.Data.JobID == "" {
		t.Fatalf("missing job_id in 202 response: %s", w.Body.String())
	}
	jobID := resp.Data.JobID

	// Poll until active (max 30s)
	var finalStatus, otp string
	deadline := time.Now().Add(30 * time.Second)
	for time.Now().Before(deadline) {
		w = httptest.NewRecorder()
		req = httptest.NewRequest(http.MethodGet, "/api/onboarding/jobs/"+jobID+"?reveal_password=true", nil)
		r.ServeHTTP(w, req)
		if w.Code != http.StatusOK {
			t.Fatalf("GET /jobs/%s failed: %d %s", jobID, w.Code, w.Body.String())
		}
		if strings.Contains(w.Body.String(), "postgres://") {
			t.Fatalf("response leaked postgres DSN: %s", w.Body.String())
		}
		var poll struct {
			Data struct {
				Status               string `json:"status"`
				OneTimeAdminPassword string `json:"one_time_admin_password"`
			} `json:"data"`
		}
		_ = json.Unmarshal(w.Body.Bytes(), &poll)
		finalStatus = poll.Data.Status
		if poll.Data.OneTimeAdminPassword != "" {
			otp = poll.Data.OneTimeAdminPassword
		}
		if finalStatus == "active" || finalStatus == "failed" {
			break
		}
		time.Sleep(300 * time.Millisecond)
	}
	if finalStatus != "active" || otp == "" {
		t.Fatalf("expected active job with one-time password, got status=%s otp_len=%d", finalStatus, len(otp))
	}

	// Clean up test tenant via POST /jobs/:id/reset
	w = httptest.NewRecorder()
	req = httptest.NewRequest(http.MethodPost, "/api/onboarding/jobs/"+jobID+"/reset", nil)
	r.ServeHTTP(w, req)
	if w.Code != http.StatusOK {
		t.Fatalf("POST /jobs/%s/reset failed: %d %s", jobID, w.Code, w.Body.String())
	}
}
