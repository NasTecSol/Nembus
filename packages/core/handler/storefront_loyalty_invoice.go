package handler

import (
	"net/http"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"

	"github.com/NasTecSol/nembus-core/middleware"
	"github.com/NasTecSol/nembus-core/repository"
	"github.com/NasTecSol/nembus-core/usecase"
	"github.com/NasTecSol/nembus-core/utils"
)

// GetStorefrontAccountLoyalty handles GET /api/storefront/v1/account/loyalty?customer_id=<uuid>
// Requires X-Storefront-Key; returns loyalty balance/tier for the customer.
func GetStorefrontAccountLoyalty(c *gin.Context) {
	repo, ok := c.Request.Context().Value(middleware.RepoKey).(*repository.Queries)
	if !ok {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "repository not found in context"})
		return
	}
	customerIDStr := c.Query("customer_id")
	if customerIDStr == "" {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "customer_id is required", nil))
		return
	}
	customerID, err := uuid.Parse(customerIDStr)
	if err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid customer_id", nil))
		return
	}
	row, err := repo.GetCustomerLoyaltyBalance(c.Request.Context(), customerID)
	if err != nil {
		c.JSON(http.StatusNotFound, utils.NewResponse(utils.CodeNotFound, "customer not found", nil))
		return
	}
	c.JSON(http.StatusOK, utils.NewResponse(utils.CodeOK, "loyalty fetched", gin.H{
		"customer_id":    row.ID,
		"loyalty_points": row.LoyaltyPoints,
		"loyalty_tier":   row.LoyaltyTier,
	}))
}

// GetStorefrontOrderInvoice handles GET /api/storefront/v1/orders/:orderNumber/invoice
// Returns a ZATCA-ready B2B/B2C invoice payload for the storefront order (JSON).
func GetStorefrontOrderInvoice(c *gin.Context) {
	orderNumber := c.Param("orderNumber")
	if orderNumber == "" {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "order_number is required", nil))
		return
	}
	repo, ok := c.Request.Context().Value(middleware.RepoKey).(*repository.Queries)
	if !ok {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "repository not found in context"})
		return
	}
	appCtx, _ := middleware.GetStorefrontAppContext(c)

	orderResp := usecase.NewOrderUseCase().WithRepository(repo).GetOrderByNumber(c.Request.Context(), orderNumber)
	if orderResp.StatusCode != http.StatusOK {
		c.Status(orderResp.StatusCode)
		c.JSON(orderResp.StatusCode, gin.H{"error": orderResp.Message})
		return
	}
	orderData, ok := orderResp.Data.(*repository.SalesOrdersV2)
	if !ok {
		c.JSON(http.StatusInternalServerError, utils.NewResponse(http.StatusInternalServerError, "unexpected order type", nil))
		return
	}

	// Minimal ZATCA-ready invoice payload (JSON). PDF/XML rendering is handled by ZATCA module when enabled.
	invoice := gin.H{
		"invoice_type":     "storefront_order",
		"order_number":     orderData.OrderNumber,
		"order_id":         orderData.ID,
		"organization_id":  appCtx.OrganizationID,
		"store_id":         appCtx.StoreID,
		"customer_id":      orderData.CustomerID,
		"currency_code":    appCtx.DefaultCurrency,
		"subtotal":         orderData.Subtotal,
		"discount_amount":  orderData.DiscountAmount,
		"tax_amount":       orderData.TaxAmount,
		"grand_total":      orderData.TotalAmount,
		"status":           string(orderData.OrderStatus),
		"created_at":       orderData.CreatedAt,
		"zatca": gin.H{
			"mode":     "json_payload",
			"eligible": true,
			"note":     "Use /api/zatca/* for signed XML/PDF when ZATCA module is enabled.",
		},
	}
	c.JSON(http.StatusOK, utils.NewResponse(utils.CodeOK, "invoice fetched", invoice))
}
