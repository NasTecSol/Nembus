package usecase

import (
	"context"
	"encoding/json"
	"fmt"
	"math/big"
	"strconv"
	"strings"
	"time"

	"github.com/NasTecSol/nembus-core/repository"
	"github.com/NasTecSol/nembus-core/utils"
	"github.com/google/uuid"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
)

type PosUseCase struct {
	repo    *repository.Queries
	pool    *pgxpool.Pool
	zatcaUC *ZatcaUseCase
}

func NewPosUseCase() *PosUseCase {
	return &PosUseCase{}
}

func (uc *PosUseCase) SetRepository(repo *repository.Queries) {
	uc.repo = repo
}

func (uc *PosUseCase) SetPool(pool *pgxpool.Pool) {
	uc.pool = pool
}

func (uc *PosUseCase) SetZatcaUseCase(zuc *ZatcaUseCase) {
	uc.zatcaUC = zuc
}

// ListProductsForStore returns POS products with stock for a store (categories, prices, barcode).
func (uc *PosUseCase) ListProductsForStore(
	ctx context.Context,
	storeID int32,
	categoryID *int32,
	searchTerm *string,
	includeOutOfStock bool,
	limit *int32,
	offset *int32,
) *repository.Response {

	if uc.repo == nil {
		return utils.NewResponse(utils.CodeError, "repository not set", nil)
	}

	// Validate store
	_, err := uc.repo.GetStore(ctx, storeID)
	if err != nil {
		return utils.NewResponse(utils.CodeNotFound, "store not found", nil)
	}

	// Build query params
	arg := repository.PosGetProductsWithStockParams{
		StoreID:           storeID,
		IncludeOutOfStock: includeOutOfStock,
		Limit:             limit,
		Offset:            offset,
	}

	if categoryID != nil {
		arg.CategoryID = pgtype.Int4{
			Int32: *categoryID,
			Valid: true,
		}
	}

	if searchTerm != nil && strings.TrimSpace(*searchTerm) != "" {
		arg.SearchTerm = pgtype.Text{
			String: strings.TrimSpace(*searchTerm),
			Valid:  true,
		}
	}

	// Query DB (SQL executes with LIMIT and OFFSET directly)
	rows, err := uc.repo.PosGetProductsWithStock(ctx, arg)
	if err != nil {
		return utils.NewResponse(utils.CodeError, err.Error(), nil)
	}

	// Map rows → API response (decode jsonb fields)
	result := make([]map[string]interface{}, 0, len(rows))

	for _, row := range rows {
		result = append(result, map[string]interface{}{
			"product_id":             row.ProductID,
			"sku":                    row.Sku,
			"product_name":           row.ProductName,
			"description":            row.Description,
			"category_id":            row.CategoryID,
			"category_name":          row.CategoryName,
			"brand_name":             row.BrandName,
			"barcode":                row.Barcode,
			"uom_code":               row.UomCode,
			"decimal_places":         row.DecimalPlaces,
			"retail_price":           row.RetailPrice,
			"promo_price":            row.PromoPrice,
			"effective_price":        row.EffectivePrice,
			"has_promotion":          row.HasPromotion,
			"promotion_name":         row.PromotionName,
			"discount_percent":       row.DiscountPercent,
			"promo_min_quantity":     row.PromoMinQuantity,
			"tax_rate":               row.TaxRate,
			"tax_is_inclusive":       row.TaxIsInclusive,
			"quantity_available":     row.QuantityAvailable,
			"quantity_on_hand":       row.QuantityOnHand,
			"quantity_allocated":     row.QuantityAllocated,
			"is_in_stock":            row.IsInStock,
			"is_low_stock":           row.IsLowStock,
			"reorder_level":          row.ReorderLevel,
			"allow_decimal_quantity": row.AllowDecimalQty,
			"is_serialized":          row.IsSerialized,
			"is_batch_managed":       row.IsBatchManaged,

			// 🔑 FIXED jsonb fields: package_n_price (packages/UOMs with prices), product_uom_conversions (e.g. 1 box = 10 packs, 1 pack = 150 ml)
			"product_metadata":        utils.BytesToJSONRawMessage(row.ProductMetadata),
			"product_variants":        utils.BytesToJSONRawMessage(row.ProductVariants),
			"package_n_price":         utils.BytesToJSONRawMessage(row.PackageNPrice),
			"product_uom_conversions": utils.BytesToJSONRawMessage(row.ProductUomConversions),
		})
	}

	return utils.NewResponse(
		utils.CodeOK,
		"products fetched successfully",
		result,
	)
}

// SearchProduct searches by barcode (exact), id (exact), or name/sku (fuzzy).
func (uc *PosUseCase) SearchProduct(ctx context.Context, storeID int32, q string, limit int32) *repository.Response {
	if uc.repo == nil {
		return utils.NewResponse(utils.CodeError, "repository not set", nil)
	}
	q = strings.TrimSpace(q)
	if q == "" {
		return utils.NewResponse(utils.CodeBadReq, "search term required", nil)
	}
	_, err := uc.repo.GetStore(ctx, storeID)
	if err != nil {
		return utils.NewResponse(utils.CodeNotFound, "store not found", nil)
	}

	// 1. Exact barcode
	byBarcode, err := uc.repo.PosGetProductByBarcode(ctx, q, storeID)
	if err == nil {
		out := map[string]interface{}{
			"product_id":              byBarcode.ProductID,
			"sku":                     byBarcode.Sku,
			"product_name":            byBarcode.ProductName,
			"description":             byBarcode.Description,
			"category_name":           byBarcode.CategoryName,
			"brand_name":              byBarcode.BrandName,
			"barcode":                 byBarcode.Barcode,
			"uom_code":                byBarcode.UomCode,
			"decimal_places":          byBarcode.DecimalPlaces,
			"retail_price":            byBarcode.RetailPrice,
			"promo_price":             byBarcode.PromoPrice,
			"effective_price":         byBarcode.EffectivePrice,
			"has_promotion":           byBarcode.HasPromotion,
			"promotion_name":          byBarcode.PromotionName,
			"promo_min_quantity":      byBarcode.PromoMinQuantity,
			"tax_rate":                byBarcode.TaxRate,
			"tax_is_inclusive":        byBarcode.TaxIsInclusive,
			"quantity_available":      byBarcode.QuantityAvailable,
			"is_in_stock":             byBarcode.IsInStock,
			"allow_decimal_quantity":  byBarcode.AllowDecimalQty,
			"is_serialized":           byBarcode.IsSerialized,
			"is_batch_managed":        byBarcode.IsBatchManaged,
			"product_metadata":        utils.BytesToJSONRawMessage(byBarcode.ProductMetadata),
			"package_n_price":         utils.BytesToJSONRawMessage(byBarcode.PackageNPrice),
			"product_uom_conversions": utils.BytesToJSONRawMessage(byBarcode.ProductUomConversions),
		}
		return utils.NewResponse(utils.CodeOK, "product found by barcode", out)
	}

	// 2. Numeric-only: try as product id
	if isNumericID(q) {
		id, _ := strconv.ParseInt(q, 10, 32)
		pid := int32(id)
		prod, err := uc.repo.GetProduct(ctx, pid)
		if err == nil {
			stock, _ := uc.repo.GetAvailableStockForPos(ctx, repository.GetAvailableStockForPosParams{
				ProductID:        prod.ID,
				ProductVariantID: pgtype.Int4{},
				StoreID:          storeID,
			})
			detail, _ := uc.repo.GetProductWithDetails(ctx, prod.ID)
			primaryBarcode, _ := uc.repo.GetPrimaryBarcode(ctx, prod.ID)
			isInStock := isPositiveNumeric(stock.QuantityAvailable)
			out := map[string]interface{}{
				"product_id":         prod.ID,
				"sku":                prod.Sku,
				"product_name":       prod.Name,
				"description":        detail.Description,
				"category_name":      detail.CategoryName,
				"brand_name":         detail.BrandName,
				"barcode":            primaryBarcode.Barcode,
				"base_uom_code":      detail.BaseUomCode,
				"tax_rate":           detail.TaxRate,
				"quantity_available": stock.QuantityAvailable,
				"is_in_stock":        isInStock,
			}
			return utils.NewResponse(utils.CodeOK, "product found by id", out)
		}
	}

	// 3. Name/sku fuzzy search
	if limit <= 0 {
		limit = 50
	}
	searchArg := repository.PosSearchProductsParams{SearchTerm: q, StoreID: storeID, Limit: limit}
	rows, err := uc.repo.PosSearchProducts(ctx, searchArg)
	if err != nil {
		return utils.NewResponse(utils.CodeError, err.Error(), nil)
	}

	result := make([]map[string]interface{}, 0, len(rows))
	for _, row := range rows {
		result = append(result, map[string]interface{}{
			"product_id":              row.ProductID,
			"sku":                     row.Sku,
			"product_name":            row.ProductName,
			"category_name":           row.CategoryName,
			"brand_name":              row.BrandName,
			"barcode":                 row.Barcode,
			"effective_price":         row.EffectivePrice,
			"has_promotion":           row.HasPromotion,
			"quantity_available":      row.QuantityAvailable,
			"is_in_stock":             row.IsInStock,
			"relevance_score":         row.RelevanceScore,
			"package_n_price":         utils.BytesToJSONRawMessage(row.PackageNPrice),
			"product_uom_conversions": utils.BytesToJSONRawMessage(row.ProductUomConversions),
		})
	}
	return utils.NewResponse(utils.CodeOK, "search completed", result)
}

