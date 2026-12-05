package mobileengine

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

// registerTier1Routes registers all Tier-1 offline SQLite REST endpoints on /api
// with {code, message, data} JSON envelope parity against apps/pos-client.
func (e *EngineInstance) registerTier1Routes(api *gin.RouterGroup) {
	// Stores & POS terminals
	api.GET("/stores", e.handleListStores)
	api.GET("/stores/:id", e.handleGetStore)
	api.GET("/pos-terminals", e.handleListPOSTerminals)

	// Users (non-sensitive columns ONLY)
	api.GET("/users", e.handleListUsers)

	// Products
	api.GET("/products", e.handleListProducts)
	api.GET("/products/barcode/:barcode", e.handleGetProductByBarcode)
	api.GET("/products/:id", e.handleGetProduct)

	// Customers
	api.GET("/customers", e.handleListCustomers)
	api.POST("/customers", e.handleCreateCustomer)
	api.GET("/customers/:id", e.handleGetCustomer)
	api.PUT("/customers/:id", e.handleUpdateCustomer)

	// Carts & Cart Items
	api.GET("/carts", e.handleListCarts)
	api.POST("/carts", e.handleCreateCart)
	api.GET("/carts/abandoned", e.handleListAbandonedCarts)
	api.GET("/carts/drafts/by-cashier/:cashierId", e.handleListDraftCartsByCashier)
	api.GET("/carts/by-number/:cartNumber", e.handleGetCartByNumber)
	api.GET("/carts/:id", e.handleGetCart)
	api.DELETE("/carts/:id", e.handleDeleteCart)
	api.PUT("/carts/:id/status", e.handleUpdateCartStatus)
	api.POST("/carts/:id/reopen", e.handleReopenCart)
	api.POST("/carts/:id/checkout", e.handleCheckoutCart)
	api.POST("/carts/:id/items", e.handleAddCartItem)
	api.DELETE("/carts/:id/items/:itemId", e.handleDeleteCartItem)
	api.DELETE("/cart-items/:itemId", e.handleDeleteCartItemByID)
	api.PATCH("/cart-items/:itemId/quantity", e.handleUpdateCartItemQuantity)
	api.PUT("/cart-items/:itemId/quantity", e.handleUpdateCartItemQuantity)

	// Orders & POS Transactions
	api.GET("/orders", e.handleListOrders)
	api.POST("/orders", e.handleCreateOrder)
	api.GET("/orders/:id", e.handleGetOrder)
	api.DELETE("/orders/:id", e.handleDeleteOrder)
	api.PUT("/orders/:id/payment-status", e.handleUpdateOrderPaymentStatus)
	api.PUT("/orders/:id/fulfillment-status", e.handleUpdateOrderFulfillmentStatus)
	api.PATCH("/orders/:id/fulfillment-status", e.handleUpdateOrderFulfillmentStatus)
	api.PUT("/orders/:id/status", e.handleUpdateOrderStatus)
	api.PATCH("/orders/:id/status", e.handleUpdateOrderStatus)
	api.POST("/orders/:id/cancel", e.handleCancelOrder)
	api.GET("/pos/transactions", e.handleListPOSTransactions)
	api.POST("/pos/transactions", e.handleCreatePOSTransaction)
	api.GET("/pos/transactions/:id", e.handleGetPOSTransaction)

	// Cashiers & Cashier Sessions
	api.GET("/cashiers", e.handleListCashiers)
	api.GET("/cashier-sessions", e.handleListCashierSessions)
	api.GET("/cashier-sessions/active", e.handleGetActiveCashierSession)
	api.POST("/cashier-sessions/open", e.handleOpenCashierSession)
	api.POST("/cashier-sessions/:id/close", e.handleCloseCashierSession)

	// Stock Counts & Inventory Stock
	api.GET("/stock-counts", e.handleListStockCounts)
	api.POST("/stock-counts", e.handleCreateStockCount)
	api.GET("/stock-counts/:id", e.handleGetStockCount)
	api.POST("/stock-counts/:id/lines", e.handleAddStockCountLines)
	api.PUT("/stock-counts/:id/complete", e.handleCompleteStockCount)
	api.GET("/inventory-stock", e.handleListInventoryStock)
}

// ============================================================================
// Common Helpers
// ============================================================================

func respondOK(c *gin.Context, data interface{}) {
	c.JSON(http.StatusOK, apiResponse{
		Code:    http.StatusOK,
		Message: "OK",
		Data:    data,
	})
}

func respondCreated(c *gin.Context, data interface{}) {
	c.JSON(http.StatusCreated, apiResponse{
		Code:    http.StatusCreated,
		Message: "CREATED",
		Data:    data,
	})
}

func respondErr(c *gin.Context, status int, msg string) {
	c.JSON(status, apiResponse{
		Code:    status,
		Message: msg,
		Data:    nil,
	})
}

func (e *EngineInstance) requireDB(c *gin.Context) (*sql.DB, bool) {
	db := e.dbConn()
	if db == nil {
		respondErr(c, http.StatusServiceUnavailable, "DB_NOT_READY")
		return nil, false
	}
	return db, true
}

func enqueueOutboxTx(ctx context.Context, tx *sql.Tx, entityType, entityID, action string, payload interface{}, priority int, correlationID string) error {
	payloadBytes, err := json.Marshal(payload)
	if err != nil {
		return fmt.Errorf("marshal outbox payload: %w", err)
	}
	outboxUUID := uuid.NewString()
	_, err = tx.ExecContext(ctx, `
		INSERT INTO sync_queue (
			entity_type, entity_id, action, payload, status, priority, correlation_id, outbox_uuid, created_at
		) VALUES (?, ?, ?, ?, 'pending', ?, ?, ?, CURRENT_TIMESTAMP)
	`, entityType, entityID, action, string(payloadBytes), priority, nullStr(correlationID), outboxUUID)
	if err != nil {
		return fmt.Errorf("enqueue sync_queue (%s/%s): %w", entityType, entityID, err)
	}
	return nil
}

func parsePagination(c *gin.Context, defaultLimit int) (int, int) {
	limit := defaultLimit
	if raw := strings.TrimSpace(c.Query("limit")); raw != "" {
		if n, err := strconv.Atoi(raw); err == nil && n > 0 && n <= 500 {
			limit = n
		}
	}
	offset := 0
	if raw := strings.TrimSpace(c.Query("offset")); raw != "" {
		if n, err := strconv.Atoi(raw); err == nil && n >= 0 {
			offset = n
		}
	}
	return limit, offset
}

func round2(v float64) float64 {
	return math.Round(v*100) / 100
}

func isFiniteNonNeg(v float64) bool {
	return !math.IsNaN(v) && !math.IsInf(v, 0) && v >= 0
}

func isFinitePos(v float64) bool {
	return !math.IsNaN(v) && !math.IsInf(v, 0) && v > 0
}

var errInvalidCountedQuantity = errors.New("INVALID_COUNTED_QUANTITY")

func nowRFC3339() string {
	return time.Now().UTC().Format(time.RFC3339)
}

func nullStr(s string) sql.NullString {
	trimmed := strings.TrimSpace(s)
	if trimmed == "" {
		return sql.NullString{}
	}
	return sql.NullString{String: trimmed, Valid: true}
}

func nullInt64(v *int64) sql.NullInt64 {
	if v == nil || *v <= 0 {
		return sql.NullInt64{}
	}
	return sql.NullInt64{Int64: *v, Valid: true}
}

func parseJSONMap(raw string) map[string]interface{} {
	out := map[string]interface{}{}
	if strings.TrimSpace(raw) != "" {
		_ = json.Unmarshal([]byte(raw), &out)
	}
	return out
}

func marshalJSONOrDefault(v interface{}, fallback string) string {
	if v == nil {
		return fallback
	}
	if s, ok := v.(string); ok {
		if strings.TrimSpace(s) == "" {
			return fallback
		}
		return s
	}
	b, err := json.Marshal(v)
	if err != nil || len(b) == 0 {
		return fallback
	}
	return string(b)
}

func ensureOrResolveUUID(raw string) string {
	trimmed := strings.TrimSpace(raw)
	if trimmed != "" {
		if parsed, err := uuid.Parse(trimmed); err == nil {
			return parsed.String()
		}
	}
	return uuid.NewString()
}

func resolveDefaultOrgID(ctx context.Context, tx *sql.Tx, requested int64) int64 {
	if requested > 0 {
		return requested
	}
	var id int64
	if err := tx.QueryRowContext(ctx, `SELECT id FROM organizations ORDER BY id ASC LIMIT 1`).Scan(&id); err == nil && id > 0 {
		return id
	}
	return 1
}

// ============================================================================
// 1. Stores & POS Terminals
// ============================================================================

func (e *EngineInstance) handleListStores(c *gin.Context) {
	db, ok := e.requireDB(c)
	if !ok {
		return
	}

	where := []string{"1=1"}
	args := []interface{}{}
	if orgID := strings.TrimSpace(c.Query("organization_id")); orgID != "" {
		if n, err := strconv.ParseInt(orgID, 10, 64); err == nil {
			where = append(where, "organization_id = ?")
			args = append(args, n)
		}
	}
	if active := strings.TrimSpace(c.Query("is_active")); active != "" {
		where = append(where, "is_active = ?")
		args = append(args, active == "true" || active == "1")
	}

	query := fmt.Sprintf(`
		SELECT id, organization_id, parent_store_id, name, code,
		       COALESCE(store_type, ''), is_warehouse, is_pos_enabled,
		       COALESCE(timezone, 'UTC'), is_active, COALESCE(metadata, '{}'),
		       COALESCE(created_at, ''), COALESCE(updated_at, '')
		FROM stores
		WHERE %s
		ORDER BY id ASC
	`, strings.Join(where, " AND "))

	rows, err := db.QueryContext(c.Request.Context(), query, args...)
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_LIST_STORES")
		return
	}
	defer rows.Close()

	stores := make([]map[string]interface{}, 0)
	for rows.Next() {
		rec, err := scanStoreRow(rows)
		if err != nil {
			respondErr(c, http.StatusInternalServerError, "FAILED_TO_SCAN_STORE")
			return
		}
		stores = append(stores, rec)
	}
	respondOK(c, stores)
}

func (e *EngineInstance) handleGetStore(c *gin.Context) {
	db, ok := e.requireDB(c)
	if !ok {
		return
	}
	id, err := strconv.ParseInt(c.Param("id"), 10, 64)
	if err != nil || id <= 0 {
		respondErr(c, http.StatusBadRequest, "INVALID_STORE_ID")
		return
	}

	row := db.QueryRowContext(c.Request.Context(), `
		SELECT id, organization_id, parent_store_id, name, code,
		       COALESCE(store_type, ''), is_warehouse, is_pos_enabled,
		       COALESCE(timezone, 'UTC'), is_active, COALESCE(metadata, '{}'),
		       COALESCE(created_at, ''), COALESCE(updated_at, '')
		FROM stores
		WHERE id = ?
	`, id)
	rec, err := scanStoreRow(row)
	if errors.Is(err, sql.ErrNoRows) {
		respondErr(c, http.StatusNotFound, "STORE_NOT_FOUND")
		return
	}
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_GET_STORE")
		return
	}
	respondOK(c, rec)
}

type rowScanner interface {
	Scan(dest ...interface{}) error
}

func scanStoreRow(s rowScanner) (map[string]interface{}, error) {
	var (
		id            int64
		orgID         int64
		parentStoreID sql.NullInt64
		name          string
		code          string
		storeType     string
		isWarehouse   bool
		isPOSEnabled  bool
		timezone      string
		isActive      bool
		metadataRaw   string
		createdAt     string
		updatedAt     string
	)
	if err := s.Scan(
		&id, &orgID, &parentStoreID, &name, &code,
		&storeType, &isWarehouse, &isPOSEnabled,
		&timezone, &isActive, &metadataRaw, &createdAt, &updatedAt,
	); err != nil {
		return nil, err
	}
	rec := map[string]interface{}{
		"id":              id,
		"organization_id": orgID,
		"parent_store_id": nil,
		"name":            name,
		"code":            code,
		"store_type":      storeType,
		"is_warehouse":    isWarehouse,
		"is_pos_enabled":  isPOSEnabled,
		"timezone":        timezone,
		"is_active":       isActive,
		"metadata":        parseJSONMap(metadataRaw),
		"created_at":      createdAt,
		"updated_at":      updatedAt,
	}
	if parentStoreID.Valid {
		rec["parent_store_id"] = parentStoreID.Int64
	}
	return rec, nil
}

func (e *EngineInstance) handleListPOSTerminals(c *gin.Context) {
	db, ok := e.requireDB(c)
	if !ok {
		return
	}

	where := []string{"1=1"}
	args := []interface{}{}
	if rawStore := strings.TrimSpace(c.Query("store_id")); rawStore != "" {
		if sid, err := strconv.ParseInt(rawStore, 10, 64); err == nil && sid > 0 {
			where = append(where, "store_id = ?")
			args = append(args, sid)
		}
	}

	query := fmt.Sprintf(`
		SELECT id, store_id, terminal_code, COALESCE(terminal_name, ''),
		       COALESCE(device_id, ''), is_active, COALESCE(metadata, '{}'),
		       COALESCE(created_at, ''), COALESCE(updated_at, '')
		FROM pos_terminals
		WHERE %s
		ORDER BY id ASC
	`, strings.Join(where, " AND "))

	rows, err := db.QueryContext(c.Request.Context(), query, args...)
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_LIST_POS_TERMINALS")
		return
	}
	defer rows.Close()

	terminals := make([]map[string]interface{}, 0)
	for rows.Next() {
		var (
			id           int64
			storeID      int64
			terminalCode string
			terminalName string
			deviceID     string
			isActive     bool
			metadataRaw  string
			createdAt    string
			updatedAt    string
		)
		if err := rows.Scan(&id, &storeID, &terminalCode, &terminalName, &deviceID, &isActive, &metadataRaw, &createdAt, &updatedAt); err != nil {
			respondErr(c, http.StatusInternalServerError, "FAILED_TO_SCAN_POS_TERMINAL")
			return
		}
		terminals = append(terminals, map[string]interface{}{
			"id":            id,
			"store_id":      storeID,
			"terminal_code": terminalCode,
			"terminal_name": terminalName,
			"device_id":     deviceID,
			"is_active":     isActive,
			"metadata":      parseJSONMap(metadataRaw),
			"created_at":    createdAt,
			"updated_at":    updatedAt,
		})
	}
	respondOK(c, terminals)
}

// ============================================================================
// 2. Users (Explicit non-sensitive columns ONLY)
// ============================================================================

func (e *EngineInstance) handleListUsers(c *gin.Context) {
	db, ok := e.requireDB(c)
	if !ok {
		return
	}

	rows, err := db.QueryContext(c.Request.Context(), `
		SELECT
			u.id,
			u.username,
			COALESCE(u.email, ''),
			COALESCE(u.first_name, ''),
			COALESCE(u.last_name, ''),
			u.is_active,
			COALESCE(u.tenant_id, ''),
			COALESCE(u.metadata, '{}'),
			COALESCE((
				SELECT r.code
				FROM user_roles ur
				JOIN roles r ON r.id = ur.role_id
				WHERE ur.user_id = u.id
				ORDER BY ur.id ASC
				LIMIT 1
			), '') AS role_code
		FROM users u
		ORDER BY u.id ASC
	`)
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_LIST_USERS")
		return
	}
	defer rows.Close()

	users := make([]map[string]interface{}, 0)
	for rows.Next() {
		var (
			id          int64
			username    string
			email       string
			firstName   string
			lastName    string
			isActive    bool
			tenantID    string
			metadataRaw string
			roleCode    string
		)
		if err := rows.Scan(&id, &username, &email, &firstName, &lastName, &isActive, &tenantID, &metadataRaw, &roleCode); err != nil {
			respondErr(c, http.StatusInternalServerError, "FAILED_TO_SCAN_USER")
			return
		}
		users = append(users, map[string]interface{}{
			"id":         id,
			"username":   username,
			"email":      email,
			"first_name": firstName,
			"last_name":  lastName,
			"role":       resolveUserRole(roleCode, metadataRaw),
			"is_active":  isActive,
			"tenant_id":  tenantID,
		})
	}
	respondOK(c, users)
}

// ============================================================================
// 3. Products
// ============================================================================

const productSelectCols = `
	p.id,
	p.organization_id,
	p.sku,
	p.name,
	COALESCE(p.description, ''),
	p.category_id,
	p.brand_id,
	p.base_uom_id,
	COALESCE(p.product_type, ''),
	p.tax_category_id,
	p.is_serialized,
	p.is_batch_managed,
	p.is_active,
	p.is_sellable,
	p.is_purchasable,
	p.allow_decimal_quantity,
	p.track_inventory,
	COALESCE(p.cost_price, 0),
	COALESCE((
		SELECT pp.price
		FROM product_prices pp
		WHERE pp.product_id = p.id AND pp.is_active = 1
		ORDER BY pp.id ASC
		LIMIT 1
	), 0) AS unit_price,
	COALESCE((
		SELECT pb.barcode
		FROM product_barcodes pb
		WHERE pb.product_id = p.id
		ORDER BY pb.is_primary DESC, pb.id ASC
		LIMIT 1
	), '') AS barcode,
	COALESCE(tc.tax_rate, 0) AS tax_rate,
	COALESCE(p.metadata, '{}'),
	COALESCE(p.created_at, ''),
	COALESCE(p.updated_at, '')
`

func scanProductRow(s rowScanner) (map[string]interface{}, error) {
	var (
		id                int64
		orgID             int64
		sku               string
		name              string
		description       string
		categoryID        sql.NullInt64
		brandID           sql.NullInt64
		baseUOMID         sql.NullInt64
		productType       string
		taxCategoryID     sql.NullInt64
		isSerialized      bool
		isBatchManaged    bool
		isActive          bool
		isSellable        bool
		isPurchasable     bool
		allowDecimalQty   bool
		trackInventory    bool
		costPrice         float64
		unitPrice         float64
		barcode           string
		taxRate           float64
		metadataRaw       string
		createdAt         string
		updatedAt         string
	)
	if err := s.Scan(
		&id, &orgID, &sku, &name, &description,
		&categoryID, &brandID, &baseUOMID, &productType, &taxCategoryID,
		&isSerialized, &isBatchManaged, &isActive, &isSellable, &isPurchasable,
		&allowDecimalQty, &trackInventory, &costPrice, &unitPrice, &barcode, &taxRate,
		&metadataRaw, &createdAt, &updatedAt,
	); err != nil {
		return nil, err
	}

	rec := map[string]interface{}{
		"id":                     id,
		"organization_id":        orgID,
		"sku":                    sku,
		"name":                   name,
		"description":            description,
		"category_id":            nil,
		"brand_id":               nil,
		"base_uom_id":            nil,
		"product_type":           productType,
		"tax_category_id":        nil,
		"is_serialized":          isSerialized,
		"is_batch_managed":       isBatchManaged,
		"is_active":              isActive,
		"is_sellable":            isSellable,
		"is_purchasable":         isPurchasable,
		"allow_decimal_quantity": allowDecimalQty,
		"track_inventory":        trackInventory,
		"cost_price":             costPrice,
		"price":                  unitPrice,
		"barcode":                barcode,
		"tax_rate":               taxRate,
		"metadata":               parseJSONMap(metadataRaw),
		"created_at":             createdAt,
		"updated_at":             updatedAt,
	}
	if categoryID.Valid {
		rec["category_id"] = categoryID.Int64
	}
	if brandID.Valid {
		rec["brand_id"] = brandID.Int64
	}
	if baseUOMID.Valid {
		rec["base_uom_id"] = baseUOMID.Int64
	}
	if taxCategoryID.Valid {
		rec["tax_category_id"] = taxCategoryID.Int64
	}
	return rec, nil
}

func (e *EngineInstance) handleListProducts(c *gin.Context) {
	db, ok := e.requireDB(c)
	if !ok {
		return
	}

	limit, offset := parsePagination(c, 100)
	where := []string{"1=1"}
	args := []interface{}{}

	if q := strings.TrimSpace(c.Query("q")); q != "" {
		like := "%" + strings.ToLower(q) + "%"
		where = append(where, `(
			LOWER(p.name) LIKE ?
			OR LOWER(p.sku) LIKE ?
			OR LOWER(COALESCE(p.description, '')) LIKE ?
			OR EXISTS (SELECT 1 FROM product_barcodes pb WHERE pb.product_id = p.id AND LOWER(pb.barcode) LIKE ?)
		)`)
		args = append(args, like, like, like, like)
	}
	if catRaw := strings.TrimSpace(c.Query("category_id")); catRaw != "" {
		if cid, err := strconv.ParseInt(catRaw, 10, 64); err == nil && cid > 0 {
			where = append(where, "p.category_id = ?")
			args = append(args, cid)
		}
	}
	if bc := strings.TrimSpace(c.Query("barcode")); bc != "" {
		where = append(where, `(EXISTS (SELECT 1 FROM product_barcodes pb WHERE pb.product_id = p.id AND pb.barcode = ?) OR p.sku = ?)`)
		args = append(args, bc, bc)
	}

	query := fmt.Sprintf(`
		SELECT %s
		FROM products p
		LEFT JOIN tax_categories tc ON tc.id = p.tax_category_id
		WHERE %s
		ORDER BY p.id ASC
		LIMIT ? OFFSET ?
	`, productSelectCols, strings.Join(where, " AND "))
	args = append(args, limit, offset)

	rows, err := db.QueryContext(c.Request.Context(), query, args...)
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_LIST_PRODUCTS")
		return
	}
	defer rows.Close()

	products := make([]map[string]interface{}, 0)
	for rows.Next() {
		rec, err := scanProductRow(rows)
		if err != nil {
			respondErr(c, http.StatusInternalServerError, "FAILED_TO_SCAN_PRODUCT")
			return
		}
		products = append(products, rec)
	}
	respondOK(c, products)
}

