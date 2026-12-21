package router

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/NasTecSol/nembus-core/handler"
	"github.com/NasTecSol/nembus-core/usecase"
	"github.com/gin-gonic/gin"
)

func TestQAErrorMappingRoutes(t *testing.T) {
	gin.SetMode(gin.TestMode)
	r := gin.New()
	h := handler.NewCashierSessionHandler(usecase.NewCashierSessionUseCase())
	RegisterCashierSessionRoutes(r.Group("/api"), h)

	paths := []string{
		"/api/cashier-sessions/store/abc",
		"/api/cashier-sessions/store/0",
	}

	for _, path := range paths {
		req := httptest.NewRequest(http.MethodGet, path, nil)
		w := httptest.NewRecorder()
		r.ServeHTTP(w, req)

		if w.Code != http.StatusBadRequest {
			t.Errorf("Expected 400 for %s, got %d", path, w.Code)
		}
		if !strings.Contains(w.Body.String(), "invalid store_id") {
			t.Errorf("Expected body to contain 'invalid store_id' for %s, got %s", path, w.Body.String())
		}
	}
}

func TestTrialBalanceRouteRequiresAuth(t *testing.T) {
	gin.SetMode(gin.TestMode)
	r := gin.New()
	jh := handler.NewJournalEntriesHandler(usecase.NewJournalEntriesUseCase())
	RegisterJournalEntryRoutes(r.Group("/api"), jh)

	found := false
	for _, route := range r.Routes() {
		if route.Method == "GET" && route.Path == "/api/organizations/:id/accounting/trial-balance" {
			found = true
			break
		}
	}
	if !found {
		t.Fatal("Route GET /api/organizations/:id/accounting/trial-balance not found")
	}

	req := httptest.NewRequest(http.MethodGet, "/api/organizations/1/accounting/trial-balance", nil)
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	if w.Code != http.StatusUnauthorized {
		t.Errorf("Expected 401 for unauthorized access, got %d", w.Code)
	}
}
