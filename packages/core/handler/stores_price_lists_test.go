package handler_test

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/NasTecSol/nembus-core/handler"
	"github.com/NasTecSol/nembus-core/middleware"
	"github.com/NasTecSol/nembus-core/repository"
	router "github.com/NasTecSol/nembus-core/routing"
	"github.com/NasTecSol/nembus-core/usecase"
	"github.com/gin-gonic/gin"
)

func setupStorePriceListRouter() *gin.Engine {
	gin.SetMode(gin.TestMode)
	r := gin.New()
	api := r.Group("/api")
	api.Use(func(c *gin.Context) {
		ctx := context.WithValue(c.Request.Context(), middleware.RepoKey, &repository.Queries{})
		c.Request = c.Request.WithContext(ctx)
		c.Next()
	})
	h := handler.NewStoreHandler(usecase.NewStoreUseCase())
	router.RegisterStoreRoutes(api, h)
	return r
}

func TestStorePriceListRoutesValidation(t *testing.T) {
	r := setupStorePriceListRouter()

	tests := []struct {
		name       string
		method     string
		path       string
		body       string
		wantStatus int
	}{
		{
			name:       "get price-lists invalid store id",
			method:     http.MethodGet,
			path:       "/api/stores/abc/price-lists",
			wantStatus: http.StatusBadRequest,
		},
		{
			name:       "get price-lists zero store id",
			method:     http.MethodGet,
			path:       "/api/stores/0/price-lists",
			wantStatus: http.StatusBadRequest,
		},
		{
			name:       "get price-list-default invalid store id",
			method:     http.MethodGet,
			path:       "/api/stores/abc/price-list-default",
			wantStatus: http.StatusBadRequest,
		},
		{
			name:       "put price-lists invalid json",
			method:     http.MethodPut,
			path:       "/api/stores/1/price-lists",
			body:       "{bad",
			wantStatus: http.StatusBadRequest,
		},
		{
			name:       "put price-lists non-positive price_list_ids",
			method:     http.MethodPut,
			path:       "/api/stores/1/price-lists",
			body:       `{"price_list_ids":[1,0]}`,
			wantStatus: http.StatusBadRequest,
		},
		{
			name:       "put price-lists non-positive default_price_list_id",
			method:     http.MethodPut,
			path:       "/api/stores/1/price-lists",
			body:       `{"price_list_ids":[1],"default_price_list_id":0}`,
			wantStatus: http.StatusBadRequest,
		},
		{
			name:       "put price-list-default missing price_list_id",
			method:     http.MethodPut,
			path:       "/api/stores/1/price-list-default",
			body:       `{}`,
			wantStatus: http.StatusBadRequest,
		},
		{
			name:       "put price-list-default non-positive price_list_id",
			method:     http.MethodPut,
			path:       "/api/stores/1/price-list-default",
			body:       `{"price_list_id":0}`,
			wantStatus: http.StatusBadRequest,
		},
		{
			name:       "put price-list-default invalid store id",
			method:     http.MethodPut,
			path:       "/api/stores/abc/price-list-default",
			body:       `{"price_list_id":5}`,
			wantStatus: http.StatusBadRequest,
		},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			req := httptest.NewRequest(tc.method, tc.path, bytes.NewBufferString(tc.body))
			if tc.body != "" {
				req.Header.Set("Content-Type", "application/json")
			}
			w := httptest.NewRecorder()
			r.ServeHTTP(w, req)
			if w.Code != tc.wantStatus {
				t.Fatalf("got status %d, want %d (body=%s)", w.Code, tc.wantStatus, w.Body.String())
			}
		})
	}
}

func TestStoreDefaultPriceListJSONIncludesCurrencyCode(t *testing.T) {
	plType := "retail"
	res := repository.StoreDefaultPriceListResult{
		PriceListID:  7,
		CurrencyCode: "SAR",
		Source:       "store_default",
		PriceList: repository.StorePriceListRecord{
			ID:            7,
			Code:          "RETAIL_SAR",
			Name:          "Retail SAR",
			PriceListType: &plType,
			CurrencyCode:  "SAR",
			IsDefault:     true,
			IsActive:      true,
		},
	}

	raw, err := json.Marshal(res)
	if err != nil {
		t.Fatalf("json.Marshal error: %v", err)
	}

	var decoded map[string]any
	if err := json.Unmarshal(raw, &decoded); err != nil {
		t.Fatalf("json.Unmarshal error: %v", err)
	}

	if decoded["price_list_id"] != float64(7) {
		t.Fatalf("expected price_list_id=7, got %v", decoded["price_list_id"])
	}
	if decoded["currency_code"] != "SAR" {
		t.Fatalf("expected top-level currency_code=SAR, got %v", decoded["currency_code"])
	}
	plObj, ok := decoded["price_list"].(map[string]any)
	if !ok {
		t.Fatalf("expected price_list object, got %T", decoded["price_list"])
	}
	for _, field := range []string{"id", "code", "name", "price_list_type", "currency_code", "is_default", "is_active"} {
		if _, exists := plObj[field]; !exists {
			t.Errorf("missing field %q in price_list object", field)
		}
	}
	if plObj["currency_code"] != "SAR" {
		t.Errorf("expected price_list.currency_code=SAR, got %v", plObj["currency_code"])
	}
}
