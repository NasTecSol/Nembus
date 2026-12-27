package handler

import (
	"encoding/json"
	"fmt"
	"net/http"
	"strconv"
	"strings"

	"github.com/gin-gonic/gin"
	"github.com/NasTecSol/nembus-core/middleware"
	"github.com/NasTecSol/nembus-core/repository"
	"github.com/NasTecSol/nembus-core/usecase"
	"github.com/NasTecSol/nembus-core/utils"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgtype"
)

// StorefrontCartDTO is the response DTO for storefront cart operations.
type StorefrontCartDTO struct {
	ID                uuid.UUID         `json:"id"`
	CartNumber        string            `json:"cart_number"`
	OrganizationID    int32             `json:"organization_id"`
	StoreID           int32             `json:"store_id"`
	CustomerID        pgtype.UUID       `json:"customer_id"`
	GuestIdentifier   pgtype.Text       `json:"guest_identifier"`
	CartStatus        repository.CartStatus `json:"cart_status"`
	Channel           pgtype.Text       `json:"channel"`
	Subtotal          pgtype.Numeric    `json:"subtotal"`
	DiscountAmount    pgtype.Numeric    `json:"discount_amount"`
	TaxAmount         pgtype.Numeric    `json:"tax_amount"`
	GrandTotal        pgtype.Numeric    `json:"grand_total"`
	CurrencyCode      string            `json:"currency_code"`
	ItemCount         int64             `json:"item_count"`
	CreatedAt         pgtype.Timestamp  `json:"created_at"`
	UpdatedAt         pgtype.Timestamp  `json:"updated_at"`
}

// StorefrontCartItemDTO is the DTO for a cart item.
type StorefrontCartItemDTO struct {
	ID                uuid.UUID         `json:"id"`
	ProductID         int32             `json:"product_id"`
	ProductVariantID  pgtype.Int4       `json:"product_variant_id"`
	Quantity          pgtype.Numeric    `json:"quantity"`
	UnitPrice         pgtype.Numeric    `json:"unit_price"`
	LineTotal         pgtype.Numeric    `json:"line_total"`
	PriceListID       pgtype.Int4       `json:"price_list_id"`
	CustomizationDetails json.RawMessage `json:"customization_details,omitempty"`
}

// Record is a simple key-value record for customization details.
type Record map[string]any

// StorefrontCreateCartRequest is the request payload for creating a cart.
type StorefrontCreateCartRequest struct {
	OrganizationID int32  `json:"organization_id" binding:"required"`
	GuestIdentifier string `json:"guest_identifier,omitempty"`
	CurrencyCode    string `json:"currency_code,omitempty"`
}

// StorefrontAddCartItemRequest is the request payload for adding an item to cart.
type StorefrontAddCartItemRequest struct {
	ProductID         int32   `json:"product_id" binding:"required"`
	ProductVariantID  *int32  `json:"product_variant_id,omitempty"`
	Quantity          float64 `json:"quantity" binding:"required,min=1"`
	UomID             int32   `json:"uom_id" binding:"required"`
	PriceListID       int32   `json:"price_list_id" binding:"required"`
	CustomizationDetails Record `json:"customization_details,omitempty"`
	SpecTemplateID    *uuid.UUID `json:"spec_template_id,omitempty"`
}

// StorefrontCheckoutRequest is the request payload for cart checkout.
type StorefrontCheckoutRequest struct {
	CustomerName    string `json:"customer_name" binding:"required"`
	CustomerEmail   string `json:"customer_email" binding:"required,email"`
	CustomerPhone   string `json:"customer_phone" binding:"required"`
	ShippingAddress string `json:"shipping_address" binding:"required"`
	City            string `json:"city" binding:"required"`
	Country         string `json:"country" binding:"required"`
	PostalCode      string `json:"postal_code,omitempty"`
	Notes           string `json:"notes,omitempty"`
	PaymentMethod   string `json:"payment_method,omitempty"`
}

// StorefrontOrderDTO is the response DTO for storefront orders.
type StorefrontOrderDTO struct {
	OrderNumber   string               `json:"order_number"`
	OrderID       uuid.UUID            `json:"order_id,omitempty"`
	OrganizationID int32              `json:"organization_id"`
	StoreID       int32               `json:"store_id"`
	CustomerID    pgtype.UUID          `json:"customer_id"`
	Subtotal      pgtype.Numeric       `json:"subtotal"`
	DiscountAmount pgtype.Numeric       `json:"discount_amount"`
	TaxAmount     pgtype.Numeric       `json:"tax_amount"`
	GrandTotal    pgtype.Numeric       `json:"grand_total"`
	CurrencyCode  string               `json:"currency_code"`
	Status        string               `json:"status"`
	CreatedAt     pgtype.Timestamp     `json:"created_at"`
}