func (e *EngineInstance) handleGetProduct(c *gin.Context) {
	db, ok := e.requireDB(c)
	if !ok {
		return
	}
	id, err := strconv.ParseInt(c.Param("id"), 10, 64)
	if err != nil || id <= 0 {
		respondErr(c, http.StatusBadRequest, "INVALID_PRODUCT_ID")
		return
	}

	row := db.QueryRowContext(c.Request.Context(), fmt.Sprintf(`
		SELECT %s
		FROM products p
		LEFT JOIN tax_categories tc ON tc.id = p.tax_category_id
		WHERE p.id = ?
	`, productSelectCols), id)

	rec, err := scanProductRow(row)
	if errors.Is(err, sql.ErrNoRows) {
		respondErr(c, http.StatusNotFound, "PRODUCT_NOT_FOUND")
		return
	}
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_GET_PRODUCT")
		return
	}
	respondOK(c, rec)
}

func (e *EngineInstance) handleGetProductByBarcode(c *gin.Context) {
	db, ok := e.requireDB(c)
	if !ok {
		return
	}
	barcode := strings.TrimSpace(c.Param("barcode"))
	if barcode == "" {
		respondErr(c, http.StatusBadRequest, "BARCODE_REQUIRED")
		return
	}

	row := db.QueryRowContext(c.Request.Context(), fmt.Sprintf(`
		SELECT %s
		FROM products p
		LEFT JOIN tax_categories tc ON tc.id = p.tax_category_id
		WHERE EXISTS (SELECT 1 FROM product_barcodes pb WHERE pb.product_id = p.id AND pb.barcode = ?)
		   OR p.sku = ?
		LIMIT 1
	`, productSelectCols), barcode, barcode)

	rec, err := scanProductRow(row)
	if errors.Is(err, sql.ErrNoRows) {
		respondErr(c, http.StatusNotFound, "PRODUCT_NOT_FOUND")
		return
	}
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_GET_PRODUCT_BY_BARCODE")
		return
	}
	respondOK(c, rec)
}

// ============================================================================
// 4. Customers (UUID PK + Atomic Outbox)
// ============================================================================

type customerUpsertRequest struct {
	ID                 string      `json:"id"`
	OrganizationID     int64       `json:"organization_id"`
	CustomerCode       string      `json:"customer_code"`
	Name               string      `json:"name"`
	Email              string      `json:"email"`
	Phone              string      `json:"phone"`
	Address            string      `json:"address"`
	CustomerType       string      `json:"customer_type"`
	PriceListID        *int64      `json:"price_list_id"`
	CreditLimit        float64     `json:"credit_limit"`
	OutstandingBalance float64     `json:"outstanding_balance"`
	LoyaltyPoints      float64     `json:"loyalty_points"`
	LoyaltyTier        string      `json:"loyalty_tier"`
	IsActive           *bool       `json:"is_active"`
	Metadata           interface{} `json:"metadata"`
}

func scanCustomerRow(s rowScanner) (map[string]interface{}, error) {
	var (
		id                 string
		orgID              int64
		code               string
		name               string
		email              string
		phone              string
		address            string
		customerType       string
		priceListID        sql.NullInt64
		creditLimit        float64
		outstandingBalance float64
		loyaltyPoints      float64
		loyaltyTier        string
		isActive           bool
		metadataRaw        string
		createdAt          string
		updatedAt          string
	)
	if err := s.Scan(
		&id, &orgID, &code, &name, &email, &phone, &address,
		&customerType, &priceListID, &creditLimit, &outstandingBalance,
		&loyaltyPoints, &loyaltyTier, &isActive, &metadataRaw, &createdAt, &updatedAt,
	); err != nil {
		return nil, err
	}
	rec := map[string]interface{}{
		"id":                  id,
		"organization_id":     orgID,
		"customer_code":       code,
		"name":                name,
		"email":               email,
		"phone":               phone,
		"address":             address,
		"customer_type":       customerType,
		"price_list_id":       nil,
		"credit_limit":        creditLimit,
		"outstanding_balance": outstandingBalance,
		"loyalty_points":      loyaltyPoints,
		"loyalty_tier":        loyaltyTier,
		"is_active":           isActive,
		"metadata":            parseJSONMap(metadataRaw),
		"created_at":          createdAt,
		"updated_at":          updatedAt,
	}
	if priceListID.Valid {
		rec["price_list_id"] = priceListID.Int64
	}
	return rec, nil
}

const customerSelectCols = `
	id, organization_id, customer_code, name,
	COALESCE(email, ''), COALESCE(phone, ''), COALESCE(address, ''),
	COALESCE(customer_type, ''), price_list_id,
	COALESCE(credit_limit, 0), COALESCE(outstanding_balance, 0),
	COALESCE(loyalty_points, 0), COALESCE(loyalty_tier, 'bronze'),
	is_active, COALESCE(metadata, '{}'),
	COALESCE(created_at, ''), COALESCE(updated_at, '')
`

func (e *EngineInstance) handleListCustomers(c *gin.Context) {
	db, ok := e.requireDB(c)
	if !ok {
		return
	}
	limit, offset := parsePagination(c, 100)
	where := []string{"1=1"}
	args := []interface{}{}
	if q := strings.TrimSpace(c.Query("q")); q != "" {
		like := "%" + strings.ToLower(q) + "%"
		where = append(where, `(LOWER(name) LIKE ? OR LOWER(customer_code) LIKE ? OR LOWER(COALESCE(email,'')) LIKE ? OR LOWER(COALESCE(phone,'')) LIKE ?)`)
		args = append(args, like, like, like, like)
	}
	query := fmt.Sprintf(`SELECT %s FROM customers WHERE %s ORDER BY created_at DESC, id ASC LIMIT ? OFFSET ?`, customerSelectCols, strings.Join(where, " AND "))
	args = append(args, limit, offset)

	rows, err := db.QueryContext(c.Request.Context(), query, args...)
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_LIST_CUSTOMERS")
		return
	}
	defer rows.Close()

	customers := make([]map[string]interface{}, 0)
	for rows.Next() {
		rec, err := scanCustomerRow(rows)
		if err != nil {
			respondErr(c, http.StatusInternalServerError, "FAILED_TO_SCAN_CUSTOMER")
			return
		}
		customers = append(customers, rec)
	}
	respondOK(c, customers)
}

func (e *EngineInstance) handleGetCustomer(c *gin.Context) {
	db, ok := e.requireDB(c)
	if !ok {
		return
	}
	id := strings.TrimSpace(c.Param("id"))
	row := db.QueryRowContext(c.Request.Context(), fmt.Sprintf(`SELECT %s FROM customers WHERE id = ?`, customerSelectCols), id)
	rec, err := scanCustomerRow(row)
	if errors.Is(err, sql.ErrNoRows) {
		respondErr(c, http.StatusNotFound, "CUSTOMER_NOT_FOUND")
		return
	}
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_GET_CUSTOMER")
		return
	}
	respondOK(c, rec)
}

func (e *EngineInstance) handleCreateCustomer(c *gin.Context) {
	db, ok := e.requireDB(c)
	if !ok {
		return
	}
	var req customerUpsertRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		respondErr(c, http.StatusBadRequest, "INVALID_JSON_PAYLOAD")
		return
	}
	req.Name = strings.TrimSpace(req.Name)
	if req.Name == "" {
		respondErr(c, http.StatusBadRequest, "CUSTOMER_NAME_REQUIRED")
		return
	}

	ctx := c.Request.Context()
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_BEGIN_TX")
		return
	}
	defer func() { _ = tx.Rollback() }()

	custID := ensureOrResolveUUID(req.ID)
	orgID := resolveDefaultOrgID(ctx, tx, req.OrganizationID)
	code := strings.TrimSpace(req.CustomerCode)
	if code == "" {
		code = "CUST-" + strings.ToUpper(custID[:8])
	}
	loyaltyTier := strings.TrimSpace(req.LoyaltyTier)
	if loyaltyTier == "" {
		loyaltyTier = "bronze"
	}
	isActive := true
	if req.IsActive != nil {
		isActive = *req.IsActive
	}
	metaJSON := marshalJSONOrDefault(req.Metadata, "{}")
	now := nowRFC3339()

	_, err = tx.ExecContext(ctx, `
		INSERT INTO customers (
			id, organization_id, customer_code, name, email, phone, address,
			customer_type, price_list_id, credit_limit, outstanding_balance,
			loyalty_points, loyalty_tier, is_active, metadata, created_at, updated_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
	`, custID, orgID, code, req.Name, req.Email, req.Phone, req.Address,
		req.CustomerType, nullInt64(req.PriceListID), round2(req.CreditLimit),
		round2(req.OutstandingBalance), round2(req.LoyaltyPoints), loyaltyTier,
		isActive, metaJSON, now, now)
	if err != nil {
		respondErr(c, http.StatusInternalServerError, fmt.Sprintf("FAILED_TO_CREATE_CUSTOMER: %v", err))
		return
	}

	payload := map[string]interface{}{
		"id":                  custID,
		"organization_id":     orgID,
		"customer_code":       code,
		"name":                req.Name,
		"email":               req.Email,
		"phone":               req.Phone,
		"address":             req.Address,
		"customer_type":       req.CustomerType,
		"credit_limit":        round2(req.CreditLimit),
		"outstanding_balance": round2(req.OutstandingBalance),
		"loyalty_points":      round2(req.LoyaltyPoints),
		"loyalty_tier":        loyaltyTier,
		"is_active":           isActive,
		"metadata":            metaJSON,
		"created_at":          now,
		"updated_at":          now,
	}
	if err := enqueueOutboxTx(ctx, tx, "customers", custID, "INSERT", payload, 15, custID); err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_ENQUEUE_OUTBOX")
		return
	}

	if err := tx.Commit(); err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_COMMIT_TX")
		return
	}

	row := db.QueryRowContext(ctx, fmt.Sprintf(`SELECT %s FROM customers WHERE id = ?`, customerSelectCols), custID)
	rec, err := scanCustomerRow(row)
	if err != nil {
		respondCreated(c, payload)
		return
	}
	respondCreated(c, rec)
}

func (e *EngineInstance) handleUpdateCustomer(c *gin.Context) {
	db, ok := e.requireDB(c)
	if !ok {
		return
	}
	custID := strings.TrimSpace(c.Param("id"))
	if custID == "" {
		respondErr(c, http.StatusBadRequest, "CUSTOMER_ID_REQUIRED")
		return
	}

	var req map[string]interface{}
	if err := c.ShouldBindJSON(&req); err != nil {
		respondErr(c, http.StatusBadRequest, "INVALID_JSON_PAYLOAD")
		return
	}

	ctx := c.Request.Context()
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_BEGIN_TX")
		return
	}
	defer func() { _ = tx.Rollback() }()

	existingRow := tx.QueryRowContext(ctx, fmt.Sprintf(`SELECT %s FROM customers WHERE id = ?`, customerSelectCols), custID)
	existing, err := scanCustomerRow(existingRow)
	if errors.Is(err, sql.ErrNoRows) {
		respondErr(c, http.StatusNotFound, "CUSTOMER_NOT_FOUND")
		return
	}
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_LOAD_CUSTOMER")
		return
	}

	name := firstNonEmpty(stringVal(req["name"]), stringVal(existing["name"]))
	email := stringVal(existing["email"])
	if _, has := req["email"]; has {
		email = stringVal(req["email"])
	}
	phone := stringVal(existing["phone"])
	if _, has := req["phone"]; has {
		phone = stringVal(req["phone"])
	}
	address := stringVal(existing["address"])
	if _, has := req["address"]; has {
		address = stringVal(req["address"])
	}
	customerType := stringVal(existing["customer_type"])
	if _, has := req["customer_type"]; has {
		customerType = stringVal(req["customer_type"])
	}
	loyaltyTier := stringVal(existing["loyalty_tier"])
	if _, has := req["loyalty_tier"]; has {
		loyaltyTier = firstNonEmpty(stringVal(req["loyalty_tier"]), "bronze")
	}
	creditLimit := float64Val(existing["credit_limit"])
	if _, has := req["credit_limit"]; has {
		creditLimit = round2(float64Val(req["credit_limit"]))
	}
	isActive, _ := existing["is_active"].(bool)
	if v, has := req["is_active"].(bool); has {
		isActive = v
	}
	metaJSON := marshalJSONOrDefault(existing["metadata"], "{}")
	if _, has := req["metadata"]; has {
		metaJSON = marshalJSONOrDefault(req["metadata"], "{}")
	}
	now := nowRFC3339()

	_, err = tx.ExecContext(ctx, `
		UPDATE customers
		SET name = ?, email = ?, phone = ?, address = ?, customer_type = ?,
		    credit_limit = ?, loyalty_tier = ?, is_active = ?, metadata = ?, updated_at = ?
		WHERE id = ?
	`, name, email, phone, address, customerType, creditLimit, loyaltyTier, isActive, metaJSON, now, custID)
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_UPDATE_CUSTOMER")
		return
	}

	payload := map[string]interface{}{
		"id":              custID,
		"organization_id": existing["organization_id"],
		"customer_code":   existing["customer_code"],
		"name":            name,
		"email":           email,
		"phone":           phone,
		"address":         address,
		"customer_type":   customerType,
		"credit_limit":    creditLimit,
		"loyalty_tier":    loyaltyTier,
		"is_active":       isActive,
		"metadata":        metaJSON,
		"updated_at":      now,
	}
	if err := enqueueOutboxTx(ctx, tx, "customers", custID, "UPDATE", payload, 15, custID); err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_ENQUEUE_OUTBOX")
		return
	}

	if err := tx.Commit(); err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_COMMIT_TX")
		return
	}

	updatedRow := db.QueryRowContext(ctx, fmt.Sprintf(`SELECT %s FROM customers WHERE id = ?`, customerSelectCols), custID)
	rec, err := scanCustomerRow(updatedRow)
	if err != nil {
		respondOK(c, payload)
		return
	}
	respondOK(c, rec)
}

// ============================================================================
// 5. Carts & Cart Items
// ============================================================================

type createCartRequest struct {
	ID              string      `json:"id"`
	CartNumber      string      `json:"cart_number"`
	OrganizationID  int64       `json:"organization_id"`
	StoreID         *int64      `json:"store_id"`
	CustomerID      interface{} `json:"customer_id"`
	GuestIdentifier string      `json:"guest_identifier"`
	GuestEmail      string      `json:"guest_email"`
	GuestPhone      string      `json:"guest_phone"`
	CartStatus      string      `json:"cart_status"`
	CartType        string      `json:"cart_type"`
	Channel         string      `json:"channel"`
	PaymentMethod   string      `json:"payment_method"`
	PaymentGateway  string      `json:"payment_gateway"`
	CreatedByUserID *int64      `json:"created_by_user_id"`
	CashierID       *int64      `json:"cashier_id"`
	POSTerminalID   *int64      `json:"pos_terminal_id"`
	CouponCode      string      `json:"coupon_code"`
	DiscountCode    string      `json:"discount_code"`
	ShippingAddress interface{} `json:"shipping_address"`
	BillingAddress  interface{} `json:"billing_address"`
	ShippingMethod  string      `json:"shipping_method"`
	ExpiresAt       string      `json:"expires_at"`
	Notes           string      `json:"notes"`
	Metadata        interface{} `json:"metadata"`
}

type addCartItemRequest struct {
	OrganizationID   int64       `json:"organization_id"`
	PriceListID      *int64      `json:"price_list_id"`
	ProductID        int64       `json:"product_id"`
	ProductVariantID *int64      `json:"product_variant_id"`
	Quantity         float64     `json:"quantity"`
	UOMID            *int64      `json:"uom_id"`
	UnitPrice        float64     `json:"unit_price"`
	DiscountAmount   float64     `json:"discount_amount"`
	TaxAmount        float64     `json:"tax_amount"`
	BatchNumber      string      `json:"batch_number"`
	SerialNumber     string      `json:"serial_number"`
	Notes            string      `json:"notes"`
	Metadata         interface{} `json:"metadata"`
}

type updateCartItemQtyRequest struct {
	DeltaQuantity interface{} `json:"delta_quantity"`
	Quantity      interface{} `json:"quantity"`
}

type updateCartStatusRequest struct {
	CartStatus         string      `json:"cart_status"`
	ConvertedAt        *string     `json:"converted_at"`
	ConvertedToOrderID *string     `json:"converted_to_order_id"`
	Notes              *string     `json:"notes"`
	Metadata           interface{} `json:"metadata"`
}

func flexOptionalString(v interface{}) string {
	if v == nil {
		return ""
	}
	switch x := v.(type) {
	case string:
		s := strings.TrimSpace(x)
		if s == "" || strings.EqualFold(s, "null") || s == "0" {
			return ""
		}
		return s
	case float64:
		if x == 0 {
			return ""
		}
		return strconv.FormatInt(int64(x), 10)
	default:
		s := strings.TrimSpace(fmt.Sprintf("%v", v))
		if s == "" || strings.EqualFold(s, "null") || s == "0" {
			return ""
		}
		return s
	}
}

func parseFlexFloat(v interface{}) (float64, bool) {
	if v == nil {
		return 0, false
	}
	switch x := v.(type) {
	case float64:
		if math.IsNaN(x) || math.IsInf(x, 0) {
			return 0, false
		}
		return x, true
	case int:
		return float64(x), true
	case int64:
		return float64(x), true
	case json.Number:
		f, err := x.Float64()
		if err != nil || math.IsNaN(f) || math.IsInf(f, 0) {
			return 0, false
		}
		return f, true
	case string:
		s := strings.TrimSpace(x)
		if s == "" {
			return 0, false
		}
		f, err := strconv.ParseFloat(s, 64)
		if err != nil || math.IsNaN(f) || math.IsInf(f, 0) {
			return 0, false
		}
		return f, true
	default:
		return 0, false
	}
}

const cartSelectCols = `
	id, cart_number, organization_id, store_id, customer_id,
	COALESCE(guest_identifier, ''), COALESCE(guest_email, ''), COALESCE(guest_phone, ''),
	cart_status, cart_type, COALESCE(channel, 'pos'),
	COALESCE(payment_method, ''), COALESCE(payment_gateway, ''),
	cashier_id, pos_terminal_id,
	COALESCE(subtotal, 0), COALESCE(discount_amount, 0), COALESCE(tax_amount, 0),
	COALESCE(total_amount, 0), COALESCE(coupon_code, ''), COALESCE(discount_code, ''),
	COALESCE(converted_to_order_id, ''), COALESCE(converted_at, ''),
	COALESCE(notes, ''), COALESCE(metadata, '{}'),
	COALESCE(created_at, ''), COALESCE(updated_at, '')
`

func (e *EngineInstance) handleListCarts(c *gin.Context) {
	db, ok := e.requireDB(c)
	if !ok {
		return
	}
	limit, offset := parsePagination(c, 50)
	where := []string{"1=1"}
	args := []interface{}{}
	if status := firstNonEmpty(c.Query("cart_status"), c.Query("status")); status != "" {
		where = append(where, "cart_status = ?")
		args = append(args, status)
	}
	if storeRaw := strings.TrimSpace(c.Query("store_id")); storeRaw != "" {
		if sid, err := strconv.ParseInt(storeRaw, 10, 64); err == nil && sid > 0 {
			where = append(where, "store_id = ?")
			args = append(args, sid)
		}
	}

	query := fmt.Sprintf(`
		SELECT %s
		FROM carts
		WHERE %s
		ORDER BY created_at DESC
		LIMIT ? OFFSET ?
	`, cartSelectCols, strings.Join(where, " AND "))
	args = append(args, limit, offset)

	rows, err := db.QueryContext(c.Request.Context(), query, args...)
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_LIST_CARTS")
		return
	}
	defer rows.Close()

	carts := make([]map[string]interface{}, 0)
	for rows.Next() {
		rec, err := scanCartRow(rows)
		if err != nil {
			respondErr(c, http.StatusInternalServerError, "FAILED_TO_SCAN_CART")
			return
		}
		carts = append(carts, rec)
	}
	respondOK(c, carts)
}

func (e *EngineInstance) handleListAbandonedCarts(c *gin.Context) {
	db, ok := e.requireDB(c)
	if !ok {
		return
	}
	limit, offset := parsePagination(c, 50)
	where := []string{"cart_status IN ('abandoned', 'draft')"}
	args := []interface{}{}
	if storeRaw := strings.TrimSpace(c.Query("store_id")); storeRaw != "" {
		if sid, err := strconv.ParseInt(storeRaw, 10, 64); err == nil && sid > 0 {
			where = append(where, "store_id = ?")
			args = append(args, sid)
		}
	}
	query := fmt.Sprintf(`
		SELECT %s
		FROM carts
		WHERE %s
		ORDER BY updated_at DESC, created_at DESC
		LIMIT ? OFFSET ?
	`, cartSelectCols, strings.Join(where, " AND "))
	args = append(args, limit, offset)

	rows, err := db.QueryContext(c.Request.Context(), query, args...)
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_LIST_ABANDONED_CARTS")
		return
	}
	defer rows.Close()

	carts := make([]map[string]interface{}, 0)
	for rows.Next() {
		rec, err := scanCartRow(rows)
		if err != nil {
			respondErr(c, http.StatusInternalServerError, "FAILED_TO_SCAN_CART")
			return
		}
		carts = append(carts, rec)
	}
	respondOK(c, carts)
}

func (e *EngineInstance) handleListDraftCartsByCashier(c *gin.Context) {
	db, ok := e.requireDB(c)
	if !ok {
		return
	}
	cashierID, err := strconv.ParseInt(strings.TrimSpace(c.Param("cashierId")), 10, 64)
	if err != nil || cashierID <= 0 {
		respondErr(c, http.StatusBadRequest, "INVALID_CASHIER_ID")
		return
	}
	limit, offset := parsePagination(c, 50)
	query := fmt.Sprintf(`
		SELECT %s
		FROM carts
		WHERE cart_status = 'draft' AND cashier_id = ?
		ORDER BY updated_at DESC, created_at DESC
		LIMIT ? OFFSET ?
	`, cartSelectCols)

	rows, err := db.QueryContext(c.Request.Context(), query, cashierID, limit, offset)
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_LIST_DRAFT_CARTS")
		return
	}
	defer rows.Close()

	carts := make([]map[string]interface{}, 0)
	for rows.Next() {
		rec, err := scanCartRow(rows)
		if err != nil {
			respondErr(c, http.StatusInternalServerError, "FAILED_TO_SCAN_CART")
			return
		}
		carts = append(carts, rec)
	}
	respondOK(c, carts)
}

