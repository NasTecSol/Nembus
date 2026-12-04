package handler

import (
	"fmt"
	"net/http"
	"strconv"
	"strings"

	"github.com/NasTecSol/nembus-core/middleware"
	"github.com/NasTecSol/nembus-core/repository"
	"github.com/NasTecSol/nembus-core/usecase"
	"github.com/NasTecSol/nembus-core/utils"
	"github.com/gin-gonic/gin"
)

type ERPIntegrationHandler struct {
	useCase *usecase.ERPIntegrationUseCase
}

func NewERPIntegrationHandler(uc *usecase.ERPIntegrationUseCase) *ERPIntegrationHandler {
	return &ERPIntegrationHandler{useCase: uc}
}

func (h *ERPIntegrationHandler) getRepo(c *gin.Context) *repository.Queries {
	repo, ok := c.Request.Context().Value(middleware.RepoKey).(*repository.Queries)
	if !ok || repo == nil {
		c.JSON(http.StatusInternalServerError, utils.NewResponse(utils.CodeError, "repository not found in context", nil))
		return nil
	}
	return repo
}

func parseOrgIDQuery(c *gin.Context) int32 {
	if raw := strings.TrimSpace(c.Query("organization_id")); raw != "" {
		if id, err := strconv.Atoi(raw); err == nil && id > 0 {
			return int32(id)
		}
	}
	if v, ok := c.Get("organization_id"); ok {
		switch id := v.(type) {
		case int:
			if id > 0 {
				return int32(id)
			}
		case int32:
			if id > 0 {
				return id
			}
		case float64:
			if id > 0 {
				return int32(id)
			}
		}
	}
	return 1
}

// GetConfig handles GET /api/erp/integrations/:provider/config with ETag / If-None-Match support.
func (h *ERPIntegrationHandler) GetConfig(c *gin.Context) {
	repo := h.getRepo(c)
	if repo == nil {
		return
	}
	provider := c.Param("provider")
	orgID := parseOrgIDQuery(c)

	cfg, err := h.useCase.GetEffectiveConfig(c.Request.Context(), repo, orgID, provider)
	if err != nil {
		c.JSON(http.StatusInternalServerError, utils.NewResponse(utils.CodeError, err.Error(), nil))
		return
	}

	etag := fmt.Sprintf(`"%d"`, cfg.ConfigVersion)
	c.Header("ETag", etag)
	if inm := strings.TrimSpace(c.GetHeader("If-None-Match")); inm != "" && (inm == etag || strings.Trim(inm, `"`) == strconv.FormatInt(cfg.ConfigVersion, 10)) {
		c.Status(http.StatusNotModified)
		return
	}

	c.JSON(http.StatusOK, utils.NewResponse(utils.CodeOK, "ERP integration config loaded", cfg))
}

// UpsertIntegration handles PUT /api/erp/integrations/:provider
func (h *ERPIntegrationHandler) UpsertIntegration(c *gin.Context) {
	repo := h.getRepo(c)
	if repo == nil {
		return
	}
	var req usecase.UpsertERPIntegrationInput
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, err.Error(), nil))
		return
	}
	req.Provider = c.Param("provider")
	if req.OrganizationID <= 0 {
		req.OrganizationID = parseOrgIDQuery(c)
	}
	cfg, err := h.useCase.UpsertIntegration(c.Request.Context(), repo, req)
	if err != nil {
		c.JSON(http.StatusInternalServerError, utils.NewResponse(utils.CodeError, err.Error(), nil))
		return
	}
	c.Header("ETag", fmt.Sprintf(`"%d"`, cfg.ConfigVersion))
	c.JSON(http.StatusOK, utils.NewResponse(utils.CodeOK, "ERP integration updated", cfg))
}

// UpsertStoreMapping handles PUT /api/erp/integrations/:provider/stores/:store_id
func (h *ERPIntegrationHandler) UpsertStoreMapping(c *gin.Context) {
	repo := h.getRepo(c)
	if repo == nil {
		return
	}
	storeID, err := strconv.Atoi(c.Param("store_id"))
	if err != nil || storeID <= 0 {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid store_id", nil))
		return
	}
	var req usecase.ERPStoreMappingDTO
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, err.Error(), nil))
		return
	}
	cfg, err := h.useCase.UpsertStoreMapping(c.Request.Context(), repo, parseOrgIDQuery(c), c.Param("provider"), int32(storeID), req)
	if err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, err.Error(), nil))
		return
	}
	c.Header("ETag", fmt.Sprintf(`"%d"`, cfg.ConfigVersion))
	c.JSON(http.StatusOK, utils.NewResponse(utils.CodeOK, "ERP store mapping updated", cfg))
}