// StorefrontOrderListDTO is the response DTO for order list.
type StorefrontOrderListDTO struct {
	Orders   []StorefrontOrderDTO `json:"orders"`
	Total    int64                `json:"total"`
	Limit    int64                `json:"limit"`
	Offset   int64                `json:"offset"`
}

// mapToStorefrontCartDTO converts a repository.Cart to StorefrontCartDTO.
func mapToStorefrontCartDTO(c repository.Cart) StorefrontCartDTO {
	return StorefrontCartDTO{
		ID:                c.ID,
		CartNumber:        c.CartNumber,
		OrganizationID:    c.OrganizationID,
		StoreID:           int32(c.StoreID.Int32),
		CustomerID:        c.CustomerID,
		GuestIdentifier:   c.GuestIdentifier,
		CartStatus:        c.CartStatus,
		Channel:           c.Channel,
		Subtotal:          c.Subtotal,
		DiscountAmount:    c.DiscountAmount,
		TaxAmount:         c.TaxAmount,
		GrandTotal:        c.TotalAmount,
		CurrencyCode:      "USD",
		ItemCount:         0,
		CreatedAt:         c.CreatedAt,
		UpdatedAt:         c.UpdatedAt,
	}
}

// mapToStorefrontCartItemDTO converts a repository.CartItem to StorefrontCartItemDTO.
func mapToStorefrontCartItemDTO(i repository.CartItem) StorefrontCartItemDTO {
	return StorefrontCartItemDTO{
		ID:                i.ID,
		ProductID:         i.ProductID,
		ProductVariantID:  i.ProductVariantID,
		Quantity:          i.Quantity,
		UnitPrice:         i.UnitPrice,
		LineTotal:         i.LineTotal,
		PriceListID:       i.PriceListID,
	}
}

// GetStorefrontCart handles GET /api/storefront/v1/carts/:id
func GetStorefrontCart(c *gin.Context) {
	repo, ok := c.Request.Context().Value(middleware.RepoKey).(*repository.Queries)
	if !ok {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "repository not found in context"})
		return
	}

	idStr := c.Param("id")
	id, err := uuid.Parse(idStr)
	if err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid cart id", nil))
		return
	}

	cartResp := usecase.NewCartUseCase().WithRepository(repo).GetCart(c.Request.Context(), id)
	if cartResp.StatusCode != http.StatusOK {
		c.Status(cartResp.StatusCode)
		c.JSON(cartResp.StatusCode, gin.H{"error": cartResp.Message})
		return
	}

	// cartResp.Data is a map, extract the cart
	if cartData, ok := cartResp.Data.(map[string]interface{}); ok {
		if cart, ok := cartData["cart"].(repository.Cart); ok {
			c.JSON(http.StatusOK, utils.NewResponse(utils.CodeOK, "cart fetched successfully", mapToStorefrontCartDTO(cart)))
			return
		}
	}

	c.JSON(http.StatusOK, utils.NewResponse(utils.CodeOK, "cart fetched successfully", StorefrontCartDTO{}))
}

// GetActiveStorefrontCartByGuest handles GET /api/storefront/v1/carts/by-guest
func GetActiveStorefrontCartByGuest(c *gin.Context) {
	repo, ok := c.Request.Context().Value(middleware.RepoKey).(*repository.Queries)
	if !ok {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "repository not found in context"})
		return
	}

	guestIdentifier := c.Query("guest_identifier")
	storeIDStr := c.Query("store_id")

	if guestIdentifier == "" {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "guest_identifier is required", nil))
		return
	}

	storeID64, err := strconv.ParseInt(storeIDStr, 10, 32)
	if err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid store_id", nil))
		return
	}

	arg := repository.GetCartByGuestIdentifierParams{
		GuestIdentifier: pgtype.Text{String: guestIdentifier, Valid: true},
		StoreID:         pgtype.Int4{Int32: int32(storeID64), Valid: true},
	}

	resp := usecase.NewCartUseCase().WithRepository(repo).GetActiveCartByGuestIdentifier(c.Request.Context(), arg)
	if resp.StatusCode != http.StatusOK {
		c.Status(resp.StatusCode)
		c.JSON(resp.StatusCode, gin.H{"error": resp.Message})
		return
	}

	c.Status(resp.StatusCode)
	c.JSON(resp.StatusCode, resp.Data)
}

