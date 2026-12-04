package nembus

import (
	"context"
	"errors"
	"io"
	"net/http"
	"path/filepath"
	"strings"
	"testing"

	legacyconfig "github.com/NasTecSol/nembus-sap-agent/config"
	"github.com/NasTecSol/nembus-sap-agent/internal/db"
)

func TestHTTPClient_FetchCloudERPConfig_ETagAndOfflineFallback(t *testing.T) {
	ctx := context.Background()
	store, err := db.NewSQLiteStore(filepath.Join(t.TempDir(), "erp_cfg_test.db"))
	if err != nil {
		t.Fatalf("NewSQLiteStore: %v", err)
	}
	defer store.Close()

	token := testJWT(1, "1")
	mode := "ok"
	var sawIfNoneMatch string

	client := NewHTTPClient(&legacyconfig.Config{
		NembusAPIURL:         "https://nembus.example.test",
		NembusOrganizationID: 1,
	}, store)
	client.httpClient = &http.Client{
		Transport: roundTripFunc(func(r *http.Request) (*http.Response, error) {
			if r.Method == http.MethodPost && r.URL.Path == "/api/auth/login" {
				return &http.Response{StatusCode: http.StatusOK, Body: io.NopCloser(strings.NewReader(`{"token":"` + token + `"}`)), Header: make(http.Header)}, nil
			}
			if r.Method == http.MethodGet && r.URL.Path == "/api/erp/integrations/sap_b1/config" {
				sawIfNoneMatch = r.Header.Get("If-None-Match")
				switch mode {
				case "ok":
					body := `{"data":{"integration_id":1,"organization_id":1,"provider":"sap_b1","is_enabled":true,"config_version":7,"store_mappings":[{"store_id":1,"is_sync_enabled":true,"external_warehouse_code":"WH01","default_sales_price_list_code":"PL-2"},{"store_id":2,"is_sync_enabled":false,"external_warehouse_code":"WH02"}],"domain_policies":{"products":{"domain":"products","direction":"bidirectional","conflict_policy":"erp_wins"},"stock":{"domain":"stock","direction":"erp_to_nembus","conflict_policy":"erp_wins"},"pos_invoices":{"domain":"pos_invoices","direction":"disabled","conflict_policy":"erp_wins"}}}}`
					return &http.Response{StatusCode: http.StatusOK, Body: io.NopCloser(strings.NewReader(body)), Header: make(http.Header)}, nil
				case "304":
					return &http.Response{StatusCode: http.StatusNotModified, Body: io.NopCloser(strings.NewReader("")), Header: make(http.Header)}, nil
				case "offline":
					return nil, errors.New("network unreachable")
				}
			}
			return &http.Response{StatusCode: http.StatusNotFound, Body: io.NopCloser(strings.NewReader(`{}`)), Header: make(http.Header)}, nil
		}),
	}

	// 1. Initial 200 OK populates SQLite cache
	cfg, fromCache, err := client.FetchCloudERPConfig(ctx, "sap_b1")
	if err != nil || fromCache || cfg == nil || cfg.ConfigVersion != 7 {
		t.Fatalf("expected fresh config v7, got cfg=%+v fromCache=%v err=%v", cfg, fromCache, err)
	}
	if len(cfg.EnabledStores()) != 1 || cfg.EnabledStores()[0].StoreID != 1 {
		t.Fatalf("expected 1 enabled store (ID=1), got %+v", cfg.EnabledStores())
	}
	if !cfg.AllowsDownstream("products") || !cfg.AllowsUpstream("products") || !cfg.AllowsDownstream("stock") || cfg.AllowsUpstream("stock") || cfg.AllowsUpstream("pos_invoices") {
		t.Fatalf("unexpected domain policy evaluation: %+v", cfg.DomainPolicies)
	}
	if ParseSAPPriceListNum("PL-2") != 2 || ParseSAPPriceListNum("RETAIL_SAR") != 0 {
		t.Fatalf("unexpected ParseSAPPriceListNum results")
	}

	// 2. Subsequent poll sends If-None-Match: "7" and serves cache on 304
	mode = "304"
	cfg, fromCache, err = client.FetchCloudERPConfig(ctx, "sap_b1")
	if err != nil || !fromCache || sawIfNoneMatch != `"7"` || cfg.ConfigVersion != 7 {
		t.Fatalf("expected 304 cache hit with If-None-Match=\"7\", got inm=%q fromCache=%v err=%v", sawIfNoneMatch, fromCache, err)
	}

	// 3. Offline network error falls back to SQLite cache
	mode = "offline"
	cfg, fromCache, err = client.FetchCloudERPConfig(ctx, "sap_b1")
	if err != nil || !fromCache || cfg == nil || cfg.ConfigVersion != 7 {
		t.Fatalf("expected offline SQLite fallback v7, got cfg=%+v fromCache=%v err=%v", cfg, fromCache, err)
	}
}