// UpsertDomainPolicies handles PUT /api/erp/integrations/:provider/domains
func (h *ERPIntegrationHandler) UpsertDomainPolicies(c *gin.Context) {
	repo := h.getRepo(c)
	if repo == nil {
		return
	}
	var body struct {
		OrganizationID int32                       `json:"organization_id"`
		Policies       []usecase.ERPDomainPolicyDTO `json:"policies" binding:"required"`
	}
	if err := c.ShouldBindJSON(&body); err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, err.Error(), nil))
		return
	}
	orgID := body.OrganizationID
	if orgID <= 0 {
		orgID = parseOrgIDQuery(c)
	}
	cfg, err := h.useCase.UpsertDomainPolicies(c.Request.Context(), repo, orgID, c.Param("provider"), body.Policies)
	if err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, err.Error(), nil))
		return
	}
	c.Header("ETag", fmt.Sprintf(`"%d"`, cfg.ConfigVersion))
	c.JSON(http.StatusOK, utils.NewResponse(utils.CodeOK, "ERP domain policies updated", cfg))
}

// ListDirtyEntities handles GET /api/erp/integrations/:provider/dirty/:entity_type
func (h *ERPIntegrationHandler) ListDirtyEntities(c *gin.Context) {
	repo := h.getRepo(c)
	if repo == nil {
		return
	}
	provider := c.Param("provider")
	entityType := strings.ToLower(strings.TrimSpace(c.Param("entity_type")))
	orgID := parseOrgIDQuery(c)
	limit := int32(100)
	if raw := strings.TrimSpace(c.Query("limit")); raw != "" {
		if n, err := strconv.Atoi(raw); err == nil && n > 0 && n <= 500 {
			limit = int32(n)
		}
	}

	switch entityType {
	case "product", "products":
		items, err := h.useCase.ListDirtyProducts(c.Request.Context(), repo, orgID, provider, limit)
		if err != nil {
			c.JSON(http.StatusInternalServerError, utils.NewResponse(utils.CodeError, err.Error(), nil))
			return
		}
		c.JSON(http.StatusOK, utils.NewResponse(utils.CodeOK, "dirty products fetched", items))
	case "customer", "customers":
		items, err := h.useCase.ListDirtyCustomers(c.Request.Context(), repo, orgID, provider, limit)
		if err != nil {
			c.JSON(http.StatusInternalServerError, utils.NewResponse(utils.CodeError, err.Error(), nil))
			return
		}
		c.JSON(http.StatusOK, utils.NewResponse(utils.CodeOK, "dirty customers fetched", items))
	case "purchase_order", "purchase_orders":
		items, err := h.useCase.ListDirtyPurchaseOrders(c.Request.Context(), repo, orgID, provider, limit)
		if err != nil {
			c.JSON(http.StatusInternalServerError, utils.NewResponse(utils.CodeError, err.Error(), nil))
			return
		}
		c.JSON(http.StatusOK, utils.NewResponse(utils.CodeOK, "dirty purchase orders fetched", items))
	case "goods_receipt", "goods_receipts":
		items, err := h.useCase.ListDirtyGoodsReceipts(c.Request.Context(), repo, orgID, provider, limit)
		if err != nil {
			c.JSON(http.StatusInternalServerError, utils.NewResponse(utils.CodeError, err.Error(), nil))
			return
		}
		c.JSON(http.StatusOK, utils.NewResponse(utils.CodeOK, "dirty goods receipts fetched", items))
	default:
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, fmt.Sprintf("unsupported dirty entity_type %q", entityType), nil))
	}
}

// GetCustomerForPush handles GET /api/erp/integrations/:provider/customers/:customer_id
func (h *ERPIntegrationHandler) GetCustomerForPush(c *gin.Context) {
	repo := h.getRepo(c)
	if repo == nil {
		return
	}
	item, err := h.useCase.GetCustomerForERPPush(c.Request.Context(), repo, parseOrgIDQuery(c), c.Param("provider"), c.Param("customer_id"))
	if err != nil {
		c.JSON(http.StatusNotFound, utils.NewResponse(utils.CodeNotFound, err.Error(), nil))
		return
	}
	c.JSON(http.StatusOK, utils.NewResponse(utils.CodeOK, "customer loaded for ERP push", item))
}

// UpsertSyncState handles POST /api/erp/integrations/:provider/sync-state
func (h *ERPIntegrationHandler) UpsertSyncState(c *gin.Context) {
	repo := h.getRepo(c)
	if repo == nil {
		return
	}
	var req usecase.ERPSyncStateUpsertInput
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, err.Error(), nil))
		return
	}
	state, err := h.useCase.UpsertEntitySyncState(c.Request.Context(), repo, parseOrgIDQuery(c), c.Param("provider"), req)
	if err != nil {
		c.JSON(http.StatusInternalServerError, utils.NewResponse(utils.CodeError, err.Error(), nil))
		return
	}
	c.JSON(http.StatusOK, utils.NewResponse(utils.CodeOK, "ERP sync state updated", state))
}

