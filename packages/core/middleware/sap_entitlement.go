package middleware

import (
	"net/http"

	"github.com/NasTecSol/nembus-core/utils"
	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5/pgxpool"
)

// RequireSAPEntitlement blocks requests for tenants that have not explicitly
// enabled the SAP integration pack. Non-SAP tenants receive 403 (fail closed).
//
// Entitlement source of truth: org_policies.policy_key='sap.sync_enabled'
// (store_id IS NULL, org-level). Missing/false policy => NOT entitled.
func RequireSAPEntitlement() gin.HandlerFunc {
	return func(c *gin.Context) {
		pool, ok := c.Request.Context().Value(PoolKey).(*pgxpool.Pool)
		if !ok || pool == nil {
			c.JSON(http.StatusForbidden, utils.NewResponse(utils.CodeForbidden, "SAP integration is not enabled for this tenant", nil))
			c.Abort()
			return
		}

		orgID := getOrgIDFromContext(c)
		var value string
		var err error
		if orgID > 0 {
			err = pool.QueryRow(c.Request.Context(),
				`SELECT value::text FROM org_policies WHERE organization_id = $1 AND policy_key = 'sap.sync_enabled' AND store_id IS NULL LIMIT 1`,
				orgID,
			).Scan(&value)
		} else {
			// Tenant DB is single-tenant; fall back to org-level policy without org_id.
			err = pool.QueryRow(c.Request.Context(),
				`SELECT value::text FROM org_policies WHERE policy_key = 'sap.sync_enabled' AND store_id IS NULL ORDER BY id LIMIT 1`,
			).Scan(&value)
		}
		enabled := err == nil && (value == "true" || value == "\"true\"" || value == "1" || value == "\"1\"")
		if !enabled {
			c.JSON(http.StatusForbidden, utils.NewResponse(utils.CodeForbidden, "SAP integration is not enabled for this tenant", nil))
			c.Abort()
			return
		}
		c.Next()
	}
}

func getOrgIDFromContext(c *gin.Context) int32 {
	// Middleware sets OrgIDKey as int32; also accept common variants.
	for _, key := range []string{string(OrgIDKey), "organization_id", "org_id", "organizationId"} {
		if v, exists := c.Get(key); exists {
			switch n := v.(type) {
			case int32:
				if n > 0 {
					return n
				}
			case int:
				if n > 0 {
					return int32(n)
				}
			case int64:
				if n > 0 {
					return int32(n)
				}
			case float64:
				if n > 0 {
					return int32(n)
				}
			}
		}
	}
	if claimsVal, exists := c.Get(string(ClaimsKey)); exists {
		if m, ok := claimsVal.(map[string]any); ok {
			if v, ok := m["organization_id"]; ok {
				switch n := v.(type) {
				case float64:
					if n > 0 {
						return int32(n)
					}
				case int64:
					if n > 0 {
						return int32(n)
					}
				case int:
					if n > 0 {
						return int32(n)
					}
				}
			}
		}
	}
	return 0
}
