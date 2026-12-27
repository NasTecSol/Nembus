package handler

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"math/big"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/NasTecSol/nembus-core/middleware"
	"github.com/NasTecSol/nembus-core/repository"
	"github.com/NasTecSol/nembus-core/usecase"
	"github.com/gin-gonic/gin"
	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgtype"
)

// ---------------------------------------------------------------------------
// Admin storefront-app key management
// ---------------------------------------------------------------------------

type m5StorefrontAppStore struct {
	listApps      []repository.StorefrontApp
	app           repository.StorefrontApp
	getErr        error
	created       repository.CreateStorefrontAppParams
	deactivatedID int32
	deletedID     int32
}

func (m *m5StorefrontAppStore) ListStorefrontAppsByTenant(_ context.Context, _ uuid.UUID) ([]repository.StorefrontApp, error) {
	return m.listApps, nil
}

func (m *m5StorefrontAppStore) CreateStorefrontApp(_ context.Context, p repository.CreateStorefrontAppParams) (repository.StorefrontApp, error) {
	m.created = p
	return repository.StorefrontApp{
		ID:             5,
		TenantID:       p.TenantID,
		OrganizationID: p.OrganizationID,
		Name:           p.Name,
		ApiKeyHash:     p.ApiKeyHash,
		ApiKeyPrefix:   p.ApiKeyPrefix,
		Scopes:         p.Scopes,
		AllowedOrigins: p.AllowedOrigins,
		IsActive:       true,
	}, nil
}

func (m *m5StorefrontAppStore) GetStorefrontAppByID(_ context.Context, _ repository.GetStorefrontAppByIDParams) (repository.StorefrontApp, error) {
	return m.app, m.getErr
}

func (m *m5StorefrontAppStore) DeactivateStorefrontApp(_ context.Context, id int32) (repository.StorefrontApp, error) {
	m.deactivatedID = id
	app := m.app
	app.IsActive = false
	return app, nil
}

func (m *m5StorefrontAppStore) DeleteStorefrontApp(_ context.Context, id int32) error {
	m.deletedID = id
	return nil
}

// m5Auth mimics the JWT middleware context for admin routes.
func m5Auth(tenantID string, orgID int32) gin.HandlerFunc {
	return func(c *gin.Context) {
		c.Set(string(middleware.ClaimsKey), jwt.MapClaims{"tenant_id": tenantID})
		if orgID > 0 {
			c.Set(string(middleware.OrgIDKey), orgID)
		}
		c.Next()
	}
}

func m5AdminRouter(h *StorefrontAppsHandler, withAuth bool, tenantID string, orgID int32) *gin.Engine {
	r := gin.New()
	if withAuth {
		r.Use(m5Auth(tenantID, orgID))
	}
	r.GET("/api/admin/storefront-apps", h.List)
	r.POST("/api/admin/storefront-apps", h.Create)
	r.DELETE("/api/admin/storefront-apps/:id", h.Delete)
	return r
}

