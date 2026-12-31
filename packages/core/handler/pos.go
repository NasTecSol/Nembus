package handler

import (
	"encoding/json"
	"net/http"
	"strconv"
	"time"

	"github.com/NasTecSol/nembus-core/middleware"
	"github.com/NasTecSol/nembus-core/repository"
	"github.com/NasTecSol/nembus-core/usecase"
	"github.com/NasTecSol/nembus-core/utils"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

// PosHandler holds the POS and POS payment use cases.
type PosHandler struct {
	useCase        *usecase.PosUseCase
	paymentUseCase *usecase.PosPaymentUseCase
	zatcaConfig    *usecase.ZatcaConfig
	zatcaReporter  OrderZatcaReporter
}

// NewPosHandler creates a new POS handler.
func NewPosHandler(uc *usecase.PosUseCase, paymentUC *usecase.PosPaymentUseCase) *PosHandler {
	return &PosHandler{useCase: uc, paymentUseCase: paymentUC}
}

func (h *PosHandler) SetZatcaConfig(cfg *usecase.ZatcaConfig) {
	h.zatcaConfig = cfg
}
func (h *PosHandler) SetZatcaReporter(reporter OrderZatcaReporter) { h.zatcaReporter = reporter }

func (h *PosHandler) getRepositoryFromContext(c *gin.Context) *repository.Queries {
	repo, ok := c.Request.Context().Value(middleware.RepoKey).(*repository.Queries)
	if !ok {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "repository not found in context"})
		c.Abort()
		return nil
	}
	return repo
}

// ListProducts handles GET /api/pos/stores/:store_id/products
// @Summary      List POS products for store
// @Description  Returns products with stock for a store (categories, prices, barcode). Optional filters: category_id, search_term, include_out_of_stock, page, limit, page_size, offset.
// @Tags         pos
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        x-tenant-id           header    string  true   "Tenant identifier"
// @Param        Authorization         header    string  true   "Bearer token"
// @Param        store_id              path      int     true   "Store ID"
// @Param        category_id           query     int     false  "Filter by category ID"
// @Param        search_term           query     string  false  "Filter by name, SKU, or barcode"
// @Param        include_out_of_stock  query     bool    false  "Include out-of-stock products (default false)"
// @Param        page                  query     int     false  "Page number (1-based, default 1)"
// @Param        limit                 query     int     false  "Number of records per page"
// @Param        page_size             query     int     false  "Alternative alias for limit"
// @Param        offset                query     int     false  "Number of records to skip"
// @Success      200                   {object}  SuccessResponse
// @Failure      400                   {object}  ErrorResponse
// @Failure      401                   {object}  ErrorResponse
// @Failure      404                   {object}  ErrorResponse
// @Failure      500                   {object}  ErrorResponse
// @Router       /api/pos/stores/{store_id}/products [get]
func (h *PosHandler) ListProducts(c *gin.Context) {
	repo := h.getRepositoryFromContext(c)
	if repo == nil {
		return
	}
	h.useCase.SetRepository(repo)

	storeID, err := strconv.ParseInt(c.Param("store_id"), 10, 32)
	if err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid store_id", nil))
		return
	}

	var categoryID *int32
	if s := c.Query("category_id"); s != "" {
		id, err := strconv.ParseInt(s, 10, 32)
		if err != nil {
			c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid category_id", nil))
			return
		}
		catID := int32(id)
		categoryID = &catID
	}
	var searchTerm *string
	if s := c.Query("search_term"); s != "" {
		searchTerm = &s
	}
	includeOutOfStock := c.Query("include_out_of_stock") == "true" || c.Query("include_out_of_stock") == "1"

	var limit *int32
	if s := c.Query("limit"); s != "" {
		if l, err := strconv.ParseInt(s, 10, 32); err == nil && l > 0 {
			val := int32(l)
			limit = &val
		}
	} else if s := c.Query("page_size"); s != "" {
		if l, err := strconv.ParseInt(s, 10, 32); err == nil && l > 0 {
			val := int32(l)
			limit = &val
		}
	}

	var offset *int32
	if s := c.Query("offset"); s != "" {
		if o, err := strconv.ParseInt(s, 10, 32); err == nil && o >= 0 {
			val := int32(o)
			offset = &val
		}
	} else if s := c.Query("page"); s != "" {
		if p, err := strconv.ParseInt(s, 10, 32); err == nil && p > 0 {
			pageSize := int32(20)
			if limit != nil && *limit > 0 {
				pageSize = *limit
			}
			val := int32((p - 1) * int64(pageSize))
			offset = &val
			if limit == nil {
				limit = &pageSize
			}
		}
	}

	resp := h.useCase.ListProductsForStore(c.Request.Context(), int32(storeID), categoryID, searchTerm, includeOutOfStock, limit, offset)
	c.JSON(resp.StatusCode, resp)
}