func (e *EngineInstance) handleGetCartByNumber(c *gin.Context) {
	db, ok := e.requireDB(c)
	if !ok {
		return
	}
	cartNum := strings.TrimSpace(c.Param("cartNumber"))
	if cartNum == "" {
		respondErr(c, http.StatusBadRequest, "CART_NUMBER_REQUIRED")
		return
	}
	var cartID string
	if err := db.QueryRowContext(c.Request.Context(), `SELECT id FROM carts WHERE cart_number = ?`, cartNum).Scan(&cartID); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			respondErr(c, http.StatusNotFound, "CART_NOT_FOUND")
			return
		}
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_GET_CART")
		return
	}
	cart, err := loadCartWithItems(c.Request.Context(), db, cartID)
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_GET_CART")
		return
	}
	respondOK(c, cart)
}

func scanCartRow(s rowScanner) (map[string]interface{}, error) {
	var (
		id, cartNumber, guestID, guestEmail, guestPhone string
		cartStatus, cartType, channel                   string
		payMethod, payGateway                           string
		couponCode, discountCode                        string
		convertedToOrderID, convertedAt                 string
		notes, metadataRaw, createdAt, updatedAt        string
		orgID                                           int64
		storeID, cashierID, terminalID                  sql.NullInt64
		customerID                                      sql.NullString
		subtotal, discount, tax, total                  float64
	)
	if err := s.Scan(
		&id, &cartNumber, &orgID, &storeID, &customerID,
		&guestID, &guestEmail, &guestPhone,
		&cartStatus, &cartType, &channel,
		&payMethod, &payGateway,
		&cashierID, &terminalID,
		&subtotal, &discount, &tax, &total, &couponCode, &discountCode,
		&convertedToOrderID, &convertedAt,
		&notes, &metadataRaw, &createdAt, &updatedAt,
	); err != nil {
		return nil, err
	}
	rec := map[string]interface{}{
		"id":                    id,
		"cart_number":           cartNumber,
		"organization_id":       orgID,
		"store_id":              nil,
		"customer_id":           nil,
		"guest_identifier":      guestID,
		"guest_email":           guestEmail,
		"guest_phone":           guestPhone,
		"cart_status":           cartStatus,
		"cart_type":             cartType,
		"channel":               channel,
		"payment_method":        payMethod,
		"payment_gateway":       payGateway,
		"cashier_id":            nil,
		"pos_terminal_id":       nil,
		"subtotal":              round2(subtotal),
		"discount_amount":       round2(discount),
		"tax_amount":            round2(tax),
		"total_amount":          round2(total),
		"coupon_code":           couponCode,
		"discount_code":         discountCode,
		"converted_to_order_id": convertedToOrderID,
		"converted_at":          convertedAt,
		"notes":                 notes,
		"metadata":              parseJSONMap(metadataRaw),
		"created_at":            createdAt,
		"updated_at":            updatedAt,
	}
	if storeID.Valid {
		rec["store_id"] = storeID.Int64
	}
	if customerID.Valid {
		rec["customer_id"] = customerID.String
	}
	if cashierID.Valid {
		rec["cashier_id"] = cashierID.Int64
	}
	if terminalID.Valid {
		rec["pos_terminal_id"] = terminalID.Int64
	}
	return rec, nil
}

func loadCartWithItems(ctx context.Context, db *sql.DB, cartID string) (map[string]interface{}, error) {
	row := db.QueryRowContext(ctx, fmt.Sprintf(`
		SELECT %s
		FROM carts
		WHERE id = ?
	`, cartSelectCols), cartID)
	cart, err := scanCartRow(row)
	if err != nil {
		return nil, err
	}

	rows, err := db.QueryContext(ctx, `
		SELECT ci.id, ci.cart_id, ci.organization_id, ci.product_id, ci.product_variant_id,
		       ci.quantity, ci.uom_id, ci.unit_price, COALESCE(ci.discount_amount, 0),
		       COALESCE(ci.tax_amount, 0), ci.line_total, ci.price_list_id, ci.tax_category_id,
		       COALESCE(ci.batch_number, ''), COALESCE(ci.serial_number, ''),
		       COALESCE(ci.notes, ''), COALESCE(ci.metadata, '{}'),
		       COALESCE(p.name, ''), COALESCE(p.sku, ''),
		       COALESCE(u.name, ''), COALESCE(u.code, '')
		FROM cart_items ci
		LEFT JOIN products p ON p.id = ci.product_id
		LEFT JOIN units_of_measure u ON u.id = ci.uom_id
		WHERE ci.cart_id = ?
		ORDER BY ci.added_at ASC, ci.id ASC
	`, cartID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	items := make([]map[string]interface{}, 0)
	for rows.Next() {
		var (
			id, cid, batchNum, serialNum, notes, metaRaw string
			prodName, prodSKU, uomName, uomCode          string
			orgID, productID                             int64
			variantID, uomID, priceListID, taxCatID      sql.NullInt64
			qty, unitPrice, discount, tax, lineTotal     float64
		)
		if err := rows.Scan(
			&id, &cid, &orgID, &productID, &variantID,
			&qty, &uomID, &unitPrice, &discount,
			&tax, &lineTotal, &priceListID, &taxCatID,
			&batchNum, &serialNum, &notes, &metaRaw,
			&prodName, &prodSKU, &uomName, &uomCode,
		); err != nil {
			return nil, err
		}
		item := map[string]interface{}{
			"id":                 id,
			"cart_id":            cid,
			"organization_id":    orgID,
			"product_id":         productID,
			"product_variant_id": nil,
			"product_name":       prodName,
			"product_sku":        prodSKU,
			"quantity":           qty,
			"uom_id":             nil,
			"uom_name":           uomName,
			"uom_code":           uomCode,
			"price_list_id":      nil,
			"tax_category_id":    nil,
			"unit_price":         round2(unitPrice),
			"discount_amount":    round2(discount),
			"tax_amount":         round2(tax),
			"line_total":         round2(lineTotal),
			"batch_number":       batchNum,
			"serial_number":      serialNum,
			"notes":              notes,
			"metadata":           parseJSONMap(metaRaw),
		}
		if variantID.Valid {
			item["product_variant_id"] = variantID.Int64
		}
		if uomID.Valid {
			item["uom_id"] = uomID.Int64
		}
		if priceListID.Valid {
			item["price_list_id"] = priceListID.Int64
		}
		if taxCatID.Valid {
			item["tax_category_id"] = taxCatID.Int64
		}
		items = append(items, item)
	}

	// Provide both flat fields (for legacy callers/tests) and nested { cart, items }
	// expected by Angular CartApiService.scheduleCartRefresh().
	cartSummary := make(map[string]interface{}, len(cart))
	for k, v := range cart {
		cartSummary[k] = v
	}
	cart["cart"] = cartSummary
	cart["items"] = items
	return cart, nil
}

func (e *EngineInstance) handleCreateCart(c *gin.Context) {
	db, ok := e.requireDB(c)
	if !ok {
		return
	}
	var req createCartRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		respondErr(c, http.StatusBadRequest, "INVALID_JSON_PAYLOAD")
		return
	}

	ctx := c.Request.Context()
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_BEGIN_TX")
		return
	}
	defer func() { _ = tx.Rollback() }()

	cartID := ensureOrResolveUUID(req.ID)
	orgID := resolveDefaultOrgID(ctx, tx, req.OrganizationID)
	cartNumber := strings.TrimSpace(req.CartNumber)
	if cartNumber == "" {
		cartNumber = fmt.Sprintf("CART-%d-%s", time.Now().UTC().UnixMilli(), cartID[:6])
	}
	customerID := flexOptionalString(req.CustomerID)
	guestID := strings.TrimSpace(req.GuestIdentifier)
	if customerID == "" && guestID == "" {
		guestID = "walk-in-" + cartID[:8]
	}
	cartStatus := firstNonEmpty(req.CartStatus, "draft")
	cartType := firstNonEmpty(req.CartType, "standard")
	channel := firstNonEmpty(req.Channel, "pos")
	metaJSON := marshalJSONOrDefault(req.Metadata, "{}")
	shipJSON := marshalJSONOrDefault(req.ShippingAddress, "{}")
	billJSON := marshalJSONOrDefault(req.BillingAddress, "{}")
	now := nowRFC3339()

	_, err = tx.ExecContext(ctx, `
		INSERT INTO carts (
			id, cart_number, organization_id, store_id, customer_id,
			guest_identifier, guest_email, guest_phone,
			cart_status, cart_type, channel, payment_method, payment_gateway,
			created_by_user_id, cashier_id, pos_terminal_id,
			coupon_code, discount_code, shipping_address, billing_address,
			shipping_method, expires_at, notes, metadata, created_at, updated_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
	`, cartID, cartNumber, orgID, nullInt64(req.StoreID), nullStr(customerID),
		nullStr(guestID), nullStr(req.GuestEmail), nullStr(req.GuestPhone),
		cartStatus, cartType, channel, nullStr(req.PaymentMethod), nullStr(req.PaymentGateway),
		nullInt64(req.CreatedByUserID), nullInt64(req.CashierID), nullInt64(req.POSTerminalID),
		nullStr(req.CouponCode), nullStr(req.DiscountCode), shipJSON, billJSON,
		nullStr(req.ShippingMethod), nullStr(req.ExpiresAt), req.Notes, metaJSON, now, now)
	if err != nil {
		respondErr(c, http.StatusInternalServerError, fmt.Sprintf("FAILED_TO_CREATE_CART: %v", err))
		return
	}

	if err := tx.Commit(); err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_COMMIT_TX")
		return
	}

	cart, err := loadCartWithItems(ctx, db, cartID)
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_LOAD_CART")
		return
	}
	respondCreated(c, cart)
}

func (e *EngineInstance) handleGetCart(c *gin.Context) {
	db, ok := e.requireDB(c)
	if !ok {
		return
	}
	cart, err := loadCartWithItems(c.Request.Context(), db, strings.TrimSpace(c.Param("id")))
	if errors.Is(err, sql.ErrNoRows) {
		respondErr(c, http.StatusNotFound, "CART_NOT_FOUND")
		return
	}
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_GET_CART")
		return
	}
	respondOK(c, cart)
}

func (e *EngineInstance) handleDeleteCart(c *gin.Context) {
	db, ok := e.requireDB(c)
	if !ok {
		return
	}
	cartID := strings.TrimSpace(c.Param("id"))
	res, err := db.ExecContext(c.Request.Context(), `DELETE FROM carts WHERE id = ?`, cartID)
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_DELETE_CART")
		return
	}
	affected, _ := res.RowsAffected()
	if affected == 0 {
		respondErr(c, http.StatusNotFound, "CART_NOT_FOUND")
		return
	}
	respondOK(c, map[string]interface{}{"deleted": true, "id": cartID})
}

func (e *EngineInstance) handleUpdateCartStatus(c *gin.Context) {
	db, ok := e.requireDB(c)
	if !ok {
		return
	}
	cartID := strings.TrimSpace(c.Param("id"))
	var req updateCartStatusRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		respondErr(c, http.StatusBadRequest, "INVALID_JSON_PAYLOAD")
		return
	}
	status := strings.TrimSpace(req.CartStatus)
	if status == "" {
		respondErr(c, http.StatusBadRequest, "CART_STATUS_REQUIRED")
		return
	}

	ctx := c.Request.Context()
	sets := []string{"cart_status = ?", "updated_at = ?"}
	args := []interface{}{status, nowRFC3339()}

	if req.ConvertedAt != nil {
		sets = append(sets, "converted_at = ?")
		args = append(args, nullStr(*req.ConvertedAt))
	}
	if req.ConvertedToOrderID != nil {
		sets = append(sets, "converted_to_order_id = ?")
		args = append(args, nullStr(*req.ConvertedToOrderID))
	}
	if req.Notes != nil {
		sets = append(sets, "notes = ?")
		args = append(args, *req.Notes)
	}
	if req.Metadata != nil {
		sets = append(sets, "metadata = ?")
		args = append(args, marshalJSONOrDefault(req.Metadata, "{}"))
	}
	args = append(args, cartID)

	res, err := db.ExecContext(ctx, fmt.Sprintf(`UPDATE carts SET %s WHERE id = ?`, strings.Join(sets, ", ")), args...)
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_UPDATE_CART_STATUS")
		return
	}
	affected, _ := res.RowsAffected()
	if affected == 0 {
		respondErr(c, http.StatusNotFound, "CART_NOT_FOUND")
		return
	}
	cart, err := loadCartWithItems(ctx, db, cartID)
	if err != nil {
		respondOK(c, map[string]interface{}{"id": cartID, "cart_status": status})
		return
	}
	respondOK(c, cart)
}

func (e *EngineInstance) handleReopenCart(c *gin.Context) {
	db, ok := e.requireDB(c)
	if !ok {
		return
	}
	cartID := strings.TrimSpace(c.Param("id"))
	ctx := c.Request.Context()

	var currentStatus string
	var orderID sql.NullString
	if err := db.QueryRowContext(ctx, `SELECT cart_status, converted_to_order_id FROM carts WHERE id = ?`, cartID).Scan(&currentStatus, &orderID); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			respondErr(c, http.StatusNotFound, "CART_NOT_FOUND")
			return
		}
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_LOAD_CART")
		return
	}

	if orderID.Valid && strings.TrimSpace(orderID.String) != "" {
		var orderStatus string
		if err := db.QueryRowContext(ctx, `SELECT order_status FROM sales_orders_v2 WHERE id = ?`, orderID.String).Scan(&orderStatus); err == nil {
			if strings.EqualFold(orderStatus, "fulfilled") || strings.EqualFold(orderStatus, "completed") {
				respondErr(c, http.StatusBadRequest, "CANNOT_REOPEN_FULFILLED_ORDER_CART")
				return
			}
		}
	}

	now := nowRFC3339()
	if _, err := db.ExecContext(ctx, `
		UPDATE carts
		SET cart_status = 'active', converted_to_order_id = NULL, converted_at = NULL, updated_at = ?
		WHERE id = ?
	`, now, cartID); err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_REOPEN_CART")
		return
	}

	cart, err := loadCartWithItems(ctx, db, cartID)
	if err != nil {
		respondOK(c, map[string]interface{}{"id": cartID, "cart_status": "active"})
		return
	}
	respondOK(c, cart)
}

func recalcCartTotalsTx(ctx context.Context, tx *sql.Tx, cartID string) error {
	var subtotal, discount, tax, total float64
	if err := tx.QueryRowContext(ctx, `
		SELECT
			COALESCE(SUM(quantity * unit_price), 0),
			COALESCE(SUM(discount_amount), 0),
			COALESCE(SUM(tax_amount), 0),
			COALESCE(SUM(line_total), 0)
		FROM cart_items
		WHERE cart_id = ?
	`, cartID).Scan(&subtotal, &discount, &tax, &total); err != nil {
		return err
	}
	now := nowRFC3339()
	_, err := tx.ExecContext(ctx, `
		UPDATE carts
		SET subtotal = ?, discount_amount = ?, tax_amount = ?, total_amount = ?,
		    last_activity_at = ?, updated_at = ?
		WHERE id = ?
	`, round2(subtotal), round2(discount), round2(tax), round2(total), now, now, cartID)
	return err
}

type resolvedCartItemPricing struct {
	unitPrice     float64
	taxAmount     float64
	lineTotal     float64
	uomID         sql.NullInt64
	priceListID   sql.NullInt64
	taxCategoryID sql.NullInt64
}

func computeLineTaxAndTotalTx(ctx context.Context, tx *sql.Tx, qty, unitPrice, discount, requestedTax float64, taxCategoryID sql.NullInt64) (float64, float64) {
	taxableBase := qty*unitPrice - discount
	if taxableBase < 0 {
		taxableBase = 0
	}
	if requestedTax > 0 {
		tax := round2(requestedTax)
		return tax, round2(taxableBase + tax)
	}
	if !taxCategoryID.Valid || taxCategoryID.Int64 <= 0 {
		return 0, round2(taxableBase)
	}
	var (
		taxRate     float64
		isInclusive bool
		isActive    bool
	)
	err := tx.QueryRowContext(ctx, `
		SELECT COALESCE(tax_rate, 0), COALESCE(is_inclusive, 0), COALESCE(is_active, 1)
		FROM tax_categories
		WHERE id = ?
	`, taxCategoryID.Int64).Scan(&taxRate, &isInclusive, &isActive)
	if err != nil || !isActive || taxRate <= 0 {
		return 0, round2(taxableBase)
	}
	if isInclusive {
		tax := round2(taxableBase * (taxRate / (100.0 + taxRate)))
		return tax, round2(taxableBase)
	}
	tax := round2(taxableBase * (taxRate / 100.0))
	return tax, round2(taxableBase + tax)
}

func lookupProductPriceTx(ctx context.Context, tx *sql.Tx, productID int64, variantID, priceListID, uomID, baseUOMID sql.NullInt64, qty float64) (float64, sql.NullInt64, sql.NullInt64, bool) {
	queryPrice := func(where string, args ...interface{}) (float64, sql.NullInt64, sql.NullInt64, bool) {
		var (
			p   float64
			u   sql.NullInt64
			pl  sql.NullInt64
		)
		sqlStmt := fmt.Sprintf(`
			SELECT pp.price, pp.uom_id, pp.price_list_id
			FROM product_prices pp
			LEFT JOIN price_lists pl ON pl.id = pp.price_list_id
			WHERE pp.product_id = ?
			  AND COALESCE(pp.is_active, 1) = 1
			  AND COALESCE(pp.min_quantity, 0) <= ?
			  AND (pp.max_quantity IS NULL OR pp.max_quantity >= ?)
			  %s
			ORDER BY COALESCE(pl.is_default, 0) DESC, pp.min_quantity DESC, pp.id DESC
			LIMIT 1
		`, where)
		fullArgs := append([]interface{}{productID, qty, qty}, args...)
		if err := tx.QueryRowContext(ctx, sqlStmt, fullArgs...).Scan(&p, &u, &pl); err == nil {
			return p, u, pl, true
		}
		return 0, sql.NullInt64{}, sql.NullInt64{}, false
	}

	// 1. Exact match: price_list_id + uom_id (+ variant if provided)
	if priceListID.Valid && uomID.Valid {
		if variantID.Valid {
			if p, u, pl, ok := queryPrice(`AND pp.price_list_id = ? AND pp.uom_id = ? AND pp.product_variant_id = ?`, priceListID.Int64, uomID.Int64, variantID.Int64); ok {
				return p, u, pl, true
			}
		}
		if p, u, pl, ok := queryPrice(`AND pp.price_list_id = ? AND pp.uom_id = ? AND pp.product_variant_id IS NULL`, priceListID.Int64, uomID.Int64); ok {
			return p, u, pl, true
		}
	}

	// 2. Requested price_list_id + product base_uom_id (or NULL uom_id)
	if priceListID.Valid && baseUOMID.Valid && (!uomID.Valid || baseUOMID.Int64 != uomID.Int64) {
		if p, u, pl, ok := queryPrice(`AND pp.price_list_id = ? AND pp.uom_id = ?`, priceListID.Int64, baseUOMID.Int64); ok {
			return p, u, pl, true
		}
	}

	// 3. Requested price_list_id (any UOM)
	if priceListID.Valid {
		if p, u, pl, ok := queryPrice(`AND pp.price_list_id = ?`, priceListID.Int64); ok {
			return p, u, pl, true
		}
	}

	// 4. Requested uom_id (any active price list, default preferred)
	if uomID.Valid {
		if p, u, pl, ok := queryPrice(`AND pp.uom_id = ?`, uomID.Int64); ok {
			return p, u, pl, true
		}
	}

	// 5. Any active product_prices row for product_id (ignoring qty tier if min_quantity > qty)
	var (
		p  float64
		u  sql.NullInt64
		pl sql.NullInt64
	)
	if err := tx.QueryRowContext(ctx, `
		SELECT pp.price, pp.uom_id, pp.price_list_id
		FROM product_prices pp
		LEFT JOIN price_lists pl ON pl.id = pp.price_list_id
		WHERE pp.product_id = ? AND COALESCE(pp.is_active, 1) = 1
		ORDER BY COALESCE(pl.is_default, 0) DESC, pp.min_quantity ASC, pp.id ASC
		LIMIT 1
	`, productID).Scan(&p, &u, &pl); err == nil {
		return p, u, pl, true
	}

	return 0, sql.NullInt64{}, sql.NullInt64{}, false
}

func resolveCartItemPricingTx(ctx context.Context, tx *sql.Tx, req addCartItemRequest) (resolvedCartItemPricing, error) {
	var (
		baseUOMID     sql.NullInt64
		taxCategoryID sql.NullInt64
		costPrice     float64
	)
	if err := tx.QueryRowContext(ctx, `
		SELECT base_uom_id, tax_category_id, COALESCE(cost_price, 0)
		FROM products
		WHERE id = ?
	`, req.ProductID).Scan(&baseUOMID, &taxCategoryID, &costPrice); err != nil {
		return resolvedCartItemPricing{}, err
	}

	variantID := nullInt64(req.ProductVariantID)
	priceListID := nullInt64(req.PriceListID)
	uomID := nullInt64(req.UOMID)

	unitPrice := req.UnitPrice
	resolvedUOM := uomID
	resolvedPL := priceListID

	if unitPrice <= 0 {
		if p, matchedUOM, matchedPL, ok := lookupProductPriceTx(ctx, tx, req.ProductID, variantID, priceListID, uomID, baseUOMID, req.Quantity); ok {
			unitPrice = p
			if !resolvedUOM.Valid && matchedUOM.Valid {
				resolvedUOM = matchedUOM
			}
			if matchedPL.Valid {
				resolvedPL = matchedPL
			}
		} else if costPrice > 0 {
			unitPrice = costPrice
		}
	}
	if !resolvedUOM.Valid && baseUOMID.Valid {
		resolvedUOM = baseUOMID
	}

	taxAmount, lineTotal := computeLineTaxAndTotalTx(ctx, tx, req.Quantity, unitPrice, req.DiscountAmount, req.TaxAmount, taxCategoryID)
	return resolvedCartItemPricing{
		unitPrice:     round2(unitPrice),
		taxAmount:     taxAmount,
		lineTotal:     lineTotal,
		uomID:         resolvedUOM,
		priceListID:   resolvedPL,
		taxCategoryID: taxCategoryID,
	}, nil
}