func TestStorefrontAppsHandler_Admin(t *testing.T) {
	gin.SetMode(gin.TestMode)
	tenantID := uuid.New().String()

	setup := func() (*StorefrontAppsHandler, *m5StorefrontAppStore) {
		store := &m5StorefrontAppStore{}
		return NewStorefrontAppsHandler(usecase.NewStorefrontAppsUseCase(store)), store
	}

	t.Run("list returns apps without key hash", func(t *testing.T) {
		h, store := setup()
		store.listApps = []repository.StorefrontApp{{ID: 1, Name: "Test", ApiKeyHash: "super-secret-hash"}}
		w := httptest.NewRecorder()
		m5AdminRouter(h, true, tenantID, 7).ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/api/admin/storefront-apps", nil))

		if w.Code != http.StatusOK {
			t.Fatalf("status=%d want=200 body=%s", w.Code, w.Body.String())
		}
		body := w.Body.String()
		if strings.Contains(body, "api_key_hash") || strings.Contains(body, "super-secret-hash") {
			t.Fatalf("admin payload leaked key hash: %s", body)
		}
		var resp struct {
			Apps  []StorefrontAppDTO `json:"apps"`
			Total int                `json:"total"`
		}
		if err := json.Unmarshal(w.Body.Bytes(), &resp); err != nil {
			t.Fatalf("unmarshal: %v", err)
		}
		if resp.Total != 1 || len(resp.Apps) != 1 || resp.Apps[0].Name != "Test" {
			t.Fatalf("unexpected payload: %+v", resp)
		}
	})

	t.Run("list 401 without claims", func(t *testing.T) {
		h, _ := setup()
		w := httptest.NewRecorder()
		m5AdminRouter(h, false, tenantID, 0).ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/api/admin/storefront-apps", nil))
		if w.Code != http.StatusUnauthorized {
			t.Fatalf("status=%d want=401", w.Code)
		}
	})

	t.Run("create 201 issues one-time key and stores only its hash", func(t *testing.T) {
		h, store := setup()
		payload := `{"name":"Acme Web","allowed_origins":["https://shop.example.com"]}`
		req := httptest.NewRequest(http.MethodPost, "/api/admin/storefront-apps", bytes.NewBufferString(payload))
		req.Header.Set("Content-Type", "application/json")
		w := httptest.NewRecorder()
		m5AdminRouter(h, true, tenantID, 7).ServeHTTP(w, req)

		if w.Code != http.StatusCreated {
			t.Fatalf("status=%d want=201 body=%s", w.Code, w.Body.String())
		}
		var resp struct {
			APIKey string `json:"api_key"`
		}
		if err := json.Unmarshal(w.Body.Bytes(), &resp); err != nil {
			t.Fatalf("unmarshal: %v", err)
		}
		if !strings.HasPrefix(resp.APIKey, usecase.StorefrontAPIKeyScheme) {
			t.Fatalf("api_key=%q missing %q scheme", resp.APIKey, usecase.StorefrontAPIKeyScheme)
		}
		if store.created.ApiKeyHash != middleware.HashStorefrontKey(resp.APIKey) {
			t.Fatalf("stored hash does not match issued key")
		}
		if store.created.ApiKeyHash == resp.APIKey {
			t.Fatalf("plaintext key must never be stored")
		}
		if len(store.created.Scopes) != 1 || store.created.Scopes[0] != middleware.StorefrontCatalogReadScope {
			t.Fatalf("default scopes=%v want=[catalog:read]", store.created.Scopes)
		}
		if len(store.created.AllowedOrigins) != 1 || store.created.AllowedOrigins[0] != "https://shop.example.com" {
			t.Fatalf("allowed origins=%v", store.created.AllowedOrigins)
		}
	})

	t.Run("create 400 on invalid origin", func(t *testing.T) {
		h, _ := setup()
		payload := `{"name":"Bad","allowed_origins":["not-a-url"]}`
		req := httptest.NewRequest(http.MethodPost, "/api/admin/storefront-apps", bytes.NewBufferString(payload))
		req.Header.Set("Content-Type", "application/json")
		w := httptest.NewRecorder()
		m5AdminRouter(h, true, tenantID, 7).ServeHTTP(w, req)
		if w.Code != http.StatusBadRequest {
			t.Fatalf("status=%d want=400 body=%s", w.Code, w.Body.String())
		}
	})

	t.Run("create 400 on missing name", func(t *testing.T) {
		h, _ := setup()
		req := httptest.NewRequest(http.MethodPost, "/api/admin/storefront-apps", bytes.NewBufferString(`{}`))
		req.Header.Set("Content-Type", "application/json")
		w := httptest.NewRecorder()
		m5AdminRouter(h, true, tenantID, 7).ServeHTTP(w, req)
		if w.Code != http.StatusBadRequest {
			t.Fatalf("status=%d want=400", w.Code)
		}
	})

	t.Run("create 401 without organization context", func(t *testing.T) {
		h, _ := setup()
		payload := `{"name":"Acme"}`
		req := httptest.NewRequest(http.MethodPost, "/api/admin/storefront-apps", bytes.NewBufferString(payload))
		req.Header.Set("Content-Type", "application/json")
		w := httptest.NewRecorder()
		m5AdminRouter(h, true, tenantID, 0).ServeHTTP(w, req)
		if w.Code != http.StatusUnauthorized {
			t.Fatalf("status=%d want=401", w.Code)
		}
	})

	t.Run("delete revokes by default", func(t *testing.T) {
		h, store := setup()
		store.app = repository.StorefrontApp{ID: 3, IsActive: true}
		w := httptest.NewRecorder()
		m5AdminRouter(h, true, tenantID, 7).ServeHTTP(w, httptest.NewRequest(http.MethodDelete, "/api/admin/storefront-apps/3", nil))

		if w.Code != http.StatusOK {
			t.Fatalf("status=%d want=200 body=%s", w.Code, w.Body.String())
		}
		if !strings.Contains(w.Body.String(), "revoked") {
			t.Fatalf("body=%s want revoked", w.Body.String())
		}
		if store.deactivatedID != 3 {
			t.Fatalf("deactivated=%d want=3", store.deactivatedID)
		}
	})

	t.Run("delete purge hard-deletes", func(t *testing.T) {
		h, store := setup()
		store.app = repository.StorefrontApp{ID: 3}
		w := httptest.NewRecorder()
		m5AdminRouter(h, true, tenantID, 7).ServeHTTP(w, httptest.NewRequest(http.MethodDelete, "/api/admin/storefront-apps/3?purge=true", nil))

		if w.Code != http.StatusOK || !strings.Contains(w.Body.String(), "deleted") {
			t.Fatalf("status=%d body=%s", w.Code, w.Body.String())
		}
		if store.deletedID != 3 {
			t.Fatalf("deleted=%d want=3", store.deletedID)
		}
	})

	t.Run("delete 404 for unknown app", func(t *testing.T) {
		h, store := setup()
		store.getErr = pgx.ErrNoRows
		w := httptest.NewRecorder()
		m5AdminRouter(h, true, tenantID, 7).ServeHTTP(w, httptest.NewRequest(http.MethodDelete, "/api/admin/storefront-apps/99", nil))
		if w.Code != http.StatusNotFound {
			t.Fatalf("status=%d want=404", w.Code)
		}
	})
}