// GetProductsByCategory handles GET /api/pos/stores/:store_id/products/category/:category_id
// @Summary      Get POS products by category
// @Description  Returns products in a category (and optionally subcategories) for a store, with stock and pricing.
// @Tags         pos
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        x-tenant-id            header    string  true   "Tenant identifier"
// @Param        Authorization          header    string  true   "Bearer token"
// @Param        store_id               path      int     true   "Store ID"
// @Param        category_id            path      int     true   "Category ID"
// @Param        include_subcategories  query     bool    false  "Include subcategories (default true)"
// @Success      200                    {object}  SuccessResponse
// @Failure      400                    {object}  ErrorResponse
// @Failure      401                    {object}  ErrorResponse
// @Failure      404                    {object}  ErrorResponse
// @Failure      500                    {object}  ErrorResponse
// @Router       /api/pos/stores/{store_id}/products/category/{category_id} [get]
func (h *PosHandler) GetProductsByCategory(c *gin.Context) {
	repo := h.getRepositoryFromContext(c)
	if repo == nil {
		return
	}
	h.useCase.SetRepository(repo)

	storeID, err := strconv.ParseInt(c.Param("store_id"), 10, 32)
	if err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid store_id", nil))
		return
	}
	categoryID, err := strconv.ParseInt(c.Param("category_id"), 10, 32)
	if err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid category_id", nil))
		return
	}
	includeSubcategories := c.Query("include_subcategories") != "false" && c.Query("include_subcategories") != "0"

	resp := h.useCase.GetProductsByCategory(c.Request.Context(), int32(storeID), int32(categoryID), includeSubcategories)
	c.JSON(resp.StatusCode, resp)
}

// SearchProduct handles GET /api/pos/stores/:store_id/products/search
// @Summary      Search POS product by barcode, ID, or name
// @Description  Searches by barcode (exact), product ID (exact), or name/SKU (fuzzy). Returns single product or list of matches.
// @Tags         pos
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        x-tenant-id   header    string  true   "Tenant identifier"
// @Param        Authorization header    string  true   "Bearer token"
// @Param        store_id      path      int     true   "Store ID"
// @Param        q             query     string  true   "Search term (barcode, product ID, or name/SKU)"
// @Param        limit         query     int     false  "Max results (default 50)"
// @Success      200           {object}  SuccessResponse
// @Failure      400           {object}  ErrorResponse
// @Failure      401           {object}  ErrorResponse
// @Failure      404           {object}  ErrorResponse
// @Failure      500           {object}  ErrorResponse
// @Router       /api/pos/stores/{store_id}/products/search [get]
func (h *PosHandler) SearchProduct(c *gin.Context) {
	repo := h.getRepositoryFromContext(c)
	if repo == nil {
		return
	}
	h.useCase.SetRepository(repo)

	storeID, err := strconv.ParseInt(c.Param("store_id"), 10, 32)
	if err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid store_id", nil))
		return
	}
	q := c.Query("q")
	if q == "" {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "query parameter 'q' required", nil))
		return
	}
	limit := int32(50)
	if s := c.Query("limit"); s != "" {
		if n, err := strconv.ParseInt(s, 10, 32); err == nil && n > 0 {
			limit = int32(n)
		}
	}

	resp := h.useCase.SearchProduct(c.Request.Context(), int32(storeID), q, limit)
	c.JSON(resp.StatusCode, resp)
}

// GetCategories handles GET /api/pos/categories
// @Summary      Get POS categories
// @Description  Returns POS categories with product counts
// @Tags         pos
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        x-tenant-id   header    string  true   "Tenant identifier"
// @Param        Authorization header    string  true   "Bearer token"
// @Success      200           {object}  SuccessResponse
// @Failure      401           {object}  ErrorResponse
// @Failure      500           {object}  ErrorResponse
// @Router       /api/pos/categories [get]
func (h *PosHandler) GetCategories(c *gin.Context) {
	repo := h.getRepositoryFromContext(c)
	if repo == nil {
		return
	}
	h.useCase.SetRepository(repo)

	resp := h.useCase.GetCategories(c.Request.Context())
	c.JSON(resp.StatusCode, resp)
}

// AddProduct handles POST /api/pos/products
// @Summary      Add POS product
// @Description  Creates a product with optional barcode and retail price
// @Tags         pos
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        x-tenant-id   header    string  true   "Tenant identifier"
// @Param        Authorization header    string  true   "Bearer token"
// @Param        body          body      AddProductRequest true "Product payload"
// @Success      201           {object}  SuccessResponse
// @Failure      400           {object}  ErrorResponse
// @Failure      401           {object}  ErrorResponse
// @Failure      500           {object}  ErrorResponse
// @Router       /api/pos/products [post]
func (h *PosHandler) AddProduct(c *gin.Context) {
	repo := h.getRepositoryFromContext(c)
	if repo == nil {
		return
	}
	h.useCase.SetRepository(repo)

	var req AddProductRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, err.Error(), nil))
		return
	}

	input := &usecase.PosAddProductInput{
		OrganizationID:       req.OrganizationID,
		SKU:                  req.SKU,
		Name:                 req.Name,
		Description:          req.Description,
		CategoryID:           req.CategoryID,
		BrandID:              req.BrandID,
		BaseUomID:            req.BaseUomID,
		ProductType:          req.ProductType,
		TaxCategoryID:        req.TaxCategoryID,
		IsSerialized:         req.IsSerialized,
		IsBatchManaged:       req.IsBatchManaged,
		IsActive:             req.IsActive,
		IsSellable:           req.IsSellable,
		IsPurchasable:        req.IsPurchasable,
		AllowDecimalQuantity: req.AllowDecimalQuantity,
		TrackInventory:       req.TrackInventory,
		Barcode:              req.Barcode,
		RetailPrice:          req.RetailPrice,
		CostPrice:            req.CostPrice,
	}

	resp := h.useCase.AddProduct(c.Request.Context(), input)
	c.JSON(resp.StatusCode, resp)
}

// AddPaymentToTransactionRequest captures payment from terminal/mobile clients.
// Metadata can hold gateway response: gateway_txn_id, masked_card, auth_code for auditing.
type AddPaymentToTransactionRequest struct {
	TransactionID   uuid.UUID   `json:"transaction_id"`
	PaymentMethod   string      `json:"payment_method"`
	PaymentGateway  string      `json:"payment_gateway"`
	Amount          string      `json:"amount"`
	ReferenceNumber string      `json:"reference_number"`
	Metadata        interface{} `json:"metadata"` // Gateway payload: e.g. {"gateway_txn_id":"...","masked_card":"****1234","auth_code":"ABC123"}
}

