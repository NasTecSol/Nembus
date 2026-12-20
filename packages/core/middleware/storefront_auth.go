package middleware

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"net/http"
	"slices"
	"strings"

	"github.com/NasTecSol/nembus-core/repository"
	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// StorefrontKeyHeader is the header carrying a storefront app API key.
const StorefrontKeyHeader = "X-Storefront-Key"

// StorefrontCatalogReadScope is required to read the storefront catalog.
const StorefrontCatalogReadScope = "catalog:read"

// StorefrontAppIDKey is the Gin context key holding the authenticated app id.
const StorefrontAppIDKey = "storefront_app_id"

// StorefrontKeyLookup resolves a SHA-256 key hash to its storefront app row.
// *repository.Queries satisfies it in production.
type StorefrontKeyLookup interface {
	GetStorefrontAppByKeyHash(ctx context.Context, apiKeyHash string) (repository.GetStorefrontAppByKeyHashRow, error)
}

// StorefrontLastUsedToucher is an optional capability to record key usage.
type StorefrontLastUsedToucher interface {
	TouchStorefrontAppLastUsed(ctx context.Context, id int32) error
}

// TenantPoolResolver resolves a tenant slug to its database pool.
// *manager.Manager satisfies it in production.
type TenantPoolResolver interface {
	GetPool(ctx context.Context, slug string) (*pgxpool.Pool, error)
}

// HashStorefrontKey returns the lowercase hex SHA-256 digest of an API key.
// Only this digest is ever stored in the storefront_apps table.
func HashStorefrontKey(key string) string {
	sum := sha256.Sum256([]byte(key))
	return hex.EncodeToString(sum[:])
}

// StorefrontAPIKeyAuth authenticates headless storefront apps via
// X-Storefront-Key, enforces the catalog:read scope and allowed origin, then
// injects the tenant repository, tenant slug and organization id into the
// request so the storefront handlers are tenant-isolated.
func StorefrontAPIKeyAuth(masterRepo StorefrontKeyLookup, tenants TenantPoolResolver) gin.HandlerFunc {
	return func(c *gin.Context) {
		key := strings.TrimSpace(c.GetHeader(StorefrontKeyHeader))
		if key == "" {
			c.JSON(http.StatusUnauthorized, gin.H{"error": "Unauthorized: missing X-Storefront-Key header"})
			c.Abort()
			return
		}

		app, err := masterRepo.GetStorefrontAppByKeyHash(c.Request.Context(), HashStorefrontKey(key))
		if err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				c.JSON(http.StatusUnauthorized, gin.H{"error": "Unauthorized: invalid storefront key"})
			} else {
				c.JSON(http.StatusInternalServerError, gin.H{"error": "storefront authentication unavailable"})
			}
			c.Abort()
			return
		}

		if !app.IsActive {
			c.JSON(http.StatusUnauthorized, gin.H{"error": "Unauthorized: storefront key revoked"})
			c.Abort()
			return
		}

		if !slices.Contains(app.Scopes, StorefrontCatalogReadScope) {
			c.JSON(http.StatusForbidden, gin.H{"error": "Forbidden: storefront key missing catalog:read scope"})
			c.Abort()
			return
		}

		// Origin allow-list: empty means server-to-server only (no restriction),
		// otherwise a browser Origin must match exactly.
		if origin := c.GetHeader("Origin"); origin != "" && len(app.AllowedOrigins) > 0 && !slices.Contains(app.AllowedOrigins, origin) {
			c.JSON(http.StatusForbidden, gin.H{"error": "Forbidden: origin not allowed for this storefront app"})
			c.Abort()
			return
		}

		pool, err := tenants.GetPool(c.Request.Context(), app.TenantSlug)
		if err != nil {
			c.JSON(http.StatusNotFound, gin.H{"error": "Tenant not found or inactive"})
			c.Abort()
			return
		}

		if toucher, ok := masterRepo.(StorefrontLastUsedToucher); ok {
			_ = toucher.TouchStorefrontAppLastUsed(c.Request.Context(), app.ID)
		}

		repo := repository.New(pool)
		ctx := context.WithValue(c.Request.Context(), RepoKey, repo)
		ctx = context.WithValue(ctx, TenantSlugKey, app.TenantSlug)
		ctx = context.WithValue(ctx, PoolKey, pool)
		c.Request = c.Request.WithContext(ctx)

		c.Set(string(OrgIDKey), app.OrganizationID)
		c.Set(StorefrontAppIDKey, app.ID)
		c.Set("storefront_authenticated", true)

		c.Next()
	}
}