func isNumericID(s string) bool {
	if s == "" {
		return false
	}
	for _, c := range s {
		if c < '0' || c > '9' {
			return false
		}
	}
	return true
}

func isPositiveNumeric(n pgtype.Numeric) bool {
	return n.Int != nil && n.Int.Sign() > 0
}

// GetProductsByCategory returns products in a category (and optionally subcategories) for a store.
func (uc *PosUseCase) GetProductsByCategory(ctx context.Context, storeID int32, categoryID int32, includeSubcategories bool) *repository.Response {
	if uc.repo == nil {
		return utils.NewResponse(utils.CodeError, "repository not set", nil)
	}
	_, err := uc.repo.GetStore(ctx, storeID)
	if err != nil {
		return utils.NewResponse(utils.CodeNotFound, "store not found", nil)
	}
	arg := repository.PosGetProductsByCategoryParams{
		CategoryID:           categoryID,
		StoreID:              storeID,
		IncludeSubcategories: includeSubcategories,
	}
	rows, err := uc.repo.PosGetProductsByCategory(ctx, arg)
	if err != nil {
		return utils.NewResponse(utils.CodeError, err.Error(), nil)
	}

	result := make([]map[string]interface{}, 0, len(rows))
	for _, row := range rows {
		result = append(result, map[string]interface{}{
			"product_id":              row.ProductID,
			"sku":                     row.Sku,
			"product_name":            row.ProductName,
			"category_name":           row.CategoryName,
			"brand_name":              row.BrandName,
			"barcode":                 row.Barcode,
			"effective_price":         row.EffectivePrice,
			"has_promotion":           row.HasPromotion,
			"promotion_name":          row.PromotionName,
			"quantity_available":      row.QuantityAvailable,
			"is_in_stock":             row.IsInStock,
			"package_n_price":         utils.BytesToJSONRawMessage(row.PackageNPrice),
			"product_uom_conversions": utils.BytesToJSONRawMessage(row.ProductUomConversions),
		})
	}
	return utils.NewResponse(utils.CodeOK, "products by category fetched successfully", result)
}

type PosCategoryOutput struct {
	CategoryID         int32           `json:"category_id"`
	CategoryCode       string          `json:"category_code"`
	CategoryName       string          `json:"category_name"`
	ParentCategoryID   *int32          `json:"parent_category_id,omitempty"`
	ParentCategoryName string          `json:"parent_category_name,omitempty"`
	ProductCount       int32           `json:"product_count"`
	InStockCount       int32           `json:"in_stock_count"`
	CategoryMetadata   json.RawMessage `json:"category_metadata,omitempty"`
}

// GetCategories returns POS categories with product counts.
func (uc *PosUseCase) GetCategories(ctx context.Context) *repository.Response {
	if uc.repo == nil {
		return utils.NewResponse(utils.CodeError, "repository not set", nil)
	}
	rows, err := uc.repo.PosGetCategories(ctx)
	if err != nil {
		return utils.NewResponse(utils.CodeError, err.Error(), nil)
	}

	output := make([]PosCategoryOutput, 0, len(rows))
	for _, row := range rows {
		item := PosCategoryOutput{
			CategoryID:       row.CategoryID,
			CategoryCode:     row.CategoryCode.String,
			CategoryName:     row.CategoryName.String,
			ProductCount:     row.ProductCount,
			InStockCount:     row.InStockCount,
			CategoryMetadata: utils.BytesToJSONRawMessage(row.CategoryMetadata),
		}
		if row.ParentCategoryID.Valid {
			item.ParentCategoryID = &row.ParentCategoryID.Int32
		}
		if row.ParentCategoryName.Valid {
			item.ParentCategoryName = row.ParentCategoryName.String
		}
		output = append(output, item)
	}

	return utils.NewResponse(utils.CodeOK, "categories fetched successfully", output)
}

// PosAddProductInput is the input for AddProduct.
type PosAddProductInput struct {
	OrganizationID       int32
	SKU                  string
	Name                 string
	Description          *string
	CategoryID           *int32
	BrandID              *int32
	BaseUomID            *int32
	ProductType          *string
	TaxCategoryID        *int32
	IsSerialized         *bool
	IsBatchManaged       *bool
	IsActive             *bool
	IsSellable           *bool
	IsPurchasable        *bool
	AllowDecimalQuantity *bool
	TrackInventory       *bool
	Barcode              *string
	RetailPrice          *string
}

// AddProduct creates a product and optionally barcode + retail price.
func (uc *PosUseCase) AddProduct(ctx context.Context, in *PosAddProductInput) *repository.Response {
	if uc.repo == nil {
		return utils.NewResponse(utils.CodeError, "repository not set", nil)
	}
	params := posAddProductToCreateParams(in)
	prod, err := uc.repo.CreateProduct(ctx, params)
	if err != nil {
		return utils.NewResponse(utils.CodeError, err.Error(), nil)
	}
	if in.Barcode != nil && *in.Barcode != "" {
		exist, _ := uc.repo.CheckBarcodeExists(ctx, *in.Barcode)
		if !exist {
			_, _ = uc.repo.CreateProductBarcode(ctx, repository.CreateProductBarcodeParams{
				ProductID:        prod.ID,
				ProductVariantID: pgtype.Int4{},
				UomID:            pgtype.Int4{},
				Barcode:          *in.Barcode,
				BarcodeType:      pgtype.Text{},
				IsPrimary:        pgtype.Bool{Bool: true, Valid: true},
				Metadata:         nil,
			})
		}
	}
	if in.RetailPrice != nil && *in.RetailPrice != "" {
		pl, err := uc.repo.GetPriceListByCode(ctx, "RETAIL_SAR")
		if err == nil {
			price, err := uc.repo.ParseNumeric(ctx, strings.TrimSpace(*in.RetailPrice))
			if err == nil {
				minQty, err2 := uc.repo.ParseNumeric(ctx, "1")
				if err2 != nil {
					minQty = pgtype.Numeric{Int: big.NewInt(1), Exp: 0}
				}
				uomID := pgtype.Int4{}
				if prod.BaseUomID.Valid {
					uomID = prod.BaseUomID
				}
				_, _ = uc.repo.CreateProductPrice(ctx, repository.CreateProductPriceParams{
					ProductID:        prod.ID,
					ProductVariantID: pgtype.Int4{},
					PriceListID:      pl.ID,
					UomID:            uomID,
					Price:            price,
					MinQuantity:      minQty,
					MaxQuantity:      pgtype.Numeric{},
					ValidFrom:        pgtype.Date{},
					ValidTo:          pgtype.Date{},
					IsActive:         pgtype.Bool{Bool: true, Valid: true},
					Metadata:         nil,
				})
			}
		}
	}
	return utils.NewResponse(utils.CodeCreated, "product created", prod)
}

