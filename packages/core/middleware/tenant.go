package middleware

import (
	"context"
	"log/slog"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/NasTecSol/nembus-core/middleware/manager"
	"github.com/NasTecSol/nembus-core/repository"
	"github.com/NasTecSol/nembus-core/telemetry"

	"github.com/gin-gonic/gin"
	"github.com/golang-jwt/jwt/v5"
)

type contextKey string

const RepoKey contextKey = "tenant_repo"
const TenantSlugKey contextKey = "tenant_slug"
const PoolKey contextKey = "tenant_pool"

// TenantNotFoundThrottledKey is set on the Gin context when an invalid/inactive
// tenant slug error was already logged within the throttle window.
const TenantNotFoundThrottledKey = "tenant_not_found_throttled"

const tenantErrorLogThrottleWindow = 60 * time.Second

type tenantErrorThrottle struct {
	mu          sync.Mutex
	lastLogged  map[string]time.Time
	suppressed  map[string]int
}

func newTenantErrorThrottle() *tenantErrorThrottle {
	return &tenantErrorThrottle{
		lastLogged: make(map[string]time.Time),
		suppressed: make(map[string]int),
	}
}

// shouldLog returns (true, priorSuppressedCount) if this slug should be logged now,
// or (false, 0) if it falls within the throttle window.
func (t *tenantErrorThrottle) shouldLog(slug string, now time.Time) (bool, int) {
	t.mu.Lock()
	defer t.mu.Unlock()
	if last, ok := t.lastLogged[slug]; ok && now.Sub(last) < tenantErrorLogThrottleWindow {
		t.suppressed[slug]++
		return false, 0
	}
	prior := t.suppressed[slug]
	t.suppressed[slug] = 0
	t.lastLogged[slug] = now
	return true, prior
}

// TenantMiddleware returns a Gin middleware that injects tenant-specific repository
func TenantMiddleware(tm *manager.Manager) gin.HandlerFunc {
	errThrottle := newTenantErrorThrottle()
	return func(c *gin.Context) {
		tenantID := c.GetHeader("x-tenant-id")
		if tenantID == "" {
			tenantID = c.GetHeader("x-tenant-slug")
		}
		if tenantID == "" {
			tenantID = c.Query("tenant_id")
		}
		if tenantID == "" {
			tenantID = c.Query("tenant")
		}
		if tenantID == "" {
			if claimsVal, exists := c.Get(string(ClaimsKey)); exists {
				if m, ok := claimsVal.(jwt.MapClaims); ok {
					if tid, ok := m["tenant_id"].(string); ok && tid != "" {
						tenantID = tid
					}
				}
			}
		}
		tenantID = strings.ToLower(strings.TrimSpace(tenantID))
		if tenantID == "" {
			c.JSON(http.StatusBadRequest, gin.H{"error": "x-tenant-id header required"})
			c.Abort()
			return
		}

		pool, err := tm.GetPool(c.Request.Context(), tenantID)
		if err != nil {
			reqTenantCtx := telemetry.WithTenantSlug(c.Request.Context(), tenantID)
			if shouldLog, priorSuppressed := errThrottle.shouldLog(tenantID, time.Now()); shouldLog {
				if priorSuppressed > 0 {
					telemetry.LogWarn(reqTenantCtx, "failed to get tenant pool",
						slog.String("requested_tenant_slug", tenantID),
						slog.Int("suppressed_count", priorSuppressed),
						slog.String("window", tenantErrorLogThrottleWindow.String()),
						slog.String("error", err.Error()),
					)
				} else {
					telemetry.LogWarn(reqTenantCtx, "failed to get tenant pool",
						slog.String("requested_tenant_slug", tenantID),
						slog.String("error", err.Error()),
					)
				}
			} else {
				c.Set(TenantNotFoundThrottledKey, true)
			}
			c.JSON(http.StatusNotFound, gin.H{
				"error":   "Tenant not found or inactive",
				"details": err.Error(),
				"slug":    tenantID,
			})
			c.Abort()
			return
		}

		// Injects the tenant-specific repository into the request context
		repo := repository.New(pool)
		ctx := context.WithValue(c.Request.Context(), RepoKey, repo)
		ctx = context.WithValue(ctx, TenantSlugKey, tenantID)
		ctx = context.WithValue(ctx, PoolKey, pool)
		ctx = telemetry.WithTenantSlug(ctx, tenantID)
		c.Request = c.Request.WithContext(ctx)

		c.Next()
	}
}

// MasterRepositoryMiddleware returns a Gin middleware that injects the master repository
// This is used for public endpoints that need to access the master database
func MasterRepositoryMiddleware(masterRepo *repository.Queries) gin.HandlerFunc {
	return func(c *gin.Context) {
		// Injects the master repository into the request context
		ctx := context.WithValue(c.Request.Context(), RepoKey, masterRepo)
		c.Request = c.Request.WithContext(ctx)
		c.Next()
	}
}
