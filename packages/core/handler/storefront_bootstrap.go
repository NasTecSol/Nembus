package handler

import (
	"errors"
	"net/http"
	"strings"
	"slices"

	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5"

	"github.com/NasTecSol/nembus-core/middleware"
	"github.com/NasTecSol/nembus-core/repository"
)

// BootstrapResponse is the payload returned by GET /api/storefront/v1/bootstrap.
type BootstrapResponse struct {
	App              *StorefrontAppDTO `json:"app,omitempty"`
	CatalogModules   []string          `json:"catalog_modules,omitempty"`
	ChannelType      string            `json:"channel_type,omitempty"`
	DefaultCurrency  string            `json:"default_currency,omitempty"`
	WhatsOPTEnabled  bool              `json:"whatsapp_otp_enabled,omitempty"`
	StoreID          int32             `json:"store_id,omitempty"`
	DefaultPriceListID int32            `json:"default_price_list_id,omitempty"`
}

// toStorefrontApp converts a GetStorefrontAppByKeyHashRow to a StorefrontApp.
func toStorefrontApp(row repository.GetStorefrontAppByKeyHashRow) repository.StorefrontApp {
	return repository.StorefrontApp{
		ID:                    row.ID,
		TenantID:              row.TenantID,
		OrganizationID:        row.OrganizationID,
		Name:                  row.Name,
		ApiKeyHash:            row.ApiKeyHash,
		ApiKeyPrefix:          row.ApiKeyPrefix,
		Scopes:                row.Scopes,
		AllowedOrigins:        row.AllowedOrigins,
		IsActive:              row.IsActive,
		LastUsedAt:            row.LastUsedAt,
		CreatedAt:             row.CreatedAt,
		UpdatedAt:             row.UpdatedAt,
		StoreID:               row.StoreID,
		DefaultPriceListID:    row.DefaultPriceListID,
		ChannelType:           row.ChannelType,
		DefaultCurrency:       row.DefaultCurrency,
		AllowedCurrencies:     row.AllowedCurrencies,
		AllowedPaymentMethods: row.AllowedPaymentMethods,
		WhatsappOtpEnabled:    row.WhatsappOtpEnabled,
		Metadata:              row.Metadata,
	}
}

// Bootstrap handles GET /api/storefront/v1/bootstrap.
// It returns the authenticated app context plus catalog module availability
// for the tenant's profile, so the frontend can initialize its storefront client.
func Bootstrap(masterRepo middleware.StorefrontKeyLookup, tenants middleware.TenantPoolResolver) gin.HandlerFunc {
	return func(c *gin.Context) {
		key := strings.TrimSpace(c.GetHeader(middleware.StorefrontKeyHeader))
		if key == "" {
			c.JSON(http.StatusUnauthorized, gin.H{"error": "Unauthorized: missing X-Storefront-Key header"})
			c.Abort()
			return
		}

		row, err := masterRepo.GetStorefrontAppByKeyHash(c.Request.Context(), middleware.HashStorefrontKey(key))
		if err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				c.JSON(http.StatusUnauthorized, gin.H{"error": "Unauthorized: invalid storefront key"})
			} else {
				c.JSON(http.StatusInternalServerError, gin.H{"error": "storefront authentication unavailable"})
			}
			c.Abort()
			return
		}

		app := toStorefrontApp(row)

		if !app.IsActive {
			c.JSON(http.StatusUnauthorized, gin.H{"error": "Unauthorized: storefront key revoked"})
			c.Abort()
			return
		}

		if !slices.Contains(app.Scopes, middleware.StorefrontCatalogReadScope) {
			c.JSON(http.StatusForbidden, gin.H{"error": "Forbidden: storefront key missing catalog:read scope"})
			c.Abort()
			return
		}

		// Build the app DTO.
		appDTO := StorefrontAppDTO{
			ID:             app.ID,
			Name:           app.Name,
			APIKeyPrefix:   app.ApiKeyPrefix,
			Scopes:         app.Scopes,
			AllowedOrigins: app.AllowedOrigins,
			IsActive:       app.IsActive,
		}
		if app.LastUsedAt.Valid {
			t := app.LastUsedAt.Time
			appDTO.LastUsedAt = &t
		}
		if app.CreatedAt.Valid {
			t := app.CreatedAt.Time
			appDTO.CreatedAt = &t
		}

		// Determine enabled catalog modules for the tenant's profile.
		// The profile is resolved from the tenant; for now we return the
		// canonical storefront module code. The frontend will use this to
		// conditionally render /storefront/* routes.
		catalogModules := []string{"storefront"}

		response := BootstrapResponse{
			App:              &appDTO,
			CatalogModules:   catalogModules,
			ChannelType:      app.ChannelType,
			DefaultCurrency:  app.DefaultCurrency,
			WhatsOPTEnabled:  app.WhatsappOtpEnabled,
			StoreID:          int32(app.StoreID.Int32),
			DefaultPriceListID: int32(app.DefaultPriceListID.Int32),
		}

		c.JSON(http.StatusOK, response)
	}
}