// computeNetCashImpact extracts the net cash impact (tendered cash minus change given) from transaction metadata.
func computeNetCashImpact(metadata []byte, totalAmount pgtype.Numeric) float64 {
	if len(metadata) == 0 {
		return numericToFloat(totalAmount)
	}

	var meta struct {
		PaymentMethod  string      `json:"payment_method"`
		AmountTendered json.Number `json:"amount_tendered"`
		ChangeGiven    json.Number `json:"change_given"`
		Payments       []struct {
			PaymentMethod string      `json:"payment_method"`
			Amount        json.Number `json:"amount"`
		} `json:"payments"`
	}

	if err := json.Unmarshal(metadata, &meta); err != nil {
		return numericToFloat(totalAmount)
	}

	changeGiven, _ := meta.ChangeGiven.Float64()

	if len(meta.Payments) > 0 {
		var cashTotal float64
		for _, p := range meta.Payments {
			if strings.EqualFold(strings.TrimSpace(p.PaymentMethod), "cash") {
				amt, _ := p.Amount.Float64()
				cashTotal += amt
			}
		}
		return cashTotal - changeGiven
	}

	method := strings.ToLower(strings.TrimSpace(meta.PaymentMethod))
	if method == "" || method == "cash" {
		total := numericToFloat(totalAmount)
		return total - changeGiven
	}

	return 0
}

func updateSessionBalanceForTransaction(ctx context.Context, repo *repository.Queries, sessionID uuid.UUID, metadata []byte, totalAmount pgtype.Numeric) {
	if repo == nil || sessionID == uuid.Nil {
		return
	}
	netCash := computeNetCashImpact(metadata, totalAmount)
	if netCash == 0 {
		return
	}
	var netNum pgtype.Numeric
	if err := netNum.Scan(fmt.Sprintf("%.2f", netCash)); err != nil {
		return
	}
	_ = repo.UpdateSessionExpectedBalance(ctx, repository.UpdateSessionExpectedBalanceParams{
		ID:              sessionID,
		ExpectedBalance: netNum,
	})
}

// ProcessPOSPayment records a payment and updates the cashier session expected balance.
func (uc *PosUseCase) ProcessPOSPayment(ctx context.Context, arg repository.AddPaymentToTransactionParams) *repository.Response {
	if uc.repo == nil {
		return utils.NewResponse(utils.CodeError, "repository not set", nil)
	}

	// 1. Record the payment
	err := uc.repo.AddPaymentToTransaction(ctx, arg)
	if err != nil {
		return utils.NewResponse(utils.CodeError, "failed to record payment: "+err.Error(), nil)
	}

	// 2. Fetch the transaction to get the session ID
	txn, err := uc.repo.GetPosTransaction(ctx, arg.TransactionID)
	if err != nil {
		return utils.NewResponse(utils.CodeError, "failed to fetch transaction: "+err.Error(), nil)
	}

	// 3. Update the expected balance in the cashier session (only for cash payments)
	if strings.EqualFold(strings.TrimSpace(arg.PaymentMethod), "cash") && txn.CashierSessionID != uuid.Nil {
		var changeGiven float64
		if len(arg.Metadata) > 0 {
			var meta struct {
				ChangeGiven json.Number `json:"change_given"`
			}
			if json.Unmarshal(arg.Metadata, &meta) == nil {
				changeGiven, _ = meta.ChangeGiven.Float64()
			}
		}
		amt := numericToFloat(arg.Amount)
		netCash := amt - changeGiven
		if netCash != 0 {
			var netNum pgtype.Numeric
			if err := netNum.Scan(fmt.Sprintf("%.2f", netCash)); err == nil {
				err = uc.repo.UpdateSessionExpectedBalance(ctx, repository.UpdateSessionExpectedBalanceParams{
					ID:              txn.CashierSessionID,
					ExpectedBalance: netNum,
				})
				if err != nil {
					fmt.Printf("Error: failed to update session expected balance for session %s: %s\n", txn.CashierSessionID.String(), err.Error())
				}
			}
		}
	}

	return utils.NewResponse(utils.CodeOK, "payment processed successfully", nil)
}

// PosCreateTransactionInput is the input payload for creating a POS transaction.
type PosCreateTransactionInput struct {
	TransactionNumber string
	TerminalCode      string
	StoreID           int32
	PosTerminalID     int32
	CashierSessionID  uuid.UUID
	CashierID         int32
	CustomerID        *uuid.UUID
	PriceListID       *int32
	TransactionType   *string
	TransactionDate   *time.Time
	Subtotal          pgtype.Numeric
	TaxAmount         pgtype.Numeric
	DiscountAmount    pgtype.Numeric
	TotalAmount       pgtype.Numeric
	TotalCost         pgtype.Numeric
	Status            *string
	Metadata          []byte
	Lines             []PosCreateTransactionLineInput
}

// PosCreateTransactionLineInput is the input for a transaction line.
type PosCreateTransactionLineInput struct {
	LineNumber       *int32
	ProductID        int32
	ProductVariantID *int32
	SerialNumber     *string
	BatchNumber      *string
	Quantity         pgtype.Numeric
	UomID            *int32
	UnitPrice        pgtype.Numeric
	DiscountAmount   pgtype.Numeric
	TaxAmount        pgtype.Numeric
	Subtotal         pgtype.Numeric
	LineTotal        pgtype.Numeric
	CostPrice        pgtype.Numeric
	Metadata         []byte
}

// PosTransactionOutput is the API response shape for a POS transaction.
type PosTransactionOutput struct {
	ID                uuid.UUID        `json:"id"`
	StoreID           int32            `json:"store_id"`
	CashierID         int32            `json:"cashier_id"`
	CashierSessionID  uuid.UUID        `json:"cashier_session_id"`
	CustomerID        pgtype.UUID      `json:"customer_id"`
	PosTerminalID     pgtype.Int4      `json:"pos_terminal_id"`
	TransactionNumber string           `json:"transaction_number"`
	TransactionDate   pgtype.Timestamp `json:"transaction_date"`
	TransactionType   pgtype.Text      `json:"transaction_type"`
	Subtotal          pgtype.Numeric   `json:"subtotal"`
	DiscountAmount    pgtype.Numeric   `json:"discount_amount"`
	TaxAmount         pgtype.Numeric   `json:"tax_amount"`
	TotalAmount       pgtype.Numeric   `json:"total_amount"`
	TotalCost         pgtype.Numeric   `json:"total_cost"`
	AmountPaid        pgtype.Numeric   `json:"amount_paid"`
	ChangeGiven       pgtype.Numeric   `json:"change_given"`
	Status            pgtype.Text      `json:"status"`
	PriceListID       pgtype.Int4      `json:"price_list_id"`
	SalesOrderID      pgtype.UUID      `json:"sales_order_id"`
	SourceCartID      pgtype.UUID      `json:"source_cart_id"`
	VoidedBy          pgtype.Int4      `json:"voided_by"`
	VoidedAt          pgtype.Timestamp `json:"voided_at"`
	Metadata          json.RawMessage  `json:"metadata"`
	CreatedAt         pgtype.Timestamp `json:"created_at"`
}

func toPosTransactionOutput(txn repository.PosTransaction) PosTransactionOutput {
	return PosTransactionOutput{
		ID:                txn.ID,
		StoreID:           txn.StoreID,
		CashierID:         txn.CashierID,
		CashierSessionID:  txn.CashierSessionID,
		CustomerID:        txn.CustomerID,
		PosTerminalID:     txn.PosTerminalID,
		TransactionNumber: txn.TransactionNumber,
		TransactionDate:   txn.TransactionDate,
		TransactionType:   txn.TransactionType,
		Subtotal:          txn.Subtotal,
		DiscountAmount:    txn.DiscountAmount,
		TaxAmount:         txn.TaxAmount,
		TotalAmount:       txn.TotalAmount,
		TotalCost:         txn.TotalCost,
		AmountPaid:        txn.AmountPaid,
		ChangeGiven:       txn.ChangeGiven,
		Status:            txn.Status,
		PriceListID:       txn.PriceListID,
		SalesOrderID:      txn.SalesOrderID,
		SourceCartID:      txn.SourceCartID,
		VoidedBy:          txn.VoidedBy,
		VoidedAt:          txn.VoidedAt,
		Metadata:          utils.BytesToJSONRawMessage(txn.Metadata),
		CreatedAt:         txn.CreatedAt,
	}
}