// CreatePosTransactionLineRequest represents a POS transaction line payload.
type CreatePosTransactionLineRequest struct {
	LineNumber       *int32      `json:"line_number"`
	ProductID        int32       `json:"product_id" binding:"required"`
	ProductVariantID *int32      `json:"product_variant_id"`
	SerialNumber     *string     `json:"serial_number"`
	BatchNumber      *string     `json:"batch_number"`
	Quantity         string      `json:"quantity" binding:"required"`
	UomID            *int32      `json:"uom_id"`
	UnitPrice        string      `json:"unit_price" binding:"required"`
	DiscountAmount   string      `json:"discount_amount"`
	TaxAmount        string      `json:"tax_amount"`
	Subtotal         string      `json:"subtotal"`
	LineTotal        string      `json:"line_total" binding:"required"`
	CostPrice        string      `json:"cost_price"`
	Metadata         interface{} `json:"metadata"`
}

// CreatePosTransactionRequest represents a POS transaction payload.
type CreatePosTransactionRequest struct {
	TransactionNumber string                            `json:"transaction_number"`
	StoreID           int32                             `json:"store_id" binding:"required"`
	PosTerminalID     int32                             `json:"pos_terminal_id" binding:"required"`
	TerminalCode      string                            `json:"terminal_code,omitempty"`
	CashierSessionID  uuid.UUID                         `json:"cashier_session_id" binding:"required"`
	CashierID         int32                             `json:"cashier_id" binding:"required"`
	CustomerID        *uuid.UUID                        `json:"customer_id"`
	PriceListID       *int32                            `json:"price_list_id"`
	TransactionType   *string                           `json:"transaction_type"`
	TransactionDate   *string                           `json:"transaction_date"` // RFC3339 (optional)
	Subtotal          string                            `json:"subtotal" binding:"required"`
	TaxAmount         string                            `json:"tax_amount"`
	DiscountAmount    string                            `json:"discount_amount"`
	TotalAmount       string                            `json:"total_amount" binding:"required"`
	TotalCost         string                            `json:"total_cost"`
	Status            *string                           `json:"status"`
	Metadata          interface{}                       `json:"metadata"`
	Lines             []CreatePosTransactionLineRequest `json:"lines" binding:"required,min=1"`
}

