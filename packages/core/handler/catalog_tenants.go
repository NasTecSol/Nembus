package handler

import (
	"net/http"
	"strings"

	"github.com/NasTecSol/nembus-core/tenantcatalog"
	"github.com/NasTecSol/nembus-core/tenantprovision"
	"github.com/NasTecSol/nembus-core/utils"

	"github.com/gin-gonic/gin"
)

// ListCatalogReleases godoc
// @Summary      List master catalog releases
// @Tags         onboarding
// @Produce      json
// @Security     BearerAuth
// @Router       /api/onboarding/catalog/releases [get]
func (h *OnboardingHandler) ListCatalogReleases(c *gin.Context) {
	if _, ok := requireMasterOperator(c); !ok {
		return
	}
	releases, err := h.svc.ListCatalogReleases(c.Request.Context())
	if err != nil {
		writeOnboardingError(c, err)
		return
	}
	c.JSON(http.StatusOK, utils.NewResponse(utils.CodeOK, "catalog releases", releases))
}

// GetCatalogProfile godoc
// @Summary      Get a published profile template from the latest master release
// @Tags         onboarding
// @Produce      json
// @Security     BearerAuth
// @Param        code  path  string  true  "Profile code"
// @Router       /api/onboarding/catalog/profiles/{code} [get]
func (h *OnboardingHandler) GetCatalogProfile(c *gin.Context) {
	if _, ok := requireMasterOperator(c); !ok {
		return
	}
	code := tenantcatalog.ProfileCode(strings.ToLower(strings.TrimSpace(c.Param("code"))))
	detail, err := h.svc.GetCatalogProfile(c.Request.Context(), code)
	if err != nil {
		writeOnboardingError(c, err)
		return
	}
	c.JSON(http.StatusOK, utils.NewResponse(utils.CodeOK, "catalog profile", detail))
}

// UpdateCatalogProfile godoc
// @Summary      Update editable metadata for a published profile template
// @Tags         onboarding
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        code  path  string                         true  "Profile code"
// @Param        body  body  tenantprovision.CatalogProfilePatch  true  "Profile patch"
// @Router       /api/onboarding/catalog/profiles/{code} [put]
func (h *OnboardingHandler) UpdateCatalogProfile(c *gin.Context) {
	actor, ok := requireMasterOperator(c)
	if !ok {
		return
	}
	code := tenantcatalog.ProfileCode(strings.ToLower(strings.TrimSpace(c.Param("code"))))
	var patch tenantprovision.CatalogProfilePatch
	if err := c.ShouldBindJSON(&patch); err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid profile payload", nil))
		return
	}
	detail, err := h.svc.UpdateCatalogProfile(c.Request.Context(), code, patch, actor)
	if err != nil {
		writeOnboardingError(c, err)
		return
	}
	c.JSON(http.StatusOK, utils.NewResponse(utils.CodeOK, "catalog profile updated", detail))
}

// RolloutCatalog godoc
// @Summary      Apply an additive-only catalog rollout to a tenant (nastecsol blocked)
// @Tags         onboarding
// @Produce      json
// @Security     BearerAuth
// @Param        slug  path  string  true  "Tenant slug"
// @Router       /api/onboarding/catalog/rollout/{slug} [post]
func (h *OnboardingHandler) RolloutCatalog(c *gin.Context) {
	actor, ok := requireMasterOperator(c)
	if !ok {
		return
	}
	rep, err := h.svc.ApplyCatalogRollout(c.Request.Context(), c.Param("slug"), actor)
	if err != nil {
		writeOnboardingError(c, err)
		return
	}
	c.JSON(http.StatusOK, utils.NewResponse(utils.CodeOK, "catalog rollout applied", rep))
}