// ---------------------------------------------------------------------------
// Catalog: categories + product detail
// ---------------------------------------------------------------------------

type m5CategoryRows struct {
	rows []repository.ListStorefrontCatalogCategoriesRow
	idx  int
}

func (r *m5CategoryRows) Close()                        {}
func (r *m5CategoryRows) Err() error                    { return nil }
func (r *m5CategoryRows) CommandTag() pgconn.CommandTag { return pgconn.CommandTag{} }
func (r *m5CategoryRows) FieldDescriptions() []pgconn.FieldDescription {
	return nil
}
func (r *m5CategoryRows) RawValues() [][]byte { return nil }
func (r *m5CategoryRows) Conn() *pgx.Conn     { return nil }
func (r *m5CategoryRows) Values() ([]any, error) {
	return nil, nil
}
func (r *m5CategoryRows) Next() bool {
	if r.idx >= len(r.rows) {
		return false
	}
	r.idx++
	return true
}
func (r *m5CategoryRows) Scan(dest ...any) error {
	row := r.rows[r.idx-1]
	*(dest[0].(*int32)) = row.CategoryID
	*(dest[1].(*string)) = row.Name
	*(dest[2].(*string)) = row.Code
	*(dest[3].(*pgtype.Int4)) = row.ParentCategoryID
	*(dest[4].(*int64)) = row.ProductCount
	return nil
}

type m5ProductRows struct {
	rows []repository.GetStorefrontCatalogProductRow
	idx  int
}