// PosTransactionWithLinesOutput is the API response shape for a POS transaction with lines.
type PosTransactionWithLinesOutput struct {
	ID                uuid.UUID        `json:"id"`
	StoreID           int32            `json:"store_id"`
	CashierID         int32            `json:"cashier_id"`
	CashierSessionID  uuid.UUID        `json:"cashier_session_id"`
	CustomerID        pgtype.UUID      `json:"customer_id"`
	PosTerminalID     pgtype.Int4      `json:"pos_terminal_id"`
	TransactionNumber string           `json:"transaction_number"`
	TransactionDate   pgtype.Timestamp `json:"transaction_date"`
	TransactionType   pgtype.Text      `json:"transaction_type"`
	Subtotal          pgtype.Numeric   `json:"subtotal"`
	DiscountAmount    pgtype.Numeric   `json:"discount_amount"`
	TaxAmount         pgtype.Numeric   `json:"tax_amount"`
	TotalAmount       pgtype.Numeric   `json:"total_amount"`
	TotalCost         pgtype.Numeric   `json:"total_cost"`
	AmountPaid        pgtype.Numeric   `json:"amount_paid"`
	ChangeGiven       pgtype.Numeric   `json:"change_given"`
	Status            pgtype.Text      `json:"status"`
	PriceListID       pgtype.Int4      `json:"price_list_id"`
	SalesOrderID      pgtype.UUID      `json:"sales_order_id"`
	SourceCartID      pgtype.UUID      `json:"source_cart_id"`
	VoidedBy          pgtype.Int4      `json:"voided_by"`
	VoidedAt          pgtype.Timestamp `json:"voided_at"`
	Metadata          json.RawMessage  `json:"metadata"`
	CreatedAt         pgtype.Timestamp `json:"created_at"`
	Lines             json.RawMessage  `json:"lines"`
}

func linesToJSONRawMessage(v interface{}) json.RawMessage {
	if v == nil {
		return json.RawMessage([]byte("[]"))
	}
	switch t := v.(type) {
	case []byte:
		if len(t) == 0 {
			return json.RawMessage([]byte("[]"))
		}
		return json.RawMessage(t)
	case string:
		if t == "" {
			return json.RawMessage([]byte("[]"))
		}
		return json.RawMessage([]byte(t))
	default:
		b, err := json.Marshal(t)
		if err != nil || len(b) == 0 {
			return json.RawMessage([]byte("[]"))
		}
		return json.RawMessage(b)
	}
}