func (e *EngineInstance) handleAddCartItem(c *gin.Context) {
	db, ok := e.requireDB(c)
	if !ok {
		return
	}
	cartID := strings.TrimSpace(c.Param("id"))
	var req addCartItemRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		respondErr(c, http.StatusBadRequest, "INVALID_JSON_PAYLOAD")
		return
	}
	if req.ProductID <= 0 || !isFinitePos(req.Quantity) {
		respondErr(c, http.StatusBadRequest, "PRODUCT_ID_AND_POSITIVE_QUANTITY_REQUIRED")
		return
	}
	if !isFiniteNonNeg(req.UnitPrice) || !isFiniteNonNeg(req.DiscountAmount) || !isFiniteNonNeg(req.TaxAmount) {
		respondErr(c, http.StatusBadRequest, "INVALID_CART_ITEM_AMOUNT")
		return
	}

	ctx := c.Request.Context()
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_BEGIN_TX")
		return
	}
	defer func() { _ = tx.Rollback() }()

	var orgID int64
	if err := tx.QueryRowContext(ctx, `SELECT organization_id FROM carts WHERE id = ?`, cartID).Scan(&orgID); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			respondErr(c, http.StatusNotFound, "CART_NOT_FOUND")
			return
		}
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_LOAD_CART")
		return
	}

	pricing, err := resolveCartItemPricingTx(ctx, tx, req)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			respondErr(c, http.StatusNotFound, "PRODUCT_NOT_FOUND")
			return
		}
		respondErr(c, http.StatusInternalServerError, fmt.Sprintf("FAILED_TO_RESOLVE_PRODUCT_PRICE: %v", err))
		return
	}

	variantID := nullInt64(req.ProductVariantID)
	now := nowRFC3339()
	metaJSON := marshalJSONOrDefault(req.Metadata, "{}")

	// Check if an identical line already exists in this cart; if so, increment quantity & recompute totals.
	var (
		existingID       string
		existingQty      float64
		existingDiscount float64
	)
	err = tx.QueryRowContext(ctx, `
		SELECT id, quantity, COALESCE(discount_amount, 0)
		FROM cart_items
		WHERE cart_id = ?
		  AND product_id = ?
		  AND COALESCE(product_variant_id, 0) = COALESCE(?, 0)
		  AND COALESCE(uom_id, 0) = COALESCE(?, 0)
		  AND COALESCE(batch_number, '') = ?
		  AND COALESCE(serial_number, '') = ?
		LIMIT 1
	`, cartID, req.ProductID, variantID, pricing.uomID, strings.TrimSpace(req.BatchNumber), strings.TrimSpace(req.SerialNumber)).
		Scan(&existingID, &existingQty, &existingDiscount)

	var itemID string
	if err == nil && existingID != "" {
		itemID = existingID
		newQty := existingQty + req.Quantity
		totalDiscount := round2(existingDiscount + req.DiscountAmount)
		taxAmt, lineTotal := computeLineTaxAndTotalTx(ctx, tx, newQty, pricing.unitPrice, totalDiscount, 0, pricing.taxCategoryID)
		_, err = tx.ExecContext(ctx, `
			UPDATE cart_items
			SET quantity = ?, unit_price = ?, discount_amount = ?, tax_amount = ?,
			    line_total = ?, price_list_id = COALESCE(?, price_list_id),
			    tax_category_id = COALESCE(?, tax_category_id), updated_at = ?
			WHERE id = ?
		`, newQty, pricing.unitPrice, totalDiscount, taxAmt, lineTotal, pricing.priceListID, pricing.taxCategoryID, now, itemID)
		if err != nil {
			respondErr(c, http.StatusInternalServerError, fmt.Sprintf("FAILED_TO_UPDATE_CART_ITEM: %v", err))
			return
		}
	} else {
		itemID = uuid.NewString()
		_, err = tx.ExecContext(ctx, `
			INSERT INTO cart_items (
				id, cart_id, organization_id, product_id, product_variant_id,
				quantity, uom_id, unit_price, discount_amount, tax_amount,
				line_total, price_list_id, tax_category_id, batch_number, serial_number,
				notes, metadata, added_at, updated_at
			) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
		`, itemID, cartID, orgID, req.ProductID, variantID,
			req.Quantity, pricing.uomID, pricing.unitPrice, round2(req.DiscountAmount),
			pricing.taxAmount, pricing.lineTotal, pricing.priceListID, pricing.taxCategoryID,
			nullStr(req.BatchNumber), nullStr(req.SerialNumber),
			req.Notes, metaJSON, now, now)
		if err != nil {
			respondErr(c, http.StatusInternalServerError, fmt.Sprintf("FAILED_TO_ADD_CART_ITEM: %v", err))
			return
		}
	}

	if err := recalcCartTotalsTx(ctx, tx, cartID); err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_RECALC_CART")
		return
	}
	if err := tx.Commit(); err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_COMMIT_TX")
		return
	}

	cart, err := loadCartWithItems(ctx, db, cartID)
	if err != nil {
		respondCreated(c, map[string]interface{}{"id": itemID, "item_id": itemID, "added_item_id": itemID, "cart_id": cartID})
		return
	}
	cart["item_id"] = itemID
	cart["added_item_id"] = itemID
	respondCreated(c, cart)
}

func (e *EngineInstance) handleUpdateCartItemQuantity(c *gin.Context) {
	db, ok := e.requireDB(c)
	if !ok {
		return
	}
	itemID := strings.TrimSpace(c.Param("itemId"))
	var req updateCartItemQtyRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		respondErr(c, http.StatusBadRequest, "INVALID_JSON_PAYLOAD")
		return
	}

	var (
		delta float64
		valid bool
	)
	if req.DeltaQuantity != nil {
		delta, valid = parseFlexFloat(req.DeltaQuantity)
	} else if req.Quantity != nil {
		delta, valid = parseFlexFloat(req.Quantity)
	}
	if !valid {
		respondErr(c, http.StatusBadRequest, "DELTA_QUANTITY_REQUIRED")
		return
	}

	ctx := c.Request.Context()
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_BEGIN_TX")
		return
	}
	defer func() { _ = tx.Rollback() }()

	var (
		cartID        string
		productID     int64
		currentQty    float64
		unitPrice     float64
		discount      float64
		taxCategoryID sql.NullInt64
	)
	err = tx.QueryRowContext(ctx, `
		SELECT ci.cart_id, ci.product_id, ci.quantity, ci.unit_price,
		       COALESCE(ci.discount_amount, 0), COALESCE(ci.tax_category_id, p.tax_category_id)
		FROM cart_items ci
		LEFT JOIN products p ON p.id = ci.product_id
		WHERE ci.id = ?
	`, itemID).Scan(&cartID, &productID, &currentQty, &unitPrice, &discount, &taxCategoryID)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			respondErr(c, http.StatusNotFound, "CART_ITEM_NOT_FOUND")
			return
		}
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_LOAD_CART_ITEM")
		return
	}

	newQty := currentQty + delta
	if newQty <= 0 {
		if _, err := tx.ExecContext(ctx, `DELETE FROM cart_items WHERE id = ?`, itemID); err != nil {
			respondErr(c, http.StatusInternalServerError, "FAILED_TO_DELETE_CART_ITEM")
			return
		}
		if err := recalcCartTotalsTx(ctx, tx, cartID); err != nil {
			respondErr(c, http.StatusInternalServerError, "FAILED_TO_RECALC_CART")
			return
		}
		if err := tx.Commit(); err != nil {
			respondErr(c, http.StatusInternalServerError, "FAILED_TO_COMMIT_TX")
			return
		}
		cart, err := loadCartWithItems(ctx, db, cartID)
		if err != nil {
			respondOK(c, map[string]interface{}{"deleted": true, "item_id": itemID})
			return
		}
		respondOK(c, cart)
		return
	}

	taxAmt, lineTotal := computeLineTaxAndTotalTx(ctx, tx, newQty, unitPrice, discount, 0, taxCategoryID)
	if _, err := tx.ExecContext(ctx, `
		UPDATE cart_items
		SET quantity = ?, tax_amount = ?, line_total = ?, updated_at = ?
		WHERE id = ?
	`, newQty, taxAmt, lineTotal, nowRFC3339(), itemID); err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_UPDATE_CART_ITEM_QUANTITY")
		return
	}
	if err := recalcCartTotalsTx(ctx, tx, cartID); err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_RECALC_CART")
		return
	}
	if err := tx.Commit(); err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_COMMIT_TX")
		return
	}

	cart, err := loadCartWithItems(ctx, db, cartID)
	if err != nil {
		respondOK(c, map[string]interface{}{"id": itemID, "quantity": newQty, "line_total": lineTotal})
		return
	}
	cart["item_id"] = itemID
	respondOK(c, cart)
}

func (e *EngineInstance) handleDeleteCartItem(c *gin.Context) {
	db, ok := e.requireDB(c)
	if !ok {
		return
	}
	cartID := strings.TrimSpace(c.Param("id"))
	itemID := strings.TrimSpace(c.Param("itemId"))

	ctx := c.Request.Context()
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_BEGIN_TX")
		return
	}
	defer func() { _ = tx.Rollback() }()

	res, err := tx.ExecContext(ctx, `DELETE FROM cart_items WHERE id = ? AND cart_id = ?`, itemID, cartID)
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_DELETE_CART_ITEM")
		return
	}
	affected, _ := res.RowsAffected()
	if affected == 0 {
		respondErr(c, http.StatusNotFound, "CART_ITEM_NOT_FOUND")
		return
	}

	if err := recalcCartTotalsTx(ctx, tx, cartID); err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_RECALC_CART")
		return
	}
	if err := tx.Commit(); err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_COMMIT_TX")
		return
	}

	cart, err := loadCartWithItems(ctx, db, cartID)
	if err != nil {
		respondOK(c, map[string]interface{}{"deleted": true, "item_id": itemID})
		return
	}
	respondOK(c, cart)
}

func (e *EngineInstance) handleDeleteCartItemByID(c *gin.Context) {
	db, ok := e.requireDB(c)
	if !ok {
		return
	}
	itemID := strings.TrimSpace(c.Param("itemId"))
	ctx := c.Request.Context()

	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_BEGIN_TX")
		return
	}
	defer func() { _ = tx.Rollback() }()

	var cartID string
	if err := tx.QueryRowContext(ctx, `SELECT cart_id FROM cart_items WHERE id = ?`, itemID).Scan(&cartID); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			respondErr(c, http.StatusNotFound, "CART_ITEM_NOT_FOUND")
			return
		}
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_LOAD_CART_ITEM")
		return
	}

	if _, err := tx.ExecContext(ctx, `DELETE FROM cart_items WHERE id = ?`, itemID); err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_DELETE_CART_ITEM")
		return
	}
	if err := recalcCartTotalsTx(ctx, tx, cartID); err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_RECALC_CART")
		return
	}
	if err := tx.Commit(); err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_COMMIT_TX")
		return
	}

	cart, err := loadCartWithItems(ctx, db, cartID)
	if err != nil {
		respondOK(c, map[string]interface{}{"deleted": true, "item_id": itemID})
		return
	}
	respondOK(c, cart)
}

func (e *EngineInstance) handleCheckoutCart(c *gin.Context) {
	db, ok := e.requireDB(c)
	if !ok {
		return
	}
	cartID := strings.TrimSpace(c.Param("id"))
	ctx := c.Request.Context()

	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_BEGIN_TX")
		return
	}
	defer func() { _ = tx.Rollback() }()

	var (
		orgID                                                int64
		storeID, cashierID, terminalID, createdByUserID      sql.NullInt64
		customerID                                           sql.NullString
		cartStatus, channel, guestEmail, guestPhone          string
		payMethod, payGateway, couponCode                    string
		shipAddr, billAddr, notes, metaRaw                   string
		subtotal, discount, tax, total                       float64
		existingConvertedOrderID                             sql.NullString
	)
	err = tx.QueryRowContext(ctx, `
		SELECT organization_id, store_id, customer_id, cart_status, COALESCE(channel, 'pos'),
		       COALESCE(guest_email, ''), COALESCE(guest_phone, ''),
		       COALESCE(payment_method, ''), COALESCE(payment_gateway, ''),
		       created_by_user_id, cashier_id, pos_terminal_id,
		       COALESCE(subtotal, 0), COALESCE(discount_amount, 0), COALESCE(tax_amount, 0), COALESCE(total_amount, 0),
		       COALESCE(coupon_code, ''), COALESCE(NULLIF(shipping_address, ''), '{}'),
		       COALESCE(NULLIF(billing_address, ''), '{}'), COALESCE(notes, ''), COALESCE(metadata, '{}'),
		       converted_to_order_id
		FROM carts
		WHERE id = ?
	`, cartID).Scan(
		&orgID, &storeID, &customerID, &cartStatus, &channel,
		&guestEmail, &guestPhone,
		&payMethod, &payGateway,
		&createdByUserID, &cashierID, &terminalID,
		&subtotal, &discount, &tax, &total,
		&couponCode, &shipAddr, &billAddr, &notes, &metaRaw,
		&existingConvertedOrderID,
	)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			respondErr(c, http.StatusNotFound, "CART_NOT_FOUND")
			return
		}
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_LOAD_CART")
		return
	}

	if strings.EqualFold(cartStatus, "converted") && existingConvertedOrderID.Valid && strings.TrimSpace(existingConvertedOrderID.String) != "" {
		respondErr(c, http.StatusBadRequest, "CART_ALREADY_CONVERTED")
		return
	}

	// Recompute totals inside tx to be 100% certain cart totals match its items
	if err := recalcCartTotalsTx(ctx, tx, cartID); err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_RECALC_CART")
		return
	}
	_ = tx.QueryRowContext(ctx, `
		SELECT COALESCE(subtotal, 0), COALESCE(discount_amount, 0), COALESCE(tax_amount, 0), COALESCE(total_amount, 0)
		FROM carts WHERE id = ?
	`, cartID).Scan(&subtotal, &discount, &tax, &total)

	type checkoutItem struct {
		productID     int64
		variantID     sql.NullInt64
		productName   string
		productSKU    string
		quantity      float64
		uomID         sql.NullInt64
		unitPrice     float64
		discountAmt   float64
		taxAmt        float64
		lineTotal     float64
		taxCategoryID sql.NullInt64
		taxRate       sql.NullFloat64
		batchNumber   sql.NullString
		serialNumber  sql.NullString
		notes         string
		metadata      string
	}

	rows, err := tx.QueryContext(ctx, `
		SELECT ci.product_id, ci.product_variant_id,
		       COALESCE(p.name, ''), COALESCE(p.sku, ''),
		       ci.quantity, ci.uom_id, ci.unit_price, COALESCE(ci.discount_amount, 0),
		       COALESCE(ci.tax_amount, 0), ci.line_total,
		       COALESCE(ci.tax_category_id, p.tax_category_id), tc.tax_rate,
		       ci.batch_number, ci.serial_number,
		       COALESCE(ci.notes, ''), COALESCE(ci.metadata, '{}')
		FROM cart_items ci
		LEFT JOIN products p ON p.id = ci.product_id
		LEFT JOIN tax_categories tc ON tc.id = COALESCE(ci.tax_category_id, p.tax_category_id)
		WHERE ci.cart_id = ?
		ORDER BY ci.added_at ASC, ci.id ASC
	`, cartID)
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_LOAD_CART_ITEMS")
		return
	}
	var items []checkoutItem
	for rows.Next() {
		var it checkoutItem
		if err := rows.Scan(
			&it.productID, &it.variantID, &it.productName, &it.productSKU,
			&it.quantity, &it.uomID, &it.unitPrice, &it.discountAmt,
			&it.taxAmt, &it.lineTotal, &it.taxCategoryID, &it.taxRate,
			&it.batchNumber, &it.serialNumber, &it.notes, &it.metadata,
		); err != nil {
			rows.Close()
			respondErr(c, http.StatusInternalServerError, "FAILED_TO_SCAN_CART_ITEM")
			return
		}
		if strings.TrimSpace(it.productName) == "" {
			it.productName = fmt.Sprintf("Product #%d", it.productID)
		}
		items = append(items, it)
	}
	rows.Close()

	if len(items) == 0 {
		respondErr(c, http.StatusBadRequest, "CART_IS_EMPTY")
		return
	}

	// Resolve customer snapshot fields
	metaMap := parseJSONMap(metaRaw)
	customerName := strings.TrimSpace(flexOptionalString(metaMap["customer_name"]))
	customerEmail := guestEmail
	customerPhone := guestPhone
	if customerID.Valid && strings.TrimSpace(customerID.String) != "" {
		var cName, cEmail, cPhone string
		if err := tx.QueryRowContext(ctx, `
			SELECT COALESCE(name, ''), COALESCE(email, ''), COALESCE(phone, '')
			FROM customers WHERE id = ?
		`, customerID.String).Scan(&cName, &cEmail, &cPhone); err == nil {
			if cName != "" {
				customerName = cName
			}
			if cEmail != "" {
				customerEmail = cEmail
			}
			if cPhone != "" {
				customerPhone = cPhone
			}
		}
	}
	if customerName == "" {
		customerName = "Walk-in Customer"
	}

	orderID := uuid.NewString()
	orderNumber := fmt.Sprintf("ORD-%d-%s", time.Now().UTC().UnixMilli(), strings.ToUpper(orderID[:6]))
	now := nowRFC3339()

	_, err = tx.ExecContext(ctx, `
		INSERT INTO sales_orders_v2 (
			id, order_number, organization_id, store_id, customer_id,
			customer_name, customer_email, customer_phone,
			order_type, order_status, payment_status, fulfillment_status,
			sales_channel, source_cart_id, created_by_user_id,
			subtotal, discount_amount, tax_amount, total_amount, balance_due,
			coupon_code, shipping_address, billing_address,
			payment_method, payment_gateway,
			pos_terminal_id, cashier_id, internal_notes, metadata,
			order_date, created_at, updated_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'standard', 'pending', 'unpaid', 'unfulfilled', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
	`, orderID, orderNumber, orgID, storeID, customerID,
		customerName, customerEmail, customerPhone,
		channel, cartID, createdByUserID,
		round2(subtotal), round2(discount), round2(tax), round2(total), round2(total),
		nullStr(couponCode), shipAddr, billAddr,
		nullStr(payMethod), nullStr(payGateway),
		terminalID, cashierID, notes, metaRaw,
		now, now, now)
	if err != nil {
		respondErr(c, http.StatusInternalServerError, fmt.Sprintf("FAILED_TO_CREATE_ORDER_FROM_CART: %v", err))
		return
	}

	if err := enqueueOutboxTx(ctx, tx, "sales_orders_v2", orderID, "INSERT", map[string]interface{}{
		"id":              orderID,
		"order_number":    orderNumber,
		"organization_id": orgID,
		"store_id":        storeID.Int64,
		"source_cart_id":  cartID,
		"order_status":    "pending",
		"payment_status":  "unpaid",
		"subtotal":        round2(subtotal),
		"discount_amount": round2(discount),
		"tax_amount":      round2(tax),
		"total_amount":    round2(total),
		"created_at":      now,
	}, 20, orderID); err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_ENQUEUE_OUTBOX")
		return
	}

	for idx, it := range items {
		lineID := uuid.NewString()
		var discountPct float64
		if sub := it.quantity * it.unitPrice; sub > 0 && it.discountAmt > 0 {
			discountPct = round2((it.discountAmt / sub) * 100.0)
		}
		var serialJSON sql.NullString
		if it.serialNumber.Valid && strings.TrimSpace(it.serialNumber.String) != "" {
			serialJSON = sql.NullString{String: marshalJSONOrDefault([]string{it.serialNumber.String}, "[]"), Valid: true}
		}
		_, err = tx.ExecContext(ctx, `
			INSERT INTO sales_order_lines_v2 (
				id, sales_order_id, organization_id, line_number,
				product_id, product_variant_id, product_name, product_sku,
				quantity_ordered, uom_id, unit_price, discount_amount, discount_percentage,
				tax_amount, line_total, tax_category_id, tax_rate,
				batch_number, serial_numbers, line_status, notes, metadata,
				created_at, updated_at
			) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?)
		`, lineID, orderID, orgID, idx+1,
			it.productID, it.variantID, it.productName, it.productSKU,
			it.quantity, it.uomID, it.unitPrice, round2(it.discountAmt), discountPct,
			round2(it.taxAmt), round2(it.lineTotal), it.taxCategoryID, it.taxRate,
			it.batchNumber, serialJSON, it.notes, it.metadata, now, now)
		if err != nil {
			respondErr(c, http.StatusInternalServerError, fmt.Sprintf("FAILED_TO_CREATE_ORDER_LINE: %v", err))
			return
		}
		if err := enqueueOutboxTx(ctx, tx, "sales_order_lines_v2", lineID, "INSERT", map[string]interface{}{
			"id":             lineID,
			"sales_order_id": orderID,
			"product_id":     it.productID,
			"quantity":       it.quantity,
			"unit_price":     it.unitPrice,
			"tax_amount":     round2(it.taxAmt),
			"line_total":     round2(it.lineTotal),
		}, 19, orderID); err != nil {
			respondErr(c, http.StatusInternalServerError, "FAILED_TO_ENQUEUE_OUTBOX")
			return
		}
	}

	if _, err := tx.ExecContext(ctx, `
		UPDATE carts
		SET cart_status = 'converted', converted_to_order_id = ?, converted_at = ?, updated_at = ?
		WHERE id = ?
	`, orderID, now, now, cartID); err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_MARK_CART_CONVERTED")
		return
	}

	if err := tx.Commit(); err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_COMMIT_TX")
		return
	}

	respondCreated(c, map[string]interface{}{
		"id":              orderID,
		"order_id":        orderID,
		"order_number":    orderNumber,
		"cart_id":         cartID,
		"subtotal":        round2(subtotal),
		"discount_amount": round2(discount),
		"tax_amount":      round2(tax),
		"total_amount":    round2(total),
		"order_status":    "pending",
		"payment_status":  "unpaid",
	})
}

