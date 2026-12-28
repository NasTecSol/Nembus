package handler

import (
	"errors"
	"net/http"
	"strconv"

	"github.com/NasTecSol/nembus-core/middleware"
	"github.com/NasTecSol/nembus-core/usecase"
	"github.com/NasTecSol/nembus-core/utils"
	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5/pgxpool"
)

// OrgLocalizationHandler exposes org-scoped tax categories (+ stacked components)
// and tenant payment methods settings for the Angular Localization UI.
type OrgLocalizationHandler struct {
	uc *usecase.OrgLocalizationUseCase
}

func NewOrgLocalizationHandler() *OrgLocalizationHandler {
	return &OrgLocalizationHandler{uc: usecase.NewOrgLocalizationUseCase()}
}

func (h *OrgLocalizationHandler) tenantPoolAndOrg(c *gin.Context) (*pgxpool.Pool, int32, bool) {
	pool, _ := c.Request.Context().Value(middleware.PoolKey).(*pgxpool.Pool)
	if pool == nil {
		c.JSON(http.StatusInternalServerError, utils.NewResponse(utils.CodeError, "tenant database unavailable", nil))
		return nil, 0, false
	}
	orgID64, err := strconv.ParseInt(c.Param("id"), 10, 32)
	if err != nil || orgID64 <= 0 {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid organization id", nil))
		return nil, 0, false
	}
	return pool, int32(orgID64), true
}

func (h *OrgLocalizationHandler) ListTaxCategories(c *gin.Context) {
	pool, orgID, ok := h.tenantPoolAndOrg(c)
	if !ok {
		return
	}
	includeComponents := c.Query("include_components") == "true" || c.Query("include_components") == "1"
	items, err := h.uc.ListTaxCategories(c.Request.Context(), pool, orgID, includeComponents)
	if err != nil {
		writeOrgLocError(c, err)
		return
	}
	c.JSON(http.StatusOK, utils.NewResponse(utils.CodeOK, "Tax categories fetched", items))
}

func (h *OrgLocalizationHandler) CreateTaxCategory(c *gin.Context) {
	pool, orgID, ok := h.tenantPoolAndOrg(c)
	if !ok {
		return
	}
	var in usecase.OrgTaxCategoryInput
	if err := c.ShouldBindJSON(&in); err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid request payload", nil))
		return
	}
	item, err := h.uc.CreateTaxCategory(c.Request.Context(), pool, orgID, in)
	if err != nil {
		writeOrgLocError(c, err)
		return
	}
	c.JSON(http.StatusCreated, utils.NewResponse(utils.CodeOK, "Tax category created", item))
}

func (h *OrgLocalizationHandler) UpdateTaxCategory(c *gin.Context) {
	pool, orgID, ok := h.tenantPoolAndOrg(c)
	if !ok {
		return
	}
	taxID64, err := strconv.ParseInt(c.Param("taxId"), 10, 32)
	if err != nil || taxID64 <= 0 {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid tax category id", nil))
		return
	}
	var in usecase.OrgTaxCategoryInput
	if err := c.ShouldBindJSON(&in); err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid request payload", nil))
		return
	}
	item, err := h.uc.UpdateTaxCategory(c.Request.Context(), pool, orgID, int32(taxID64), in)
	if err != nil {
		writeOrgLocError(c, err)
		return
	}
	c.JSON(http.StatusOK, utils.NewResponse(utils.CodeOK, "Tax category updated", item))
}

func (h *OrgLocalizationHandler) ListTaxCategoryComponents(c *gin.Context) {
	pool, _, ok := h.tenantPoolAndOrg(c)
	if !ok {
		return
	}
	taxID64, err := strconv.ParseInt(c.Param("taxId"), 10, 32)
	if err != nil || taxID64 <= 0 {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid tax category id", nil))
		return
	}
	items, err := h.uc.ListTaxCategoryComponents(c.Request.Context(), pool, int32(taxID64))
	if err != nil {
		writeOrgLocError(c, err)
		return
	}
	c.JSON(http.StatusOK, utils.NewResponse(utils.CodeOK, "Tax category components fetched", items))
}

func (h *OrgLocalizationHandler) UpsertTaxCategoryComponent(c *gin.Context) {
	pool, _, ok := h.tenantPoolAndOrg(c)
	if !ok {
		return
	}
	taxID64, err := strconv.ParseInt(c.Param("taxId"), 10, 32)
	if err != nil || taxID64 <= 0 {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid tax category id", nil))
		return
	}
	var in usecase.OrgTaxCategoryComponentInput
	if err := c.ShouldBindJSON(&in); err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid request payload", nil))
		return
	}
	item, err := h.uc.UpsertTaxCategoryComponent(c.Request.Context(), pool, int32(taxID64), in)
	if err != nil {
		writeOrgLocError(c, err)
		return
	}
	c.JSON(http.StatusOK, utils.NewResponse(utils.CodeOK, "Tax category component saved", item))
}

func (h *OrgLocalizationHandler) ListPaymentMethods(c *gin.Context) {
	pool, orgID, ok := h.tenantPoolAndOrg(c)
	if !ok {
		return
	}
	items, err := h.uc.ListPaymentMethods(c.Request.Context(), pool, orgID)
	if err != nil {
		writeOrgLocError(c, err)
		return
	}
	c.JSON(http.StatusOK, utils.NewResponse(utils.CodeOK, "Payment methods fetched", items))
}

func (h *OrgLocalizationHandler) UpdatePaymentMethod(c *gin.Context) {
	pool, orgID, ok := h.tenantPoolAndOrg(c)
	if !ok {
		return
	}
	pmID64, err := strconv.ParseInt(c.Param("pmId"), 10, 32)
	if err != nil || pmID64 <= 0 {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid payment method id", nil))
		return
	}
	var in usecase.OrgPaymentMethodPatchInput
	if err := c.ShouldBindJSON(&in); err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid request payload", nil))
		return
	}
	item, err := h.uc.UpdatePaymentMethod(c.Request.Context(), pool, orgID, int32(pmID64), in)
	if err != nil {
		writeOrgLocError(c, err)
		return
	}
	c.JSON(http.StatusOK, utils.NewResponse(utils.CodeOK, "Payment method updated", item))
}

func writeOrgLocError(c *gin.Context, err error) {
	switch {
	case errors.Is(err, usecase.ErrOrgLocalizationInvalid):
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, err.Error(), nil))
	case errors.Is(err, usecase.ErrOrgLocalizationNotFound):
		c.JSON(http.StatusNotFound, utils.NewResponse(utils.CodeNotFound, err.Error(), nil))
	default:
		c.JSON(http.StatusInternalServerError, utils.NewResponse(utils.CodeError, "failed to process localization request", nil))
	}
}
