package handler

import (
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
	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgtype"
)

type storefrontRowsStub struct {
	rows []repository.ListStorefrontCatalogProductsRow
	idx  int
	err  error
}

func (r *storefrontRowsStub) Close()                        {}
func (r *storefrontRowsStub) Err() error                    { return r.err }
func (r *storefrontRowsStub) CommandTag() pgconn.CommandTag { return pgconn.CommandTag{} }
func (r *storefrontRowsStub) FieldDescriptions() []pgconn.FieldDescription {
	return nil
}
func (r *storefrontRowsStub) RawValues() [][]byte { return nil }
func (r *storefrontRowsStub) Conn() *pgx.Conn     { return nil }
func (r *storefrontRowsStub) Values() ([]any, error) {
	return nil, nil
}
func (r *storefrontRowsStub) Next() bool {
	if r.idx >= len(r.rows) {
		return false
	}
	r.idx++
	return true
}
func (r *storefrontRowsStub) Scan(dest ...any) error {
	row := r.rows[r.idx-1]
	*(dest[0].(*int32)) = row.ProductID
	*(dest[1].(*string)) = row.Sku
	*(dest[2].(*string)) = row.Name
	*(dest[3].(*pgtype.Text)) = row.Description
	*(dest[4].(*pgtype.Text)) = row.CategoryName
	*(dest[5].(*pgtype.Text)) = row.BrandName
	*(dest[6].(*pgtype.Int4)) = row.VariantID
	*(dest[7].(*pgtype.Text)) = row.VariantSku
	*(dest[8].(*pgtype.Text)) = row.VariantName
	*(dest[9].(*pgtype.Numeric)) = row.Price
	*(dest[10].(*pgtype.Numeric)) = row.QuantityAvailable
	return nil
}

type storefrontCountRowStub struct {
	count int64
	err   error
}

func (s *storefrontCountRowStub) Scan(dest ...any) error {
	if s.err != nil {
		return s.err
	}
	*(dest[0].(*int64)) = s.count
	return nil
}

type storefrontDBStub struct {
	rows      []repository.ListStorefrontCatalogProductsRow
	total     int64
	listErr   error
	countErr  error
	gotOrgID  int32
	gotLimit  int32
	gotOffset int32
}

func (db *storefrontDBStub) Exec(_ context.Context, _ string, _ ...any) (pgconn.CommandTag, error) {
	return pgconn.CommandTag{}, nil
}

func (db *storefrontDBStub) Query(_ context.Context, _ string, args ...any) (pgx.Rows, error) {
	if len(args) >= 3 {
		db.gotOrgID, _ = args[0].(int32)
		db.gotLimit, _ = args[1].(int32)
		db.gotOffset, _ = args[2].(int32)
	}
	if db.listErr != nil {
		return nil, db.listErr
	}
	return &storefrontRowsStub{rows: db.rows}, nil
}

func (db *storefrontDBStub) QueryRow(_ context.Context, _ string, _ ...any) pgx.Row {
	return &storefrontCountRowStub{count: db.total, err: db.countErr}
}

func (db *storefrontDBStub) CopyFrom(_ context.Context, _ pgx.Identifier, _ []string, _ pgx.CopyFromSource) (int64, error) {
	return 0, nil
}

func TestStorefrontCatalogHandler_ListProducts(t *testing.T) {
	gin.SetMode(gin.TestMode)
	h := NewStorefrontCatalogHandler()

	t.Run("missing context returns 401", func(t *testing.T) {
		r := gin.New()
		r.GET("/api/storefront/v1/catalog/products", h.ListProducts)
		w := httptest.NewRecorder()
		r.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/api/storefront/v1/catalog/products", nil))
		if w.Code != http.StatusUnauthorized {
			t.Fatalf("status=%d want=401", w.Code)
		}
	})

	t.Run("returns public fields only and clamps pagination", func(t *testing.T) {
		db := &storefrontDBStub{
			total: 1,
			rows: []repository.ListStorefrontCatalogProductsRow{
				{
					ProductID:         11,
					Sku:               "SKU-001",
					Name:              "Espresso Beans 1kg",
					Description:       pgtype.Text{String: "Medium roast", Valid: true},
					CategoryName:      pgtype.Text{String: "Coffee", Valid: true},
					BrandName:         pgtype.Text{String: "RoastCo", Valid: true},
					Price:             pgtype.Numeric{Int: big.NewInt(4999), Exp: -2, Valid: true},
					QuantityAvailable: pgtype.Numeric{Int: big.NewInt(24), Exp: 0, Valid: true},
				},
			},
		}

		r := gin.New()
		r.Use(func(c *gin.Context) {
			c.Set(string(middleware.OrgIDKey), int32(9))
			c.Request = c.Request.WithContext(context.WithValue(c.Request.Context(), middleware.RepoKey, repository.New(db)))
			c.Next()
		})
		r.GET("/api/storefront/v1/catalog/products", h.ListProducts)

		req := httptest.NewRequest(http.MethodGet, "/api/storefront/v1/catalog/products?limit=999&page=2", nil)
		w := httptest.NewRecorder()
		r.ServeHTTP(w, req)

		if w.Code != http.StatusOK {
			t.Fatalf("status=%d want=200 body=%s", w.Code, w.Body.String())
		}
		if db.gotOrgID != 9 || db.gotLimit != 200 || db.gotOffset != 200 {
			t.Fatalf("unexpected query params org=%d limit=%d offset=%d", db.gotOrgID, db.gotLimit, db.gotOffset)
		}

		body := w.Body.String()
		for _, forbidden := range []string{"cost_price", "supplier", "organization_id", "internal"} {
			if strings.Contains(body, forbidden) {
				t.Fatalf("public payload must not expose %q; body=%s", forbidden, body)
			}
		}

		var resp struct {
			Products []StorefrontProductDTO `json:"products"`
			Total    int64                  `json:"total"`
			Limit    int32                  `json:"limit"`
			Offset   int32                  `json:"offset"`
		}
		if err := json.Unmarshal(w.Body.Bytes(), &resp); err != nil {
			t.Fatalf("unmarshal response: %v", err)
		}
		if resp.Total != 1 || len(resp.Products) != 1 || resp.Products[0].SKU != "SKU-001" || resp.Products[0].Price != 49.99 {
			t.Fatalf("unexpected payload: %+v", resp)
		}
	})

	t.Run("db error returns 500", func(t *testing.T) {
		db := &storefrontDBStub{listErr: errors.New("query failed")}
		r := gin.New()
		r.Use(func(c *gin.Context) {
			c.Set(string(middleware.OrgIDKey), int32(1))
			c.Request = c.Request.WithContext(context.WithValue(c.Request.Context(), middleware.RepoKey, repository.New(db)))
			c.Next()
		})
		r.GET("/api/storefront/v1/catalog/products", h.ListProducts)

		w := httptest.NewRecorder()
		r.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/api/storefront/v1/catalog/products", nil))
		if w.Code != http.StatusInternalServerError {
			t.Fatalf("status=%d want=500", w.Code)
		}
	})
}