func (r *m5ProductRows) Close()                        {}
func (r *m5ProductRows) Err() error                    { return nil }
func (r *m5ProductRows) CommandTag() pgconn.CommandTag { return pgconn.CommandTag{} }
func (r *m5ProductRows) FieldDescriptions() []pgconn.FieldDescription {
	return nil
}
func (r *m5ProductRows) RawValues() [][]byte { return nil }
func (r *m5ProductRows) Conn() *pgx.Conn     { return nil }
func (r *m5ProductRows) Values() ([]any, error) {
	return nil, nil
}
func (r *m5ProductRows) Next() bool {
	if r.idx >= len(r.rows) {
		return false
	}
	r.idx++
	return true
}
func (r *m5ProductRows) Scan(dest ...any) error {
	row := r.rows[r.idx-1]
	*(dest[0].(*int32)) = row.ProductID
	*(dest[1].(*string)) = row.Sku
	*(dest[2].(*string)) = row.Name
	*(dest[3].(*pgtype.Text)) = row.Description
	*(dest[4].(*pgtype.Int4)) = row.CategoryID
	*(dest[5].(*pgtype.Text)) = row.CategoryName
	*(dest[6].(*pgtype.Text)) = row.BrandName
	*(dest[7].(*json.RawMessage)) = row.ProductMetadata
	*(dest[8].(*pgtype.Int4)) = row.VariantID
	*(dest[9].(*pgtype.Text)) = row.VariantSku
	*(dest[10].(*pgtype.Text)) = row.VariantName
	*(dest[11].(*json.RawMessage)) = row.VariantAttributes
	*(dest[12].(*json.RawMessage)) = row.VariantMetadata
	*(dest[13].(*string)) = row.CompareAtPrice
	*(dest[14].(*string)) = row.ImageUrl
	*(dest[15].(*string)) = row.ProductImages
	*(dest[16].(*pgtype.Numeric)) = row.Price
	*(dest[17].(*string)) = row.CurrencyCode
	*(dest[18].(*pgtype.Numeric)) = row.QuantityAvailable
	*(dest[19].(*bool)) = row.TrackInventory
	return nil
}

type m5CountRow struct{}

func (m5CountRow) Scan(dest ...any) error {
	*(dest[0].(*int64)) = 0
	return nil
}

type m5DBStub struct {
	categoryRows []repository.ListStorefrontCatalogCategoriesRow
	productRows  []repository.GetStorefrontCatalogProductRow
	queryErr     error
	gotOrgID     int32
	gotProductID int32
}

func (db *m5DBStub) Exec(_ context.Context, _ string, _ ...any) (pgconn.CommandTag, error) {
	return pgconn.CommandTag{}, nil
}

func (db *m5DBStub) Query(_ context.Context, sql string, args ...any) (pgx.Rows, error) {
	if db.queryErr != nil {
		return nil, db.queryErr
	}
	switch {
	case strings.Contains(sql, "ListStorefrontCatalogCategories"):
		db.gotOrgID, _ = args[0].(int32)
		return &m5CategoryRows{rows: db.categoryRows}, nil
	case strings.Contains(sql, "GetStorefrontCatalogProduct"):
		db.gotOrgID, _ = args[0].(int32)
		db.gotProductID, _ = args[1].(int32)
		return &m5ProductRows{rows: db.productRows}, nil
	default:
		return nil, errors.New("unexpected query: " + sql)
	}
}

func (db *m5DBStub) QueryRow(_ context.Context, _ string, _ ...any) pgx.Row {
	return m5CountRow{}
}

func (db *m5DBStub) CopyFrom(_ context.Context, _ pgx.Identifier, _ []string, _ pgx.CopyFromSource) (int64, error) {
	return 0, nil
}

func m5CatalogRouter(h *StorefrontCatalogHandler, db *m5DBStub) *gin.Engine {
	r := gin.New()
	r.Use(func(c *gin.Context) {
		c.Set(string(middleware.OrgIDKey), int32(9))
		c.Request = c.Request.WithContext(context.WithValue(c.Request.Context(), middleware.RepoKey, repository.New(db)))
		c.Next()
	})
	r.GET("/api/storefront/v1/catalog/categories", h.ListCategories)
	r.GET("/api/storefront/v1/catalog/products/:id", h.GetProduct)
	return r
}