// ============================================================================
// 6. Orders (sales_orders_v2) & POS Transactions (Atomic UUID + Outbox)
// ============================================================================

type createOrderRequest struct {
	ID              string                   `json:"id"`
	OrderNumber     string                   `json:"order_number"`
	OrganizationID  int64                    `json:"organization_id"`
	StoreID         *int64                   `json:"store_id"`
	CustomerID      string                   `json:"customer_id"`
	CustomerName    string                   `json:"customer_name"`
	CustomerEmail   string                   `json:"customer_email"`
	CustomerPhone   string                   `json:"customer_phone"`
	OrderType       string                   `json:"order_type"`
	OrderStatus     string                   `json:"order_status"`
	PaymentStatus   string                   `json:"payment_status"`
	SalesChannel    string                   `json:"sales_channel"`
	SourceCartID    string                   `json:"source_cart_id"`
	ShippingAddress string                   `json:"shipping_address"`
	BillingAddress  string                   `json:"billing_address"`
	PaymentMethod   string                   `json:"payment_method"`
	CashierID       *int64                   `json:"cashier_id"`
	POSTerminalID   *int64                   `json:"pos_terminal_id"`
	Subtotal        float64                  `json:"subtotal"`
	DiscountAmount  float64                  `json:"discount_amount"`
	TaxAmount       float64                  `json:"tax_amount"`
	TotalAmount     float64                  `json:"total_amount"`
	Metadata        interface{}              `json:"metadata"`
	Lines           []createOrderLineRequest `json:"lines"`
}

type createOrderLineRequest struct {
	ProductID        int64   `json:"product_id"`
	ProductVariantID *int64  `json:"product_variant_id"`
	ProductName      string  `json:"product_name"`
	ProductSKU       string  `json:"product_sku"`
	Quantity         float64 `json:"quantity"`
	UOMID            *int64  `json:"uom_id"`
	UnitPrice        float64 `json:"unit_price"`
	DiscountAmount   float64 `json:"discount_amount"`
	TaxAmount        float64 `json:"tax_amount"`
	LineTotal        float64 `json:"line_total"`
}

func (e *EngineInstance) handleListOrders(c *gin.Context) {
	db, ok := e.requireDB(c)
	if !ok {
		return
	}
	limit, offset := parsePagination(c, 50)
	where := []string{"1=1"}
	args := []interface{}{}
	if rawStore := strings.TrimSpace(c.Query("store_id")); rawStore != "" {
		if sid, err := strconv.ParseInt(rawStore, 10, 64); err == nil && sid > 0 {
			where = append(where, "store_id = ?")
			args = append(args, sid)
		}
	}
	if status := strings.TrimSpace(c.Query("status")); status != "" {
		where = append(where, "order_status = ?")
		args = append(args, status)
	}

	query := fmt.Sprintf(`
		SELECT id, order_number, organization_id, store_id, customer_id,
		       COALESCE(customer_name, ''), order_type, order_status, payment_status,
		       COALESCE(sales_channel, 'pos'), COALESCE(subtotal, 0), COALESCE(discount_amount, 0),
		       COALESCE(tax_amount, 0), COALESCE(total_amount, 0), COALESCE(metadata, '{}'),
		       COALESCE(order_date, ''), COALESCE(created_at, ''), COALESCE(updated_at, '')
		FROM sales_orders_v2
		WHERE %s
		ORDER BY created_at DESC
		LIMIT ? OFFSET ?
	`, strings.Join(where, " AND "))
	args = append(args, limit, offset)

	rows, err := db.QueryContext(c.Request.Context(), query, args...)
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_LIST_ORDERS")
		return
	}
	defer rows.Close()

	orders := make([]map[string]interface{}, 0)
	for rows.Next() {
		rec, err := scanOrderRow(rows)
		if err != nil {
			respondErr(c, http.StatusInternalServerError, "FAILED_TO_SCAN_ORDER")
			return
		}
		orders = append(orders, rec)
	}
	respondOK(c, orders)
}

func scanOrderRow(s rowScanner) (map[string]interface{}, error) {
	var (
		id, orderNum, custName, orderType, orderStatus, payStatus, channel, metaRaw, orderDate, createdAt, updatedAt string
		orgID                                                                                                        int64
		storeID                                                                                                      sql.NullInt64
		customerID                                                                                                   sql.NullString
		subtotal, discount, tax, total                                                                               float64
	)
	if err := s.Scan(
		&id, &orderNum, &orgID, &storeID, &customerID,
		&custName, &orderType, &orderStatus, &payStatus, &channel,
		&subtotal, &discount, &tax, &total, &metaRaw, &orderDate, &createdAt, &updatedAt,
	); err != nil {
		return nil, err
	}
	rec := map[string]interface{}{
		"id":              id,
		"order_number":    orderNum,
		"organization_id": orgID,
		"store_id":        nil,
		"customer_id":     nil,
		"customer_name":   custName,
		"order_type":      orderType,
		"order_status":    orderStatus,
		"payment_status":  payStatus,
		"sales_channel":   channel,
		"subtotal":        round2(subtotal),
		"discount_amount": round2(discount),
		"tax_amount":      round2(tax),
		"total_amount":    round2(total),
		"metadata":        parseJSONMap(metaRaw),
		"order_date":      orderDate,
		"created_at":      createdAt,
		"updated_at":      updatedAt,
	}
	if storeID.Valid {
		rec["store_id"] = storeID.Int64
	}
	if customerID.Valid {
		rec["customer_id"] = customerID.String
	}
	return rec, nil
}

func loadOrderWithLines(ctx context.Context, db *sql.DB, orderID string) (map[string]interface{}, error) {
	row := db.QueryRowContext(ctx, `
		SELECT id, order_number, organization_id, store_id, customer_id,
		       COALESCE(customer_name, ''), order_type, order_status, payment_status,
		       COALESCE(sales_channel, 'pos'), COALESCE(subtotal, 0), COALESCE(discount_amount, 0),
		       COALESCE(tax_amount, 0), COALESCE(total_amount, 0), COALESCE(metadata, '{}'),
		       COALESCE(order_date, ''), COALESCE(created_at, ''), COALESCE(updated_at, '')
		FROM sales_orders_v2
		WHERE id = ?
	`, orderID)
	order, err := scanOrderRow(row)
	if err != nil {
		return nil, err
	}

	rows, err := db.QueryContext(ctx, `
		SELECT id, sales_order_id, line_number, product_id, product_variant_id,
		       product_name, COALESCE(product_sku, ''), quantity_ordered,
		       unit_price, COALESCE(discount_amount, 0), COALESCE(tax_amount, 0), line_total
		FROM sales_order_lines_v2
		WHERE sales_order_id = ?
		ORDER BY line_number ASC
	`, orderID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	lines := make([]map[string]interface{}, 0)
	for rows.Next() {
		var (
			id, oid, prodName, prodSKU                 string
			lineNum                                    int
			productID                                  int64
			variantID                                  sql.NullInt64
			qty, unitPrice, discount, tax, lineTotal   float64
		)
		if err := rows.Scan(&id, &oid, &lineNum, &productID, &variantID, &prodName, &prodSKU, &qty, &unitPrice, &discount, &tax, &lineTotal); err != nil {
			return nil, err
		}
		line := map[string]interface{}{
			"id":                 id,
			"sales_order_id":     oid,
			"line_number":        lineNum,
			"product_id":         productID,
			"product_variant_id": nil,
			"product_name":       prodName,
			"product_sku":        prodSKU,
			"quantity":           qty,
			"unit_price":         unitPrice,
			"discount_amount":    round2(discount),
			"tax_amount":         round2(tax),
			"line_total":         round2(lineTotal),
		}
		if variantID.Valid {
			line["product_variant_id"] = variantID.Int64
		}
		lines = append(lines, line)
	}
	order["lines"] = lines
	return order, nil
}

func (e *EngineInstance) handleGetOrder(c *gin.Context) {
	db, ok := e.requireDB(c)
	if !ok {
		return
	}
	order, err := loadOrderWithLines(c.Request.Context(), db, strings.TrimSpace(c.Param("id")))
	if errors.Is(err, sql.ErrNoRows) {
		respondErr(c, http.StatusNotFound, "ORDER_NOT_FOUND")
		return
	}
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_GET_ORDER")
		return
	}
	respondOK(c, order)
}

func (e *EngineInstance) handleCreateOrder(c *gin.Context) {
	db, ok := e.requireDB(c)
	if !ok {
		return
	}
	var req createOrderRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		respondErr(c, http.StatusBadRequest, "INVALID_JSON_PAYLOAD")
		return
	}
	if !isFiniteNonNeg(req.Subtotal) || !isFiniteNonNeg(req.DiscountAmount) || !isFiniteNonNeg(req.TaxAmount) || !isFiniteNonNeg(req.TotalAmount) {
		respondErr(c, http.StatusBadRequest, "INVALID_ORDER_AMOUNT")
		return
	}
	for _, ln := range req.Lines {
		if ln.ProductID <= 0 {
			respondErr(c, http.StatusBadRequest, "ORDER_LINE_PRODUCT_ID_REQUIRED")
			return
		}
		if !isFinitePos(ln.Quantity) {
			respondErr(c, http.StatusBadRequest, "INVALID_ORDER_LINE_QUANTITY")
			return
		}
		if !isFiniteNonNeg(ln.UnitPrice) || !isFiniteNonNeg(ln.DiscountAmount) || !isFiniteNonNeg(ln.TaxAmount) {
			respondErr(c, http.StatusBadRequest, "INVALID_ORDER_LINE_AMOUNT")
			return
		}
	}

	ctx := c.Request.Context()
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_BEGIN_TX")
		return
	}
	defer func() { _ = tx.Rollback() }()

	orderID := ensureOrResolveUUID(req.ID)
	orgID := resolveDefaultOrgID(ctx, tx, req.OrganizationID)
	orderNum := strings.TrimSpace(req.OrderNumber)
	if orderNum == "" {
		orderNum = fmt.Sprintf("ORD-%d-%s", time.Now().UTC().UnixMilli(), orderID[:6])
	}
	orderType := firstNonEmpty(req.OrderType, "standard")
	orderStatus := firstNonEmpty(req.OrderStatus, "confirmed")
	payStatus := firstNonEmpty(req.PaymentStatus, "unpaid")
	channel := firstNonEmpty(req.SalesChannel, "pos")
	metaJSON := marshalJSONOrDefault(req.Metadata, "{}")
	now := nowRFC3339()

	subtotal := req.Subtotal
	discount := req.DiscountAmount
	tax := req.TaxAmount
	total := req.TotalAmount
	if total == 0 && len(req.Lines) > 0 {
		for _, ln := range req.Lines {
			sub := ln.Quantity * ln.UnitPrice
			lt := ln.LineTotal
			if lt == 0 {
				lt = sub - ln.DiscountAmount + ln.TaxAmount
			}
			subtotal += sub
			discount += ln.DiscountAmount
			tax += ln.TaxAmount
			total += lt
		}
	}

	_, err = tx.ExecContext(ctx, `
		INSERT INTO sales_orders_v2 (
			id, order_number, organization_id, store_id, customer_id,
			customer_name, customer_email, customer_phone,
			order_type, order_status, payment_status, sales_channel, source_cart_id,
			subtotal, discount_amount, tax_amount, total_amount, balance_due,
			shipping_address, billing_address, payment_method,
			pos_terminal_id, cashier_id, metadata, order_date, created_at, updated_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
	`, orderID, orderNum, orgID, nullInt64(req.StoreID), nullStr(req.CustomerID),
		req.CustomerName, req.CustomerEmail, req.CustomerPhone,
		orderType, orderStatus, payStatus, channel, nullStr(req.SourceCartID),
		round2(subtotal), round2(discount), round2(tax), round2(total), round2(total),
		req.ShippingAddress, req.BillingAddress, req.PaymentMethod,
		nullInt64(req.POSTerminalID), nullInt64(req.CashierID), metaJSON, now, now, now)
	if err != nil {
		respondErr(c, http.StatusInternalServerError, fmt.Sprintf("FAILED_TO_CREATE_ORDER: %v", err))
		return
	}

	if err := enqueueOutboxTx(ctx, tx, "sales_orders_v2", orderID, "INSERT", map[string]interface{}{
		"id":              orderID,
		"order_number":    orderNum,
		"organization_id": orgID,
		"store_id":        req.StoreID,
		"customer_id":     req.CustomerID,
		"order_type":      orderType,
		"order_status":    orderStatus,
		"payment_status":  payStatus,
		"total_amount":    round2(total),
		"created_at":      now,
	}, 20, orderID); err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_ENQUEUE_OUTBOX")
		return
	}

	for idx, ln := range req.Lines {
		lineID := uuid.NewString()
		prodName := strings.TrimSpace(ln.ProductName)
		prodSKU := strings.TrimSpace(ln.ProductSKU)
		if prodName == "" {
			_ = tx.QueryRowContext(ctx, `SELECT name, sku FROM products WHERE id = ?`, ln.ProductID).Scan(&prodName, &prodSKU)
			if prodName == "" {
				prodName = fmt.Sprintf("Product #%d", ln.ProductID)
			}
		}
		lt := ln.LineTotal
		if lt == 0 {
			lt = round2(ln.Quantity*ln.UnitPrice - ln.DiscountAmount + ln.TaxAmount)
		}
		_, err = tx.ExecContext(ctx, `
			INSERT INTO sales_order_lines_v2 (
				id, sales_order_id, organization_id, line_number,
				product_id, product_variant_id, product_name, product_sku,
				quantity_ordered, uom_id, unit_price, discount_amount, tax_amount,
				line_total, created_at, updated_at
			) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
		`, lineID, orderID, orgID, idx+1, ln.ProductID, nullInt64(ln.ProductVariantID),
			prodName, prodSKU, ln.Quantity, nullInt64(ln.UOMID), ln.UnitPrice,
			round2(ln.DiscountAmount), round2(ln.TaxAmount), lt, now, now)
		if err != nil {
			respondErr(c, http.StatusInternalServerError, fmt.Sprintf("FAILED_TO_CREATE_ORDER_LINE: %v", err))
			return
		}
		if err := enqueueOutboxTx(ctx, tx, "sales_order_lines_v2", lineID, "INSERT", map[string]interface{}{
			"id":             lineID,
			"sales_order_id": orderID,
			"product_id":     ln.ProductID,
			"quantity":       ln.Quantity,
			"unit_price":     ln.UnitPrice,
			"line_total":     lt,
		}, 19, orderID); err != nil {
			respondErr(c, http.StatusInternalServerError, "FAILED_TO_ENQUEUE_OUTBOX")
			return
		}
	}

	if err := tx.Commit(); err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_COMMIT_TX")
		return
	}

	order, err := loadOrderWithLines(ctx, db, orderID)
	if err != nil {
		respondCreated(c, map[string]interface{}{"id": orderID, "order_number": orderNum})
		return
	}
	respondCreated(c, order)
}

type updateOrderPaymentStatusRequest struct {
	PaymentStatus  string      `json:"payment_status"`
	PaidAmount     interface{} `json:"paid_amount"`
	PaymentMethod  string      `json:"payment_method"`
	PaymentGateway string      `json:"payment_gateway"`
	AmountTendered interface{} `json:"amount_tendered"`
	ChangeGiven    interface{} `json:"change_given"`
}

type updateOrderFulfillmentStatusRequest struct {
	FulfillmentStatus string `json:"fulfillment_status"`
}

type updateOrderStatusRequest struct {
	OrderStatus string `json:"order_status"`
	Status      string `json:"status"`
}

func (e *EngineInstance) handleUpdateOrderPaymentStatus(c *gin.Context) {
	db, ok := e.requireDB(c)
	if !ok {
		return
	}
	orderID := strings.TrimSpace(c.Param("id"))
	var req updateOrderPaymentStatusRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		respondErr(c, http.StatusBadRequest, "INVALID_JSON_PAYLOAD")
		return
	}
	payStatus := strings.TrimSpace(req.PaymentStatus)
	if payStatus == "" {
		respondErr(c, http.StatusBadRequest, "PAYMENT_STATUS_REQUIRED")
		return
	}
	paidAmount, hasPaid := parseFlexFloat(req.PaidAmount)
	if hasPaid && paidAmount < 0 {
		respondErr(c, http.StatusBadRequest, "INVALID_PAID_AMOUNT")
		return
	}

	ctx := c.Request.Context()
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_BEGIN_TX")
		return
	}
	defer func() { _ = tx.Rollback() }()

	var totalAmount float64
	var metaRaw string
	if err := tx.QueryRowContext(ctx, `SELECT COALESCE(total_amount, 0), COALESCE(metadata, '{}') FROM sales_orders_v2 WHERE id = ?`, orderID).Scan(&totalAmount, &metaRaw); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			respondErr(c, http.StatusNotFound, "ORDER_NOT_FOUND")
			return
		}
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_LOAD_ORDER")
		return
	}

	if !hasPaid && (strings.EqualFold(payStatus, "paid") || strings.EqualFold(payStatus, "completed")) {
		paidAmount = totalAmount
	}
	balanceDue := round2(totalAmount - paidAmount)
	if balanceDue < 0 {
		balanceDue = 0
	}

	meta := parseJSONMap(metaRaw)
	if tendered, ok := parseFlexFloat(req.AmountTendered); ok && tendered >= 0 {
		meta["amount_tendered"] = round2(tendered)
	}
	if change, ok := parseFlexFloat(req.ChangeGiven); ok && change >= 0 {
		meta["change_given"] = round2(change)
	}
	newMetaJSON := marshalJSONOrDefault(meta, "{}")
	now := nowRFC3339()

	if _, err := tx.ExecContext(ctx, `
		UPDATE sales_orders_v2
		SET payment_status = ?,
		    paid_amount = ?,
		    balance_due = ?,
		    payment_method = COALESCE(NULLIF(?, ''), payment_method),
		    payment_gateway = COALESCE(NULLIF(?, ''), payment_gateway),
		    metadata = ?,
		    updated_at = ?
		WHERE id = ?
	`, payStatus, round2(paidAmount), balanceDue, strings.TrimSpace(req.PaymentMethod), strings.TrimSpace(req.PaymentGateway), newMetaJSON, now, orderID); err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_UPDATE_ORDER_PAYMENT_STATUS")
		return
	}

	if err := enqueueOutboxTx(ctx, tx, "sales_orders_v2", orderID, "UPDATE", map[string]interface{}{
		"id":              orderID,
		"payment_status":  payStatus,
		"paid_amount":     round2(paidAmount),
		"balance_due":     balanceDue,
		"payment_method":  strings.TrimSpace(req.PaymentMethod),
		"payment_gateway": strings.TrimSpace(req.PaymentGateway),
		"updated_at":      now,
	}, 20, orderID); err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_ENQUEUE_OUTBOX")
		return
	}

	if err := tx.Commit(); err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_COMMIT_TX")
		return
	}

	order, err := loadOrderWithLines(ctx, db, orderID)
	if err != nil {
		respondOK(c, map[string]interface{}{
			"id":             orderID,
			"payment_status": payStatus,
			"paid_amount":    round2(paidAmount),
			"balance_due":    balanceDue,
		})
		return
	}
	order["payment_status"] = payStatus
	order["paid_amount"] = round2(paidAmount)
	order["balance_due"] = balanceDue
	respondOK(c, order)
}

func (e *EngineInstance) handleUpdateOrderFulfillmentStatus(c *gin.Context) {
	db, ok := e.requireDB(c)
	if !ok {
		return
	}
	orderID := strings.TrimSpace(c.Param("id"))
	var req updateOrderFulfillmentStatusRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		respondErr(c, http.StatusBadRequest, "INVALID_JSON_PAYLOAD")
		return
	}
	status := strings.TrimSpace(req.FulfillmentStatus)
	if status == "" {
		respondErr(c, http.StatusBadRequest, "FULFILLMENT_STATUS_REQUIRED")
		return
	}

	ctx := c.Request.Context()
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_BEGIN_TX")
		return
	}
	defer func() { _ = tx.Rollback() }()

	now := nowRFC3339()
	res, err := tx.ExecContext(ctx, `
		UPDATE sales_orders_v2
		SET fulfillment_status = ?, updated_at = ?
		WHERE id = ?
	`, status, now, orderID)
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_UPDATE_FULFILLMENT_STATUS")
		return
	}
	if affected, _ := res.RowsAffected(); affected == 0 {
		respondErr(c, http.StatusNotFound, "ORDER_NOT_FOUND")
		return
	}

	if err := enqueueOutboxTx(ctx, tx, "sales_orders_v2", orderID, "UPDATE", map[string]interface{}{
		"id":                 orderID,
		"fulfillment_status": status,
		"updated_at":         now,
	}, 20, orderID); err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_ENQUEUE_OUTBOX")
		return
	}

	if err := tx.Commit(); err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_COMMIT_TX")
		return
	}

	order, err := loadOrderWithLines(ctx, db, orderID)
	if err != nil {
		respondOK(c, map[string]interface{}{"id": orderID, "fulfillment_status": status})
		return
	}
	order["fulfillment_status"] = status
	respondOK(c, order)
}

