package handler

import (
	"net/http"
	"strconv"

	"github.com/google/uuid"

	"github.com/gin-gonic/gin"
	"github.com/NasTecSol/nembus-core/usecase"
	"github.com/NasTecSol/nembus-core/utils"
)

// StorefrontAccountHandler handles /api/storefront/v1/account/addresses endpoints.
type StorefrontAccountHandler struct {
	useCase *usecase.StorefrontAuthUsecase
}

// NewStorefrontAccountHandler creates a new storefront account handler.
func NewStorefrontAccountHandler(uc *usecase.StorefrontAuthUsecase) *StorefrontAccountHandler {
	return &StorefrontAccountHandler{useCase: uc}
}

// StorefrontAddressRequest is the request payload for creating a customer address.
type StorefrontAddressRequest struct {
	CustomerID string `json:"customer_id"`
	AddressType string `json:"address_type" binding:"required"`
	Street     string `json:"street"`
	City       string `json:"city"`
	State      string `json:"state"`
	ZipCode    string `json:"zip_code"`
	CountryCode string `json:"country_code"`
	IsPrimary  bool   `json:"is_primary"`
}

// ListAddresses handles GET /api/storefront/v1/account/addresses?organization_id=&customer_id=
func (h *StorefrontAccountHandler) ListAddresses(c *gin.Context) {
	orgIDStr := c.Query("organization_id")
	if orgIDStr == "" {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "organization_id is required", nil))
		return
	}
	orgID, err := strconv.ParseInt(orgIDStr, 10, 32)
	if err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid organization_id", nil))
		return
	}
	customerID := c.Query("customer_id")
	if customerID == "" {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "customer_id is required", nil))
		return
	}
	resp, err := h.useCase.ListCustomerAddresses(c.Request.Context(), int32(orgID), customerID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, utils.NewResponse(http.StatusInternalServerError, err.Error(), nil))
		return
	}
	c.JSON(resp.StatusCode, utils.NewResponse(resp.StatusCode, resp.Message, resp.Data))
}

// CreateAddress handles POST /api/storefront/v1/account/addresses
func (h *StorefrontAccountHandler) CreateAddress(c *gin.Context) {
	orgIDStr := c.Query("organization_id")
	if orgIDStr == "" {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "organization_id is required", nil))
		return
	}
	orgID, err := strconv.ParseInt(orgIDStr, 10, 32)
	if err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid organization_id", nil))
		return
	}
	var req StorefrontAddressRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, err.Error(), nil))
		return
	}
	customerID := req.CustomerID
	if customerID == "" {
		customerID = c.GetString("customer_id")
	}
	if customerID == "" {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "customer_id is required", nil))
		return
	}
	resp, err := h.useCase.CreateCustomerAddress(c.Request.Context(), int32(orgID), customerID, req.AddressType, req.Street, req.City, req.State, req.ZipCode, req.CountryCode, req.IsPrimary)
	if err != nil {
		c.JSON(http.StatusInternalServerError, utils.NewResponse(http.StatusInternalServerError, err.Error(), nil))
		return
	}
	c.JSON(resp.StatusCode, utils.NewResponse(resp.StatusCode, resp.Message, resp.Data))
}

// GetAddress handles GET /api/storefront/v1/account/addresses/:id
func (h *StorefrontAccountHandler) GetAddress(c *gin.Context) {
	idStr := c.Param("id")
	if idStr == "" {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "address id is required", nil))
		return
	}
	id, err := uuid.Parse(idStr)
	if err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid address id", nil))
		return
	}
	resp, err := h.useCase.GetCustomerAddress(c.Request.Context(), id)
	if err != nil {
		c.JSON(http.StatusNotFound, utils.NewResponse(utils.CodeNotFound, err.Error(), nil))
		return
	}
	c.JSON(resp.StatusCode, utils.NewResponse(resp.StatusCode, resp.Message, resp.Data))
}
