package handler

import (
	"net/http"

	"github.com/NasTecSol/nembus-core/tenantcatalog"
	"github.com/NasTecSol/nembus-core/tenantprovision"
	"github.com/NasTecSol/nembus-core/utils"

	"github.com/gin-gonic/gin"
)

// OnboardingHandler provisions tenants from the master golden catalog.
type OnboardingHandler struct {
	svc *tenantprovision.Service
}

func NewOnboardingHandler(svc *tenantprovision.Service) *OnboardingHandler {
	return &OnboardingHandler{svc: svc}
}

// ProvisionTenant godoc
// @Summary      Provision a new tenant (DB + seed + org + stores + admin)
// @Tags         onboarding
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        body  body  tenantprovision.Request  true  "Provision request"
// @Router       /api/onboarding/provision [post]
func (h *OnboardingHandler) ProvisionTenant(c *gin.Context) {
	var req tenantprovision.Request
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, err.Error(), nil))
		return
	}
	res, err := h.svc.Provision(c.Request.Context(), req)
	if err != nil {
		c.JSON(http.StatusInternalServerError, utils.NewResponse(utils.CodeError, err.Error(), nil))
		return
	}
	c.JSON(http.StatusCreated, utils.NewResponse(utils.CodeCreated, "tenant provisioned", res))
}

// ListProfiles godoc
// @Summary      List tenant onboarding profiles (module subsets)
// @Tags         onboarding
// @Produce      json
// @Router       /api/onboarding/profiles [get]
func (h *OnboardingHandler) ListProfiles(c *gin.Context) {
	type item struct {
		Code        tenantcatalog.ProfileCode `json:"code"`
		Label       string                    `json:"label"`
		Description string                    `json:"description"`
		ModuleCodes []string                  `json:"module_codes"`
		StoreTypes  []string                  `json:"store_types"`
	}
	var out []item
	for _, p := range []tenantcatalog.ProfileCode{
		tenantcatalog.ProfileRetail,
		tenantcatalog.ProfileCoffee,
		tenantcatalog.ProfileWholesale,
		tenantcatalog.ProfileEnterprise,
	} {
		prof, ok := tenantcatalog.ProfileByCode(p)
		if !ok {
			continue
		}
		out = append(out, item{
			Code: prof.Code, Label: prof.Label, Description: prof.Description,
			ModuleCodes: prof.ModuleCodes, StoreTypes: prof.StoreTypes,
		})
	}
	c.JSON(http.StatusOK, utils.NewResponse(utils.CodeOK, "profiles", out))
}

// SeedMasterCatalog godoc
// @Summary      Seed master DB golden navigation superset (admin)
// @Tags         onboarding
// @Router       /api/onboarding/seed-master [post]
func (h *OnboardingHandler) SeedMasterCatalog(c *gin.Context) {
	if err := h.svc.SeedMasterGoldenCatalog(c.Request.Context()); err != nil {
		c.JSON(http.StatusInternalServerError, utils.NewResponse(utils.CodeError, err.Error(), nil))
		return
	}
	c.JSON(http.StatusOK, utils.NewResponse(utils.CodeOK, "master golden catalog seeded", nil))
}