func (e *EngineInstance) handleUpdateOrderStatus(c *gin.Context) {
	db, ok := e.requireDB(c)
	if !ok {
		return
	}
	orderID := strings.TrimSpace(c.Param("id"))
	var req updateOrderStatusRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		respondErr(c, http.StatusBadRequest, "INVALID_JSON_PAYLOAD")
		return
	}
	status := firstNonEmpty(req.OrderStatus, req.Status)
	if status == "" {
		respondErr(c, http.StatusBadRequest, "ORDER_STATUS_REQUIRED")
		return
	}

	ctx := c.Request.Context()
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_BEGIN_TX")
		return
	}
	defer func() { _ = tx.Rollback() }()

	now := nowRFC3339()
	res, err := tx.ExecContext(ctx, `
		UPDATE sales_orders_v2
		SET order_status = ?, updated_at = ?
		WHERE id = ?
	`, status, now, orderID)
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_UPDATE_ORDER_STATUS")
		return
	}
	if affected, _ := res.RowsAffected(); affected == 0 {
		respondErr(c, http.StatusNotFound, "ORDER_NOT_FOUND")
		return
	}

	if err := enqueueOutboxTx(ctx, tx, "sales_orders_v2", orderID, "UPDATE", map[string]interface{}{
		"id":           orderID,
		"order_status": status,
		"updated_at":   now,
	}, 20, orderID); err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_ENQUEUE_OUTBOX")
		return
	}

	if err := tx.Commit(); err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_COMMIT_TX")
		return
	}

	order, err := loadOrderWithLines(ctx, db, orderID)
	if err != nil {
		respondOK(c, map[string]interface{}{"id": orderID, "order_status": status})
		return
	}
	respondOK(c, order)
}

func (e *EngineInstance) handleCancelOrder(c *gin.Context) {
	db, ok := e.requireDB(c)
	if !ok {
		return
	}
	orderID := strings.TrimSpace(c.Param("id"))
	ctx := c.Request.Context()

	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_BEGIN_TX")
		return
	}
	defer func() { _ = tx.Rollback() }()

	now := nowRFC3339()
	res, err := tx.ExecContext(ctx, `
		UPDATE sales_orders_v2
		SET order_status = 'cancelled', cancelled_date = ?, updated_at = ?
		WHERE id = ?
	`, now, now, orderID)
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_CANCEL_ORDER")
		return
	}
	if affected, _ := res.RowsAffected(); affected == 0 {
		respondErr(c, http.StatusNotFound, "ORDER_NOT_FOUND")
		return
	}

	if err := enqueueOutboxTx(ctx, tx, "sales_orders_v2", orderID, "UPDATE", map[string]interface{}{
		"id":             orderID,
		"order_status":   "cancelled",
		"cancelled_date": now,
		"updated_at":     now,
	}, 20, orderID); err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_ENQUEUE_OUTBOX")
		return
	}

	if err := tx.Commit(); err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_COMMIT_TX")
		return
	}

	order, err := loadOrderWithLines(ctx, db, orderID)
	if err != nil {
		respondOK(c, map[string]interface{}{"id": orderID, "order_status": "cancelled"})
		return
	}
	respondOK(c, order)
}

func (e *EngineInstance) handleDeleteOrder(c *gin.Context) {
	db, ok := e.requireDB(c)
	if !ok {
		return
	}
	orderID := strings.TrimSpace(c.Param("id"))
	res, err := db.ExecContext(c.Request.Context(), `DELETE FROM sales_orders_v2 WHERE id = ?`, orderID)
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_DELETE_ORDER")
		return
	}
	if affected, _ := res.RowsAffected(); affected == 0 {
		respondErr(c, http.StatusNotFound, "ORDER_NOT_FOUND")
		return
	}
	respondOK(c, map[string]interface{}{"deleted": true, "id": orderID})
}

// ============================================================================
// POS Transactions (UUID pos_transactions + lines + payments + atomic outbox)
// ============================================================================

type createPOSTransactionRequest struct {
	ID                string                    `json:"id"`
	StoreID           int64                     `json:"store_id"`
	CashierID         int64                     `json:"cashier_id"`
	CashierSessionID  string                    `json:"cashier_session_id"`
	CustomerID        string                    `json:"customer_id"`
	POSTerminalID     *int64                    `json:"pos_terminal_id"`
	TransactionNumber string                    `json:"transaction_number"`
	TransactionType   string                    `json:"transaction_type"`
	Subtotal          float64                   `json:"subtotal"`
	DiscountAmount    float64                   `json:"discount_amount"`
	TaxAmount         float64                   `json:"tax_amount"`
	TotalAmount       float64                   `json:"total_amount"`
	TotalCost         float64                   `json:"total_cost"`
	AmountPaid        float64                   `json:"amount_paid"`
	ChangeGiven       float64                   `json:"change_given"`
	Status            string                    `json:"status"`
	PriceListID       *int64                    `json:"price_list_id"`
	SalesOrderID      string                    `json:"sales_order_id"`
	SourceCartID      string                    `json:"source_cart_id"`
	PaymentMethod     string                    `json:"payment_method"`
	Metadata          interface{}               `json:"metadata"`
	Lines             []posTransactionLineInput `json:"lines"`
	Items             []posTransactionLineInput `json:"items"`
	Payments          []posPaymentInput         `json:"payments"`
}

type posTransactionLineInput struct {
	ID               string      `json:"id"`
	ProductID        *int64      `json:"product_id"`
	ProductVariantID *int64      `json:"product_variant_id"`
	Quantity         float64     `json:"quantity"`
	UOMID            *int64      `json:"uom_id"`
	UnitPrice        float64     `json:"unit_price"`
	DiscountAmount   float64     `json:"discount_amount"`
	TaxAmount        float64     `json:"tax_amount"`
	Subtotal         float64     `json:"subtotal"`
	LineTotal        float64     `json:"line_total"`
	CostPrice        float64     `json:"cost_price"`
	LineNumber       int         `json:"line_number"`
	SerialNumber     string      `json:"serial_number"`
	BatchNumber      string      `json:"batch_number"`
	Metadata         interface{} `json:"metadata"`
}

type posPaymentInput struct {
	ID               string      `json:"id"`
	PaymentMethod    string      `json:"payment_method"`
	PaymentGateway   string      `json:"payment_gateway"`
	Amount           float64     `json:"amount"`
	PaymentReference string      `json:"payment_reference"`
	ReferenceNumber  string      `json:"reference_number"`
	Status           string      `json:"status"`
	Metadata         interface{} `json:"metadata"`
}

func scanPOSTransactionRow(s rowScanner) (map[string]interface{}, error) {
	var (
		id, sessionID, txNumber, txDate, txType, status, metaRaw, createdAt, updatedAt string
		storeID, cashierID                                                             int64
		customerID, salesOrderID, sourceCartID                                         sql.NullString
		posTerminalID, priceListID                                                     sql.NullInt64
		subtotal, discount, tax, total, totalCost, amountPaid, changeGiven             float64
	)
	if err := s.Scan(
		&id, &storeID, &cashierID, &sessionID, &customerID, &posTerminalID,
		&txNumber, &txDate, &txType, &subtotal, &discount, &tax, &total, &totalCost,
		&amountPaid, &changeGiven, &status, &priceListID, &salesOrderID, &sourceCartID,
		&metaRaw, &createdAt, &updatedAt,
	); err != nil {
		return nil, err
	}
	rec := map[string]interface{}{
		"id":                 id,
		"store_id":           storeID,
		"cashier_id":         cashierID,
		"cashier_session_id": sessionID,
		"customer_id":        nil,
		"pos_terminal_id":    nil,
		"transaction_number": txNumber,
		"transaction_date":   txDate,
		"transaction_type":   txType,
		"subtotal":           round2(subtotal),
		"discount_amount":    round2(discount),
		"tax_amount":         round2(tax),
		"total_amount":       round2(total),
		"total_cost":         round2(totalCost),
		"amount_paid":        round2(amountPaid),
		"change_given":       round2(changeGiven),
		"status":             status,
		"price_list_id":      nil,
		"sales_order_id":     nil,
		"source_cart_id":     nil,
		"metadata":           parseJSONMap(metaRaw),
		"created_at":         createdAt,
		"updated_at":         updatedAt,
	}
	if customerID.Valid {
		rec["customer_id"] = customerID.String
	}
	if posTerminalID.Valid {
		rec["pos_terminal_id"] = posTerminalID.Int64
	}
	if priceListID.Valid {
		rec["price_list_id"] = priceListID.Int64
	}
	if salesOrderID.Valid {
		rec["sales_order_id"] = salesOrderID.String
	}
	if sourceCartID.Valid {
		rec["source_cart_id"] = sourceCartID.String
	}
	return rec, nil
}

const posTxSelectCols = `
	id, store_id, cashier_id, cashier_session_id, customer_id, pos_terminal_id,
	transaction_number, COALESCE(transaction_date, ''), COALESCE(transaction_type, 'sale'),
	COALESCE(subtotal, 0), COALESCE(discount_amount, 0), COALESCE(tax_amount, 0),
	COALESCE(total_amount, 0), COALESCE(total_cost, 0), COALESCE(amount_paid, 0),
	COALESCE(change_given, 0), COALESCE(status, 'completed'), price_list_id,
	sales_order_id, source_cart_id, COALESCE(metadata, '{}'),
	COALESCE(created_at, ''), COALESCE(updated_at, '')
`

func loadPOSTransactionFull(ctx context.Context, db *sql.DB, txID string) (map[string]interface{}, error) {
	row := db.QueryRowContext(ctx, fmt.Sprintf(`SELECT %s FROM pos_transactions WHERE id = ?`, posTxSelectCols), txID)
	rec, err := scanPOSTransactionRow(row)
	if err != nil {
		return nil, err
	}

	lineRows, err := db.QueryContext(ctx, `
		SELECT id, transaction_id, product_id, product_variant_id, quantity, uom_id,
		       unit_price, COALESCE(discount_amount, 0), COALESCE(tax_amount, 0),
		       subtotal, COALESCE(line_total, 0), COALESCE(cost_price, 0),
		       COALESCE(line_number, 0), COALESCE(serial_number, ''), COALESCE(batch_number, ''),
		       COALESCE(metadata, '{}')
		FROM pos_transaction_lines
		WHERE transaction_id = ?
		ORDER BY line_number ASC, id ASC
	`, txID)
	if err != nil {
		return nil, err
	}
	defer lineRows.Close()

	lines := make([]map[string]interface{}, 0)
	for lineRows.Next() {
		var (
			id, tid, serialNo, batchNo, metaRaw                    string
			productID, variantID, uomID                            sql.NullInt64
			qty, unitPrice, discount, tax, sub, lineTotal, costPr  float64
			lineNum                                                int
		)
		if err := lineRows.Scan(&id, &tid, &productID, &variantID, &qty, &uomID, &unitPrice, &discount, &tax, &sub, &lineTotal, &costPr, &lineNum, &serialNo, &batchNo, &metaRaw); err != nil {
			return nil, err
		}
		ln := map[string]interface{}{
			"id":                 id,
			"transaction_id":     tid,
			"product_id":         nil,
			"product_variant_id": nil,
			"quantity":           qty,
			"uom_id":             nil,
			"unit_price":         unitPrice,
			"discount_amount":    round2(discount),
			"tax_amount":         round2(tax),
			"subtotal":           round2(sub),
			"line_total":         round2(lineTotal),
			"cost_price":         round2(costPr),
			"line_number":        lineNum,
			"serial_number":      serialNo,
			"batch_number":       batchNo,
			"metadata":           parseJSONMap(metaRaw),
		}
		if productID.Valid {
			ln["product_id"] = productID.Int64
		}
		if variantID.Valid {
			ln["product_variant_id"] = variantID.Int64
		}
		if uomID.Valid {
			ln["uom_id"] = uomID.Int64
		}
		lines = append(lines, ln)
	}
	rec["lines"] = lines

	payRows, err := db.QueryContext(ctx, `
		SELECT id, transaction_id, payment_method, COALESCE(payment_gateway, ''),
		       amount, COALESCE(payment_reference, ''), COALESCE(reference_number, ''),
		       COALESCE(status, 'completed'), COALESCE(payment_date, ''), COALESCE(metadata, '{}')
		FROM pos_payments
		WHERE transaction_id = ?
		ORDER BY payment_date ASC, id ASC
	`, txID)
	if err != nil {
		return nil, err
	}
	defer payRows.Close()

	payments := make([]map[string]interface{}, 0)
	for payRows.Next() {
		var (
			id, tid, method, gateway, payRef, refNum, status, payDate, metaRaw string
			amount                                                             float64
		)
		if err := payRows.Scan(&id, &tid, &method, &gateway, &amount, &payRef, &refNum, &status, &payDate, &metaRaw); err != nil {
			return nil, err
		}
		payments = append(payments, map[string]interface{}{
			"id":                id,
			"transaction_id":    tid,
			"payment_method":    method,
			"payment_gateway":   gateway,
			"amount":            round2(amount),
			"payment_reference": payRef,
			"reference_number":  refNum,
			"status":            status,
			"payment_date":      payDate,
			"metadata":          parseJSONMap(metaRaw),
		})
	}
	rec["payments"] = payments
	return rec, nil
}

func (e *EngineInstance) handleListPOSTransactions(c *gin.Context) {
	db, ok := e.requireDB(c)
	if !ok {
		return
	}
	limit, offset := parsePagination(c, 50)
	where := []string{"1=1"}
	args := []interface{}{}
	if rawStore := strings.TrimSpace(c.Query("store_id")); rawStore != "" {
		if sid, err := strconv.ParseInt(rawStore, 10, 64); err == nil && sid > 0 {
			where = append(where, "store_id = ?")
			args = append(args, sid)
		}
	}
	if sid := strings.TrimSpace(c.Query("cashier_session_id")); sid != "" {
		where = append(where, "cashier_session_id = ?")
		args = append(args, sid)
	}
	if status := strings.TrimSpace(c.Query("status")); status != "" {
		where = append(where, "status = ?")
		args = append(args, status)
	}

	query := fmt.Sprintf(`SELECT %s FROM pos_transactions WHERE %s ORDER BY transaction_date DESC, created_at DESC LIMIT ? OFFSET ?`, posTxSelectCols, strings.Join(where, " AND "))
	args = append(args, limit, offset)

	rows, err := db.QueryContext(c.Request.Context(), query, args...)
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_LIST_POS_TRANSACTIONS")
		return
	}
	defer rows.Close()

	txs := make([]map[string]interface{}, 0)
	for rows.Next() {
		rec, err := scanPOSTransactionRow(rows)
		if err != nil {
			respondErr(c, http.StatusInternalServerError, "FAILED_TO_SCAN_POS_TRANSACTION")
			return
		}
		txs = append(txs, rec)
	}
	respondOK(c, txs)
}

func (e *EngineInstance) handleGetPOSTransaction(c *gin.Context) {
	db, ok := e.requireDB(c)
	if !ok {
		return
	}
	rec, err := loadPOSTransactionFull(c.Request.Context(), db, strings.TrimSpace(c.Param("id")))
	if errors.Is(err, sql.ErrNoRows) {
		respondErr(c, http.StatusNotFound, "POS_TRANSACTION_NOT_FOUND")
		return
	}
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_GET_POS_TRANSACTION")
		return
	}
	respondOK(c, rec)
}

func (e *EngineInstance) handleCreatePOSTransaction(c *gin.Context) {
	db, ok := e.requireDB(c)
	if !ok {
		return
	}
	var req createPOSTransactionRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		respondErr(c, http.StatusBadRequest, "INVALID_JSON_PAYLOAD")
		return
	}
	req.CashierSessionID = strings.TrimSpace(req.CashierSessionID)
	if req.CashierSessionID == "" {
		respondErr(c, http.StatusBadRequest, "CASHIER_SESSION_ID_REQUIRED")
		return
	}

	linesIn := req.Lines
	if len(linesIn) == 0 && len(req.Items) > 0 {
		linesIn = req.Items
	}
	if len(linesIn) == 0 {
		respondErr(c, http.StatusBadRequest, "POS_TRANSACTION_LINES_REQUIRED")
		return
	}
	if !isFiniteNonNeg(req.DiscountAmount) || !isFiniteNonNeg(req.TaxAmount) || !isFiniteNonNeg(req.AmountPaid) {
		respondErr(c, http.StatusBadRequest, "INVALID_TRANSACTION_AMOUNT")
		return
	}
	for _, ln := range linesIn {
		if !isFinitePos(ln.Quantity) {
			respondErr(c, http.StatusBadRequest, "INVALID_LINE_QUANTITY")
			return
		}
		if !isFiniteNonNeg(ln.UnitPrice) || !isFiniteNonNeg(ln.DiscountAmount) || !isFiniteNonNeg(ln.TaxAmount) {
			respondErr(c, http.StatusBadRequest, "INVALID_LINE_AMOUNT")
			return
		}
	}
	for _, p := range req.Payments {
		if !isFiniteNonNeg(p.Amount) {
			respondErr(c, http.StatusBadRequest, "INVALID_PAYMENT_AMOUNT")
			return
		}
	}

	ctx := c.Request.Context()
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_BEGIN_TX")
		return
	}
	defer func() { _ = tx.Rollback() }()

	// Resolve cashier_id, pos_terminal_id, store_id from cashier_session if omitted.
	var sessCashierID, sessTerminalID int64
	var sessStatus string
	if err := tx.QueryRowContext(ctx, `SELECT cashier_id, pos_terminal_id, COALESCE(status, '') FROM cashier_sessions WHERE id = ?`, req.CashierSessionID).Scan(&sessCashierID, &sessTerminalID, &sessStatus); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			respondErr(c, http.StatusBadRequest, "CASHIER_SESSION_NOT_FOUND")
			return
		}
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_LOAD_CASHIER_SESSION")
		return
	}
	if !strings.EqualFold(sessStatus, "open") {
		respondErr(c, http.StatusConflict, "CASHIER_SESSION_CLOSED")
		return
	}
	if req.CashierID <= 0 {
		req.CashierID = sessCashierID
	}
	if req.POSTerminalID == nil && sessTerminalID > 0 {
		tID := sessTerminalID
		req.POSTerminalID = &tID
	}
	if req.StoreID <= 0 {
		_ = tx.QueryRowContext(ctx, `SELECT store_id FROM cashiers WHERE id = ?`, req.CashierID).Scan(&req.StoreID)
	}
	if req.StoreID <= 0 && req.POSTerminalID != nil {
		_ = tx.QueryRowContext(ctx, `SELECT store_id FROM pos_terminals WHERE id = ?`, *req.POSTerminalID).Scan(&req.StoreID)
	}
	if req.StoreID <= 0 {
		respondErr(c, http.StatusBadRequest, "STORE_ID_REQUIRED")
		return
	}

	// Calculate line totals & header totals if not supplied.
	var calcSub, calcDisc, calcTax, calcTotal, calcCost float64
	for i := range linesIn {
		if linesIn[i].Subtotal == 0 {
			linesIn[i].Subtotal = round2(linesIn[i].Quantity * linesIn[i].UnitPrice)
		}
		if linesIn[i].LineTotal == 0 {
			linesIn[i].LineTotal = round2(linesIn[i].Subtotal - linesIn[i].DiscountAmount + linesIn[i].TaxAmount)
		}
		calcSub += linesIn[i].Subtotal
		calcDisc += linesIn[i].DiscountAmount
		calcTax += linesIn[i].TaxAmount
		calcTotal += linesIn[i].LineTotal
		calcCost += linesIn[i].CostPrice * linesIn[i].Quantity
	}

	subtotal := req.Subtotal
	if subtotal == 0 && len(linesIn) > 0 {
		subtotal = round2(calcSub)
	}
	discount := req.DiscountAmount
	if discount == 0 && len(linesIn) > 0 {
		discount = round2(calcDisc)
	}
	tax := req.TaxAmount
	if tax == 0 && len(linesIn) > 0 {
		tax = round2(calcTax)
	}
	total := req.TotalAmount
	if total == 0 && len(linesIn) > 0 {
		total = round2(calcTotal)
	}
	totalCost := req.TotalCost
	if totalCost == 0 {
		totalCost = round2(calcCost)
	}

	paymentsIn := req.Payments
	if len(paymentsIn) == 0 && (req.AmountPaid > 0 || total > 0) {
		payAmt := req.AmountPaid
		if payAmt == 0 {
			payAmt = total
		}
		paymentsIn = append(paymentsIn, posPaymentInput{
			PaymentMethod: firstNonEmpty(req.PaymentMethod, "cash"),
			Amount:        round2(payAmt),
			Status:        "completed",
		})
	}

	amountPaid := req.AmountPaid
	if amountPaid == 0 {
		for _, p := range paymentsIn {
			amountPaid += p.Amount
		}
		amountPaid = round2(amountPaid)
	}
	changeGiven := req.ChangeGiven
	if changeGiven == 0 && amountPaid > total {
		changeGiven = round2(amountPaid - total)
	}

	txID := ensureOrResolveUUID(req.ID)
	txNum := strings.TrimSpace(req.TransactionNumber)
	if txNum == "" {
		txNum = fmt.Sprintf("POS-%d-%s", time.Now().UTC().UnixMilli(), txID[:6])
	}
	txType := firstNonEmpty(req.TransactionType, "sale")
	status := firstNonEmpty(req.Status, "completed")
	metaJSON := marshalJSONOrDefault(req.Metadata, "{}")
	now := nowRFC3339()

	_, err = tx.ExecContext(ctx, `
		INSERT INTO pos_transactions (
			id, store_id, cashier_id, cashier_session_id, customer_id, pos_terminal_id,
			transaction_number, transaction_date, transaction_type,
			subtotal, discount_amount, tax_amount, total_amount, total_cost,
			amount_paid, change_given, status, price_list_id, sales_order_id, source_cart_id,
			metadata, created_at, updated_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
	`, txID, req.StoreID, req.CashierID, req.CashierSessionID, nullStr(req.CustomerID),
		nullInt64(req.POSTerminalID), txNum, now, txType,
		round2(subtotal), round2(discount), round2(tax), round2(total), round2(totalCost),
		round2(amountPaid), round2(changeGiven), status, nullInt64(req.PriceListID),
		nullStr(req.SalesOrderID), nullStr(req.SourceCartID), metaJSON, now, now)
	if err != nil {
		respondErr(c, http.StatusInternalServerError, fmt.Sprintf("FAILED_TO_CREATE_POS_TRANSACTION: %v", err))
		return
	}

	if err := enqueueOutboxTx(ctx, tx, "pos_transactions", txID, "INSERT", map[string]interface{}{
		"id":                 txID,
		"store_id":           req.StoreID,
		"cashier_id":         req.CashierID,
		"cashier_session_id": req.CashierSessionID,
		"customer_id":        req.CustomerID,
		"pos_terminal_id":    req.POSTerminalID,
		"transaction_number": txNum,
		"transaction_date":   now,
		"transaction_type":   txType,
		"subtotal":           round2(subtotal),
		"discount_amount":    round2(discount),
		"tax_amount":         round2(tax),
		"total_amount":       round2(total),
		"amount_paid":        round2(amountPaid),
		"change_given":       round2(changeGiven),
		"status":             status,
		"metadata":           metaJSON,
		"created_at":         now,
		"updated_at":         now,
	}, 30, txID); err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_ENQUEUE_OUTBOX")
		return
	}

	for idx, ln := range linesIn {
		lineID := ensureOrResolveUUID(ln.ID)
		lineNum := ln.LineNumber
		if lineNum <= 0 {
			lineNum = idx + 1
		}
		lnMeta := marshalJSONOrDefault(ln.Metadata, "{}")
		_, err = tx.ExecContext(ctx, `
			INSERT INTO pos_transaction_lines (
				id, transaction_id, product_id, product_variant_id,
				quantity, uom_id, unit_price, discount_amount, tax_amount,
				subtotal, line_total, cost_price, line_number,
				serial_number, batch_number, metadata, created_at, updated_at
			) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
		`, lineID, txID, nullInt64(ln.ProductID), nullInt64(ln.ProductVariantID),
			ln.Quantity, nullInt64(ln.UOMID), ln.UnitPrice, round2(ln.DiscountAmount),
			round2(ln.TaxAmount), round2(ln.Subtotal), round2(ln.LineTotal),
			round2(ln.CostPrice), lineNum, nullStr(ln.SerialNumber), nullStr(ln.BatchNumber),
			lnMeta, now, now)
		if err != nil {
			respondErr(c, http.StatusInternalServerError, fmt.Sprintf("FAILED_TO_CREATE_POS_LINE: %v", err))
			return
		}
		if err := enqueueOutboxTx(ctx, tx, "pos_transaction_lines", lineID, "INSERT", map[string]interface{}{
			"id":                 lineID,
			"transaction_id":     txID,
			"product_id":         ln.ProductID,
			"product_variant_id": ln.ProductVariantID,
			"quantity":           ln.Quantity,
			"unit_price":         ln.UnitPrice,
			"discount_amount":    round2(ln.DiscountAmount),
			"tax_amount":         round2(ln.TaxAmount),
			"subtotal":           round2(ln.Subtotal),
			"line_total":         round2(ln.LineTotal),
			"line_number":        lineNum,
			"metadata":           lnMeta,
			"created_at":         now,
		}, 29, txID); err != nil {
			respondErr(c, http.StatusInternalServerError, "FAILED_TO_ENQUEUE_OUTBOX")
			return
		}
	}

	for _, p := range paymentsIn {
		payID := ensureOrResolveUUID(p.ID)
		method := firstNonEmpty(p.PaymentMethod, "cash")
		payStatus := firstNonEmpty(p.Status, "completed")
		payMeta := marshalJSONOrDefault(p.Metadata, "{}")
		_, err = tx.ExecContext(ctx, `
			INSERT INTO pos_payments (
				id, transaction_id, payment_method, payment_gateway, amount,
				payment_reference, reference_number, status, payment_date,
				metadata, created_at, updated_at
			) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
		`, payID, txID, method, nullStr(p.PaymentGateway), round2(p.Amount),
			nullStr(p.PaymentReference), nullStr(p.ReferenceNumber), payStatus, now,
			payMeta, now, now)
		if err != nil {
			respondErr(c, http.StatusInternalServerError, fmt.Sprintf("FAILED_TO_CREATE_POS_PAYMENT: %v", err))
			return
		}
		if err := enqueueOutboxTx(ctx, tx, "pos_payments", payID, "INSERT", map[string]interface{}{
			"id":                payID,
			"transaction_id":    txID,
			"payment_method":    method,
			"payment_gateway":   p.PaymentGateway,
			"amount":            round2(p.Amount),
			"payment_reference": p.PaymentReference,
			"reference_number":  p.ReferenceNumber,
			"status":            payStatus,
			"payment_date":      now,
			"metadata":          payMeta,
			"created_at":        now,
		}, 28, txID); err != nil {
			respondErr(c, http.StatusInternalServerError, "FAILED_TO_ENQUEUE_OUTBOX")
			return
		}
	}

	if err := tx.Commit(); err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_COMMIT_TX")
		return
	}

	fullTx, err := loadPOSTransactionFull(ctx, db, txID)
	if err != nil {
		respondCreated(c, map[string]interface{}{"id": txID, "transaction_number": txNum})
		return
	}
	respondCreated(c, fullTx)
}

