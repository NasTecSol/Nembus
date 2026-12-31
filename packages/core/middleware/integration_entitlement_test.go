package middleware

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
)

func TestRequireIntegrationEntitlementFailClosedWithoutTenantPool(t *testing.T) {
	gin.SetMode(gin.TestMode)
	for _, pack := range []string{IntegrationPackZATCA, IntegrationPackFBR, IntegrationPackSAP} {
		r := gin.New()
		r.GET("/guarded", RequireIntegrationEntitlement(pack), func(c *gin.Context) {
			c.Status(http.StatusOK)
		})
		w := httptest.NewRecorder()
		r.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/guarded", nil))
		if w.Code != http.StatusForbidden {
			t.Fatalf("pack=%s: expected 403 without tenant pool, got %d body=%s", pack, w.Code, w.Body.String())
		}
	}
}

func TestRequireIntegrationEntitlementRejectsUnknownPack(t *testing.T) {
	gin.SetMode(gin.TestMode)
	r := gin.New()
	r.GET("/guarded", RequireIntegrationEntitlement("storefront"), func(c *gin.Context) {
		c.Status(http.StatusOK)
	})
	w := httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/guarded", nil))
	if w.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for unknown pack, got %d", w.Code)
	}
}