// CreateTransaction handles POST /api/pos/transactions
// @Summary      Create POS transaction
// @Description  Creates a POS transaction and linked sales order, then automatically attempts ZATCA reporting when enabled and the device is ready. Inspect the top-level zatca.reported result; manual order submit remains available for retry.
// @Tags         pos
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        x-tenant-id   header    string  true  "Tenant identifier"
// @Param        Authorization header    string  true  "Bearer token"
// @Param        body          body      CreatePosTransactionRequest true "Transaction payload"
// @Success      201           {object}  SuccessResponse
// @Failure      400           {object}  ErrorResponse
// @Failure      401           {object}  ErrorResponse
// @Failure      500           {object}  ErrorResponse
// @Router       /api/pos/transactions [post]
func (h *PosHandler) CreateTransaction(c *gin.Context) {
	repo := h.getRepositoryFromContext(c)
	if repo == nil {
		return
	}
	// Checkout and signing must use the same request's tenant database.
	checkoutUC := usecase.NewPosUseCase()
	checkoutUC.SetRepository(repo)
	if h.zatcaConfig != nil {
		zatcaUC := usecase.NewZatcaUseCase(h.zatcaConfig)
		zatcaUC.SetRepository(repo)
		checkoutUC.SetZatcaUseCase(zatcaUC)
	}

	var req CreatePosTransactionRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, err.Error(), nil))
		return
	}

	subtotal, err := repo.ParseNumeric(c.Request.Context(), req.Subtotal)
	if err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid subtotal format", nil))
		return
	}
	taxAmount, err := repo.ParseNumeric(c.Request.Context(), coalesceEmpty(req.TaxAmount, "0"))
	if err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid tax_amount format", nil))
		return
	}
	discountAmount, err := repo.ParseNumeric(c.Request.Context(), coalesceEmpty(req.DiscountAmount, "0"))
	if err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid discount_amount format", nil))
		return
	}
	totalAmount, err := repo.ParseNumeric(c.Request.Context(), req.TotalAmount)
	if err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid total_amount format", nil))
		return
	}
	totalCost, err := repo.ParseNumeric(c.Request.Context(), coalesceEmpty(req.TotalCost, "0"))
	if err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid total_cost format", nil))
		return
	}

	metadataJSON, _ := json.Marshal(req.Metadata)
	if metadataJSON == nil {
		metadataJSON = []byte("{}")
	}

	var transactionDate *time.Time
	if req.TransactionDate != nil && *req.TransactionDate != "" {
		parsed, parseErr := time.Parse(time.RFC3339, *req.TransactionDate)
		if parseErr != nil {
			c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "transaction_date must be RFC3339", nil))
			return
		}
		transactionDate = &parsed
	}

	lines := make([]usecase.PosCreateTransactionLineInput, 0, len(req.Lines))
	for idx, line := range req.Lines {
		qty, err := repo.ParseNumeric(c.Request.Context(), line.Quantity)
		if err != nil {
			c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid quantity format at line "+strconv.Itoa(idx+1), nil))
			return
		}
		unitPrice, err := repo.ParseNumeric(c.Request.Context(), line.UnitPrice)
		if err != nil {
			c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid unit_price format at line "+strconv.Itoa(idx+1), nil))
			return
		}
		lineDiscount, err := repo.ParseNumeric(c.Request.Context(), coalesceEmpty(line.DiscountAmount, "0"))
		if err != nil {
			c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid discount_amount format at line "+strconv.Itoa(idx+1), nil))
			return
		}
		lineTax, err := repo.ParseNumeric(c.Request.Context(), coalesceEmpty(line.TaxAmount, "0"))
		if err != nil {
			c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid tax_amount format at line "+strconv.Itoa(idx+1), nil))
			return
		}
		lineSubtotal, err := repo.ParseNumeric(c.Request.Context(), coalesceEmpty(line.Subtotal, line.LineTotal))
		if err != nil {
			c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid subtotal format at line "+strconv.Itoa(idx+1), nil))
			return
		}
		lineTotal, err := repo.ParseNumeric(c.Request.Context(), line.LineTotal)
		if err != nil {
			c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid line_total format at line "+strconv.Itoa(idx+1), nil))
			return
		}
		costPrice, err := repo.ParseNumeric(c.Request.Context(), coalesceEmpty(line.CostPrice, "0"))
		if err != nil {
			c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid cost_price format at line "+strconv.Itoa(idx+1), nil))
			return
		}

		lineMeta, _ := json.Marshal(line.Metadata)
		if lineMeta == nil {
			lineMeta = []byte("{}")
		}

		lines = append(lines, usecase.PosCreateTransactionLineInput{
			LineNumber:       line.LineNumber,
			ProductID:        line.ProductID,
			ProductVariantID: line.ProductVariantID,
			SerialNumber:     line.SerialNumber,
			BatchNumber:      line.BatchNumber,
			Quantity:         qty,
			UomID:            line.UomID,
			UnitPrice:        unitPrice,
			DiscountAmount:   lineDiscount,
			TaxAmount:        lineTax,
			Subtotal:         lineSubtotal,
			LineTotal:        lineTotal,
			CostPrice:        costPrice,
			Metadata:         lineMeta,
		})
	}

	input := &usecase.PosCreateTransactionInput{
		TransactionNumber: req.TransactionNumber,
		StoreID:           req.StoreID,
		PosTerminalID:     req.PosTerminalID,
		TerminalCode:      req.TerminalCode,
		CashierSessionID:  req.CashierSessionID,
		CashierID:         req.CashierID,
		CustomerID:        req.CustomerID,
		PriceListID:       req.PriceListID,
		TransactionType:   req.TransactionType,
		TransactionDate:   transactionDate,
		Subtotal:          subtotal,
		TaxAmount:         taxAmount,
		DiscountAmount:    discountAmount,
		TotalAmount:       totalAmount,
		TotalCost:         totalCost,
		Status:            req.Status,
		Metadata:          metadataJSON,
		Lines:             lines,
	}

	resp := checkoutUC.CreateTransaction(c.Request.Context(), input)
	if h.zatcaReporter != nil && resp.StatusCode >= 200 && resp.StatusCode < 300 {
		if data, ok := resp.Data.(usecase.CreateTransactionOutput); ok && data.SalesOrderID.Valid && data.ZatcaError == "" {
			orderID := uuid.UUID(data.SalesOrderID.Bytes)
			c.JSON(resp.StatusCode, gin.H{"statusCode": resp.StatusCode, "message": resp.Message, "data": resp.Data, "zatca": autoReportSalesOrder(c.Request.Context(), h.zatcaReporter, orderID)})
			return
		}
	}
	c.JSON(resp.StatusCode, resp)
}

// ProcessPayment handles POST /api/pos/payments
// @Summary      Process a POS payment
// @Description  Records a payment for a transaction and updates drawer balance
// @Tags         pos
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        x-tenant-id   header    string  true   "Tenant identifier"
// @Param        Authorization header    string  true   "Bearer token"
// @Param        body          body      AddPaymentToTransactionRequest true "Payment payload"
// @Success      200           {object}  SuccessResponse
// @Failure      400           {object}  ErrorResponse
// @Failure      401           {object}  ErrorResponse
// @Failure      500           {object}  ErrorResponse
// @Router       /api/pos/payments [post]
func (h *PosHandler) ProcessPayment(c *gin.Context) {
	repo := h.getRepositoryFromContext(c)
	if repo == nil {
		return
	}
	h.paymentUseCase.SetRepository(repo)

	var req AddPaymentToTransactionRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, err.Error(), nil))
		return
	}

	amount, err := repo.ParseNumeric(c.Request.Context(), req.Amount)
	if err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid amount format", nil))
		return
	}

	metadataJSON, _ := json.Marshal(req.Metadata)
	if metadataJSON == nil {
		metadataJSON = []byte("{}")
	}
	var refNum *string
	if req.ReferenceNumber != "" {
		refNum = &req.ReferenceNumber
	}
	var gateway *string
	if req.PaymentGateway != "" {
		gateway = &req.PaymentGateway
	}
	input := &usecase.CreatePosPaymentInput{
		TransactionID:   req.TransactionID,
		PaymentMethod:   req.PaymentMethod,
		PaymentGateway:  gateway,
		Amount:          amount,
		ReferenceNumber: refNum,
		Metadata:        metadataJSON,
	}
	resp := h.paymentUseCase.CreatePayment(c.Request.Context(), input)
	c.JSON(resp.StatusCode, resp)
}