// CreateTransaction creates a POS transaction header with lines.
func (uc *PosUseCase) CreateTransaction(ctx context.Context, in *PosCreateTransactionInput) *repository.Response {
	if uc.repo == nil {
		return utils.NewResponse(utils.CodeError, "repository not set", nil)
	}
	if in.StoreID <= 0 || in.CashierID <= 0 || in.CashierSessionID == uuid.Nil || in.PosTerminalID <= 0 {
		return utils.NewResponse(utils.CodeBadReq, "store_id, cashier_id, cashier_session_id and pos_terminal_id are required", nil)
	}
	if len(in.Lines) == 0 {
		return utils.NewResponse(utils.CodeBadReq, "at least one line is required", nil)
	}

	store, err := uc.repo.GetStore(ctx, in.StoreID)
	if err != nil {
		return utils.NewResponse(utils.CodeNotFound, "store not found", nil)
	}
	var zatcaEnabled bool
	if uc.zatcaUC != nil && uc.zatcaUC.GetConfig() != nil {
		var err error
		zatcaEnabled, err = OrganizationZatcaEnabledByID(ctx, uc.repo, store.OrganizationID)
		if err != nil {
			return utils.NewResponse(utils.CodeBadReq, err.Error(), nil)
		}
		if zatcaEnabled {
			if err := uc.zatcaUC.validatePOSCheckout(ctx, in, &store); err != nil {
				return utils.NewResponse(utils.CodeBadReq, "ZATCA checkout validation failed: "+err.Error(), nil)
			}
		}
	}

	transactionNumber := strings.TrimSpace(in.TransactionNumber)
	if IsWeakOrEmptyDocNumber(transactionNumber) {
		termCode := LookupTerminalCode(ctx, uc.repo, in.PosTerminalID, in.TerminalCode)
		transactionNumber = GenerateTerminalDocNumber("POS", termCode)
	}

	transactionDate := pgtype.Timestamp{Time: time.Now(), Valid: true}
	if in.TransactionDate != nil {
		transactionDate = pgtype.Timestamp{Time: *in.TransactionDate, Valid: true}
	}

	transactionType := pgtype.Text{String: "sale", Valid: true}
	if in.TransactionType != nil && strings.TrimSpace(*in.TransactionType) != "" {
		transactionType = pgtype.Text{String: strings.TrimSpace(*in.TransactionType), Valid: true}
	}

	status := pgtype.Text{String: "completed", Valid: true}
	if in.Status != nil && strings.TrimSpace(*in.Status) != "" {
		status = pgtype.Text{String: strings.TrimSpace(*in.Status), Valid: true}
	}

	params := repository.CreatePosTransactionParams{
		TransactionNumber: transactionNumber,
		StoreID:           in.StoreID,
		PosTerminalID:     pgtype.Int4{Int32: in.PosTerminalID, Valid: true},
		CashierSessionID:  in.CashierSessionID,
		CashierID:         in.CashierID,
		CustomerID:        pgtype.UUID{},
		PriceListID:       pgtype.Int4{},
		TransactionType:   transactionType,
		TransactionDate:   transactionDate,
		Subtotal:          in.Subtotal,
		TaxAmount:         in.TaxAmount,
		DiscountAmount:    in.DiscountAmount,
		TotalAmount:       in.TotalAmount,
		TotalCost:         in.TotalCost,
		Status:            status,
		Metadata:          in.Metadata,
	}

	if params.Metadata == nil {
		params.Metadata = []byte("{}")
	}
	var inventorySettings struct {
		InventorySettings struct {
			Enabled bool `json:"oversale_tracking_enabled"`
		} `json:"inventory_settings"`
	}
	_ = json.Unmarshal(store.Metadata, &inventorySettings)
	trackInventory := inventorySettings.InventorySettings.Enabled && status.String == "completed" && transactionType.String == "sale"
	if trackInventory {
		var metadata map[string]any
		if err := json.Unmarshal(params.Metadata, &metadata); err != nil || metadata == nil {
			return utils.NewResponse(utils.CodeBadReq, "invalid transaction metadata", nil)
		}
		metadata["tracked_inventory"] = true
		metadata["tracked_inventory_expected_lines"] = len(in.Lines)
		params.Metadata, _ = json.Marshal(metadata)
	}
	if in.CustomerID != nil && *in.CustomerID != uuid.Nil {
		params.CustomerID = pgtype.UUID{Bytes: *in.CustomerID, Valid: true}
	}
	if in.PriceListID != nil {
		params.PriceListID = pgtype.Int4{Int32: *in.PriceListID, Valid: true}
	}

	activeRepo := uc.repo
	var tx pgx.Tx
	var corrID string
	if pool := resolvePoolFromContext(ctx, uc.pool); pool != nil {
		startedTx, txErr := pool.Begin(ctx)
		if txErr != nil {
			return utils.NewResponse(utils.CodeError, "failed to begin checkout transaction: "+txErr.Error(), nil)
		}
		tx = startedTx
		defer func() { _ = tx.Rollback(ctx) }()
		corrID = uuid.NewString()
		_, _ = tx.Exec(ctx, "SELECT set_config('nembus.correlation_id', $1, true)", corrID)
		activeRepo = uc.repo.WithTx(tx)
	}
	if trackInventory && tx == nil {
		return utils.NewResponse(utils.CodeError, "tracked checkout requires a database transaction", nil)
	}

	header, err := activeRepo.CreatePosTransaction(ctx, params)
	if err != nil {
		return utils.NewResponse(utils.CodeError, "failed to create transaction: "+err.Error(), nil)
	}

	createdLines := make([]repository.PosTransactionLine, 0, len(in.Lines))
	for idx, line := range in.Lines {
		lineNo := int32(idx + 1)
		if line.LineNumber != nil && *line.LineNumber > 0 {
			lineNo = *line.LineNumber
		}

		lineParams := repository.CreatePosTransactionLineParams{
			TransactionID:    header.ID,
			LineNumber:       pgtype.Int4{Int32: lineNo, Valid: true},
			ProductID:        pgtype.Int4{Int32: line.ProductID, Valid: line.ProductID > 0},
			ProductVariantID: pgtype.Int4{},
			SerialNumber:     pgtype.Text{},
			BatchNumber:      pgtype.Text{},
			Quantity:         line.Quantity,
			UomID:            pgtype.Int4{},
			UnitPrice:        line.UnitPrice,
			DiscountAmount:   line.DiscountAmount,
			TaxAmount:        line.TaxAmount,
			Subtotal:         line.Subtotal,
			LineTotal:        line.LineTotal,
			CostPrice:        line.CostPrice,
			Metadata:         line.Metadata,
		}

		if line.Metadata == nil {
			lineParams.Metadata = []byte("{}")
		}
		if line.ProductVariantID != nil {
			lineParams.ProductVariantID = pgtype.Int4{Int32: *line.ProductVariantID, Valid: true}
		}
		if line.SerialNumber != nil && strings.TrimSpace(*line.SerialNumber) != "" {
			lineParams.SerialNumber = pgtype.Text{String: strings.TrimSpace(*line.SerialNumber), Valid: true}
		}
		if line.BatchNumber != nil && strings.TrimSpace(*line.BatchNumber) != "" {
			lineParams.BatchNumber = pgtype.Text{String: strings.TrimSpace(*line.BatchNumber), Valid: true}
		}
		if line.UomID != nil {
			lineParams.UomID = pgtype.Int4{Int32: *line.UomID, Valid: true}
		}

		createdLine, err := activeRepo.CreatePosTransactionLine(ctx, lineParams)
		if err != nil {
			return utils.NewResponse(utils.CodeError, fmt.Sprintf("failed to create line %d: %s", lineNo, err.Error()), nil)
		}
		createdLines = append(createdLines, createdLine)
	}

	// Tracked transactions use the atomic database line trigger.
	if !trackInventory {
		// 1. F2.1: Decrement inventory stock & create stock movements for each line
		for _, line := range in.Lines {
			var variantID pgtype.Int4
			if line.ProductVariantID != nil {
				variantID = pgtype.Int4{Int32: *line.ProductVariantID, Valid: true}
			}

			negQty := line.Quantity
			if negQty.Valid && negQty.Int != nil {
				absInt := new(big.Int).Abs(negQty.Int)
				negQty = pgtype.Numeric{
					Int:   new(big.Int).Neg(absInt),
					Exp:   negQty.Exp,
					Valid: true,
				}
			}

			_ = runInSavepoint(ctx, tx, "sp_pos_stock_adjust", func() error {
				_, err := activeRepo.AdjustInventoryStockByProductAndStore(ctx, repository.AdjustInventoryStockByProductAndStoreParams{
					ProductID:         line.ProductID,
					ProductVariantID:  variantID,
					StoreID:           in.StoreID,
					QuantityOnHand:    negQty,
					QuantityAvailable: negQty,
				})
				return err
			})

			var uomID pgtype.Int4
			if line.UomID != nil {
				uomID = pgtype.Int4{Int32: *line.UomID, Valid: true}
			}
			var batchNum pgtype.Text
			if line.BatchNumber != nil && strings.TrimSpace(*line.BatchNumber) != "" {
				batchNum = pgtype.Text{String: strings.TrimSpace(*line.BatchNumber), Valid: true}
			}
			var serialNum pgtype.Text
			if line.SerialNumber != nil && strings.TrimSpace(*line.SerialNumber) != "" {
				serialNum = pgtype.Text{String: strings.TrimSpace(*line.SerialNumber), Valid: true}
			}

			_ = runInSavepoint(ctx, tx, "sp_pos_stock_movement", func() error {
				_, err := activeRepo.CreateStockMovement(ctx, repository.CreateStockMovementParams{
					MovementType:     "pos_sale",
					ReferenceType:    pgtype.Text{String: "pos_transaction", Valid: true},
					ReferenceID:      pgtype.Text{String: header.ID.String(), Valid: true},
					ProductID:        line.ProductID,
					ProductVariantID: variantID,
					FromStoreID:      pgtype.Int4{Int32: in.StoreID, Valid: true},
					Quantity:         line.Quantity,
					UomID:            uomID,
					BatchNumber:      batchNum,
					SerialNumber:     serialNum,
					MovementDate:     pgtype.Timestamp{Time: time.Now(), Valid: true},
					Status:           pgtype.Text{String: "completed", Valid: true},
					CostPerUnit:      line.CostPrice,
					TotalValue:       line.LineTotal,
					Metadata:         json.RawMessage([]byte("{}")),
				})
				return err
			})
		}

	}
	// 2. F2.5: Dual Order Harmonization: Create sales_orders_v2 record and link
	var salesOrderError error
	orderNum := fmt.Sprintf("SO-%s", header.TransactionNumber)
	counterAddress := json.RawMessage([]byte(fmt.Sprintf(`{"type":"pos_counter","store_id":%d}`, in.StoreID)))
	orderArg := repository.CreateSalesOrderV2Params{
		OrderNumber:       orderNum,
		OrganizationID:    store.OrganizationID,
		StoreID:           pgtype.Int4{Int32: in.StoreID, Valid: true},
		OrderType:         repository.OrderTypeStandard,
		OrderStatus:       repository.OrderStatusV2Fulfilled,
		PaymentStatus:     repository.PaymentStatusPaid,
		FulfillmentStatus: repository.FulfillmentStatusFulfilled,
		SalesChannel:      pgtype.Text{String: "pos", Valid: true},
		OrderSource:       pgtype.Text{String: "pos_terminal", Valid: true},
		OrderDate:         transactionDate,
		ShippingAddress:   counterAddress,
		BillingAddress:    counterAddress,
		PosTerminalID:     pgtype.Int4{Int32: in.PosTerminalID, Valid: true},
		CashierID:         pgtype.Int4{Int32: in.CashierID, Valid: true},
		Metadata:          header.Metadata,
	}
	if in.CustomerID != nil && *in.CustomerID != uuid.Nil {
		orderArg.CustomerID = pgtype.UUID{Bytes: *in.CustomerID, Valid: true}
	}
	salesOrderError = runInSavepoint(ctx, tx, "sp_pos_sales_order", func() error {
		soV2, err := activeRepo.CreateSalesOrderV2(ctx, orderArg)
		if err != nil {
			fmt.Printf("Warning: failed to create sales_orders_v2 for pos transaction: %v\n", err)
			return err
		}
		_, totalsErr := activeRepo.UpdateOrderTotals(ctx, repository.UpdateOrderTotalsParams{
			ID:             soV2.ID,
			Subtotal:       in.Subtotal,
			DiscountAmount: in.DiscountAmount,
			TaxAmount:      in.TaxAmount,
			TotalAmount:    in.TotalAmount,
		})
		if totalsErr != nil {
			return totalsErr
		}

		for idx, l := range createdLines {
			_, lineErr := activeRepo.CreateSalesOrderLineV2(ctx, repository.CreateSalesOrderLineV2Params{
				SalesOrderID:     soV2.ID,
				OrganizationID:   store.OrganizationID,
				LineNumber:       int32(idx + 1),
				ProductID:        l.ProductID.Int32,
				ProductVariantID: l.ProductVariantID,
				ProductName:      fmt.Sprintf("Product #%d", l.ProductID.Int32),
				QuantityOrdered:  l.Quantity,
				UnitPrice:        l.UnitPrice,
				DiscountAmount:   l.DiscountAmount,
				TaxAmount:        l.TaxAmount,
				LineTotal:        l.LineTotal,
				LineStatus:       pgtype.Text{String: "fulfilled", Valid: true},
				UnitCost:         l.CostPrice,
			})
			if lineErr != nil {
				return lineErr
			}
		}

		if err := activeRepo.LinkPosTransactionToSalesOrder(ctx, repository.LinkPosTransactionToSalesOrderParams{
			ID:           header.ID,
			SalesOrderID: pgtype.UUID{Bytes: soV2.ID, Valid: true},
		}); err != nil {
			return err
		}
		header.SalesOrderID = pgtype.UUID{Bytes: soV2.ID, Valid: true}
		return nil
	})

	// ZATCA reads the persisted sales order and lines, never POS copies.
	var qrCode, zatcaUUID, zatcaError string
	if zatcaEnabled {
		if salesOrderError != nil {
			zatcaError = "Sales order persistence failed: " + salesOrderError.Error()
		} else if !header.SalesOrderID.Valid {
			zatcaError = "Sales order creation/linking failed; no ZATCA invoice was generated"
		} else {
			_ = runInSavepoint(ctx, tx, "sp_pos_zatca_sign", func() error {
				zatcaRunner := NewZatcaUseCase(uc.zatcaUC.GetConfig())
				zatcaRunner.SetRepository(activeRepo)
				entry, signErr := zatcaRunner.EnsureSalesOrderDocument(ctx, uuid.UUID(header.SalesOrderID.Bytes))
				if signErr != nil {
					zatcaError = "ZATCA sales order generation failed: " + signErr.Error()
					return signErr
				}
				if entry != nil {
					qrCode, zatcaUUID = entry.QrCodeBase64.String, entry.ZatcaUuid.String()
					var metadata map[string]interface{}
					_ = json.Unmarshal(header.Metadata, &metadata)
					if metadata == nil {
						metadata = map[string]interface{}{}
					}
					metadata["qr_code_base64"], metadata["zatca_uuid"], metadata["icv"] = qrCode, zatcaUUID, entry.Icv
					header.Metadata, _ = json.Marshal(metadata)
					if err := activeRepo.UpdatePosTransactionMetadata(ctx, repository.UpdatePosTransactionMetadataParams{ID: header.ID, Metadata: header.Metadata}); err != nil {
						zatcaError = "Signed order saved but transaction QR metadata update failed: " + err.Error()
						return err
					}
				}
				return nil
			})
		}
	}
	// POS E-Receipt outbox events are enqueued on cloud after upstream gRPC sync.

	_ = runInSavepoint(ctx, tx, "sp_pos_session_balance", func() error {
		updateSessionBalanceForTransaction(ctx, activeRepo, in.CashierSessionID, in.Metadata, in.TotalAmount)
		return nil
	})

	if tx != nil {
		if header.SalesOrderID.Valid {
			enqueuePOSCheckoutOutboxTx(ctx, tx, corrID, header.ID.String(), uuid.UUID(header.SalesOrderID.Bytes), nil)
		}
		if err := tx.Commit(ctx); err != nil {
			return utils.NewResponse(utils.CodeError, "failed to commit checkout transaction: "+err.Error(), nil)
		}
	}

	return utils.NewResponse(utils.CodeCreated, "transaction created", CreateTransactionOutput{
		PosTransaction: header,
		Lines:          createdLines,
		QRCode:         qrCode,
		ZatcaUUID:      zatcaUUID,
		ZatcaError:     zatcaError,
	})
}

