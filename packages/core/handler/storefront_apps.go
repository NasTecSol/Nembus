package handler

import (
	"errors"
	"net/http"
	"strconv"
	"time"

	"github.com/NasTecSol/nembus-core/middleware"
	"github.com/NasTecSol/nembus-core/repository"
	"github.com/NasTecSol/nembus-core/usecase"
	"github.com/gin-gonic/gin"
	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"
)

// StorefrontAppDTO is the admin-facing view of a storefront app. The key hash
// is deliberately never serialized.
type StorefrontAppDTO struct {
	ID             int32      `json:"id"`
	Name           string     `json:"name"`
	APIKeyPrefix   string     `json:"api_key_prefix"`
	Scopes         []string   `json:"scopes"`
	AllowedOrigins []string   `json:"allowed_origins"`
	IsActive       bool       `json:"is_active"`
	LastUsedAt     *time.Time `json:"last_used_at,omitempty"`
	CreatedAt      *time.Time `json:"created_at,omitempty"`
}

// StorefrontAppsHandler exposes admin CRUD for headless storefront apps.
type StorefrontAppsHandler struct {
	useCase *usecase.StorefrontAppsUseCase
}

// NewStorefrontAppsHandler constructs a StorefrontAppsHandler.
func NewStorefrontAppsHandler(uc *usecase.StorefrontAppsUseCase) *StorefrontAppsHandler {
	return &StorefrontAppsHandler{useCase: uc}
}

// List handles GET /api/admin/storefront-apps.
func (h *StorefrontAppsHandler) List(c *gin.Context) {
	tenantID, ok := adminTenantID(c)
	if !ok {
		return
	}

	apps, err := h.useCase.List(c.Request.Context(), tenantID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to list storefront apps"})
		return
	}

	items := make([]StorefrontAppDTO, 0, len(apps))
	for _, app := range apps {
		items = append(items, storefrontAppDTO(app))
	}
	c.JSON(http.StatusOK, gin.H{"apps": items, "total": len(items)})
}

type createStorefrontAppRequest struct {
	Name           string   `json:"name" binding:"required"`
	Scopes         []string `json:"scopes"`
	AllowedOrigins []string `json:"allowed_origins"`
}

// Create handles POST /api/admin/storefront-apps. The plaintext sf_live_* key
// is returned exactly once in this response and is never persisted.
func (h *StorefrontAppsHandler) Create(c *gin.Context) {
	tenantID, ok := adminTenantID(c)
	if !ok {
		return
	}

	orgID, ok := middleware.GetOrganizationIDFromContext(c)
	if !ok || orgID <= 0 {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "Unauthorized: organization context missing"})
		return
	}

	var req createStorefrontAppRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid request body: name is required"})
		return
	}

	issued, err := h.useCase.Create(c.Request.Context(), usecase.CreateStorefrontAppInput{
		TenantID:       tenantID,
		OrganizationID: orgID,
		Name:           req.Name,
		Scopes:         req.Scopes,
		AllowedOrigins: req.AllowedOrigins,
	})
	if err != nil {
		switch {
		case errors.Is(err, usecase.ErrStorefrontAppNameRequired),
			errors.Is(err, usecase.ErrStorefrontAppNameTooLong),
			errors.Is(err, usecase.ErrStorefrontAppScopeUnknown),
			errors.Is(err, usecase.ErrStorefrontAppOriginInvalid):
			c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		default:
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to create storefront app"})
		}
		return
	}

	c.JSON(http.StatusCreated, gin.H{
		"app":     storefrontAppDTO(issued.App),
		"api_key": issued.APIKey,
		"warning": "store this key now; it is shown only once and cannot be retrieved again",
	})
}

// Delete handles DELETE /api/admin/storefront-apps/:id. Default is a soft
// revoke (is_active=false) to preserve audit; ?purge=true hard-deletes.
func (h *StorefrontAppsHandler) Delete(c *gin.Context) {
	tenantID, ok := adminTenantID(c)
	if !ok {
		return
	}

	id, err := strconv.ParseInt(c.Param("id"), 10, 32)
	if err != nil || id <= 0 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid storefront app id"})
		return
	}

	if c.Query("purge") == "true" {
		err = h.useCase.Purge(c.Request.Context(), tenantID, int32(id))
		if err != nil {
			writeStorefrontAppError(c, err)
			return
		}
		c.JSON(http.StatusOK, gin.H{"status": "deleted", "id": id})
		return
	}

	app, err := h.useCase.Revoke(c.Request.Context(), tenantID, int32(id))
	if err != nil {
		writeStorefrontAppError(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"status": "revoked", "app": storefrontAppDTO(app)})
}

func writeStorefrontAppError(c *gin.Context, err error) {
	if errors.Is(err, usecase.ErrStorefrontAppNotFound) {
		c.JSON(http.StatusNotFound, gin.H{"error": "storefront app not found"})
		return
	}
	c.JSON(http.StatusInternalServerError, gin.H{"error": "storefront app operation failed"})
}

// adminTenantID extracts the tenant UUID bound to the authenticated JWT.
func adminTenantID(c *gin.Context) (uuid.UUID, bool) {
	claimsRaw, exists := c.Get(string(middleware.ClaimsKey))
	if !exists {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "Unauthorized: claims missing"})
		return uuid.Nil, false
	}
	claims, ok := claimsRaw.(jwt.MapClaims)
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "Unauthorized: invalid claims"})
		return uuid.Nil, false
	}
	raw, _ := claims["tenant_id"].(string)
	tenantID, err := uuid.Parse(raw)
	if err != nil {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "Unauthorized: token is not tenant-bound"})
		return uuid.Nil, false
	}
	return tenantID, true
}

func storefrontAppDTO(a repository.StorefrontApp) StorefrontAppDTO {
	dto := StorefrontAppDTO{
		ID:             a.ID,
		Name:           a.Name,
		APIKeyPrefix:   a.ApiKeyPrefix,
		Scopes:         a.Scopes,
		AllowedOrigins: a.AllowedOrigins,
		IsActive:       a.IsActive,
	}
	if a.LastUsedAt.Valid {
		t := a.LastUsedAt.Time
		dto.LastUsedAt = &t
	}
	if a.CreatedAt.Valid {
		t := a.CreatedAt.Time
		dto.CreatedAt = &t
	}
	return dto
}
