package handler

import (
	"errors"
	"net/http"
	"os"
	"strconv"
	"strings"

	"github.com/NasTecSol/nembus-core/middleware"
	"github.com/NasTecSol/nembus-core/repository"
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

// requireMasterOperator allows only an authenticated master-tenant operator.
// The login token must be bound to tenant "master", the request must resolve to
// that tenant, and the user must be an active master user with a control-plane role.
func requireMasterOperator(c *gin.Context) (string, bool) {
	deny := func(msg string) (string, bool) {
		c.JSON(http.StatusForbidden, utils.NewResponse(utils.CodeForbidden, msg, nil))
		return "", false
	}
	if m2m, _ := c.Get("is_m2m"); m2m == true {
		return deny("onboarding operations require a master admin user")
	}

	slug, _ := c.Request.Context().Value(middleware.TenantSlugKey).(string)
	if strings.ToLower(strings.TrimSpace(slug)) != "master" {
		return deny("onboarding operations require master admin context")
	}

	claims, ok := middleware.GetClaimsFromContext(c)
	if !ok {
		return deny("onboarding operations require a master admin token")
	}
	tokenTenant, _ := claims["tenant_id"].(string)
	if strings.ToLower(strings.TrimSpace(tokenTenant)) != "master" {
		return deny("onboarding operations require a master admin token")
	}

	userIDStr, _ := c.Get(string(middleware.UserIDKey))
	userID, err := strconv.ParseInt(strings.TrimSpace(fmtUserID(userIDStr)), 10, 32)
	if err != nil || userID <= 0 {
		return deny("onboarding operations require a master admin user")
	}

	repo, _ := c.Request.Context().Value(middleware.RepoKey).(*repository.Queries)
	if repo == nil {
		return deny("onboarding operations require master admin context")
	}
	user, err := repo.GetUser(c.Request.Context(), int32(userID))
	if err != nil || !user.IsActive.Valid || !user.IsActive.Bool {
		return deny("onboarding operations require an active master admin user")
	}
	login, _ := claims["user_login"].(string)
	if login == "" || !strings.EqualFold(login, user.Username) {
		return deny("onboarding operations require a master admin user")
	}

	roles, err := repo.GetUserRoles(c.Request.Context(), user.ID)
	if err != nil {
		return deny("insufficient privileges for onboarding operation")
	}
	allowed := false
	for _, role := range roles {
		switch strings.ToLower(strings.TrimSpace(role.Code)) {
		case "super_admin", "master_admin", "admin":
			allowed = true
		}
	}
	if !allowed {
		return deny("insufficient privileges for onboarding operation")
	}
	return user.Username, true
}

func fmtUserID(v any) string {
	switch id := v.(type) {
	case string:
		return id
	case int32:
		return strconv.FormatInt(int64(id), 10)
	case int:
		return strconv.Itoa(id)
	default:
		return ""
	}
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
	if _, ok := requireMasterOperator(c); !ok {
		return
	}
	templates, err := h.svc.ListTemplatesFromMaster(c.Request.Context())
	if err != nil {
		writeOnboardingError(c, err)
		return
	}
	c.JSON(http.StatusOK, utils.NewResponse(utils.CodeOK, "profiles", templates))
}

// CheckSlug validates slug syntax, reserved denylist, and availability in master DB.
func (h *OnboardingHandler) CheckSlug(c *gin.Context) {
	if _, ok := requireMasterOperator(c); !ok {
		return
	}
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

// allowMasterCatalogPublish reports whether production catalog publishing was
// explicitly enabled via ALLOW_MASTER_CATALOG_PUBLISH=true.
func allowMasterCatalogPublish() bool {
	return strings.EqualFold(strings.TrimSpace(os.Getenv("ALLOW_MASTER_CATALOG_PUBLISH")), "true")
}

// PublishCatalog publishes the Go catalog into master DB catalog_releases + tenant_templates (disabled in prod unless ALLOW_MASTER_CATALOG_PUBLISH=true).
func (h *OnboardingHandler) PublishCatalog(c *gin.Context) {
	if isProductionEnv() && !allowMasterCatalogPublish() {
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