// ============================================================================
// 7. Cashiers & Cashier Sessions (UUID PK + Atomic Outbox)
// ============================================================================

func (e *EngineInstance) handleListCashiers(c *gin.Context) {
	db, ok := e.requireDB(c)
	if !ok {
		return
	}
	where := []string{"1=1"}
	args := []interface{}{}
	if rawStore := strings.TrimSpace(c.Query("store_id")); rawStore != "" {
		if sid, err := strconv.ParseInt(rawStore, 10, 64); err == nil && sid > 0 {
			where = append(where, "c.store_id = ?")
			args = append(args, sid)
		}
	}
	if rawUser := strings.TrimSpace(c.Query("user_id")); rawUser != "" {
		if uid, err := strconv.ParseInt(rawUser, 10, 64); err == nil && uid > 0 {
			where = append(where, "c.user_id = ?")
			args = append(args, uid)
		}
	}

	query := fmt.Sprintf(`
		SELECT c.id, c.user_id, c.store_id, c.cashier_code,
		       COALESCE(c.drawer_limit, 0), COALESCE(c.discount_limit, 0),
		       c.is_active, COALESCE(c.metadata, '{}'), COALESCE(c.created_at, ''),
		       COALESCE(u.username, ''), COALESCE(u.first_name, ''), COALESCE(u.last_name, '')
		FROM cashiers c
		LEFT JOIN users u ON u.id = c.user_id
		WHERE %s
		ORDER BY c.id ASC
	`, strings.Join(where, " AND "))

	rows, err := db.QueryContext(c.Request.Context(), query, args...)
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_LIST_CASHIERS")
		return
	}
	defer rows.Close()

	cashiers := make([]map[string]interface{}, 0)
	for rows.Next() {
		var (
			id, userID, storeID                                            int64
			code, metaRaw, createdAt, username, firstName, lastName        string
			drawerLimit, discountLimit                                     float64
			isActive                                                       bool
		)
		if err := rows.Scan(&id, &userID, &storeID, &code, &drawerLimit, &discountLimit, &isActive, &metaRaw, &createdAt, &username, &firstName, &lastName); err != nil {
			respondErr(c, http.StatusInternalServerError, "FAILED_TO_SCAN_CASHIER")
			return
		}
		cashiers = append(cashiers, map[string]interface{}{
			"id":             id,
			"user_id":        userID,
			"store_id":       storeID,
			"cashier_code":   code,
			"drawer_limit":   round2(drawerLimit),
			"discount_limit": round2(discountLimit),
			"is_active":      isActive,
			"username":       username,
			"first_name":     firstName,
			"last_name":      lastName,
			"metadata":       parseJSONMap(metaRaw),
			"created_at":     createdAt,
		})
	}
	respondOK(c, cashiers)
}

func scanCashierSessionRow(s rowScanner) (map[string]interface{}, error) {
	var (
		id, sessionNumber, openingTime, status, metaRaw, createdAt, updatedAt string
		cashierID, posTerminalID                                              int64
		closingTime                                                           sql.NullString
		openingBal                                                            float64
		closingBal, expectedBal, variance                                     sql.NullFloat64
	)
	if err := s.Scan(
		&id, &cashierID, &posTerminalID, &sessionNumber,
		&openingTime, &closingTime, &openingBal, &closingBal,
		&expectedBal, &variance, &status, &metaRaw, &createdAt, &updatedAt,
	); err != nil {
		return nil, err
	}
	rec := map[string]interface{}{
		"id":               id,
		"cashier_id":       cashierID,
		"pos_terminal_id":  posTerminalID,
		"session_number":   sessionNumber,
		"opening_time":     openingTime,
		"closing_time":     nil,
		"opening_balance":  round2(openingBal),
		"closing_balance":  nil,
		"expected_balance": round2(openingBal),
		"variance":         nil,
		"status":           status,
		"is_active":        strings.EqualFold(status, "open"),
		"metadata":         parseJSONMap(metaRaw),
		"created_at":       createdAt,
		"updated_at":       updatedAt,
	}
	if closingTime.Valid && strings.TrimSpace(closingTime.String) != "" {
		rec["closing_time"] = closingTime.String
	}
	if closingBal.Valid {
		rec["closing_balance"] = round2(closingBal.Float64)
	}
	if expectedBal.Valid {
		rec["expected_balance"] = round2(expectedBal.Float64)
	}
	if variance.Valid {
		rec["variance"] = round2(variance.Float64)
	}
	return rec, nil
}

const cashierSessionSelectCols = `
	cs.id, cs.cashier_id, cs.pos_terminal_id, cs.session_number,
	COALESCE(cs.opening_time, ''), cs.closing_time,
	COALESCE(cs.opening_balance, 0), cs.closing_balance,
	cs.expected_balance, cs.variance, COALESCE(cs.status, 'open'),
	COALESCE(cs.metadata, '{}'), COALESCE(cs.created_at, ''), COALESCE(cs.updated_at, '')
`

func (e *EngineInstance) handleListCashierSessions(c *gin.Context) {
	db, ok := e.requireDB(c)
	if !ok {
		return
	}
	limit, offset := parsePagination(c, 50)
	where := []string{"1=1"}
	args := []interface{}{}
	if status := strings.TrimSpace(c.Query("status")); status != "" {
		where = append(where, "LOWER(cs.status) = LOWER(?)")
		args = append(args, status)
	}
	if rawCashier := strings.TrimSpace(c.Query("cashier_id")); rawCashier != "" {
		if cid, err := strconv.ParseInt(rawCashier, 10, 64); err == nil && cid > 0 {
			where = append(where, "cs.cashier_id = ?")
			args = append(args, cid)
		}
	}
	if rawTerm := strings.TrimSpace(c.Query("pos_terminal_id")); rawTerm != "" {
		if tid, err := strconv.ParseInt(rawTerm, 10, 64); err == nil && tid > 0 {
			where = append(where, "cs.pos_terminal_id = ?")
			args = append(args, tid)
		}
	}

	query := fmt.Sprintf(`
		SELECT %s
		FROM cashier_sessions cs
		WHERE %s
		ORDER BY cs.opening_time DESC, cs.created_at DESC
		LIMIT ? OFFSET ?
	`, cashierSessionSelectCols, strings.Join(where, " AND "))
	args = append(args, limit, offset)

	rows, err := db.QueryContext(c.Request.Context(), query, args...)
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_LIST_CASHIER_SESSIONS")
		return
	}
	defer rows.Close()

	sessions := make([]map[string]interface{}, 0)
	for rows.Next() {
		rec, err := scanCashierSessionRow(rows)
		if err != nil {
			respondErr(c, http.StatusInternalServerError, "FAILED_TO_SCAN_CASHIER_SESSION")
			return
		}
		sessions = append(sessions, rec)
	}
	respondOK(c, sessions)
}

func (e *EngineInstance) handleGetActiveCashierSession(c *gin.Context) {
	db, ok := e.requireDB(c)
	if !ok {
		return
	}
	where := []string{"LOWER(COALESCE(cs.status, 'open')) = 'open'"}
	args := []interface{}{}
	if rawCashier := strings.TrimSpace(c.Query("cashier_id")); rawCashier != "" {
		if cid, err := strconv.ParseInt(rawCashier, 10, 64); err == nil && cid > 0 {
			where = append(where, "cs.cashier_id = ?")
			args = append(args, cid)
		}
	}
	if rawTerm := strings.TrimSpace(c.Query("pos_terminal_id")); rawTerm != "" {
		if tid, err := strconv.ParseInt(rawTerm, 10, 64); err == nil && tid > 0 {
			where = append(where, "cs.pos_terminal_id = ?")
			args = append(args, tid)
		}
	}

	query := fmt.Sprintf(`
		SELECT %s
		FROM cashier_sessions cs
		WHERE %s
		ORDER BY cs.opening_time DESC, cs.created_at DESC
		LIMIT 1
	`, cashierSessionSelectCols, strings.Join(where, " AND "))

	row := db.QueryRowContext(c.Request.Context(), query, args...)
	rec, err := scanCashierSessionRow(row)
	if errors.Is(err, sql.ErrNoRows) {
		respondOK(c, nil)
		return
	}
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_GET_ACTIVE_CASHIER_SESSION")
		return
	}
	respondOK(c, rec)
}

type openCashierSessionRequest struct {
	ID             string      `json:"id"`
	CashierID      int64       `json:"cashier_id"`
	POSTerminalID  int64       `json:"pos_terminal_id"`
	TerminalID     int64       `json:"terminal_id"`
	SessionNumber  string      `json:"session_number"`
	OpeningBalance float64     `json:"opening_balance"`
	OpeningFloat   float64     `json:"opening_float"`
	Notes          string      `json:"notes"`
	Metadata       interface{} `json:"metadata"`
}

func (e *EngineInstance) handleOpenCashierSession(c *gin.Context) {
	db, ok := e.requireDB(c)
	if !ok {
		return
	}
	var req openCashierSessionRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		respondErr(c, http.StatusBadRequest, "INVALID_JSON_PAYLOAD")
		return
	}
	if req.POSTerminalID <= 0 && req.TerminalID > 0 {
		req.POSTerminalID = req.TerminalID
	}
	if req.CashierID <= 0 || req.POSTerminalID <= 0 {
		respondErr(c, http.StatusBadRequest, "CASHIER_ID_AND_POS_TERMINAL_ID_REQUIRED")
		return
	}

	if !isFiniteNonNeg(req.OpeningBalance) || !isFiniteNonNeg(req.OpeningFloat) {
		respondErr(c, http.StatusBadRequest, "INVALID_OPENING_BALANCE")
		return
	}
	openingBal := req.OpeningBalance
	if openingBal == 0 && req.OpeningFloat != 0 {
		openingBal = req.OpeningFloat
	}
	openingBal = round2(openingBal)

	ctx := c.Request.Context()
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_BEGIN_TX")
		return
	}
	defer func() { _ = tx.Rollback() }()

	sessID := ensureOrResolveUUID(req.ID)
	sessNum := strings.TrimSpace(req.SessionNumber)
	if sessNum == "" {
		sessNum = fmt.Sprintf("SES-%d-%s", time.Now().UTC().UnixMilli(), sessID[:6])
	}
	meta := parseJSONMap(marshalJSONOrDefault(req.Metadata, "{}"))
	if strings.TrimSpace(req.Notes) != "" {
		meta["opening_note"] = strings.TrimSpace(req.Notes)
	}
	metaJSON := marshalJSONOrDefault(meta, "{}")
	now := nowRFC3339()

	_, err = tx.ExecContext(ctx, `
		INSERT INTO cashier_sessions (
			id, cashier_id, pos_terminal_id, session_number,
			opening_time, opening_balance, expected_balance,
			status, metadata, created_at, updated_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, 'open', ?, ?, ?)
	`, sessID, req.CashierID, req.POSTerminalID, sessNum, now, openingBal, openingBal, metaJSON, now, now)
	if err != nil {
		respondErr(c, http.StatusInternalServerError, fmt.Sprintf("FAILED_TO_OPEN_CASHIER_SESSION: %v", err))
		return
	}

	if err := enqueueOutboxTx(ctx, tx, "cashier_sessions", sessID, "INSERT", map[string]interface{}{
		"id":               sessID,
		"cashier_id":       req.CashierID,
		"pos_terminal_id":  req.POSTerminalID,
		"session_number":   sessNum,
		"opening_time":     now,
		"opening_balance":  openingBal,
		"expected_balance": openingBal,
		"status":           "open",
		"metadata":         metaJSON,
		"created_at":       now,
		"updated_at":       now,
	}, 25, sessID); err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_ENQUEUE_OUTBOX")
		return
	}

	if err := tx.Commit(); err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_COMMIT_TX")
		return
	}

	row := db.QueryRowContext(ctx, fmt.Sprintf(`SELECT %s FROM cashier_sessions cs WHERE cs.id = ?`, cashierSessionSelectCols), sessID)
	rec, err := scanCashierSessionRow(row)
	if err != nil {
		respondCreated(c, map[string]interface{}{"id": sessID, "session_number": sessNum, "status": "open"})
		return
	}
	respondCreated(c, rec)
}

type closeCashierSessionRequest struct {
	ClosingBalance  *float64    `json:"closing_balance"`
	ActualBalance   *float64    `json:"actual_balance"`
	ExpectedBalance *float64    `json:"expected_balance"`
	ClosingNote     string      `json:"closing_note"`
	Notes           string      `json:"notes"`
	Metadata        interface{} `json:"metadata"`
}

func (e *EngineInstance) handleCloseCashierSession(c *gin.Context) {
	db, ok := e.requireDB(c)
	if !ok {
		return
	}
	sessID := strings.TrimSpace(c.Param("id"))
	if sessID == "" {
		respondErr(c, http.StatusBadRequest, "SESSION_ID_REQUIRED")
		return
	}

	var req closeCashierSessionRequest
	if c.Request.ContentLength > 0 {
		if err := c.ShouldBindJSON(&req); err != nil {
			respondErr(c, http.StatusBadRequest, "INVALID_JSON_PAYLOAD")
			return
		}
	}

	ctx := c.Request.Context()
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_BEGIN_TX")
		return
	}
	defer func() { _ = tx.Rollback() }()

	var (
		cashierID, posTerminalID            int64
		sessionNumber, openingTime, metaRaw string
		openingBal                          float64
	)
	err = tx.QueryRowContext(ctx, `
		SELECT cashier_id, pos_terminal_id, session_number, COALESCE(opening_time, ''),
		       COALESCE(opening_balance, 0), COALESCE(metadata, '{}')
		FROM cashier_sessions
		WHERE id = ?
	`, sessID).Scan(&cashierID, &posTerminalID, &sessionNumber, &openingTime, &openingBal, &metaRaw)
	if errors.Is(err, sql.ErrNoRows) {
		respondErr(c, http.StatusNotFound, "CASHIER_SESSION_NOT_FOUND")
		return
	}
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_LOAD_CASHIER_SESSION")
		return
	}

	var cashSales float64
	_ = tx.QueryRowContext(ctx, `
		SELECT COALESCE(SUM(p.amount), 0)
		FROM pos_payments p
		JOIN pos_transactions t ON t.id = p.transaction_id
		WHERE t.cashier_session_id = ?
		  AND LOWER(COALESCE(t.status, 'completed')) NOT IN ('cancelled', 'voided', 'draft')
		  AND LOWER(COALESCE(p.payment_method, 'cash')) LIKE '%cash%'
	`, sessID).Scan(&cashSales)

	expectedBal := round2(openingBal + cashSales)
	if req.ExpectedBalance != nil {
		expectedBal = round2(*req.ExpectedBalance)
	}
	closingBal := expectedBal
	if req.ClosingBalance != nil {
		closingBal = round2(*req.ClosingBalance)
	} else if req.ActualBalance != nil {
		closingBal = round2(*req.ActualBalance)
	}
	variance := round2(closingBal - expectedBal)

	meta := parseJSONMap(metaRaw)
	if note := firstNonEmpty(req.ClosingNote, req.Notes); note != "" {
		meta["closing_note"] = note
	}
	meta["cash_sales"] = round2(cashSales)
	metaJSON := marshalJSONOrDefault(meta, "{}")
	now := nowRFC3339()

	res, err := tx.ExecContext(ctx, `
		UPDATE cashier_sessions
		SET closing_time = ?, closing_balance = ?, expected_balance = ?,
		    variance = ?, status = 'closed', metadata = ?, updated_at = ?
		WHERE id = ? AND LOWER(status) = 'open'
	`, now, closingBal, expectedBal, variance, metaJSON, now, sessID)
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_CLOSE_CASHIER_SESSION")
		return
	}
	affected, _ := res.RowsAffected()
	if affected == 0 {
		respondErr(c, http.StatusConflict, "CASHIER_SESSION_ALREADY_CLOSED")
		return
	}

	if err := enqueueOutboxTx(ctx, tx, "cashier_sessions", sessID, "UPDATE", map[string]interface{}{
		"id":               sessID,
		"cashier_id":       cashierID,
		"pos_terminal_id":  posTerminalID,
		"session_number":   sessionNumber,
		"opening_time":     openingTime,
		"opening_balance":  round2(openingBal),
		"closing_time":     now,
		"closing_balance":  closingBal,
		"expected_balance": expectedBal,
		"variance":         variance,
		"status":           "closed",
		"metadata":         metaJSON,
		"updated_at":       now,
	}, 25, sessID); err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_ENQUEUE_OUTBOX")
		return
	}

	if err := tx.Commit(); err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_COMMIT_TX")
		return
	}

	row := db.QueryRowContext(ctx, fmt.Sprintf(`SELECT %s FROM cashier_sessions cs WHERE cs.id = ?`, cashierSessionSelectCols), sessID)
	rec, err := scanCashierSessionRow(row)
	if err != nil {
		respondOK(c, map[string]interface{}{"id": sessID, "status": "closed"})
		return
	}
	respondOK(c, rec)
}

