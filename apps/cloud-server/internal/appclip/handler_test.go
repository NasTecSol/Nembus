package appclip

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
)

type memStore struct {
	tokens     map[string]*TokenRecord
	pushTokens map[string]string
}

func newMemStore() *memStore {
	return &memStore{
		tokens:     make(map[string]*TokenRecord),
		pushTokens: make(map[string]string),
	}
}

func (m *memStore) EnsureSchema(context.Context) error { return nil }

func (m *memStore) CreateOrderToken(_ context.Context, in CreateOrderTokenInput) (*TokenRecord, error) {
	exp := time.Now().UTC().Add(24 * time.Hour)
	rec := &TokenRecord{
		Token:        "ordTok123",
		TokenType:    TokenTypeOrder,
		TenantSlug:   in.TenantSlug,
		StoreID:      in.StoreID,
		OrderID:      in.OrderID,
		OrderNumber:  in.OrderNumber,
		ShopName:     in.ShopName,
		Currency:     in.Currency,
		SnapshotJSON: in.SnapshotJSON,
		CreatedAt:    time.Now().UTC(),
		ExpiresAt:    &exp,
	}
	m.tokens[rec.Token] = rec
	return rec, nil
}

func (m *memStore) GetActiveToken(_ context.Context, token string, expectedType string) (*TokenRecord, error) {
	rec, ok := m.tokens[token]
	if !ok || rec.TokenType != expectedType {
		return nil, ErrTokenNotFound
	}
	if rec.RevokedAt != nil {
		return nil, ErrTokenExpired
	}
	if rec.ExpiresAt != nil && time.Now().UTC().After(*rec.ExpiresAt) {
		return nil, ErrTokenExpired
	}
	return rec, nil
}

func (m *memStore) GetOrCreatePriceCheckToken(_ context.Context, tenantSlug string, storeID int64, shopName, currency string) (*TokenRecord, error) {
	for _, rec := range m.tokens {
		if rec.TokenType == TokenTypePriceCheck && rec.TenantSlug == tenantSlug && rec.StoreID == storeID && rec.RevokedAt == nil {
			return rec, nil
		}
	}
	rec := &TokenRecord{
		Token:      "pcTok1",
		TokenType:  TokenTypePriceCheck,
		TenantSlug: tenantSlug,
		StoreID:    storeID,
		ShopName:   shopName,
		Currency:   currency,
		CreatedAt:  time.Now().UTC(),
	}
	m.tokens[rec.Token] = rec
	return rec, nil
}

func (m *memStore) RegeneratePriceCheckToken(_ context.Context, tenantSlug string, storeID int64, shopName, currency string) (*TokenRecord, error) {
	now := time.Now().UTC()
	for _, rec := range m.tokens {
		if rec.TokenType == TokenTypePriceCheck && rec.TenantSlug == tenantSlug && rec.StoreID == storeID && rec.RevokedAt == nil {
			rec.RevokedAt = &now
		}
	}
	rec := &TokenRecord{
		Token:      "pcTok2",
		TokenType:  TokenTypePriceCheck,
		TenantSlug: tenantSlug,
		StoreID:    storeID,
		ShopName:   shopName,
		Currency:   currency,
		CreatedAt:  now,
	}
	m.tokens[rec.Token] = rec
	return rec, nil
}

func (m *memStore) UpsertPushToken(_ context.Context, orderToken, pushToken, _, _ string) error {
	m.pushTokens[orderToken] = pushToken
	return nil
}

type mockResolver struct {
	order   *LiveOrderData
	product *PriceCheckProduct
}

func (r *mockResolver) LookupOrder(context.Context, string, string) (*LiveOrderData, error) {
	if r.order == nil {
		return nil, ErrTokenNotFound
	}
	return r.order, nil
}

func (r *mockResolver) LookupProductByBarcode(_ context.Context, _ string, _ int64, barcode string) (*PriceCheckProduct, error) {
	if r.product != nil && r.product.Barcode == barcode {
		cp := *r.product
		return &cp, nil
	}
	return nil, ErrTokenNotFound
}

func (r *mockResolver) LookupStoreMeta(context.Context, string, int64) (string, string, error) {
	return "Riyadh Flagship", "SAR", nil
}

func setupTestRouter(store Store, resolver TenantDataResolver) *gin.Engine {
	gin.SetMode(gin.TestMode)
	r := gin.New()
	h := NewHandler(DefaultConfig(), store, resolver)
	h.RegisterPublicRoutes(r)
	api := r.Group("/api")
	h.RegisterAuthenticatedRoutes(api)
	return r
}

