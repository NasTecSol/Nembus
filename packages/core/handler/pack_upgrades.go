package handler

import (
	"errors"
	"net/http"

	"github.com/NasTecSol/nembus-core/middleware"
	"github.com/NasTecSol/nembus-core/tenantprovision"
	"github.com/NasTecSol/nembus-core/utils"
	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5/pgxpool"
)

// PackUpgradeHandler exposes the opt-in LocalePack / SAP pack upgrade preview and apply API.
type PackUpgradeHandler struct{}

func NewPackUpgradeHandler() *PackUpgradeHandler {
	return &PackUpgradeHandler{}
}

type packUpgradeBody struct {
	OrganizationID      int32    `json:"organization_id,omitempty"`
	LocalePackCode      string   `json:"locale_pack_code,omitempty"`
	EnabledIntegrations []string `json:"enabled_integrations,omitempty"`
}

func (h *PackUpgradeHandler) requestInput(c *gin.Context) (*pgxpool.Pool, tenantprovision.PackUpgradeRequest, bool) {
	pool, _ := c.Request.Context().Value(middleware.PoolKey).(*pgxpool.Pool)
	if pool == nil {
		c.JSON(http.StatusInternalServerError, utils.NewResponse(utils.CodeError, "tenant database unavailable", nil))
		return nil, tenantprovision.PackUpgradeRequest{}, false
	}
	req := tenantprovision.PackUpgradeRequest{}
	if v, exists := c.Get(string(middleware.OrgIDKey)); exists {
		switch n := v.(type) {
		case int32:
			req.OrganizationID = n
		case int:
			req.OrganizationID = int32(n)
		case int64:
			req.OrganizationID = int32(n)
		case float64:
			req.OrganizationID = int32(n)
		}
	}
	if c.Request.ContentLength != 0 {
		var body packUpgradeBody
		if err := c.ShouldBindJSON(&body); err != nil && !errors.Is(err, http.ErrBodyReadAfterClose) {
			// An empty body is valid; only malformed JSON should fail the request.
			if c.Request.ContentLength > 0 {
				c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid request payload", nil))
				return nil, tenantprovision.PackUpgradeRequest{}, false
			}
		}
		if body.OrganizationID > 0 {
			req.OrganizationID = body.OrganizationID
		}
		if body.LocalePackCode != "" {
			req.LocalePackCode = body.LocalePackCode
		}
		if len(body.EnabledIntegrations) > 0 {
			req.EnabledIntegrations = body.EnabledIntegrations
		}
	}
	return pool, req, true
}

func writePackUpgradeError(c *gin.Context, err error) {
	msg := tenantprovision.SanitizeError(err)
	switch {
	case errors.Is(err, tenantprovision.ErrValidation):
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, msg, nil))
	case errors.Is(err, tenantprovision.ErrNotFound):
		c.JSON(http.StatusNotFound, utils.NewResponse(utils.CodeNotFound, msg, nil))
	default:
		c.JSON(http.StatusInternalServerError, utils.NewResponse(utils.CodeError, msg, nil))
	}
}

// Preview handles POST /api/v1/admin/pack-upgrades/preview.
func (h *PackUpgradeHandler) Preview(c *gin.Context) {
	pool, req, ok := h.requestInput(c)
	if !ok {
		return
	}
	plan, err := tenantprovision.PreviewPackUpgrade(c.Request.Context(), pool, req)
	if err != nil {
		writePackUpgradeError(c, err)
		return
	}
	c.JSON(http.StatusOK, utils.NewResponse(utils.CodeOK, "pack upgrade preview", plan))
}

// Apply handles POST /api/v1/admin/pack-upgrades/apply.
func (h *PackUpgradeHandler) Apply(c *gin.Context) {
	pool, req, ok := h.requestInput(c)
	if !ok {
		return
	}
	res, err := tenantprovision.ApplyPackUpgrade(c.Request.Context(), pool, req)
	if err != nil {
		writePackUpgradeError(c, err)
		return
	}
	c.JSON(http.StatusOK, utils.NewResponse(utils.CodeOK, "pack upgrade applied", res))
}
