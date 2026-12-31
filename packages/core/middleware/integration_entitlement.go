package middleware

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"strings"

	"github.com/NasTecSol/nembus-core/repository"
	"github.com/NasTecSol/nembus-core/utils"
	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Integration pack codes mirror tenantcatalog.IntegrationPack* codes.
const (
	IntegrationPackZATCA = "zatca"
	IntegrationPackFBR   = "fbr"
	IntegrationPackSAP   = "sap"
)

// RequireIntegrationEntitlement blocks requests for tenants that have not
// explicitly enabled the given integration pack ("zatca" | "fbr" | "sap").
//
// Source of truth: organizations.enabled_integrations (JSONB array of pack
// codes). For SAP only, the legacy org_policies 'sap.sync_enabled' flag is
// also honored for tenants provisioned before the pack column existed.
// Missing tenant pool or unknown pack fails closed with 403.
func RequireIntegrationEntitlement(pack string) gin.HandlerFunc {
	pack = strings.ToLower(strings.TrimSpace(pack))
	return func(c *gin.Context) {
		if pack != IntegrationPackZATCA && pack != IntegrationPackFBR && pack != IntegrationPackSAP {
			c.JSON(http.StatusForbidden, utils.NewResponse(utils.CodeForbidden, "integration is not enabled for this tenant", nil))
			c.Abort()
			return
		}
		ctx := c.Request.Context()
		orgID := getOrgIDFromContext(c)
		entitled := false
		var err error
		if pool, ok := ctx.Value(PoolKey).(*pgxpool.Pool); ok && pool != nil {
			entitled, err = TenantHasIntegration(ctx, pool, orgID, pack)
		} else if repo, ok := ctx.Value(RepoKey).(*repository.Queries); ok && repo != nil && orgID > 0 {
			// Repository-only contexts (no tenant pool): resolve entitlement from
			// the organization row in the injected repository. Production routes
			// always carry PoolKey from TenantMiddleware.
			entitled, err = repoHasIntegration(ctx, repo, orgID, pack)
		} else {
			err = errNoTenant
		}
		if err != nil || !entitled {
			c.JSON(http.StatusForbidden, utils.NewResponse(utils.CodeForbidden, integrationForbiddenMessage(pack), nil))
			c.Abort()
			return
		}
		c.Next()
	}
}

var errNoTenant = errors.New("tenant context unavailable")

// repoHasIntegration resolves integration entitlement from a request-scoped
// organization repository when no live tenant pool is present in context.
// It honors enabled_integrations first, then legacy organization metadata
// flags (metadata.zatca.enabled / metadata.fbr.enabled / metadata.sap.enabled).
func repoHasIntegration(ctx context.Context, repo *repository.Queries, orgID int32, pack string) (bool, error) {
	org, err := repo.GetOrganization(ctx, orgID)
	if err != nil {
		return false, err
	}
	var codes []string
	if len(org.EnabledIntegrations) > 0 && json.Unmarshal(org.EnabledIntegrations, &codes) == nil {
		for _, code := range codes {
			if strings.EqualFold(strings.TrimSpace(code), pack) {
				return true, nil
			}
		}
	}
	var meta map[string]any
	if len(org.Metadata) > 0 && json.Unmarshal(org.Metadata, &meta) == nil {
		if m, ok := meta[pack].(map[string]any); ok {
			if enabled, _ := m["enabled"].(bool); enabled {
				return true, nil
			}
		}
		if integ, ok := meta["integrations"].(map[string]any); ok {
			if enabled, _ := integ[pack].(bool); enabled {
				return true, nil
			}
		}
	}
	return false, nil
}

func integrationForbiddenMessage(pack string) string {
	switch pack {
	case IntegrationPackZATCA:
		return "ZATCA integration is not enabled for this tenant"
	case IntegrationPackFBR:
		return "FBR integration is not enabled for this tenant"
	case IntegrationPackSAP:
		return "SAP integration is not enabled for this tenant"
	default:
		return "integration is not enabled for this tenant"
	}
}

// TenantHasIntegration reports whether the tenant has explicitly enabled the
// given integration pack in organizations.enabled_integrations.
func TenantHasIntegration(ctx context.Context, pool *pgxpool.Pool, orgID int32, pack string) (bool, error) {
	if pool == nil {
		return false, nil
	}
	pack = strings.ToLower(strings.TrimSpace(pack))
	var raw []byte
	var err error
	if orgID > 0 {
		err = pool.QueryRow(ctx,
			`SELECT COALESCE(enabled_integrations, '[]'::jsonb) FROM organizations WHERE id = $1 LIMIT 1`,
			orgID,
		).Scan(&raw)
	} else {
		// Tenant DB is single-tenant; fall back to the first organization row.
		err = pool.QueryRow(ctx,
			`SELECT COALESCE(enabled_integrations, '[]'::jsonb) FROM organizations ORDER BY id ASC LIMIT 1`,
		).Scan(&raw)
	}
	if err == nil {
		var codes []string
		if json.Unmarshal(raw, &codes) == nil {
			for _, code := range codes {
				if strings.EqualFold(strings.TrimSpace(code), pack) {
					return true, nil
				}
			}
		}
	}
	// Legacy SAP entitlement: org_policies.policy_key='sap.sync_enabled'.
	if pack == IntegrationPackSAP {
		var value string
		var perr error
		if orgID > 0 {
			perr = pool.QueryRow(ctx,
				`SELECT value::text FROM org_policies WHERE organization_id = $1 AND policy_key = 'sap.sync_enabled' AND store_id IS NULL LIMIT 1`,
				orgID,
			).Scan(&value)
		} else {
			perr = pool.QueryRow(ctx,
				`SELECT value::text FROM org_policies WHERE policy_key = 'sap.sync_enabled' AND store_id IS NULL ORDER BY id LIMIT 1`,
			).Scan(&value)
		}
		if perr == nil && (value == "true" || value == "\"true\"" || value == "1" || value == "\"1\"") {
			return true, nil
		}
	}
	return false, nil
}

func getOrgIDFromContext(c *gin.Context) int32 {
	for _, key := range []string{string(OrgIDKey), "organization_id", "org_id", "organizationId"} {
		if v, exists := c.Get(key); exists {
			if n := toPositiveInt32(v); n > 0 {
				return n
			}
		}
	}
	if claimsVal, exists := c.Get(string(ClaimsKey)); exists {
		if m, ok := claimsVal.(map[string]any); ok {
			if n := toPositiveInt32(m["organization_id"]); n > 0 {
				return n
			}
		}
	}
	return 0
}

func toPositiveInt32(v any) int32 {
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
	return 0
}
