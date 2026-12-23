package middleware

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/NasTecSol/nembus-core/repository"
	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type stubStorefrontLookup struct {
	row     repository.GetStorefrontAppByKeyHashRow
	err     error
	touched []int32
}

func (s *stubStorefrontLookup) GetStorefrontAppByKeyHash(_ context.Context, _ string) (repository.GetStorefrontAppByKeyHashRow, error) {
	return s.row, s.err
}

func (s *stubStorefrontLookup) TouchStorefrontAppLastUsed(_ context.Context, id int32) error {
	s.touched = append(s.touched, id)
	return nil
}

type stubTenantPoolResolver struct {
	pool *pgxpool.Pool
	err  error
}

func (s *stubTenantPoolResolver) GetPool(_ context.Context, _ string) (*pgxpool.Pool, error) {
	return s.pool, s.err
}

func TestStorefrontAPIKeyAuth_ValidationMatrix(t *testing.T) {
	gin.SetMode(gin.TestMode)

	validRow := repository.GetStorefrontAppByKeyHashRow{
		ID:             42,
		OrganizationID: 7,
		IsActive:       true,
		Scopes:         []string{"catalog:read"},
		AllowedOrigins: []string{"https://shop.demo-retail.test"},
		TenantSlug:     "demo-retail",
	}

	tests := []struct {
		name         string
		key          string
		origin       string
		lookup       *stubStorefrontLookup
		resolver     *stubTenantPoolResolver
		wantStatus   int
		wantTouchCnt int
	}{
		{
			name:       "missing key returns 401",
			key:        "",
			lookup:     &stubStorefrontLookup{row: validRow},
			resolver:   &stubTenantPoolResolver{pool: &pgxpool.Pool{}},
			wantStatus: http.StatusUnauthorized,
		},
		{
			name:       "unknown key returns 401",
			key:        "sf_invalid",
			lookup:     &stubStorefrontLookup{err: pgx.ErrNoRows},
			resolver:   &stubTenantPoolResolver{pool: &pgxpool.Pool{}},
			wantStatus: http.StatusUnauthorized,
		},
		{
			name:       "lookup db error returns 500",
			key:        "sf_db_err",
			lookup:     &stubStorefrontLookup{err: errors.New("db down")},
			resolver:   stubStorefrontPoolErr(),
			wantStatus: http.StatusInternalServerError,
		},
		{
			name: "revoked key returns 401",
			key:  "sf_revoked",
			lookup: &stubStorefrontLookup{row: repository.GetStorefrontAppByKeyHashRow{
				ID: 1, OrganizationID: 1, IsActive: false, Scopes: []string{"catalog:read"}, TenantSlug: "demo-retail",
			}},
			resolver:   &stubTenantPoolResolver{pool: &pgxpool.Pool{}},
			wantStatus: http.StatusUnauthorized,
		},
		{
			name: "missing catalog:read scope returns 403",
			key:  "sf_wrong_scope",
			lookup: &stubStorefrontLookup{row: repository.GetStorefrontAppByKeyHashRow{
				ID: 2, OrganizationID: 1, IsActive: true, Scopes: []string{"orders:read"}, TenantSlug: "demo-retail",
			}},
			resolver:   &stubTenantPoolResolver{pool: &pgxpool.Pool{}},
			wantStatus: http.StatusForbidden,
		},
		{
			name:       "disallowed origin returns 403",
			key:        "sf_valid",
			origin:     "https://evil.example",
			lookup:     &stubStorefrontLookup{row: validRow},
			resolver:   &stubTenantPoolResolver{pool: &pgxpool.Pool{}},
			wantStatus: http.StatusForbidden,
		},
		{
			name:       "inactive tenant pool returns 404",
			key:        "sf_valid",
			origin:     "https://shop.demo-retail.test",
			lookup:     &stubStorefrontLookup{row: validRow},
			resolver:   &stubTenantPoolResolver{err: errors.New("tenant missing")},
			wantStatus: http.StatusNotFound,
		},
		{
			name:         "valid key and allowed origin passes context",
			key:          "sf_valid",
			origin:       "https://shop.demo-retail.test",
			lookup:       &stubStorefrontLookup{row: validRow},
			resolver:     &stubTenantPoolResolver{pool: &pgxpool.Pool{}},
			wantStatus:   http.StatusOK,
			wantTouchCnt: 1,
		},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			r := gin.New()
			r.Use(StorefrontAPIKeyAuth(tc.lookup, tc.resolver))
			var gotOrg int32
			var gotAppID int32
			var gotSlug string
			r.GET("/api/storefront/v1/catalog/products", func(c *gin.Context) {
				gotOrg, _ = GetOrganizationIDFromContext(c)
				if v, ok := c.Get(StorefrontAppIDKey); ok {
					gotAppID, _ = v.(int32)
				}
				if s, ok := c.Request.Context().Value(TenantSlugKey).(string); ok {
					gotSlug = s
				}
				c.Status(http.StatusOK)
			})

			req := httptest.NewRequest(http.MethodGet, "/api/storefront/v1/catalog/products", nil)
			if tc.key != "" {
				req.Header.Set(StorefrontKeyHeader, tc.key)
			}
			if tc.origin != "" {
				req.Header.Set("Origin", tc.origin)
			}
			w := httptest.NewRecorder()
			r.ServeHTTP(w, req)

			if w.Code != tc.wantStatus {
				t.Fatalf("status=%d want=%d body=%s", w.Code, tc.wantStatus, w.Body.String())
			}
			if len(tc.lookup.touched) != tc.wantTouchCnt {
				t.Fatalf("touch count=%d want=%d", len(tc.lookup.touched), tc.wantTouchCnt)
			}
			if tc.wantStatus == http.StatusOK {
				if gotOrg != 7 || gotAppID != 42 || gotSlug != "demo-retail" {
					t.Fatalf("unexpected injected context org=%d app=%d slug=%q", gotOrg, gotAppID, gotSlug)
				}
			}
		})
	}
}

func stubStorefrontPoolErr() *stubTenantPoolResolver {
	return &stubTenantPoolResolver{err: errors.New("unused")}
}