// CreateTransactionOutput is the output response payload for CreateTransaction.
type CreateTransactionOutput struct {
	repository.PosTransaction
	Lines      []repository.PosTransactionLine `json:"lines"`
	QRCode     string                          `json:"qr_code,omitempty"`
	ZatcaUUID  string                          `json:"zatca_uuid,omitempty"`
	ZatcaError string                          `json:"zatca_error,omitempty"`
}

type PosTransactionResult = CreateTransactionOutput

type PosTransactionListResponse struct {
	Data       interface{} `json:"data"`
	TotalCount int64       `json:"total_count"`
	Page       int32       `json:"page"`
	Limit      int32       `json:"limit"`
	TotalPages int32       `json:"total_pages"`
}

func calcPosPagination(page, limit int32) (int32, int32, int32) {
	if page < 1 {
		page = 1
	}
	if limit <= 0 {
		limit = 50
	}
	if limit > 100 {
		limit = 100
	}
	offset := (page - 1) * limit
	return page, limit, offset
}

func calcPosTotalPages(totalCount int64, limit int32) int32 {
	if limit <= 0 || totalCount <= 0 {
		return 0
	}
	return int32((totalCount + int64(limit) - 1) / int64(limit))
}

// ListTodaysTransactions returns POS transactions for a store with pagination.
func (uc *PosUseCase) ListTodaysTransactions(ctx context.Context, storeID int32, page, limit int32, fromDate, toDate *time.Time) *repository.Response {
	if uc.repo == nil {
		return utils.NewResponse(utils.CodeError, "repository not set", nil)
	}
	p, l, offset := calcPosPagination(page, limit)

	var fromDateParam, toDateParam pgtype.Timestamp
	if fromDate != nil {
		fromDateParam = pgtype.Timestamp{Time: *fromDate, Valid: true}
	}
	if toDate != nil {
		toDateParam = pgtype.Timestamp{Time: *toDate, Valid: true}
	}

	totalCount, err := uc.repo.CountTodaysPosTransactions(ctx, repository.CountTodaysPosTransactionsParams{
		StoreID:  storeID,
		FromDate: fromDateParam,
		ToDate:   toDateParam,
	})
	if err != nil {
		return utils.NewResponse(utils.CodeError, err.Error(), nil)
	}

	rows, err := uc.repo.ListTodaysPosTransactions(ctx, repository.ListTodaysPosTransactionsParams{
		StoreID:  storeID,
		FromDate: fromDateParam,
		ToDate:   toDateParam,
		Limit:    l,
		Offset:   offset,
	})
	if err != nil {
		return utils.NewResponse(utils.CodeError, err.Error(), nil)
	}
	return utils.NewResponse(utils.CodeOK, "transactions fetched", PosTransactionListResponse{
		Data:       rows,
		TotalCount: totalCount,
		Page:       p,
		Limit:      l,
		TotalPages: calcPosTotalPages(totalCount, l),
	})
}

// ListUnpostedTransactionsForSAP returns completed POS transactions awaiting SAP posting (or approved pending upload).
func (uc *PosUseCase) ListUnpostedTransactionsForSAP(ctx context.Context, storeID int32, approvedOnly bool, limit int32) *repository.Response {
	if uc.repo == nil {
		return utils.NewResponse(utils.CodeError, "repository not set", nil)
	}
	if limit <= 0 {
		limit = 50
	}
	if approvedOnly {
		rows, err := uc.repo.ListApprovedPendingPosTransactionsForSAP(ctx, repository.ListApprovedPendingPosTransactionsForSAPParams{
			StoreID: storeID,
			Limit:   limit,
		})
		if err != nil {
			return utils.NewResponse(utils.CodeError, err.Error(), nil)
		}
		return utils.NewResponse(utils.CodeOK, "approved pending transactions fetched", rows)
	}
	rows, err := uc.repo.ListUnpostedPosTransactionsForSAP(ctx, repository.ListUnpostedPosTransactionsForSAPParams{
		StoreID: storeID,
		Limit:   limit,
	})
	if err != nil {
		return utils.NewResponse(utils.CodeError, err.Error(), nil)
	}
	return utils.NewResponse(utils.CodeOK, "unposted transactions fetched", rows)
}

// MarkTransactionSAPSynced records SAP DocEntry/DocNum metadata on a POS transaction.
func (uc *PosUseCase) MarkTransactionSAPSynced(ctx context.Context, txID uuid.UUID, sapDocEntry, sapDocNum int) *repository.Response {
	if uc.repo == nil {
		return utils.NewResponse(utils.CodeError, "repository not set", nil)
	}
	patch, _ := json.Marshal(map[string]any{
		"sap_doc_entry":  sapDocEntry,
		"sap_doc_num":    sapDocNum,
		"sap_posted_at":  time.Now().UTC().Format(time.RFC3339),
		"sap_sync_state": "synced",
	})
	row, err := uc.repo.MarkPosTransactionSAPSynced(ctx, repository.MarkPosTransactionSAPSyncedParams{
		ID:      txID,
		Column2: patch,
	})
	if err != nil {
		return utils.NewResponse(utils.CodeError, err.Error(), nil)
	}
	return utils.NewResponse(utils.CodeOK, "transaction marked synced to SAP", row)
}