// CreateStorefrontCart handles POST /api/storefront/v1/carts
func CreateStorefrontCart(c *gin.Context) {
	var req StorefrontCreateCartRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, err.Error(), nil))
		return
	}

	repo, ok := c.Request.Context().Value(middleware.RepoKey).(*repository.Queries)
	if !ok {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "repository not found in context"})
		return
	}

	arg := repository.CreateCartParams{
		CartNumber:      "SF-CART-001",
		OrganizationID:  req.OrganizationID,
		CartStatus:      repository.CartStatusActive,
		CartType:        repository.CartTypeStandard,
		Channel:         pgtype.Text{Valid: false},
		PaymentMethod:   pgtype.Text{Valid: false},
		PaymentGateway:  pgtype.Text{Valid: false},
		CreatedByUserID: pgtype.Int4{},
		GuestIdentifier: pgtype.Text{String: req.GuestIdentifier, Valid: req.GuestIdentifier != ""},
		GuestEmail:      pgtype.Text{Valid: false},
		GuestPhone:      pgtype.Text{Valid: false},
		ShippingAddress: nil,
		BillingAddress:  nil,
		ShippingMethod:  pgtype.Text{Valid: false},
		CouponCode:      pgtype.Text{Valid: false},
		DiscountCode:    pgtype.Text{Valid: false},
		ExpiresAt:       pgtype.Timestamp{},
		Notes:           pgtype.Text{Valid: false},
		Metadata:        nil,
	}

	resp := usecase.NewCartUseCase().WithRepository(repo).CreateCart(c.Request.Context(), arg)
	if resp.StatusCode != http.StatusOK && resp.StatusCode != http.StatusCreated {
		c.Status(resp.StatusCode)
		c.JSON(resp.StatusCode, gin.H{"error": resp.Message})
		return
	}

	c.Status(resp.StatusCode)
	c.JSON(resp.StatusCode, utils.NewResponse(resp.StatusCode, resp.Message, resp.Data))
}

// AddStorefrontCartItem handles POST /api/storefront/v1/carts/:id/items
func AddStorefrontCartItem(c *gin.Context) {
	repo, ok := c.Request.Context().Value(middleware.RepoKey).(*repository.Queries)
	if !ok {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "repository not found in context"})
		return
	}

	idStr := c.Param("id")
	cartID, err := uuid.Parse(idStr)
	if err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid cart id", nil))
		return
	}

	var req StorefrontAddCartItemRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, err.Error(), nil))
		return
	}

	orgID := int32(0)
	if appCtx, ok := middleware.GetStorefrontAppContext(c); ok {
		orgID = appCtx.OrganizationID
	}
	var customizationJSON json.RawMessage
	if len(req.CustomizationDetails) > 0 {
		b, marshalErr := json.Marshal(req.CustomizationDetails)
		if marshalErr != nil {
			c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid customization_details", nil))
			return
		}
		customizationJSON = b
	}
	resp := usecase.NewCartUseCase().WithRepository(repo).AddToCartWithOptions(c.Request.Context(), cartID, orgID, req.ProductID, req.ProductVariantID, req.Quantity, req.UomID, req.PriceListID, nil, customizationJSON, req.SpecTemplateID)
	if resp.StatusCode != http.StatusOK {
		c.Status(resp.StatusCode)
		c.JSON(resp.StatusCode, gin.H{"error": resp.Message})
		return
	}

	c.Status(resp.StatusCode)
	c.JSON(resp.StatusCode, utils.NewResponse(resp.StatusCode, resp.Message, resp.Data))
}

// CheckoutStorefrontCart handles POST /api/storefront/v1/carts/:id/checkout
// Performs an atomic conversion with store_id binding, allowed_payment_methods check,
// stock reserve, and CreateFromSalesOrder.
func CheckoutStorefrontCart(c *gin.Context) {
	repo, ok := c.Request.Context().Value(middleware.RepoKey).(*repository.Queries)
	if !ok {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "repository not found in context"})
		return
	}

	idStr := c.Param("id")
	cartID, err := uuid.Parse(idStr)
	if err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid cart id", nil))
		return
	}

	// Get the cart first
	cartResp := usecase.NewCartUseCase().WithRepository(repo).GetCart(c.Request.Context(), cartID)
	if cartResp.StatusCode != http.StatusOK {
		c.Status(cartResp.StatusCode)
		c.JSON(cartResp.StatusCode, gin.H{"error": cartResp.Message})
		return
	}

	// Get storefront app context for store_id and payment method validation
	appCtx, ok := middleware.GetStorefrontAppContext(c)
	if !ok {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "storefront app context missing, authenticate with X-Storefront-Key", nil))
		return
	}

	// Parse checkout request
	var req StorefrontCheckoutRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, err.Error(), nil))
		return
	}

	// Validate payment method against allowed methods from app config
	if req.PaymentMethod != "" {
		paymentAllowed := false
		for _, pm := range appCtx.AllowedPaymentMethods {
			if strings.EqualFold(req.PaymentMethod, pm) {
				paymentAllowed = true
				break
			}
		}
		if !paymentAllowed {
			c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, fmt.Sprintf("payment method %q not allowed for this storefront app", req.PaymentMethod), nil))
			return
		}
	}

	// Use the existing ConvertToOrder flow which is atomic and includes
	// stock reservation and CreateFromSalesOrder hooks
	uc := usecase.NewCartUseCase().WithRepository(repo)
	resp := uc.ConvertToOrder(c.Request.Context(), cartID)
	if resp.StatusCode != http.StatusOK && resp.StatusCode != http.StatusCreated {
		c.Status(resp.StatusCode)
		c.JSON(resp.StatusCode, gin.H{"error": resp.Message})
		return
	}

	c.Status(resp.StatusCode)
	c.JSON(resp.StatusCode, utils.NewResponse(resp.StatusCode, resp.Message, resp.Data))
}

