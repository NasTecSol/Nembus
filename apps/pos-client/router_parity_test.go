package main

import (
	"fmt"
	"testing"

	"github.com/NasTecSol/nembus-client/internal/config"
	"github.com/NasTecSol/nembus-core/middleware/manager"
	"github.com/NasTecSol/nembus-core/repository"
	"github.com/gin-gonic/gin"
)

func TestDesktopRouterExposesCorePOSAndSwaggerRoutes(t *testing.T) {
	gin.SetMode(gin.TestMode)

	masterRepo := &repository.Queries{}
	tenantManager := manager.NewManager(masterRepo)
	cfg := &config.Config{
		Env:      "development",
		CloudURL: "https://example.test",
	}

	r := buildDesktopRouter(tenantManager, masterRepo, cfg)
	routes := make(map[string]bool)
	for _, rt := range r.Routes() {
		routes[fmt.Sprintf("%s %s", rt.Method, rt.Path)] = true
	}

	required := []string{
		"GET /health",
		"GET /swagger/*any",
		"GET /dev/token",
		"POST /api/auth/login",
		"GET /api/tenants/active",
		"GET /api/product-barcodes/lookup/:barcode",
		"POST /api/cashier-sessions",
		"POST /api/carts/:id/checkout",
		"GET /api/orders",
		"GET /api/stores/:id/price-lists",
		"PUT /api/stores/:id/price-lists",
		"GET /api/stores/:id/price-list-default",
		"PUT /api/stores/:id/price-list-default",
	}
	for _, sig := range required {
		if !routes[sig] {
			t.Errorf("missing desktop route: %s", sig)
		}
	}
}