// ListTodayTransactions handles GET /api/pos/stores/:store_id/transactions
// @Summary      List POS transactions for a store
// @Description  Returns POS transactions for a store with pagination and optional date range filters
// @Tags         pos
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        x-tenant-id   header    string  true   "Tenant identifier"
// @Param        Authorization header    string  true   "Bearer token"
// @Param        store_id      path      int     true   "Store ID"
// @Param        page          query     int     false  "Page number" default(1)
// @Param        limit         query     int     false  "Number of records per page" default(50)
// @Param        from_date     query     string  false  "Start date (YYYY-MM-DD or RFC 3339)"
// @Param        to_date       query     string  false  "End date (YYYY-MM-DD or RFC 3339)"
// @Success      200           {object}  SuccessResponse
// @Failure      400           {object}  ErrorResponse
// @Failure      401           {object}  ErrorResponse
// @Failure      500           {object}  ErrorResponse
// @Router       /api/pos/stores/{store_id}/transactions [get]
func (h *PosHandler) ListTodayTransactions(c *gin.Context) {
	repo := h.getRepositoryFromContext(c)
	if repo == nil {
		return
	}
	h.useCase.SetRepository(repo)
	storeID, err := strconv.ParseInt(c.Param("store_id"), 10, 32)
	if err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid store_id", nil))
		return
	}

	pageStr := c.DefaultQuery("page", "1")
	limitStr := c.DefaultQuery("limit", "50")
	page, _ := strconv.ParseInt(pageStr, 10, 32)
	limit, _ := strconv.ParseInt(limitStr, 10, 32)

	var fromDate, toDate *time.Time
	if fromStr := c.Query("from_date"); fromStr != "" {
		parsed, err := parsePosTransactionDate(fromStr, false)
		if err != nil {
			c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid from_date; use YYYY-MM-DD or RFC 3339", nil))
			return
		}
		fromDate = &parsed
	}
	if toStr := c.Query("to_date"); toStr != "" {
		parsed, err := parsePosTransactionDate(toStr, true)
		if err != nil {
			c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid to_date; use YYYY-MM-DD or RFC 3339", nil))
			return
		}
		toDate = &parsed
	}
	if fromDate != nil && toDate != nil && fromDate.After(*toDate) {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "from_date must be before or equal to to_date", nil))
		return
	}

	resp := h.useCase.ListTodaysTransactions(c.Request.Context(), int32(storeID), int32(page), int32(limit), fromDate, toDate)
	c.JSON(resp.StatusCode, resp)
}

func parsePosTransactionDate(value string, endOfDay bool) (time.Time, error) {
	if parsed, err := time.Parse(time.RFC3339, value); err == nil {
		return parsed, nil
	}
	parsed, err := time.Parse("2006-01-02", value)
	if err != nil {
		return time.Time{}, err
	}
	if endOfDay {
		parsed = parsed.Add(24*time.Hour - time.Microsecond)
	}
	return parsed, nil
}

// ListUnpostedTransactionsForSAP handles GET /api/pos/stores/:store_id/transactions/unposted
func (h *PosHandler) ListUnpostedTransactionsForSAP(c *gin.Context) {
	repo := h.getRepositoryFromContext(c)
	if repo == nil {
		return
	}
	h.useCase.SetRepository(repo)
	storeID, err := strconv.ParseInt(c.Param("store_id"), 10, 32)
	if err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid store_id", nil))
		return
	}
	approvedOnly := c.Query("approved_only") == "true" || c.Query("approved_only") == "1"
	limit, _ := strconv.ParseInt(c.DefaultQuery("limit", "50"), 10, 32)
	resp := h.useCase.ListUnpostedTransactionsForSAP(c.Request.Context(), int32(storeID), approvedOnly, int32(limit))
	c.JSON(resp.StatusCode, resp)
}

