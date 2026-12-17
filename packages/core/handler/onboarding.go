package handler

import (
	"errors"
	"net/http"
	"os"
	"strings"

	"github.com/NasTecSol/nembus-core/tenantprovision"
	"github.com/NasTecSol/nembus-core/utils"

	"github.com/gin-gonic/gin"
)

// OnboardingHandler exposes async tenant provisioning, job polling, catalog publish, and verification.
type OnboardingHandler struct {
	svc *tenantprovision.Service
}

func NewOnboardingHandler(svc *tenantprovision.Service) *OnboardingHandler {
	return &OnboardingHandler{svc: svc}
}

func isProductionEnv() bool {
	for _, key := range []string{"ENV", "APP_ENV", "GO_ENV", "NEMBUS_ENV"} {
		v := strings.ToLower(strings.TrimSpace(os.Getenv(key)))
		if v == "prod" || v == "production" {
			return true
		}
	}
	return false
}

// requireMasterOperator blocks non-master tenant users from invoking control-plane onboarding mutations.
func requireMasterOperator(c *gin.Context) (string, bool) {
	// If TenantMiddleware resolved a non-master tenant slug, reject control-plane mutations.
	if slugVal, ok := c.Get("tenant_slug"); ok {
		if slug, ok := slugVal.(string); ok && slug != "" && slug != "master" && slug != "default" {
			c.JSON(http.StatusForbidden, utils.NewResponse(utils.CodeForbidden, "onboarding operations require master admin context", nil))
			return "", false
		}
	}
	// If JWT claims set roles, require an admin/master role when present.
	if rolesVal, ok := c.Get("roles"); ok {
		if roles, ok := rolesVal.([]string); ok && len(roles) > 0 {
			allowed := false
			for _, r := range roles {
				lr := strings.ToLower(r)
				if lr == "super_admin" || lr == "master_admin" || lr == "admin" || lr == "tenant_admin" || lr == "onboarding.provision" {
					allowed = true
					break
				}
			}
			if !allowed {
				c.JSON(http.StatusForbidden, utils.NewResponse(utils.CodeForbidden, "insufficient privileges for onboarding operation", nil))
				return "", false
			}
		}
	}
	actor := "master-admin"
	if u, ok := c.Get("username"); ok {
		if s, ok := u.(string); ok && s != "" {
			actor = s
		}
	}
	return actor, true
}

func writeOnboardingError(c *gin.Context, err error) {
	msg := tenantprovision.SanitizeError(err)
	switch {
	case errors.Is(err, tenantprovision.ErrValidation):
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, msg, nil))
	case errors.Is(err, tenantprovision.ErrReservedSlug), errors.Is(err, tenantprovision.ErrProductionBlocked):
		c.JSON(http.StatusForbidden, utils.NewResponse(utils.CodeForbidden, msg, nil))
	case errors.Is(err, tenantprovision.ErrNotFound):
		c.JSON(http.StatusNotFound, utils.NewResponse(utils.CodeNotFound, msg, nil))
	case errors.Is(err, tenantprovision.ErrSlugAlreadyExists), errors.Is(err, tenantprovision.ErrJobAlreadyActive):
		c.JSON(http.StatusConflict, utils.NewResponse(utils.CodeConflict, msg, nil))
	default:
		c.JSON(http.StatusInternalServerError, utils.NewResponse(utils.CodeError, msg, nil))
	}
}

// ProvisionTenant godoc
// @Summary      Enqueue async tenant provisioning job (202 Accepted)
// @Tags         onboarding
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        body  body  tenantprovision.Request  true  "Provision request"
// @Router       /api/onboarding/provision [post]
func (h *OnboardingHandler) ProvisionTenant(c *gin.Context) {
	actor, ok := requireMasterOperator(c)
	if !ok {
		return
	}
	var req tenantprovision.Request
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid request payload", nil))
		return
	}
	job, err := h.svc.EnqueueJob(c.Request.Context(), req, actor)
	if err != nil {
		writeOnboardingError(c, err)
		return
	}
	c.JSON(http.StatusAccepted, utils.NewResponse(utils.CodeOK, "provisioning job queued", job))
}

// GetProvisionJob godoc
// @Summary      Poll provisioning job status and step progress
// @Tags         onboarding
// @Produce      json
// @Security     BearerAuth
// @Param        id               path   string  true   "Job UUID"
// @Param        reveal_password  query  bool    false  "Return one-time admin password once when active"
// @Router       /api/onboarding/jobs/{id} [get]
func (h *OnboardingHandler) GetProvisionJob(c *gin.Context) {
	if _, ok := requireMasterOperator(c); !ok {
		return
	}
	reveal := strings.EqualFold(c.Query("reveal_password"), "true") || c.Query("reveal_password") == "1"
	job, err := h.svc.GetJob(c.Request.Context(), c.Param("id"), reveal)
	if err != nil {
		writeOnboardingError(c, err)
		return
	}
	c.JSON(http.StatusOK, utils.NewResponse(utils.CodeOK, "job status", job))
}