func TestRegisterAuthenticatedRoutesSharesStoreWildcard(t *testing.T) {
	gin.SetMode(gin.TestMode)
	r := gin.New()
	api := r.Group("/api")
	api.GET("/stores/:id/receipt-template-default", func(c *gin.Context) {
		c.Status(http.StatusNoContent)
	})

	h := NewHandler(DefaultConfig(), newMemStore(), &mockResolver{})
	h.RegisterAuthenticatedRoutes(api)

	routes := make(map[string]bool)
	for _, route := range r.Routes() {
		routes[route.Method+" "+route.Path] = true
	}
	for _, route := range []string{
		"GET /api/stores/:id/price-check-qr",
		"POST /api/stores/:id/price-check-qr/regenerate",
	} {
		if !routes[route] {
			t.Errorf("missing route %s", route)
		}
	}
}

func TestGetAASAIncludesTeamIDPrefix(t *testing.T) {
	r := setupTestRouter(newMemStore(), &mockResolver{})
	w := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodGet, "/.well-known/apple-app-site-association", nil)
	r.ServeHTTP(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", w.Code)
	}
	body := w.Body.String()
	if !strings.Contains(body, "4Y49KAWKZE.com.nastecsol.nembus.Clip") {
		t.Fatalf("expected clip appID with team prefix, got: %s", body)
	}
	if !strings.Contains(body, "4Y49KAWKZE.com.nastecsol.nembus") {
		t.Fatalf("expected parent appID with team prefix, got: %s", body)
	}
	if !strings.Contains(body, "/clip/o/*") || !strings.Contains(body, "/clip/p/*") {
		t.Fatalf("expected /clip/o/* and /clip/p/* components, got: %s", body)
	}
}