// UpsertInboundCustomers handles POST /api/erp/integrations/:provider/customers/inbound
func (h *ERPIntegrationHandler) UpsertInboundCustomers(c *gin.Context) {
	repo := h.getRepo(c)
	if repo == nil {
		return
	}
	var body struct {
		OrganizationID int32                             `json:"organization_id"`
		Customers      []usecase.InboundERPCustomerInput `json:"customers" binding:"required"`
	}
	if err := c.ShouldBindJSON(&body); err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, err.Error(), nil))
		return
	}
	orgID := body.OrganizationID
	if orgID <= 0 {
		orgID = parseOrgIDQuery(c)
	}
	res, err := h.useCase.UpsertInboundCustomers(c.Request.Context(), repo, orgID, c.Param("provider"), body.Customers)
	if err != nil {
		c.JSON(http.StatusInternalServerError, utils.NewResponse(utils.CodeError, err.Error(), nil))
		return
	}
	c.JSON(http.StatusOK, utils.NewResponse(utils.CodeOK, "inbound ERP customers processed", res))
}

// UpsertInboundVendors handles POST /api/erp/integrations/:provider/vendors/inbound
func (h *ERPIntegrationHandler) UpsertInboundVendors(c *gin.Context) {
	repo := h.getRepo(c)
	if repo == nil {
		return
	}
	var body struct {
		OrganizationID int32                           `json:"organization_id"`
		Vendors        []usecase.InboundERPVendorInput `json:"vendors" binding:"required"`
	}
	if err := c.ShouldBindJSON(&body); err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, err.Error(), nil))
		return
	}
	orgID := body.OrganizationID
	if orgID <= 0 {
		orgID = parseOrgIDQuery(c)
	}
	res, err := h.useCase.UpsertInboundVendors(c.Request.Context(), repo, orgID, c.Param("provider"), body.Vendors)
	if err != nil {
		c.JSON(http.StatusInternalServerError, utils.NewResponse(utils.CodeError, err.Error(), nil))
		return
	}
	c.JSON(http.StatusOK, utils.NewResponse(utils.CodeOK, "inbound ERP vendors processed", res))
}

// UpsertInboundStoreStock handles POST /api/erp/integrations/:provider/stock/inbound
func (h *ERPIntegrationHandler) UpsertInboundStoreStock(c *gin.Context) {
	repo := h.getRepo(c)
	if repo == nil {
		return
	}
	var body struct {
		OrganizationID int32                              `json:"organization_id"`
		StoreID        int32                              `json:"store_id" binding:"required"`
		Items          []usecase.InboundERPStockItemInput `json:"items" binding:"required"`
	}
	if err := c.ShouldBindJSON(&body); err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, err.Error(), nil))
		return
	}
	orgID := body.OrganizationID
	if orgID <= 0 {
		orgID = parseOrgIDQuery(c)
	}
	res, err := h.useCase.UpsertInboundStoreStock(c.Request.Context(), repo, orgID, body.StoreID, body.Items)
	if err != nil {
		c.JSON(http.StatusInternalServerError, utils.NewResponse(utils.CodeError, err.Error(), nil))
		return
	}
	c.JSON(http.StatusOK, utils.NewResponse(utils.CodeOK, "inbound ERP store stock processed", res))
}

// UpsertInboundPurchaseOrders handles POST /api/erp/integrations/:provider/purchase-orders/inbound
func (h *ERPIntegrationHandler) UpsertInboundPurchaseOrders(c *gin.Context) {
	repo := h.getRepo(c)
	if repo == nil {
		return
	}
	var body struct {
		OrganizationID int32                                  `json:"organization_id"`
		PurchaseOrders []usecase.InboundERPPurchaseOrderInput `json:"purchase_orders" binding:"required"`
	}
	if err := c.ShouldBindJSON(&body); err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, err.Error(), nil))
		return
	}
	orgID := body.OrganizationID
	if orgID <= 0 {
		orgID = parseOrgIDQuery(c)
	}
	res, err := h.useCase.UpsertInboundPurchaseOrders(c.Request.Context(), repo, orgID, c.Param("provider"), body.PurchaseOrders)
	if err != nil {
		c.JSON(http.StatusInternalServerError, utils.NewResponse(utils.CodeError, err.Error(), nil))
		return
	}
	c.JSON(http.StatusOK, utils.NewResponse(utils.CodeOK, "inbound ERP purchase orders processed", res))
}

// UpsertInboundGoodsReceipts handles POST /api/erp/integrations/:provider/goods-receipts/inbound
func (h *ERPIntegrationHandler) UpsertInboundGoodsReceipts(c *gin.Context) {
	repo := h.getRepo(c)
	if repo == nil {
		return
	}
	var body struct {
		OrganizationID int32                                 `json:"organization_id"`
		GoodsReceipts  []usecase.InboundERPGoodsReceiptInput `json:"goods_receipts" binding:"required"`
	}
	if err := c.ShouldBindJSON(&body); err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, err.Error(), nil))
		return
	}
	orgID := body.OrganizationID
	if orgID <= 0 {
		orgID = parseOrgIDQuery(c)
	}
	res, err := h.useCase.UpsertInboundGoodsReceipts(c.Request.Context(), repo, orgID, c.Param("provider"), body.GoodsReceipts)
	if err != nil {
		c.JSON(http.StatusInternalServerError, utils.NewResponse(utils.CodeError, err.Error(), nil))
		return
	}
	c.JSON(http.StatusOK, utils.NewResponse(utils.CodeOK, "inbound ERP goods receipts processed", res))
}