// MarkTransactionSAPSynced handles POST /api/pos/transactions/:id/sap-sync
func (h *PosHandler) MarkTransactionSAPSynced(c *gin.Context) {
	repo := h.getRepositoryFromContext(c)
	if repo == nil {
		return
	}
	h.useCase.SetRepository(repo)
	id, err := uuid.Parse(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid transaction id", nil))
		return
	}
	var req struct {
		SAPDocEntry int `json:"sap_doc_entry"`
		SAPDocNum   int `json:"sap_doc_num"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, err.Error(), nil))
		return
	}
	resp := h.useCase.MarkTransactionSAPSynced(c.Request.Context(), id, req.SAPDocEntry, req.SAPDocNum)
	c.JSON(resp.StatusCode, resp)
}

func coalesceEmpty(s, fallback string) string {
	if s == "" {
		return fallback
	}
	return s
}

// ListTransactionsByCashierSession handles GET /api/pos/transactions/by-cashier-session
// @Summary      List POS transactions by cashier session
// @Description  Returns POS transactions for a cashier and session with optional date range and pagination
// @Tags         pos
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        x-tenant-id         header    string  true   "Tenant identifier"
// @Param        Authorization       header    string  true   "Bearer token"
// @Param        cashier_id          query     int     false  "Cashier ID"
// @Param        cashier_session_id  query     string  false  "Cashier Session ID (UUID)"
// @Param        start_date          query     string  false  "Start date (RFC3339)"
// @Param        end_date            query     string  false  "End date (RFC3339, exclusive)"
// @Param        page                query     int     false  "Page number" default(1)
// @Param        limit               query     int     false  "Number of records per page" default(50)
// @Success      200                 {object}  SuccessResponse
// @Failure      400                 {object}  ErrorResponse
// @Failure      401                 {object}  ErrorResponse
// @Failure      500                 {object}  ErrorResponse
// @Router       /api/pos/transactions/by-cashier-session [get]
func (h *PosHandler) ListTransactionsByCashierSession(c *gin.Context) {
	repo := h.getRepositoryFromContext(c)
	if repo == nil {
		return
	}
	h.useCase.SetRepository(repo)

	var cashierID *int32
	if s := c.Query("cashier_id"); s != "" {
		id, err := strconv.ParseInt(s, 10, 32)
		if err != nil {
			c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid cashier_id", nil))
			return
		}
		val := int32(id)
		cashierID = &val
	}

	var cashierSessionID *uuid.UUID
	if s := c.Query("cashier_session_id"); s != "" {
		id, err := uuid.Parse(s)
		if err != nil {
			c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid cashier_session_id", nil))
			return
		}
		cashierSessionID = &id
	}

	var startDate *time.Time
	if s := c.Query("start_date"); s != "" {
		parsed, err := time.Parse(time.RFC3339, s)
		if err != nil {
			c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "start_date must be RFC3339", nil))
			return
		}
		startDate = &parsed
	}
	var endDate *time.Time
	if s := c.Query("end_date"); s != "" {
		parsed, err := time.Parse(time.RFC3339, s)
		if err != nil {
			c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "end_date must be RFC3339", nil))
			return
		}
		if parsed.Hour() == 0 && parsed.Minute() == 0 && parsed.Second() == 0 && parsed.Nanosecond() == 0 {
			parsed = parsed.Add(24*time.Hour - time.Nanosecond)
		}
		endDate = &parsed
	}

	pageStr := c.DefaultQuery("page", "1")
	limitStr := c.DefaultQuery("limit", "50")
	page, _ := strconv.ParseInt(pageStr, 10, 32)
	limit, _ := strconv.ParseInt(limitStr, 10, 32)

	resp := h.useCase.ListTransactionsByCashierSession(
		c.Request.Context(),
		cashierID,
		cashierSessionID,
		startDate,
		endDate,
		int32(page),
		int32(limit),
	)
	c.JSON(resp.StatusCode, resp)
}

// ListTransactionsByCustomer handles GET /api/pos/transactions/customer/:customer_id
// @Summary      List POS transactions by customer ID
// @Description  Returns POS transactions for a specific customer with optional pagination
// @Tags         pos
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        x-tenant-id   header    string  true   "Tenant identifier"
// @Param        Authorization header    string  true   "Bearer token"
// @Param        customer_id   path      string  true   "Customer ID (UUID)"
// @Param        page          query     int     false  "Page number" default(1)
// @Param        limit         query     int     false  "Number of records per page" default(50)
// @Success      200           {object}  SuccessResponse
// @Failure      400           {object}  ErrorResponse
// @Failure      401           {object}  ErrorResponse
// @Failure      500           {object}  ErrorResponse
// @Router       /api/pos/transactions/customer/{customer_id} [get]
func (h *PosHandler) ListTransactionsByCustomer(c *gin.Context) {
	repo := h.getRepositoryFromContext(c)
	if repo == nil {
		return
	}
	h.useCase.SetRepository(repo)

	customerID, err := uuid.Parse(c.Param("customer_id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid customer_id", nil))
		return
	}

	pageStr := c.DefaultQuery("page", "1")
	limitStr := c.DefaultQuery("limit", "50")
	page, _ := strconv.ParseInt(pageStr, 10, 32)
	limit, _ := strconv.ParseInt(limitStr, 10, 32)

	resp := h.useCase.ListTransactionsByCustomer(c.Request.Context(), customerID, int32(page), int32(limit))
	c.JSON(resp.StatusCode, resp)
}

// ListTransactionsByTerminal handles GET /api/pos/transactions/terminal/:terminal_id and GET /api/pos/terminals/:id/transactions
// @Summary      List POS transactions by terminal ID
// @Description  Returns POS transactions for a specific terminal with optional pagination, date range, and status filters
// @Tags         pos
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        x-tenant-id   header    string  true   "Tenant identifier"
// @Param        Authorization header    string  true   "Bearer token"
// @Param        terminal_id   path      int     true   "Terminal ID"
// @Param        page          query     int     false  "Page number" default(1)
// @Param        limit         query     int     false  "Number of records per page" default(50)
// @Param        from_date     query     string  false  "From date (ISO 8601 / RFC 3339)"
// @Param        to_date       query     string  false  "To date (ISO 8601 / RFC 3339)"
// @Param        status        query     string  false  "Transaction status (e.g. completed, voided)"
// @Success      200           {object}  SuccessResponse
// @Failure      400           {object}  ErrorResponse
// @Failure      401           {object}  ErrorResponse
// @Failure      500           {object}  ErrorResponse
// @Router       /api/pos/transactions/terminal/{terminal_id} [get]
func (h *PosHandler) ListTransactionsByTerminal(c *gin.Context) {
	repo := h.getRepositoryFromContext(c)
	if repo == nil {
		return
	}
	h.useCase.SetRepository(repo)

	termIDStr := c.Param("terminal_id")
	if termIDStr == "" {
		termIDStr = c.Param("id")
	}
	terminalID, err := strconv.ParseInt(termIDStr, 10, 32)
	if err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid terminal_id", nil))
		return
	}

	pageStr := c.DefaultQuery("page", "1")
	limitStr := c.DefaultQuery("limit", "50")
	page, _ := strconv.ParseInt(pageStr, 10, 32)
	limit, _ := strconv.ParseInt(limitStr, 10, 32)

	var fromDatePtr, toDatePtr *time.Time
	if fromStr := c.Query("from_date"); fromStr != "" {
		if t, err := time.Parse(time.RFC3339, fromStr); err == nil {
			fromDatePtr = &t
		} else if t, err := time.Parse("2006-01-02", fromStr); err == nil {
			fromDatePtr = &t
		}
	}
	if toStr := c.Query("to_date"); toStr != "" {
		if t, err := time.Parse(time.RFC3339, toStr); err == nil {
			toDatePtr = &t
		} else if t, err := time.Parse("2006-01-02 15:04:05", toStr); err == nil {
			toDatePtr = &t
		} else if t, err := time.Parse("2006-01-02", toStr); err == nil {
			t = t.Add(23*time.Hour + 59*time.Minute + 59*time.Second)
			toDatePtr = &t
		}
	}

	status := c.Query("status")

	resp := h.useCase.ListTransactionsByTerminal(c.Request.Context(), int32(terminalID), int32(page), int32(limit), fromDatePtr, toDatePtr, status)
	c.JSON(resp.StatusCode, resp)
}

// GetTransaction handles GET /api/pos/transactions/:id
// @Summary      Get POS transaction
// @Description  Returns a single POS transaction by ID
// @Tags         pos
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        x-tenant-id   header    string  true  "Tenant identifier"
// @Param        Authorization header    string  true  "Bearer token"
// @Param        id            path      int     true  "Transaction ID"
// @Success      200           {object}  SuccessResponse
// @Failure      400           {object}  ErrorResponse
// @Failure      401           {object}  ErrorResponse
// @Failure      404           {object}  ErrorResponse
// @Failure      500           {object}  ErrorResponse
// @Router       /api/pos/transactions/{id} [get]
func (h *PosHandler) GetTransaction(c *gin.Context) {
	repo := h.getRepositoryFromContext(c)
	if repo == nil {
		return
	}
	h.useCase.SetRepository(repo)
	txID, ok := parseUUIDParam(c, "id")
	if !ok {
		return
	}
	resp := h.useCase.GetTransaction(c.Request.Context(), txID)
	c.JSON(resp.StatusCode, resp)
}

// GetTransactionFull handles GET /api/pos/transactions/:id/full
// @Summary      Get POS transaction with lines
// @Description  Returns a POS transaction with full line details (products, quantities, prices)
// @Tags         pos
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        x-tenant-id   header    string  true  "Tenant identifier"
// @Param        Authorization header    string  true  "Bearer token"
// @Param        id            path      int     true  "Transaction ID"
// @Success      200           {object}  SuccessResponse
// @Failure      400           {object}  ErrorResponse
// @Failure      401           {object}  ErrorResponse
// @Failure      500           {object}  ErrorResponse
// @Router       /api/pos/transactions/{id}/full [get]
func (h *PosHandler) GetTransactionFull(c *gin.Context) {
	repo := h.getRepositoryFromContext(c)
	if repo == nil {
		return
	}
	h.useCase.SetRepository(repo)
	txID, ok := parseUUIDParam(c, "id")
	if !ok {
		return
	}
	resp := h.useCase.GetTransactionFull(c.Request.Context(), txID)
	c.JSON(resp.StatusCode, resp)
}

// VoidTransactionRequest is the body for voiding a transaction.
type VoidTransactionRequest struct {
	VoidedBy int32  `json:"voided_by" binding:"required"` // User ID performing the void
	Reason   string `json:"reason"`                       // Optional reason
}

// VoidTransaction handles POST /api/pos/transactions/:id/void
// @Summary      Void a POS transaction
// @Description  Voids a completed POS transaction
// @Tags         pos
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        x-tenant-id   header    string  true  "Tenant identifier"
// @Param        Authorization header    string  true  "Bearer token"
// @Param        id            path      int     true  "Transaction ID"
// @Param        body          body      VoidTransactionRequest true "Void payload"
// @Success      200           {object}  SuccessResponse
// @Failure      400           {object}  ErrorResponse
// @Failure      401           {object}  ErrorResponse
// @Failure      500           {object}  ErrorResponse
// @Router       /api/pos/transactions/{id}/void [post]
func (h *PosHandler) VoidTransaction(c *gin.Context) {
	repo := h.getRepositoryFromContext(c)
	if repo == nil {
		return
	}
	h.useCase.SetRepository(repo)
	txID, ok := parseUUIDParam(c, "id")
	if !ok {
		return
	}
	var req VoidTransactionRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, err.Error(), nil))
		return
	}
	resp := h.useCase.VoidTransaction(c.Request.Context(), txID, req.VoidedBy, req.Reason)
	c.JSON(resp.StatusCode, resp)
}

// GetTransactionPayments handles GET /api/pos/transactions/:id/payments
// @Summary      Get payments for a POS transaction
// @Description  Returns all payment records for a POS transaction (method, gateway, amount, reference)
// @Tags         pos
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        x-tenant-id   header    string  true  "Tenant identifier"
// @Param        Authorization header    string  true  "Bearer token"
// @Param        id            path      int     true  "Transaction ID"
// @Success      200           {object}  SuccessResponse
// @Failure      400           {object}  ErrorResponse
// @Failure      401           {object}  ErrorResponse
// @Failure      500           {object}  ErrorResponse
// @Router       /api/pos/transactions/{id}/payments [get]
func (h *PosHandler) GetTransactionPayments(c *gin.Context) {
	repo := h.getRepositoryFromContext(c)
	if repo == nil {
		return
	}
	h.paymentUseCase.SetRepository(repo)
	txID, ok := parseUUIDParam(c, "id")
	if !ok {
		return
	}
	resp := h.paymentUseCase.ListPaymentsForTransaction(c.Request.Context(), txID)
	c.JSON(resp.StatusCode, resp)
}

// GetTransactionPaymentSummary handles GET /api/pos/transactions/:id/payment-summary
// @Summary      Get payment summary for a POS transaction
// @Description  Returns total paid and payment breakdown for a POS transaction
// @Tags         pos
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        x-tenant-id   header    string  true  "Tenant identifier"
// @Param        Authorization header    string  true  "Bearer token"
// @Param        id            path      int     true  "Transaction ID"
// @Success      200           {object}  SuccessResponse
// @Failure      400           {object}  ErrorResponse
// @Failure      401           {object}  ErrorResponse
// @Failure      500           {object}  ErrorResponse
// @Router       /api/pos/transactions/{id}/payment-summary [get]
func (h *PosHandler) GetTransactionPaymentSummary(c *gin.Context) {
	repo := h.getRepositoryFromContext(c)
	if repo == nil {
		return
	}
	h.paymentUseCase.SetRepository(repo)
	txID, ok := parseUUIDParam(c, "id")
	if !ok {
		return
	}
	resp := h.paymentUseCase.GetPaymentSummary(c.Request.Context(), txID)
	c.JSON(resp.StatusCode, resp)
}

// GetPayment handles GET /api/pos/payments/:id
// @Summary      Get a POS payment by ID
// @Description  Returns a single POS payment record
// @Tags         pos
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        x-tenant-id   header    string  true  "Tenant identifier"
// @Param        Authorization header    string  true  "Bearer token"
// @Param        id            path      int     true  "Payment ID"
// @Success      200           {object}  SuccessResponse
// @Failure      400           {object}  ErrorResponse
// @Failure      401           {object}  ErrorResponse
// @Failure      404           {object}  ErrorResponse
// @Router       /api/pos/payments/{id} [get]
func (h *PosHandler) GetPayment(c *gin.Context) {
	repo := h.getRepositoryFromContext(c)
	if repo == nil {
		return
	}
	h.paymentUseCase.SetRepository(repo)
	paymentID, ok := parseUUIDParam(c, "id")
	if !ok {
		return
	}
	resp := h.paymentUseCase.GetPayment(c.Request.Context(), paymentID)
	c.JSON(resp.StatusCode, resp)
}

// UpdatePaymentRequest is the body for updating a payment.
type UpdatePaymentRequest struct {
	PaymentMethod    string      `json:"payment_method"`
	PaymentGateway   string      `json:"payment_gateway"`
	Amount           string      `json:"amount"`
	PaymentReference string      `json:"payment_reference"`
	ReferenceNumber  string      `json:"reference_number"`
	Metadata         interface{} `json:"metadata"`
}

// UpdatePayment handles PUT /api/pos/payments/:id
// @Summary      Update a POS payment
// @Description  Updates an existing POS payment by ID
// @Tags         pos
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        x-tenant-id   header    string  true  "Tenant identifier"
// @Param        Authorization header    string  true  "Bearer token"
// @Param        id            path      int     true  "Payment ID"
// @Param        body          body     UpdatePaymentRequest true "Payment payload"
// @Success      200           {object}  SuccessResponse
// @Failure      400           {object}  ErrorResponse
// @Failure      401           {object}  ErrorResponse
// @Failure      404           {object}  ErrorResponse
// @Router       /api/pos/payments/{id} [put]
func (h *PosHandler) UpdatePayment(c *gin.Context) {
	repo := h.getRepositoryFromContext(c)
	if repo == nil {
		return
	}
	h.paymentUseCase.SetRepository(repo)
	paymentID, ok := parseUUIDParam(c, "id")
	if !ok {
		return
	}
	var req UpdatePaymentRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, err.Error(), nil))
		return
	}
	amount, err := repo.ParseNumeric(c.Request.Context(), req.Amount)
	if err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid amount format", nil))
		return
	}
	metadataJSON, _ := json.Marshal(req.Metadata)
	if metadataJSON == nil {
		metadataJSON = []byte("{}")
	}
	var gateway, refNum, payRef *string
	if req.PaymentGateway != "" {
		gateway = &req.PaymentGateway
	}
	if req.ReferenceNumber != "" {
		refNum = &req.ReferenceNumber
	}
	if req.PaymentReference != "" {
		payRef = &req.PaymentReference
	}
	input := &usecase.UpdatePosPaymentInput{
		ID:               paymentID,
		PaymentMethod:    req.PaymentMethod,
		PaymentGateway:   gateway,
		Amount:           amount,
		PaymentReference: payRef,
		ReferenceNumber:  refNum,
		Metadata:         metadataJSON,
	}
	resp := h.paymentUseCase.UpdatePayment(c.Request.Context(), input)
	c.JSON(resp.StatusCode, resp)
}

// DeletePayment handles DELETE /api/pos/payments/:id
// @Summary      Delete a POS payment
// @Description  Deletes a POS payment by ID
// @Tags         pos
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        x-tenant-id   header    string  true  "Tenant identifier"
// @Param        Authorization header    string  true  "Bearer token"
// @Param        id            path      int     true  "Payment ID"
// @Success      200           {object}  SuccessResponse
// @Failure      400           {object}  ErrorResponse
// @Failure      401           {object}  ErrorResponse
// @Failure      404           {object}  ErrorResponse
// @Router       /api/pos/payments/{id} [delete]
func (h *PosHandler) DeletePayment(c *gin.Context) {
	repo := h.getRepositoryFromContext(c)
	if repo == nil {
		return
	}
	h.paymentUseCase.SetRepository(repo)
	paymentID, ok := parseUUIDParam(c, "id")
	if !ok {
		return
	}
	resp := h.paymentUseCase.DeletePayment(c.Request.Context(), paymentID)
	c.JSON(resp.StatusCode, resp)
}