func TestGetAssetLinksReturnsAndroidAppLinks(t *testing.T) {
	r := setupTestRouter(newMemStore(), &mockResolver{})
	w := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodGet, "/.well-known/assetlinks.json", nil)
	r.ServeHTTP(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", w.Code)
	}
	var statements []struct {
		Relation []string `json:"relation"`
		Target   struct {
			Namespace              string   `json:"namespace"`
			PackageName            string   `json:"package_name"`
			SHA256CertFingerprints []string `json:"sha256_cert_fingerprints"`
		} `json:"target"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &statements); err != nil {
		t.Fatalf("expected valid JSON array, got error %v: %s", err, w.Body.String())
	}
	if len(statements) != 1 {
		t.Fatalf("expected 1 statement, got %d", len(statements))
	}
	st := statements[0]
	if len(st.Relation) != 1 || st.Relation[0] != "delegate_permission/common.handle_all_urls" {
		t.Fatalf("unexpected relation: %v", st.Relation)
	}
	if st.Target.Namespace != "android_app" || st.Target.PackageName != "com.nastecsol.nembus" {
		t.Fatalf("unexpected target: %+v", st.Target)
	}
	wantFP := "E0:AB:1C:59:D1:93:D2:52:69:90:8E:FB:05:00:85:A8:F3:1E:0E:CE:D1:A6:06:D8:2D:28:8D:92:FB:9A:7A:24"
	if len(st.Target.SHA256CertFingerprints) != 1 || st.Target.SHA256CertFingerprints[0] != wantFP {
		t.Fatalf("unexpected fingerprints: %v", st.Target.SHA256CertFingerprints)
	}
}

func TestOrderTokenOfflineSnapshotAndLiveLookup(t *testing.T) {
	store := newMemStore()
	resolver := &mockResolver{}
	r := setupTestRouter(store, resolver)

	// 1. Create order token from POS
	body := `{"order_id":"ord-uuid-1","order_number":"A-42","store_id":1,"shop_name":"Nembus Cafe","eta_minutes":12,"items":[{"name":"Latte","quantity":2,"price":18}]}`
	w := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodPost, "/api/clip/order-token", bytes.NewBufferString(body))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("x-tenant-id", "demo-cafe")
	r.ServeHTTP(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("create order token failed: %d %s", w.Code, w.Body.String())
	}
	var created map[string]any
	_ = json.Unmarshal(w.Body.Bytes(), &created)
	if created["url"] != "https://nembus.nashrms.com/clip/o/ordTok123" {
		t.Fatalf("unexpected url: %v", created["url"])
	}

	// 2. Public lookup before cloud sync (falls back to snapshot)
	w2 := httptest.NewRecorder()
	r.ServeHTTP(w2, httptest.NewRequest(http.MethodGet, "/api/public/clip/orders/ordTok123", nil))
	if w2.Code != http.StatusOK {
		t.Fatalf("expected 200 offline fallback, got %d", w2.Code)
	}
	var offlineResp PublicOrderResponse
	_ = json.Unmarshal(w2.Body.Bytes(), &offlineResp)
	if offlineResp.Synced || offlineResp.OrderNumber != "A-42" || offlineResp.ItemsSummary != "2× Latte" {
		t.Fatalf("unexpected offline response: %+v", offlineResp)
	}

	// 3. Public lookup after cloud sync reflects live status
	resolver.order = &LiveOrderData{
		OrderID:      "ord-uuid-1",
		OrderNumber:  "A-42",
		ShopName:     "Nembus Cafe",
		Status:       "ready",
		ETAMinutes:   0,
		ItemsSummary: "2× Latte",
		UpdatedAt:    time.Now().UTC().Unix(),
	}
	w3 := httptest.NewRecorder()
	r.ServeHTTP(w3, httptest.NewRequest(http.MethodGet, "/api/public/clip/orders/ordTok123", nil))
	var liveResp PublicOrderResponse
	_ = json.Unmarshal(w3.Body.Bytes(), &liveResp)
	if !liveResp.Synced || liveResp.Status != "ready" {
		t.Fatalf("expected synced ready order, got %+v", liveResp)
	}

	// 4. Push token registration
	w4 := httptest.NewRecorder()
	pushReq := httptest.NewRequest(http.MethodPost, "/api/public/clip/orders/ordTok123/push-token", bytes.NewBufferString(`{"token":"abc123hex","platform":"live_activity","environment":"production"}`))
	pushReq.Header.Set("Content-Type", "application/json")
	r.ServeHTTP(w4, pushReq)
	if w4.Code != http.StatusOK || store.pushTokens["ordTok123"] != "abc123hex" {
		t.Fatalf("expected push token saved, got %d %v", w4.Code, store.pushTokens)
	}
}

func TestRetailPriceCheckTokenAndRevocation(t *testing.T) {
	store := newMemStore()
	resolver := &mockResolver{
		product: &PriceCheckProduct{
			Found:   true,
			Name:    "Arabica Coffee Beans 500g",
			SKU:     "COF-500",
			Barcode: "6281000012345",
			Price:   45.50,
		},
	}
	r := setupTestRouter(store, resolver)

	// 1. Get/create store price-check QR
	w := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodGet, "/api/stores/5/price-check-qr", nil)
	req.Header.Set("x-tenant-id", "demo-retail")
	r.ServeHTTP(w, req)
	if w.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d %s", w.Code, w.Body.String())
	}

	// 2. Lookup product barcode
	w2 := httptest.NewRecorder()
	r.ServeHTTP(w2, httptest.NewRequest(http.MethodGet, "/api/public/clip/price-check/pcTok1/lookup/6281000012345", nil))
	if w2.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d %s", w2.Code, w2.Body.String())
	}
	var prod PriceCheckProduct
	_ = json.Unmarshal(w2.Body.Bytes(), &prod)
	if !prod.Found || prod.Name != "Arabica Coffee Beans 500g" || prod.Price != 45.50 || prod.Currency != "SAR" {
		t.Fatalf("unexpected product: %+v", prod)
	}

	// 3. Regenerate revokes old token
	w3 := httptest.NewRecorder()
	regenReq := httptest.NewRequest(http.MethodPost, "/api/stores/5/price-check-qr/regenerate", nil)
	regenReq.Header.Set("x-tenant-id", "demo-retail")
	r.ServeHTTP(w3, regenReq)
	if w3.Code != http.StatusOK {
		t.Fatalf("regenerate failed: %d", w3.Code)
	}

	// Old token must fail
	w4 := httptest.NewRecorder()
	r.ServeHTTP(w4, httptest.NewRequest(http.MethodGet, "/api/public/clip/price-check/pcTok1/lookup/6281000012345", nil))
	if w4.Code != http.StatusNotFound {
		t.Fatalf("expected 404 for revoked token, got %d", w4.Code)
	}

	// New token must succeed
	w5 := httptest.NewRecorder()
	r.ServeHTTP(w5, httptest.NewRequest(http.MethodGet, "/api/public/clip/price-check/pcTok2/lookup/6281000012345", nil))
	if w5.Code != http.StatusOK {
		t.Fatalf("expected 200 for new token, got %d", w5.Code)
	}
}
