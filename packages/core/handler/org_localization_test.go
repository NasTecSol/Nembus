package handler

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/NasTecSol/nembus-core/fiscal"
	"github.com/NasTecSol/nembus-core/middleware"
	"github.com/gin-gonic/gin"
)

func TestResolveFiscalOrgID_ReadsGinContext(t *testing.T) {
	gin.SetMode(gin.TestMode)
	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	c.Request = httptest.NewRequest(http.MethodGet, "/api/v1/fiscal/config/validate", nil)
	c.Set(string(middleware.OrgIDKey), int32(42))

	if got := resolveFiscalOrgID(c); got != 42 {
		t.Fatalf("resolveFiscalOrgID() = %d, want 42", got)
	}
}

func TestFiscalDispatchHandler_UsesGinOrgIDBeforePoolCheck(t *testing.T) {
	gin.SetMode(gin.TestMode)
	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	c.Request = httptest.NewRequest(http.MethodGet, "/api/v1/fiscal/config/validate", nil)
	c.Set(string(middleware.OrgIDKey), int32(7))

	h := NewFiscalDispatchHandler(fiscal.NewRouter())
	h.ValidateConfig(c)
	// OrgID resolved from Gin context (passes 401 gate) and hits missing pool -> 500.
	if w.Code != http.StatusInternalServerError {
		t.Fatalf("expected 500 (missing pool after passing orgID check), got %d: %s", w.Code, w.Body.String())
	}
}