// ListTransactionsByCashierSession returns POS transactions for a cashier and session (optional date range) with pagination.
func (uc *PosUseCase) ListTransactionsByCashierSession(
	ctx context.Context,
	cashierID *int32,
	cashierSessionID *uuid.UUID,
	startDate *time.Time,
	endDate *time.Time,
	page, limit int32,
) *repository.Response {
	if uc.repo == nil {
		return utils.NewResponse(utils.CodeError, "repository not set", nil)
	}
	if cashierID == nil && cashierSessionID == nil && startDate == nil && endDate == nil {
		return utils.NewResponse(utils.CodeBadReq, "at least one filter is required", nil)
	}

	p, l, offset := calcPosPagination(page, limit)

	countArg := repository.CountPosTransactionsByCashierSessionParams{
		Column1:          0,
		CashierSessionID: pgtype.UUID{},
		FromDate:         pgtype.Timestamp{},
		ToDate:           pgtype.Timestamp{},
	}
	listArg := repository.ListPosTransactionsByCashierSessionParams{
		Column1:          0,
		CashierSessionID: pgtype.UUID{},
		FromDate:         pgtype.Timestamp{},
		ToDate:           pgtype.Timestamp{},
		Limit:            l,
		Offset:           offset,
	}
	if cashierID != nil && *cashierID > 0 {
		countArg.Column1 = *cashierID
		listArg.Column1 = *cashierID
	}
	if cashierSessionID != nil && *cashierSessionID != uuid.Nil {
		countArg.CashierSessionID = pgtype.UUID{Bytes: *cashierSessionID, Valid: true}
		listArg.CashierSessionID = pgtype.UUID{Bytes: *cashierSessionID, Valid: true}
	}
	if startDate != nil {
		countArg.FromDate = pgtype.Timestamp{Time: *startDate, Valid: true}
		listArg.FromDate = pgtype.Timestamp{Time: *startDate, Valid: true}
	}
	if endDate != nil {
		countArg.ToDate = pgtype.Timestamp{Time: *endDate, Valid: true}
		listArg.ToDate = pgtype.Timestamp{Time: *endDate, Valid: true}
	}

	totalCount, err := uc.repo.CountPosTransactionsByCashierSession(ctx, countArg)
	if err != nil {
		return utils.NewResponse(utils.CodeError, err.Error(), nil)
	}

	rows, err := uc.repo.ListPosTransactionsByCashierSession(ctx, listArg)
	if err != nil {
		return utils.NewResponse(utils.CodeError, err.Error(), nil)
	}

	out := make([]PosTransactionWithLinesOutput, 0, len(rows))
	for _, row := range rows {
		out = append(out, PosTransactionWithLinesOutput{
			ID:                row.ID,
			StoreID:           row.StoreID,
			CashierID:         row.CashierID,
			CashierSessionID:  row.CashierSessionID,
			CustomerID:        row.CustomerID,
			PosTerminalID:     row.PosTerminalID,
			TransactionNumber: row.TransactionNumber,
			TransactionDate:   row.TransactionDate,
			TransactionType:   row.TransactionType,
			Subtotal:          row.Subtotal,
			DiscountAmount:    row.DiscountAmount,
			TaxAmount:         row.TaxAmount,
			TotalAmount:       row.TotalAmount,
			TotalCost:         row.TotalCost,
			AmountPaid:        row.AmountPaid,
			ChangeGiven:       row.ChangeGiven,
			Status:            row.Status,
			PriceListID:       row.PriceListID,
			SalesOrderID:      row.SalesOrderID,
			SourceCartID:      row.SourceCartID,
			VoidedBy:          row.VoidedBy,
			VoidedAt:          row.VoidedAt,
			Metadata:          utils.BytesToJSONRawMessage(row.Metadata),
			CreatedAt:         row.CreatedAt,
			Lines:             linesToJSONRawMessage(row.Lines),
		})
	}

	return utils.NewResponse(utils.CodeOK, "transactions fetched", PosTransactionListResponse{
		Data:       out,
		TotalCount: totalCount,
		Page:       p,
		Limit:      l,
		TotalPages: calcPosTotalPages(totalCount, l),
	})
}

// ListTransactionsByCustomer returns POS transactions for a specific customer ID with pagination.
func (uc *PosUseCase) ListTransactionsByCustomer(
	ctx context.Context,
	customerID uuid.UUID,
	page, limit int32,
) *repository.Response {
	if uc.repo == nil {
		return utils.NewResponse(utils.CodeError, "repository not set", nil)
	}

	p, l, offset := calcPosPagination(page, limit)
	custIDParam := pgtype.UUID{Bytes: customerID, Valid: customerID != uuid.Nil}

	totalCount, err := uc.repo.CountPosTransactionsByCustomerID(ctx, custIDParam)
	if err != nil {
		return utils.NewResponse(utils.CodeError, err.Error(), nil)
	}

	rows, err := uc.repo.ListPosTransactionsByCustomerID(ctx, repository.ListPosTransactionsByCustomerIDParams{
		CustomerID: custIDParam,
		Limit:      l,
		Offset:     offset,
	})
	if err != nil {
		return utils.NewResponse(utils.CodeError, err.Error(), nil)
	}

	out := make([]PosTransactionWithLinesOutput, 0, len(rows))
	for _, row := range rows {
		out = append(out, PosTransactionWithLinesOutput{
			ID:                row.ID,
			StoreID:           row.StoreID,
			CashierID:         row.CashierID,
			CashierSessionID:  row.CashierSessionID,
			CustomerID:        row.CustomerID,
			PosTerminalID:     row.PosTerminalID,
			TransactionNumber: row.TransactionNumber,
			TransactionDate:   row.TransactionDate,
			TransactionType:   row.TransactionType,
			Subtotal:          row.Subtotal,
			DiscountAmount:    row.DiscountAmount,
			TaxAmount:         row.TaxAmount,
			TotalAmount:       row.TotalAmount,
			TotalCost:         row.TotalCost,
			AmountPaid:        row.AmountPaid,
			ChangeGiven:       row.ChangeGiven,
			Status:            row.Status,
			PriceListID:       row.PriceListID,
			SalesOrderID:      row.SalesOrderID,
			SourceCartID:      row.SourceCartID,
			VoidedBy:          row.VoidedBy,
			VoidedAt:          row.VoidedAt,
			Metadata:          utils.BytesToJSONRawMessage(row.Metadata),
			CreatedAt:         row.CreatedAt,
			Lines:             linesToJSONRawMessage(row.Lines),
		})
	}

	return utils.NewResponse(utils.CodeOK, "transactions fetched", PosTransactionListResponse{
		Data:       out,
		TotalCount: totalCount,
		Page:       p,
		Limit:      l,
		TotalPages: calcPosTotalPages(totalCount, l),
	})
}

// ListTransactionsByTerminal returns POS transactions for a specific terminal ID with pagination and optional date/status filters.
func (uc *PosUseCase) ListTransactionsByTerminal(
	ctx context.Context,
	terminalID int32,
	page, limit int32,
	fromDate, toDate *time.Time,
	status string,
) *repository.Response {
	if uc.repo == nil {
		return utils.NewResponse(utils.CodeError, "repository not set", nil)
	}

	p, l, offset := calcPosPagination(page, limit)
	termIDParam := pgtype.Int4{Int32: terminalID, Valid: true}

	var fromDateParam, toDateParam pgtype.Timestamp
	if fromDate != nil {
		fromDateParam = pgtype.Timestamp{Time: *fromDate, Valid: true}
	}
	if toDate != nil {
		toDateParam = pgtype.Timestamp{Time: *toDate, Valid: true}
	}

	var statusParam pgtype.Text
	if status != "" {
		statusParam = pgtype.Text{String: status, Valid: true}
	}

	totalCount, err := uc.repo.CountPosTransactionsByTerminalID(ctx, repository.CountPosTransactionsByTerminalIDParams{
		PosTerminalID: termIDParam,
		FromDate:      fromDateParam,
		ToDate:        toDateParam,
		Status:        statusParam,
	})
	if err != nil {
		return utils.NewResponse(utils.CodeError, err.Error(), nil)
	}

	rows, err := uc.repo.ListPosTransactionsByTerminalID(ctx, repository.ListPosTransactionsByTerminalIDParams{
		PosTerminalID: termIDParam,
		FromDate:      fromDateParam,
		ToDate:        toDateParam,
		Status:        statusParam,
		Limit:         l,
		Offset:        offset,
	})
	if err != nil {
		return utils.NewResponse(utils.CodeError, err.Error(), nil)
	}

	out := make([]PosTransactionWithLinesOutput, 0, len(rows))
	for _, row := range rows {
		out = append(out, PosTransactionWithLinesOutput{
			ID:                row.ID,
			StoreID:           row.StoreID,
			CashierID:         row.CashierID,
			CashierSessionID:  row.CashierSessionID,
			CustomerID:        row.CustomerID,
			PosTerminalID:     row.PosTerminalID,
			TransactionNumber: row.TransactionNumber,
			TransactionDate:   row.TransactionDate,
			TransactionType:   row.TransactionType,
			Subtotal:          row.Subtotal,
			DiscountAmount:    row.DiscountAmount,
			TaxAmount:         row.TaxAmount,
			TotalAmount:       row.TotalAmount,
			TotalCost:         row.TotalCost,
			AmountPaid:        row.AmountPaid,
			ChangeGiven:       row.ChangeGiven,
			Status:            row.Status,
			PriceListID:       row.PriceListID,
			SalesOrderID:      row.SalesOrderID,
			SourceCartID:      row.SourceCartID,
			VoidedBy:          row.VoidedBy,
			VoidedAt:          row.VoidedAt,
			Metadata:          utils.BytesToJSONRawMessage(row.Metadata),
			CreatedAt:         row.CreatedAt,
			Lines:             linesToJSONRawMessage(row.Lines),
		})
	}

	return utils.NewResponse(utils.CodeOK, "transactions fetched", PosTransactionListResponse{
		Data:       out,
		TotalCount: totalCount,
		Page:       p,
		Limit:      l,
		TotalPages: calcPosTotalPages(totalCount, l),
	})
}