// ============================================================================
// 8. Stock Counts & Inventory Stock (UUID PK + Atomic Outbox)
// ============================================================================

type createStockCountRequest struct {
	ID                string                `json:"id"`
	CountNumber       string                `json:"count_number"`
	StoreID           int64                 `json:"store_id"`
	StorageLocationID *int64                `json:"storage_location_id"`
	CountType         string                `json:"count_type"`
	Status            string                `json:"status"`
	ScheduledDate     string                `json:"scheduled_date"`
	CountedBy         *int64                `json:"counted_by"`
	Metadata          interface{}           `json:"metadata"`
	Lines             []stockCountLineInput `json:"lines"`
}

type stockCountLineInput struct {
	ID                string      `json:"id"`
	ProductID         int64       `json:"product_id"`
	ProductVariantID  *int64      `json:"product_variant_id"`
	StorageLocationID *int64      `json:"storage_location_id"`
	ExpectedQuantity  *float64    `json:"expected_quantity"`
	SystemQuantity    *float64    `json:"system_quantity"`
	CountedQuantity   float64     `json:"counted_quantity"`
	UOMID             *int64      `json:"uom_id"`
	BatchNumber       string      `json:"batch_number"`
	SerialNumber      string      `json:"serial_number"`
	Metadata          interface{} `json:"metadata"`
}

func scanStockCountRow(s rowScanner) (map[string]interface{}, error) {
	var (
		id, countNum, countType, status, metaRaw, createdAt string
		storeID                                             int64
		storageLocID, countedBy, approvedBy                 sql.NullInt64
		schedDate, startedAt, completedAt, updatedAt        sql.NullString
	)
	if err := s.Scan(
		&id, &countNum, &storeID, &storageLocID, &countType, &status,
		&schedDate, &startedAt, &completedAt, &countedBy, &approvedBy,
		&metaRaw, &createdAt, &updatedAt,
	); err != nil {
		return nil, err
	}
	rec := map[string]interface{}{
		"id":                  id,
		"count_number":        countNum,
		"store_id":            storeID,
		"storage_location_id": nil,
		"count_type":          countType,
		"status":              status,
		"scheduled_date":      nil,
		"started_at":          nil,
		"completed_at":        nil,
		"counted_by":          nil,
		"approved_by":         nil,
		"metadata":            parseJSONMap(metaRaw),
		"created_at":          createdAt,
		"updated_at":          nil,
	}
	if storageLocID.Valid {
		rec["storage_location_id"] = storageLocID.Int64
	}
	if schedDate.Valid {
		rec["scheduled_date"] = schedDate.String
	}
	if startedAt.Valid {
		rec["started_at"] = startedAt.String
	}
	if completedAt.Valid {
		rec["completed_at"] = completedAt.String
	}
	if countedBy.Valid {
		rec["counted_by"] = countedBy.Int64
	}
	if approvedBy.Valid {
		rec["approved_by"] = approvedBy.Int64
	}
	if updatedAt.Valid {
		rec["updated_at"] = updatedAt.String
	}
	return rec, nil
}

const stockCountSelectCols = `
	id, count_number, store_id, storage_location_id,
	COALESCE(count_type, 'cycle'), COALESCE(status, 'planned'),
	scheduled_date, started_at, completed_at, counted_by, approved_by,
	COALESCE(metadata, '{}'), COALESCE(created_at, ''), updated_at
`

func loadStockCountWithLines(ctx context.Context, db *sql.DB, countID string) (map[string]interface{}, error) {
	row := db.QueryRowContext(ctx, fmt.Sprintf(`SELECT %s FROM stock_counts WHERE id = ?`, stockCountSelectCols), countID)
	rec, err := scanStockCountRow(row)
	if err != nil {
		return nil, err
	}

	rows, err := db.QueryContext(ctx, `
		SELECT id, stock_count_id, product_id, product_variant_id, storage_location_id,
		       COALESCE(expected_quantity, 0), COALESCE(system_quantity, 0),
		       COALESCE(counted_quantity, 0), COALESCE(variance, 0), COALESCE(variance_value, 0),
		       COALESCE(counted_at, ''), uom_id, COALESCE(batch_number, ''),
		       COALESCE(serial_number, ''), COALESCE(metadata, '{}'), COALESCE(created_at, '')
		FROM stock_count_lines
		WHERE stock_count_id = ?
		ORDER BY created_at ASC, id ASC
	`, countID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	lines := make([]map[string]interface{}, 0)
	for rows.Next() {
		var (
			id, scID, countedAt, batchNo, serialNo, metaRaw, createdAt string
			productID                                                  int64
			variantID, locID, uomID                                    sql.NullInt64
			expQty, sysQty, cntQty, variance, varVal                   float64
		)
		if err := rows.Scan(&id, &scID, &productID, &variantID, &locID, &expQty, &sysQty, &cntQty, &variance, &varVal, &countedAt, &uomID, &batchNo, &serialNo, &metaRaw, &createdAt); err != nil {
			return nil, err
		}
		ln := map[string]interface{}{
			"id":                  id,
			"stock_count_id":      scID,
			"product_id":          productID,
			"product_variant_id":  nil,
			"storage_location_id": nil,
			"expected_quantity":   expQty,
			"system_quantity":     sysQty,
			"counted_quantity":    cntQty,
			"variance":            variance,
			"variance_value":      round2(varVal),
			"counted_at":          countedAt,
			"uom_id":              nil,
			"batch_number":        batchNo,
			"serial_number":       serialNo,
			"metadata":            parseJSONMap(metaRaw),
			"created_at":          createdAt,
		}
		if variantID.Valid {
			ln["product_variant_id"] = variantID.Int64
		}
		if locID.Valid {
			ln["storage_location_id"] = locID.Int64
		}
		if uomID.Valid {
			ln["uom_id"] = uomID.Int64
		}
		lines = append(lines, ln)
	}
	rec["lines"] = lines
	return rec, nil
}

func (e *EngineInstance) handleListStockCounts(c *gin.Context) {
	db, ok := e.requireDB(c)
	if !ok {
		return
	}
	limit, offset := parsePagination(c, 50)
	where := []string{"1=1"}
	args := []interface{}{}
	if rawStore := strings.TrimSpace(c.Query("store_id")); rawStore != "" {
		if sid, err := strconv.ParseInt(rawStore, 10, 64); err == nil && sid > 0 {
			where = append(where, "store_id = ?")
			args = append(args, sid)
		}
	}
	if status := strings.TrimSpace(c.Query("status")); status != "" {
		where = append(where, "LOWER(status) = LOWER(?)")
		args = append(args, status)
	}

	query := fmt.Sprintf(`SELECT %s FROM stock_counts WHERE %s ORDER BY created_at DESC LIMIT ? OFFSET ?`, stockCountSelectCols, strings.Join(where, " AND "))
	args = append(args, limit, offset)

	rows, err := db.QueryContext(c.Request.Context(), query, args...)
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_LIST_STOCK_COUNTS")
		return
	}
	defer rows.Close()

	counts := make([]map[string]interface{}, 0)
	for rows.Next() {
		rec, err := scanStockCountRow(rows)
		if err != nil {
			respondErr(c, http.StatusInternalServerError, "FAILED_TO_SCAN_STOCK_COUNT")
			return
		}
		counts = append(counts, rec)
	}
	respondOK(c, counts)
}

func (e *EngineInstance) handleGetStockCount(c *gin.Context) {
	db, ok := e.requireDB(c)
	if !ok {
		return
	}
	rec, err := loadStockCountWithLines(c.Request.Context(), db, strings.TrimSpace(c.Param("id")))
	if errors.Is(err, sql.ErrNoRows) {
		respondErr(c, http.StatusNotFound, "STOCK_COUNT_NOT_FOUND")
		return
	}
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_GET_STOCK_COUNT")
		return
	}
	respondOK(c, rec)
}

func insertStockCountLineTx(ctx context.Context, tx *sql.Tx, countID string, storeID int64, ln stockCountLineInput, now string) (map[string]interface{}, error) {
	if !isFiniteNonNeg(ln.CountedQuantity) {
		return nil, errInvalidCountedQuantity
	}
	lineID := ensureOrResolveUUID(ln.ID)
	var sysQty float64
	if ln.SystemQuantity != nil {
		sysQty = *ln.SystemQuantity
	} else {
		_ = tx.QueryRowContext(ctx, `
			SELECT COALESCE(quantity_on_hand, 0)
			FROM inventory_stock
			WHERE store_id = ? AND product_id = ?
			LIMIT 1
		`, storeID, ln.ProductID).Scan(&sysQty)
	}
	expQty := sysQty
	if ln.ExpectedQuantity != nil {
		expQty = *ln.ExpectedQuantity
	}
	variance := ln.CountedQuantity - sysQty
	metaJSON := marshalJSONOrDefault(ln.Metadata, "{}")

	_, err := tx.ExecContext(ctx, `
		INSERT INTO stock_count_lines (
			id, stock_count_id, product_id, product_variant_id, storage_location_id,
			expected_quantity, system_quantity, counted_quantity, variance, variance_value,
			counted_at, uom_id, batch_number, serial_number, metadata, created_at, updated_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?)
	`, lineID, countID, ln.ProductID, nullInt64(ln.ProductVariantID), nullInt64(ln.StorageLocationID),
		expQty, sysQty, ln.CountedQuantity, variance, now, nullInt64(ln.UOMID),
		nullStr(ln.BatchNumber), nullStr(ln.SerialNumber), metaJSON, now, now)
	if err != nil {
		return nil, err
	}

	payload := map[string]interface{}{
		"id":                lineID,
		"stock_count_id":    countID,
		"product_id":        ln.ProductID,
		"expected_quantity": expQty,
		"system_quantity":   sysQty,
		"counted_quantity":  ln.CountedQuantity,
		"variance":          variance,
		"counted_at":        now,
		"metadata":          metaJSON,
		"created_at":        now,
		"updated_at":        now,
	}
	if err := enqueueOutboxTx(ctx, tx, "stock_count_lines", lineID, "INSERT", payload, 15, countID); err != nil {
		return nil, err
	}
	return payload, nil
}

func (e *EngineInstance) handleCreateStockCount(c *gin.Context) {
	db, ok := e.requireDB(c)
	if !ok {
		return
	}
	var req createStockCountRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		respondErr(c, http.StatusBadRequest, "INVALID_JSON_PAYLOAD")
		return
	}
	if req.StoreID <= 0 {
		respondErr(c, http.StatusBadRequest, "STORE_ID_REQUIRED")
		return
	}

	ctx := c.Request.Context()
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_BEGIN_TX")
		return
	}
	defer func() { _ = tx.Rollback() }()

	countID := ensureOrResolveUUID(req.ID)
	countNum := strings.TrimSpace(req.CountNumber)
	if countNum == "" {
		countNum = fmt.Sprintf("SC-%d-%s", time.Now().UTC().UnixMilli(), countID[:6])
	}
	countType := firstNonEmpty(req.CountType, "cycle")
	status := firstNonEmpty(req.Status, "in_progress")
	metaJSON := marshalJSONOrDefault(req.Metadata, "{}")
	now := nowRFC3339()

	_, err = tx.ExecContext(ctx, `
		INSERT INTO stock_counts (
			id, count_number, store_id, storage_location_id, count_type,
			status, scheduled_date, started_at, counted_by, metadata, created_at, updated_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
	`, countID, countNum, req.StoreID, nullInt64(req.StorageLocationID), countType,
		status, nullStr(req.ScheduledDate), now, nullInt64(req.CountedBy), metaJSON, now, now)
	if err != nil {
		respondErr(c, http.StatusInternalServerError, fmt.Sprintf("FAILED_TO_CREATE_STOCK_COUNT: %v", err))
		return
	}

	if err := enqueueOutboxTx(ctx, tx, "stock_counts", countID, "INSERT", map[string]interface{}{
		"id":           countID,
		"count_number": countNum,
		"store_id":     req.StoreID,
		"count_type":   countType,
		"status":       status,
		"started_at":   now,
		"metadata":     metaJSON,
		"created_at":   now,
		"updated_at":   now,
	}, 16, countID); err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_ENQUEUE_OUTBOX")
		return
	}

	for _, ln := range req.Lines {
		if ln.ProductID <= 0 {
			respondErr(c, http.StatusBadRequest, "LINE_PRODUCT_ID_REQUIRED")
			return
		}
		if _, err := insertStockCountLineTx(ctx, tx, countID, req.StoreID, ln, now); err != nil {
			if errors.Is(err, errInvalidCountedQuantity) {
				respondErr(c, http.StatusBadRequest, "INVALID_COUNTED_QUANTITY")
				return
			}
			respondErr(c, http.StatusInternalServerError, fmt.Sprintf("FAILED_TO_CREATE_STOCK_COUNT_LINE: %v", err))
			return
		}
	}

	if err := tx.Commit(); err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_COMMIT_TX")
		return
	}

	rec, err := loadStockCountWithLines(ctx, db, countID)
	if err != nil {
		respondCreated(c, map[string]interface{}{"id": countID, "count_number": countNum})
		return
	}
	respondCreated(c, rec)
}

func (e *EngineInstance) handleAddStockCountLines(c *gin.Context) {
	db, ok := e.requireDB(c)
	if !ok {
		return
	}
	countID := strings.TrimSpace(c.Param("id"))
	if countID == "" {
		respondErr(c, http.StatusBadRequest, "STOCK_COUNT_ID_REQUIRED")
		return
	}

	var raw json.RawMessage
	if err := c.ShouldBindJSON(&raw); err != nil {
		respondErr(c, http.StatusBadRequest, "INVALID_JSON_PAYLOAD")
		return
	}

	var batch struct {
		Lines []stockCountLineInput `json:"lines"`
	}
	var linesIn []stockCountLineInput
	if err := json.Unmarshal(raw, &batch); err == nil && len(batch.Lines) > 0 {
		linesIn = batch.Lines
	} else {
		var single stockCountLineInput
		if err := json.Unmarshal(raw, &single); err != nil || single.ProductID <= 0 {
			respondErr(c, http.StatusBadRequest, "PRODUCT_ID_REQUIRED")
			return
		}
		linesIn = []stockCountLineInput{single}
	}

	ctx := c.Request.Context()
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_BEGIN_TX")
		return
	}
	defer func() { _ = tx.Rollback() }()

	var storeID int64
	if err := tx.QueryRowContext(ctx, `SELECT store_id FROM stock_counts WHERE id = ?`, countID).Scan(&storeID); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			respondErr(c, http.StatusNotFound, "STOCK_COUNT_NOT_FOUND")
			return
		}
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_LOAD_STOCK_COUNT")
		return
	}

	now := nowRFC3339()
	created := make([]map[string]interface{}, 0, len(linesIn))
	for _, ln := range linesIn {
		if ln.ProductID <= 0 {
			respondErr(c, http.StatusBadRequest, "LINE_PRODUCT_ID_REQUIRED")
			return
		}
		rec, err := insertStockCountLineTx(ctx, tx, countID, storeID, ln, now)
		if err != nil {
			if errors.Is(err, errInvalidCountedQuantity) {
				respondErr(c, http.StatusBadRequest, "INVALID_COUNTED_QUANTITY")
				return
			}
			respondErr(c, http.StatusInternalServerError, fmt.Sprintf("FAILED_TO_ADD_STOCK_COUNT_LINE: %v", err))
			return
		}
		created = append(created, rec)
	}

	if err := tx.Commit(); err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_COMMIT_TX")
		return
	}

	if len(created) == 1 && len(batch.Lines) == 0 {
		respondCreated(c, created[0])
		return
	}
	respondCreated(c, created)
}

func (e *EngineInstance) handleCompleteStockCount(c *gin.Context) {
	db, ok := e.requireDB(c)
	if !ok {
		return
	}
	countID := strings.TrimSpace(c.Param("id"))
	if countID == "" {
		respondErr(c, http.StatusBadRequest, "STOCK_COUNT_ID_REQUIRED")
		return
	}

	var req struct {
		ApprovedBy *int64 `json:"approved_by"`
	}
	if c.Request.ContentLength > 0 {
		_ = c.ShouldBindJSON(&req)
	}

	ctx := c.Request.Context()
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_BEGIN_TX")
		return
	}
	defer func() { _ = tx.Rollback() }()

	var storeID int64
	var countNum string
	if err := tx.QueryRowContext(ctx, `SELECT store_id, count_number FROM stock_counts WHERE id = ?`, countID).Scan(&storeID, &countNum); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			respondErr(c, http.StatusNotFound, "STOCK_COUNT_NOT_FOUND")
			return
		}
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_LOAD_STOCK_COUNT")
		return
	}

	now := nowRFC3339()
	res, err := tx.ExecContext(ctx, `
		UPDATE stock_counts
		SET status = 'completed',
		    completed_at = ?,
		    approved_by = COALESCE(?, approved_by),
		    updated_at = ?
		WHERE id = ? AND LOWER(status) != 'completed'
	`, now, nullInt64(req.ApprovedBy), now, countID)
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_COMPLETE_STOCK_COUNT")
		return
	}
	affected, _ := res.RowsAffected()
	if affected == 0 {
		respondErr(c, http.StatusConflict, "STOCK_COUNT_ALREADY_COMPLETED")
		return
	}

	if err := enqueueOutboxTx(ctx, tx, "stock_counts", countID, "UPDATE", map[string]interface{}{
		"id":           countID,
		"count_number": countNum,
		"store_id":     storeID,
		"status":       "completed",
		"completed_at": now,
		"approved_by":  req.ApprovedBy,
		"updated_at":   now,
	}, 16, countID); err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_ENQUEUE_OUTBOX")
		return
	}

	if err := tx.Commit(); err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_COMMIT_TX")
		return
	}

	rec, err := loadStockCountWithLines(ctx, db, countID)
	if err != nil {
		respondOK(c, map[string]interface{}{"id": countID, "status": "completed"})
		return
	}
	respondOK(c, rec)
}

func (e *EngineInstance) handleListInventoryStock(c *gin.Context) {
	db, ok := e.requireDB(c)
	if !ok {
		return
	}
	limit, offset := parsePagination(c, 100)
	where := []string{"1=1"}
	args := []interface{}{}
	if rawStore := strings.TrimSpace(c.Query("store_id")); rawStore != "" {
		if sid, err := strconv.ParseInt(rawStore, 10, 64); err == nil && sid > 0 {
			where = append(where, "i.store_id = ?")
			args = append(args, sid)
		}
	}
	if rawProd := strings.TrimSpace(c.Query("product_id")); rawProd != "" {
		if pid, err := strconv.ParseInt(rawProd, 10, 64); err == nil && pid > 0 {
			where = append(where, "i.product_id = ?")
			args = append(args, pid)
		}
	}
	if rawLoc := strings.TrimSpace(c.Query("storage_location_id")); rawLoc != "" {
		if lid, err := strconv.ParseInt(rawLoc, 10, 64); err == nil && lid > 0 {
			where = append(where, "i.storage_location_id = ?")
			args = append(args, lid)
		}
	}

	query := fmt.Sprintf(`
		SELECT i.id, i.product_id, i.product_variant_id, i.store_id, i.storage_location_id,
		       COALESCE(i.quantity_on_hand, 0), COALESCE(i.quantity_allocated, 0),
		       COALESCE(i.quantity_available, 0), COALESCE(i.quantity_on_order, 0),
		       COALESCE(i.quantity_in_transit, 0), COALESCE(p.sku, ''), COALESCE(p.name, ''),
		       COALESCE(i.updated_at, '')
		FROM inventory_stock i
		LEFT JOIN products p ON p.id = i.product_id
		WHERE %s
		ORDER BY i.id ASC
		LIMIT ? OFFSET ?
	`, strings.Join(where, " AND "))
	args = append(args, limit, offset)

	rows, err := db.QueryContext(c.Request.Context(), query, args...)
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "FAILED_TO_LIST_INVENTORY_STOCK")
		return
	}
	defer rows.Close()

	stock := make([]map[string]interface{}, 0)
	for rows.Next() {
		var (
			id, productID, storeID                        int64
			variantID, locID                              sql.NullInt64
			onHand, allocated, available, onOrder, inTran float64
			sku, prodName, updatedAt                      string
		)
		if err := rows.Scan(&id, &productID, &variantID, &storeID, &locID, &onHand, &allocated, &available, &onOrder, &inTran, &sku, &prodName, &updatedAt); err != nil {
			respondErr(c, http.StatusInternalServerError, "FAILED_TO_SCAN_INVENTORY_STOCK")
			return
		}
		rec := map[string]interface{}{
			"id":                  id,
			"product_id":          productID,
			"product_variant_id":  nil,
			"store_id":            storeID,
			"storage_location_id": nil,
			"quantity_on_hand":    onHand,
			"quantity_allocated":  allocated,
			"quantity_available":  available,
			"quantity_on_order":   onOrder,
			"quantity_in_transit": inTran,
			"sku":                 sku,
			"product_name":        prodName,
			"updated_at":          updatedAt,
		}
		if variantID.Valid {
			rec["product_variant_id"] = variantID.Int64
		}
		if locID.Valid {
			rec["storage_location_id"] = locID.Int64
		}
		stock = append(stock, rec)
	}
	respondOK(c, stock)
}

func float64Val(v interface{}) float64 {
	switch x := v.(type) {
	case float64:
		return x
	case float32:
		return float64(x)
	case int64:
		return float64(x)
	case int:
		return float64(x)
	case json.Number:
		f, _ := x.Float64()
		return f
	case string:
		f, _ := strconv.ParseFloat(strings.TrimSpace(x), 64)
		return f
	default:
		return 0
	}
}