// RetryProvisionJob resumes a failed provisioning job from the first incomplete step.
func (h *OnboardingHandler) RetryProvisionJob(c *gin.Context) {
	if _, ok := requireMasterOperator(c); !ok {
		return
	}
	job, err := h.svc.RetryJob(c.Request.Context(), c.Param("id"))
	if err != nil {
		writeOnboardingError(c, err)
		return
	}
	c.JSON(http.StatusAccepted, utils.NewResponse(utils.CodeOK, "job re-queued for resume", job))
}

// ResetProvisionJob drops only the database created by this job and cancels it.
func (h *OnboardingHandler) ResetProvisionJob(c *gin.Context) {
	if _, ok := requireMasterOperator(c); !ok {
		return
	}
	if err := h.svc.ResetJob(c.Request.Context(), c.Param("id")); err != nil {
		writeOnboardingError(c, err)
		return
	}
	c.JSON(http.StatusOK, utils.NewResponse(utils.CodeOK, "job reset and database dropped", nil))
}

// ListProfiles godoc
// @Summary      List tenant onboarding profiles from master DB catalog release
// @Tags         onboarding
// @Produce      json
// @Router       /api/onboarding/profiles [get]
func (h *OnboardingHandler) ListProfiles(c *gin.Context) {
	templates, err := h.svc.ListTemplatesFromMaster(c.Request.Context())
	if err != nil {
		writeOnboardingError(c, err)
		return
	}
	c.JSON(http.StatusOK, utils.NewResponse(utils.CodeOK, "profiles", templates))
}

// CheckSlug validates slug syntax, reserved denylist, and availability in master DB.
func (h *OnboardingHandler) CheckSlug(c *gin.Context) {
	slug := strings.ToLower(strings.TrimSpace(c.Query("slug")))
	if err := tenantprovision.ValidateSlug(slug); err != nil {
		c.JSON(http.StatusOK, utils.NewResponse(utils.CodeOK, "slug check", map[string]any{
			"slug":      slug,
			"available": false,
			"reason":    tenantprovision.SanitizeError(err),
		}))
		return
	}
	var exists bool
	if h.svc.MasterPool != nil {
		_ = h.svc.MasterPool.QueryRow(c.Request.Context(), `SELECT EXISTS(SELECT 1 FROM tenants WHERE slug = $1)`, slug).Scan(&exists)
	}
	reason := ""
	if exists {
		reason = "slug is already taken"
	}
	c.JSON(http.StatusOK, utils.NewResponse(utils.CodeOK, "slug check", map[string]any{
		"slug":      slug,
		"available": !exists,
		"reason":    reason,
	}))
}

// PublishCatalog publishes the Go catalog into master DB catalog_releases + tenant_templates (disabled in prod).
func (h *OnboardingHandler) PublishCatalog(c *gin.Context) {
	if isProductionEnv() {
		writeOnboardingError(c, tenantprovision.ErrProductionBlocked)
		return
	}
	actor, ok := requireMasterOperator(c)
	if !ok {
		return
	}
	rel, err := h.svc.PublishRelease(c.Request.Context(), actor)
	if err != nil {
		writeOnboardingError(c, err)
		return
	}
	c.JSON(http.StatusOK, utils.NewResponse(utils.CodeOK, "catalog release published", rel))
}

// SeedMasterCatalog aliases PublishCatalog (disabled in production).
func (h *OnboardingHandler) SeedMasterCatalog(c *gin.Context) {
	h.PublishCatalog(c)
}

// VerifyTenant runs cross-domain integrity checks on a provisioned tenant.
func (h *OnboardingHandler) VerifyTenant(c *gin.Context) {
	if _, ok := requireMasterOperator(c); !ok {
		return
	}
	rep, err := h.svc.VerifyTenant(c.Request.Context(), c.Param("slug"))
	if err != nil {
		writeOnboardingError(c, err)
		return
	}
	c.JSON(http.StatusOK, utils.NewResponse(utils.CodeOK, "tenant verification report", rep))
}

// UpgradeDryRun previews catalog upgrade impact for an existing tenant.
func (h *OnboardingHandler) UpgradeDryRun(c *gin.Context) {
	if _, ok := requireMasterOperator(c); !ok {
		return
	}
	rep, err := h.svc.UpgradeDryRun(c.Request.Context(), c.Param("slug"))
	if err != nil {
		writeOnboardingError(c, err)
		return
	}
	c.JSON(http.StatusOK, utils.NewResponse(utils.CodeOK, "catalog upgrade dry-run", rep))
}