func TestStorefrontCatalogHandler_M5(t *testing.T) {
	gin.SetMode(gin.TestMode)
	h := NewStorefrontCatalogHandler()

	t.Run("categories 200", func(t *testing.T) {
		db := &m5DBStub{categoryRows: []repository.ListStorefrontCatalogCategoriesRow{
			{CategoryID: 1, Name: "Coffee", Code: "COF", ProductCount: 4},
			{CategoryID: 2, Name: "Tea", Code: "TEA", ParentCategoryID: pgtype.Int4{Int32: 1, Valid: true}, ProductCount: 2},
		}}
		w := httptest.NewRecorder()
		m5CatalogRouter(h, db).ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/api/storefront/v1/catalog/categories", nil))

		if w.Code != http.StatusOK {
			t.Fatalf("status=%d want=200 body=%s", w.Code, w.Body.String())
		}
		var resp struct {
			Categories []StorefrontCategoryDTO `json:"categories"`
			Total      int                     `json:"total"`
		}
		if err := json.Unmarshal(w.Body.Bytes(), &resp); err != nil {
			t.Fatalf("unmarshal: %v", err)
		}
		if db.gotOrgID != 9 || resp.Total != 2 || resp.Categories[1].ParentCategoryID == nil || *resp.Categories[1].ParentCategoryID != 1 {
			t.Fatalf("unexpected payload org=%d %+v", db.gotOrgID, resp)
		}
	})

	t.Run("product detail 200 exposes variants only", func(t *testing.T) {
		base := repository.GetStorefrontCatalogProductRow{
			ProductID:         5,
			Sku:               "SKU-5",
			Name:              "Espresso Beans",
			Price:             pgtype.Numeric{Int: big.NewInt(1999), Exp: -2, Valid: true},
			QuantityAvailable: pgtype.Numeric{Int: big.NewInt(10), Exp: 0, Valid: true},
		}
		v1 := base
		v1.VariantID = pgtype.Int4{Int32: 51, Valid: true}
		v1.VariantName = pgtype.Text{String: "250g", Valid: true}
		db := &m5DBStub{productRows: []repository.GetStorefrontCatalogProductRow{v1, base}}

		w := httptest.NewRecorder()
		m5CatalogRouter(h, db).ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/api/storefront/v1/catalog/products/5", nil))

		if w.Code != http.StatusOK {
			t.Fatalf("status=%d want=200 body=%s", w.Code, w.Body.String())
		}
		if db.gotOrgID != 9 || db.gotProductID != 5 {
			t.Fatalf("org=%d product=%d", db.gotOrgID, db.gotProductID)
		}
		body := w.Body.String()
		for _, forbidden := range []string{"cost_price", "organization_id", "supplier"} {
			if strings.Contains(body, forbidden) {
				t.Fatalf("public payload must not expose %q: %s", forbidden, body)
			}
		}
		var resp struct {
			Product  StorefrontProductDTO   `json:"product"`
			Variants []StorefrontProductDTO `json:"variants"`
		}
		if err := json.Unmarshal(w.Body.Bytes(), &resp); err != nil {
			t.Fatalf("unmarshal: %v", err)
		}
		if resp.Product.ProductID != 5 || len(resp.Variants) != 2 || resp.Variants[0].VariantID == nil || *resp.Variants[0].VariantID != 51 {
			t.Fatalf("unexpected payload: %+v", resp)
		}
	})

	t.Run("product detail 400 on non-numeric id", func(t *testing.T) {
		w := httptest.NewRecorder()
		m5CatalogRouter(h, &m5DBStub{}).ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/api/storefront/v1/catalog/products/abc", nil))
		if w.Code != http.StatusBadRequest {
			t.Fatalf("status=%d want=400", w.Code)
		}
	})

	t.Run("product detail 404 when unknown", func(t *testing.T) {
		w := httptest.NewRecorder()
		m5CatalogRouter(h, &m5DBStub{}).ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/api/storefront/v1/catalog/products/404", nil))
		if w.Code != http.StatusNotFound {
			t.Fatalf("status=%d want=404", w.Code)
		}
	})

	t.Run("product detail 500 on query error", func(t *testing.T) {
		w := httptest.NewRecorder()
		m5CatalogRouter(h, &m5DBStub{queryErr: errors.New("boom")}).ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/api/storefront/v1/catalog/products/5", nil))
		if w.Code != http.StatusInternalServerError {
			t.Fatalf("status=%d want=500", w.Code)
		}
	})
}

func (m *m5StorefrontAppStore) RotateStorefrontApp(_ context.Context, _ repository.RotateStorefrontAppParams) (repository.StorefrontApp, error) {
	return repository.StorefrontApp{}, nil
}