// GetTransaction returns a single POS transaction by ID.
func (uc *PosUseCase) GetTransaction(ctx context.Context, id uuid.UUID) *repository.Response {
	if uc.repo == nil {
		return utils.NewResponse(utils.CodeError, "repository not set", nil)
	}
	txn, err := uc.repo.GetPosTransaction(ctx, id)
	if err != nil {
		return utils.NewResponse(utils.CodeNotFound, "transaction not found", nil)
	}
	return utils.NewResponse(utils.CodeOK, "transaction fetched", toPosTransactionOutput(txn))
}

// GetTransactionFull returns a POS transaction with full line details.
func (uc *PosUseCase) GetTransactionFull(ctx context.Context, id uuid.UUID) *repository.Response {
	if uc.repo == nil {
		return utils.NewResponse(utils.CodeError, "repository not set", nil)
	}
	rows, err := uc.repo.GetPosTransactionFull(ctx, id)
	if err != nil {
		return utils.NewResponse(utils.CodeError, err.Error(), nil)
	}
	return utils.NewResponse(utils.CodeOK, "transaction details fetched", rows)
}

// VoidTransaction voids a completed POS transaction.
func (uc *PosUseCase) VoidTransaction(ctx context.Context, id uuid.UUID, voidedBy int32, reason string) *repository.Response {
	if uc.repo == nil {
		return utils.NewResponse(utils.CodeError, "repository not set", nil)
	}
	rowsAffected, err := uc.repo.VoidPosTransaction(ctx, repository.VoidPosTransactionParams{
		ID: id, VoidedBy: pgtype.Int4{Int32: voidedBy, Valid: true}, Column3: reason,
	})
	if err != nil {
		return utils.NewResponse(utils.CodeError, err.Error(), nil)
	}
	if rowsAffected == 0 {
		return utils.NewResponse(utils.CodeBadReq, "transaction not found or already voided", nil)
	}
	return utils.NewResponse(utils.CodeOK, "transaction voided", map[string]interface{}{"voided": true})
}

// GetTransactionPayments returns all payments for a POS transaction.
func (uc *PosUseCase) GetTransactionPayments(ctx context.Context, transactionID uuid.UUID) *repository.Response {
	if uc.repo == nil {
		return utils.NewResponse(utils.CodeError, "repository not set", nil)
	}
	rows, err := uc.repo.GetPaymentsForTransaction(ctx, transactionID)
	if err != nil {
		return utils.NewResponse(utils.CodeError, err.Error(), nil)
	}
	return utils.NewResponse(utils.CodeOK, "payments fetched", rows)
}

// GetTransactionPaymentSummary returns payment summary for a POS transaction.
func (uc *PosUseCase) GetTransactionPaymentSummary(ctx context.Context, transactionID uuid.UUID) *repository.Response {
	if uc.repo == nil {
		return utils.NewResponse(utils.CodeError, "repository not set", nil)
	}
	row, err := uc.repo.GetTransactionPaymentSummary(ctx, transactionID)
	if err != nil {
		return utils.NewResponse(utils.CodeError, err.Error(), nil)
	}
	return utils.NewResponse(utils.CodeOK, "payment summary fetched", row)
}

func parseNumericFromString(s string) (pgtype.Numeric, error) {
	var n pgtype.Numeric
	// Use a query to parse decimal string; pgx sends string and pg receives ::numeric.
	// Alternatively we could use strconv.ParseFloat + manual build. Simple alternative:
	// run "SELECT $1::numeric" and scan into n. Use repo – but we don't have repo in helper.
	// Use global DB? No. Use strconv.ParseFloat then set pgtype.Numeric.
	// pgtype.Numeric has Int (Int8) and Exp. We use crude conversion: * 100 for 2 decimals, etc.
	_, err := strconv.ParseFloat(strings.TrimSpace(s), 64)
	if err != nil {
		return n, err
	}
	// pgtype.Numeric from float: use Exp scaling. Simplest: Valid=true, Int=scaled int, Exp=-2.
	// pgtype.Numeric typically uses big.Int internally. Check pgtype source.
	// We'll use作業率 use db wire format: many impls use "SELECT $1::numeric" withParser.
	// Skip price set if parse fails; we already return. So we need a working parse.
	// Use repository abstraction: add PosParseNumeric(s string) (pgtype.Numeric, error) that
	// runs "SELECT $1::numeric" on repo. But that requires ctx and Queries.
	// Simpler: keep retail price optional. If we can't parse, skip CreateProductPrice.
	// Implement minimal parse:支撑 2 decimal places, thousands<｜tool▁calls▁end｜>
	return n, err
}

func posAddProductToCreateParams(in *PosAddProductInput) repository.CreateProductParams {
	params := repository.CreateProductParams{
		OrganizationID:       in.OrganizationID,
		Sku:                  in.SKU,
		Name:                 in.Name,
		Description:          pgtype.Text{},
		CategoryID:           pgtype.Int4{},
		BrandID:              pgtype.Int4{},
		BaseUomID:            pgtype.Int4{},
		ProductType:          pgtype.Text{},
		TaxCategoryID:        pgtype.Int4{},
		IsSerialized:         pgtype.Bool{Bool: false, Valid: true},
		IsBatchManaged:       pgtype.Bool{Bool: false, Valid: true},
		IsActive:             pgtype.Bool{Bool: true, Valid: true},
		IsSellable:           pgtype.Bool{Bool: true, Valid: true},
		IsPurchasable:        pgtype.Bool{Bool: false, Valid: true},
		AllowDecimalQuantity: pgtype.Bool{Bool: false, Valid: true},
		TrackInventory:       pgtype.Bool{Bool: true, Valid: true},
		Metadata:             nil,
	}
	if in.Description != nil {
		params.Description = pgtype.Text{String: *in.Description, Valid: true}
	}
	if in.CategoryID != nil {
		params.CategoryID = pgtype.Int4{Int32: *in.CategoryID, Valid: true}
	}
	if in.BrandID != nil {
		params.BrandID = pgtype.Int4{Int32: *in.BrandID, Valid: true}
	}
	if in.BaseUomID != nil {
		params.BaseUomID = pgtype.Int4{Int32: *in.BaseUomID, Valid: true}
	}
	if in.ProductType != nil {
		params.ProductType = pgtype.Text{String: *in.ProductType, Valid: true}
	}
	if in.TaxCategoryID != nil {
		params.TaxCategoryID = pgtype.Int4{Int32: *in.TaxCategoryID, Valid: true}
	}
	if in.IsSerialized != nil {
		params.IsSerialized = pgtype.Bool{Bool: *in.IsSerialized, Valid: true}
	}
	if in.IsBatchManaged != nil {
		params.IsBatchManaged = pgtype.Bool{Bool: *in.IsBatchManaged, Valid: true}
	}
	if in.IsActive != nil {
		params.IsActive = pgtype.Bool{Bool: *in.IsActive, Valid: true}
	}
	if in.IsSellable != nil {
		params.IsSellable = pgtype.Bool{Bool: *in.IsSellable, Valid: true}
	}
	if in.IsPurchasable != nil {
		params.IsPurchasable = pgtype.Bool{Bool: *in.IsPurchasable, Valid: true}
	}
	if in.AllowDecimalQuantity != nil {
		params.AllowDecimalQuantity = pgtype.Bool{Bool: *in.AllowDecimalQuantity, Valid: true}
	}
	if in.TrackInventory != nil {
		params.TrackInventory = pgtype.Bool{Bool: *in.TrackInventory, Valid: true}
	}
	return params
}
