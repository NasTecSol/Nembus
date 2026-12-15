package poshttp

import (
	"fmt"
	"testing"

	"github.com/NasTecSol/nembus-core/middleware/manager"
	"github.com/NasTecSol/nembus-core/repository"
	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5/pgxpool"
)

func routeMap(r *gin.Engine) map[string]bool {
	m := make(map[string]bool)
	for _, rt := range r.Routes() {
		m[fmt.Sprintf("%s %s", rt.Method, rt.Path)] = true
	}
	return m
}

func TestNewEngineMobileSingleTenantOmitsMasterPublicTenants(t *testing.T) {
	gin.SetMode(gin.TestMode)

	tm := manager.NewSingleTenantManager(&pgxpool.Pool{}, "acme")
	r := NewEngine(tm, nil, Config{
		Env:                 "production",
		ServiceName:         "nembus-mobile-engine",
		EnableBiometrics:    false,
		EnablePublicTenants: false,
		DisableOTel:         true,
	})

	routes := routeMap(r)

	required := []string{
		"GET /health",
		"POST /api/auth/login",
		"POST /api/carts",
		"POST /api/carts/:id/checkout",
		"GET /api/product-barcodes/lookup/:barcode",
		"POST /api/cashier-sessions",
		"PUT /api/cashier-sessions/:id/close",
		"GET /api/orders",
		"GET /api/uom-packaging-templates",
		"POST /api/uom-packaging-templates/pipeline",
		"PUT /api/uom-packaging-templates/:id/levels",
		"GET /api/products/:product_id/variant-axes",
		"PUT /api/products/:product_id/variant-axes",
		"POST /api/product-variants/bulk",
		"GET /api/products/catalog/page",
	}
	for _, sig := range required {
		if !routes[sig] {
			t.Errorf("missing expected core POS route: %s", sig)
		}
	}

	// Mobile single-tenant mode must not register master-DB public tenant routes
	if routes["GET /api/tenants/active"] {
		t.Errorf("unexpected public master tenant route GET /api/tenants/active when EnablePublicTenants=false")
	}
}

func TestNewEngineDesktopRegistersPublicTenantsAndDevToken(t *testing.T) {
	gin.SetMode(gin.TestMode)

	masterRepo := &repository.Queries{}
	tm := manager.NewManager(masterRepo)
	r := NewEngine(tm, masterRepo, Config{
		Env:                 "development",
		ServiceName:         "nembus-pos-client",
		EnableBiometrics:    true,
		EnablePublicTenants: true,
		DisableOTel:         true,
	})

	routes := routeMap(r)
	for _, sig := range []string{
		"GET /health",
		"GET /dev/token",
		"GET /api/tenants/active",
		"GET /api/tenants/:slug",
		"POST /api/auth/login",
		"POST /api/carts/:id/checkout",
		"GET /api/uom-packaging-templates",
		"POST /api/uom-packaging-templates/pipeline",
		"PUT /api/uom-packaging-templates/:id/levels",
		"GET /api/products/:product_id/variant-axes",
		"PUT /api/products/:product_id/variant-axes",
		"POST /api/product-variants/bulk",
		"GET /api/products/catalog/page",
	} {
		if !routes[sig] {
			t.Errorf("missing expected desktop route: %s", sig)
		}
	}
}