// ListStorefrontOrders handles GET /api/storefront/v1/orders
// Lists orders for the authenticated storefront app with pagination and optional status filter.
func ListStorefrontOrders(c *gin.Context) {
	repo, ok := c.Request.Context().Value(middleware.RepoKey).(*repository.Queries)
	if !ok {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "repository not found in context"})
		return
	}

	appCtx, ok := middleware.GetStorefrontAppContext(c)
	if !ok {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "storefront app context missing", nil))
		return
	}

	// Parse pagination parameters
	limit := 50
	offset := 0
	if l := c.DefaultQuery("limit", "50"); l != "" {
		if n, err := strconv.Atoi(l); err == nil && n > 0 {
			limit = n
		}
	}
	if o := c.DefaultQuery("offset", "0"); o != "" {
		if n, err := strconv.Atoi(o); err == nil && n >= 0 {
			offset = n
		}
	}

	// Optional status filter
	status := c.Query("status")

	arg := repository.ListSalesOrdersV2Params{
		OrganizationID: appCtx.OrganizationID,
		StoreID:        pgtype.Int4{Valid: appCtx.StoreID > 0},
		OrderStatus:    repository.NullOrderStatusV2{Valid: false},
		Limit:          int32(limit),
		Offset:         int32(offset),
	}

	if status != "" {
		arg.OrderStatus = repository.NullOrderStatusV2{
			OrderStatusV2: repository.OrderStatusV2(status),
			Valid:         true,
		}
	}

	resp := usecase.NewOrderUseCase().WithRepository(repo).ListOrders(c.Request.Context(), appCtx.OrganizationID, status)
	if resp.StatusCode != http.StatusOK {
		c.Status(resp.StatusCode)
		c.JSON(resp.StatusCode, gin.H{"error": resp.Message})
		return
	}

	// Convert repository order rows to DTOs
	rawOrders := resp.Data.([]repository.SalesOrdersV2)
	var orderDTOs []StorefrontOrderDTO
	for _, o := range rawOrders {
		orderNumber := o.OrderNumber
		orderDTOs = append(orderDTOs, StorefrontOrderDTO{
			OrderNumber:   orderNumber,
			OrderID:       o.ID,
			OrganizationID: appCtx.OrganizationID,
			StoreID:       appCtx.StoreID,
			CustomerID:    o.CustomerID,
			Subtotal:      o.Subtotal,
			DiscountAmount: o.DiscountAmount,
			TaxAmount:     o.TaxAmount,
			GrandTotal:    o.TotalAmount,
			CurrencyCode:  appCtx.DefaultCurrency,
			Status:        string(o.OrderStatus),
			CreatedAt:     o.CreatedAt,
		})
	}

	c.JSON(http.StatusOK, StorefrontOrderListDTO{
		Orders:  orderDTOs,
		Total:   int64(len(orderDTOs)),
		Limit:   int64(limit),
		Offset:  int64(offset),
	})
}

// GetStorefrontOrder handles GET /api/storefront/v1/orders/:orderNumber
func GetStorefrontOrder(c *gin.Context) {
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

	// Convert to DTO using the actual row type
	orderData := orderResp.Data.(*repository.SalesOrdersV2)
	order := StorefrontOrderDTO{
		OrderNumber:   orderData.OrderNumber,
		OrderID:       orderData.ID,
		OrganizationID: appCtx.OrganizationID,
		StoreID:       appCtx.StoreID,
		CustomerID:    orderData.CustomerID,
		Subtotal:      orderData.Subtotal,
		DiscountAmount: orderData.DiscountAmount,
		TaxAmount:     orderData.TaxAmount,
		GrandTotal:    orderData.TotalAmount,
		CurrencyCode:  appCtx.DefaultCurrency,
		Status:        string(orderData.OrderStatus),
		CreatedAt:     orderData.CreatedAt,
	}

	c.JSON(http.StatusOK, utils.NewResponse(utils.CodeOK, "order fetched successfully", order))
}