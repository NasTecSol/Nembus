package transport

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/NasTecSol/nembus-sap/mappings"
	"github.com/NasTecSol/nembus-sap-agent/internal/config"
)

func TestFilterDownstreamPriceItems_SixDecimalPrecisionAndSinglePendingFetch(t *testing.T) {
	var approvalListCalls int32
	var approvalSubmitCalls int32
	var submittedPrices []float64

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.URL.Path == "/api/approvals/policies/catalog":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"is_enabled":        true,
				"requires_approval": true,
				"rules": map[string]any{
					"price_drop_requires_approval": true,
				},
			})
		case r.URL.Path == "/api/products/master-catalog/search":
			q := r.URL.Query().Get("q")
			switch q {
			case "SKU-EXACT6":
				_ = json.NewEncoder(w).Encode(map[string]any{
					"data": map[string]any{
						"data": []map[string]any{{
							"product_id": 101,
							"sku":        "SKU-EXACT6",
							"prices": []map[string]any{{
								"price_list_id":   1,
								"price_list_code": "PL-1",
								"uom_id":          1,
								"uom_code":        "PCS",
								"price":           "0.869565",
								"is_active":       true,
							}},
						}},
					},
				})
			case "SKU-CHANGE6":
				_ = json.NewEncoder(w).Encode(map[string]any{
					"data": map[string]any{
						"data": []map[string]any{{
							"product_id": 102,
							"sku":        "SKU-CHANGE6",
							"prices": []map[string]any{{
								"price_list_id":   1,
								"price_list_code": "PL-1",
								"uom_id":          1,
								"uom_code":        "PCS",
								"price":           "0.869565",
								"is_active":       true,
							}},
						}},
					},
				})
			default:
				_ = json.NewEncoder(w).Encode(map[string]any{"data": map[string]any{"data": []any{}}})
			}
		case r.URL.Path == "/api/approvals" && r.Method == http.MethodGet:
			atomic.AddInt32(&approvalListCalls, 1)
			_ = json.NewEncoder(w).Encode([]any{})
		case r.URL.Path == "/api/approvals/submit" && r.Method == http.MethodPost:
			atomic.AddInt32(&approvalSubmitCalls, 1)
			var body struct {
				Payload struct {
					NewPrice float64 `json:"new_price"`
				} `json:"payload"`
			}
			_ = json.NewDecoder(r.Body).Decode(&body)
			submittedPrices = append(submittedPrices, body.Payload.NewPrice)
			w.WriteHeader(http.StatusCreated)
			_, _ = w.Write([]byte(`{"id":1}`))
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer srv.Close()

	appCfg := config.Get()
	orgID := appCfg.Cloud.OrganizationID
	if orgID <= 0 {
		orgID = 1
	}
	tenantID := strings.TrimSpace(appCfg.TenantSlug)
	if tenantID == "" {
		tenantID = strconv.Itoa(orgID)
	}

	client := NewCloudClient(config.CloudConfig{BaseURL: srv.URL, TimeoutSeconds: 10})
	client.cachedJWT = "eyJ.test.jwt"
	client.cachedJWTExp = time.Now().Add(time.Hour)
	client.cachedJWTKey = srv.URL + "|" + tenantID + "|" + strconv.Itoa(orgID)
	client.cachedJWTTen = tenantID
	client.cachedJWTOrgID = orgID

	items := []mappings.CanonicalPriceListItem{
		{ProductSKU: "SKU-EXACT6", PriceListCode: "PL-1", UOMCode: "PCS", Price: 0.869565},
		{ProductSKU: "SKU-CHANGE6", PriceListCode: "PL-1", UOMCode: "PCS", Price: 0.869560},
	}

	direct, notices := client.FilterDownstreamPriceItems(context.Background(), items)
	if len(direct) != 0 {
		t.Fatalf("expected 0 direct items (1 unchanged, 1 held), got %d", len(direct))
	}
	if got := atomic.LoadInt32(&approvalSubmitCalls); got != 1 {
		t.Fatalf("expected 1 approval submit for 6th-decimal drop, got %d", got)
	}
	if got := atomic.LoadInt32(&approvalListCalls); got != 1 {
		t.Fatalf("expected 1 pending approvals fetch per cycle, got %d", got)
	}
	if len(submittedPrices) != 1 || submittedPrices[0] != 0.869560 {
		t.Fatalf("expected submitted new_price=0.86956, got %v", submittedPrices)
	}
	if len(notices) != 1 || !strings.Contains(notices[0], "0.869565") || !strings.Contains(notices[0], "0.86956") {
		t.Fatalf("expected 6-decimal prices in held notice, got %v", notices)
	}
}
