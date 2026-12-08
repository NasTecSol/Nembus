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

// registerRestaurantRoutes registers all Tier-1 offline Restaurant & KDS endpoints
// under /api/restaurant with {code, message, data} JSON envelope parity.
func (e *EngineInstance) registerRestaurantRoutes(api *gin.RouterGroup) {
	r := api.Group("/restaurant")

	// Tables
	r.GET("/tables", e.handleListRestaurantTables)
	r.POST("/tables", e.handleCreateRestaurantTable)
	r.PUT("/tables/:id", e.handleUpdateRestaurantTable)

	// Menu, Modifiers, Combos
	r.GET("/menu", e.handleGetRestaurantMenu)
	r.GET("/modifiers", e.handleListRestaurantModifiers)
	r.GET("/combos", e.handleListRestaurantCombos)

	// Carts
	r.GET("/carts", e.handleListRestaurantCarts)
	r.POST("/carts", e.handleCreateRestaurantCart)
	r.GET("/carts/:id", e.handleGetRestaurantCart)
	r.PUT("/carts/:id", e.handleUpdateRestaurantCart)
	r.DELETE("/carts/:id", e.handleDeleteRestaurantCart)
	r.POST("/carts/:id/items", e.handleAddRestaurantCartItem)
	r.POST("/carts/:id/checkout", e.handleCheckoutRestaurantCart)

	// Orders
	r.GET("/orders", e.handleListRestaurantOrders)
	r.POST("/orders", e.handleCreateRestaurantOrder)
	r.GET("/orders/:id", e.handleGetRestaurantOrder)
	r.PUT("/orders/:id/status", e.handleUpdateRestaurantOrderStatus)
	r.POST("/orders/:id/settle", e.handleSettleRestaurantOrder)

	// KDS
	r.GET("/kds", e.handleListKDSOrders)
	r.PUT("/kds/:id/status", e.handleUpdateKDSOrderStatus)
}

// ============================================================================
// Validation & Domain Helpers
// ============================================================================

var validRestaurantOrderTypes = map[string]bool{
	"dine_in":    true,
	"takeaway":   true,
	"takeout":    true,
	"delivery":   true,
	"drive_thru": true,
	"counter":    true,
	"kiosk":      true,
}

var validRestaurantCartStatuses = map[string]bool{
	"active":    true,
	"held":      true,
	"abandoned": true,
	"converted": true,
}

var validRestaurantOrderTransitions = map[string]map[string]bool{
	"pending": {
		"confirmed": true,
		"preparing": true,
		"ready":     true,
		"served":    true,
		"completed": true,
		"cancelled": true,
		"voided":    true,
	},
	"confirmed": {
		"preparing": true,
		"ready":     true,
		"served":    true,
		"completed": true,
		"cancelled": true,
		"voided":    true,
	},
	"preparing": {
		"ready":     true,
		"served":    true,
		"completed": true,
		"cancelled": true,
		"voided":    true,
	},
	"ready": {
		"served":    true,
		"completed": true,
		"cancelled": true,
		"voided":    true,
	},
	"served": {
		"completed": true,
		"cancelled": true,
		"voided":    true,
	},
	"completed": {},
	"cancelled": {},
	"voided":    {},
}

func normalizeKitchenStatus(raw string) string {
	s := strings.ToLower(strings.TrimSpace(raw))
	switch s {
	case "in_preparation", "in_progress":
		return "preparing"
	case "ready_to_serve":
		return "ready"
	default:
		return s
	}
}

func isValidKitchenStatus(status string) bool {
	_, ok := validRestaurantOrderTransitions[status]
	return ok
}

func isValidKitchenTransition(fromStatus, toStatus string) bool {
	if fromStatus == toStatus {
		return false
	}
	allowed, ok := validRestaurantOrderTransitions[fromStatus]
	if !ok {
		return false
	}
	return allowed[toStatus]
}

func parseJSONSlice(raw string) []interface{} {
	out := []interface{}{}
	trimmed := strings.TrimSpace(raw)
	if trimmed != "" && trimmed != "null" {
		_ = json.Unmarshal([]byte(trimmed), &out)
	}
	if out == nil {
		return []interface{}{}
	}
	return out
}

func generateRestaurantRef(prefix string) string {
	u := strings.ToUpper(strings.ReplaceAll(uuid.NewString(), "-", ""))
	return fmt.Sprintf("%s-%s-%s", prefix, time.Now().UTC().Format("20060102-150405"), u[:6])
}

func resolveStoreOrgIDTx(ctx context.Context, tx *sql.Tx, storeID int64, requested int64) int64 {
	if requested > 0 {
		return requested
	}
	var orgID int64
	if err := tx.QueryRowContext(ctx, `SELECT organization_id FROM stores WHERE id = ?`, storeID).Scan(&orgID); err == nil && orgID > 0 {
		return orgID
	}
	return resolveDefaultOrgID(ctx, tx, requested)
}

// ============================================================================
// 1. Tables
// ============================================================================

func (e *EngineInstance) handleListRestaurantTables(c *gin.Context) {
	db, ok := e.requireDB(c)
	if !ok {
		return
	}

	where := []string{"1=1"}
	args := []interface{}{}
	if raw := strings.TrimSpace(c.Query("store_id")); raw != "" {
		n, err := strconv.ParseInt(raw, 10, 64)
		if err != nil || n <= 0 {
			respondErr(c, http.StatusBadRequest, "INVALID_STORE_ID")
			return
		}
		where = append(where, "t.store_id = ?")
		args = append(args, n)
	}
	if section := strings.TrimSpace(c.Query("section")); section != "" {
		where = append(where, "t.section = ?")
		args = append(args, section)
	}
	if active := strings.TrimSpace(c.Query("is_active")); active != "" {
		where = append(where, "t.is_active = ?")
		args = append(args, active == "true" || active == "1")
	}

	limit, offset := parsePagination(c, 200)
	query := fmt.Sprintf(`
		SELECT t.id, t.store_id, t.table_number, COALESCE(t.table_name, ''),
		       COALESCE(t.section, ''), COALESCE(t.capacity, 4), t.is_active,
		       COALESCE(t.metadata, '{}'), COALESCE(t.created_at, ''), COALESCE(t.updated_at, ''),
		       COALESCE((
		           SELECT ro.id FROM restaurant_orders ro
		           WHERE ro.table_id = t.id
		             AND ro.status NOT IN ('completed', 'cancelled', 'voided')
		           ORDER BY ro.ordered_at DESC LIMIT 1
		       ), '')
		FROM restaurant_tables t
		WHERE %s
		ORDER BY t.store_id ASC, t.table_number ASC, t.id ASC
		LIMIT ? OFFSET ?
	`, strings.Join(where, " AND "))
	args = append(args, limit, offset)

	rows, err := db.QueryContext(c.Request.Context(), query, args...)
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "DB_QUERY_FAILED")
		return
	}
	defer rows.Close()

	tables := make([]map[string]interface{}, 0)
	for rows.Next() {
		var id, storeID int64
		var capacity int
		var tableNumber, tableName, section, metaRaw, createdAt, updatedAt, activeOrderID string
		var isActive bool
		if err := rows.Scan(&id, &storeID, &tableNumber, &tableName, &section, &capacity, &isActive, &metaRaw, &createdAt, &updatedAt, &activeOrderID); err != nil {
			respondErr(c, http.StatusInternalServerError, "DB_SCAN_FAILED")
			return
		}
		meta := parseJSONMap(metaRaw)
		isOccupied := activeOrderID != ""
		if !isOccupied {
			if occ, ok := meta["is_occupied"].(bool); ok {
				isOccupied = occ
			}
		}
		status := "available"
		if isOccupied {
			status = "occupied"
		} else if st, ok := meta["status"].(string); ok && strings.TrimSpace(st) != "" {
			status = strings.TrimSpace(st)
		}

		var activeOrderVal interface{}
		if activeOrderID != "" {
			activeOrderVal = activeOrderID
		}
		tables = append(tables, map[string]interface{}{
			"id":              id,
			"store_id":        storeID,
			"table_number":    tableNumber,
			"table_name":      tableName,
			"section":         section,
			"capacity":        capacity,
			"is_active":       isActive,
			"is_occupied":     isOccupied,
			"status":          status,
			"active_order_id": activeOrderVal,
			"metadata":        meta,
			"created_at":      createdAt,
			"updated_at":      updatedAt,
		})
	}
	if err := rows.Err(); err != nil {
		respondErr(c, http.StatusInternalServerError, "DB_ROWS_FAILED")
		return
	}
	respondOK(c, tables)
}

func (e *EngineInstance) handleCreateRestaurantTable(c *gin.Context) {
	db, ok := e.requireDB(c)
	if !ok {
		return
	}

	var req struct {
		StoreID     int64       `json:"store_id"`
		TableNumber string      `json:"table_number"`
		TableName   string      `json:"table_name"`
		Section     string      `json:"section"`
		Capacity    *int        `json:"capacity"`
		IsActive    *bool       `json:"is_active"`
		Metadata    interface{} `json:"metadata"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		respondErr(c, http.StatusBadRequest, "INVALID_JSON_PAYLOAD")
		return
	}

	req.TableNumber = strings.TrimSpace(req.TableNumber)
	if req.StoreID <= 0 {
		respondErr(c, http.StatusBadRequest, "STORE_ID_REQUIRED")
		return
	}
	if req.TableNumber == "" {
		respondErr(c, http.StatusBadRequest, "TABLE_NUMBER_REQUIRED")
		return
	}
	capacity := 4
	if req.Capacity != nil {
		if *req.Capacity <= 0 {
			respondErr(c, http.StatusBadRequest, "INVALID_CAPACITY")
			return
		}
		capacity = *req.Capacity
	}
	isActive := true
	if req.IsActive != nil {
		isActive = *req.IsActive
	}
	metaStr := marshalJSONOrDefault(req.Metadata, "{}")
	now := nowRFC3339()

	ctx := c.Request.Context()
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "DB_TX_BEGIN_FAILED")
		return
	}
	defer func() { _ = tx.Rollback() }()

	res, err := tx.ExecContext(ctx, `
		INSERT INTO restaurant_tables (
			store_id, table_number, table_name, section, capacity, is_active, metadata, created_at, updated_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
	`, req.StoreID, req.TableNumber, nullStr(req.TableName), nullStr(req.Section), capacity, isActive, metaStr, now, now)
	if err != nil {
		if strings.Contains(strings.ToLower(err.Error()), "unique") {
			respondErr(c, http.StatusConflict, "TABLE_NUMBER_ALREADY_EXISTS")
			return
		}
		if strings.Contains(strings.ToLower(err.Error()), "foreign key") {
			respondErr(c, http.StatusBadRequest, "INVALID_STORE_REFERENCE")
			return
		}
		respondErr(c, http.StatusInternalServerError, "DB_INSERT_FAILED")
		return
	}
	id, err := res.LastInsertId()
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "DB_LAST_INSERT_ID_FAILED")
		return
	}

	record := map[string]interface{}{
		"id":           id,
		"store_id":     req.StoreID,
		"table_number": req.TableNumber,
		"table_name":   strings.TrimSpace(req.TableName),
		"section":      strings.TrimSpace(req.Section),
		"capacity":     capacity,
		"is_active":    isActive,
		"is_occupied":  false,
		"status":       "available",
		"metadata":     parseJSONMap(metaStr),
		"created_at":   now,
		"updated_at":   now,
	}
	if err := enqueueOutboxTx(ctx, tx, "restaurant_tables", strconv.FormatInt(id, 10), "INSERT", record, 10, req.TableNumber); err != nil {
		respondErr(c, http.StatusInternalServerError, "OUTBOX_ENQUEUE_FAILED")
		return
	}
	if err := tx.Commit(); err != nil {
		respondErr(c, http.StatusInternalServerError, "DB_TX_COMMIT_FAILED")
		return
	}
	respondCreated(c, record)
}

func (e *EngineInstance) handleUpdateRestaurantTable(c *gin.Context) {
	db, ok := e.requireDB(c)
	if !ok {
		return
	}

	tableID, err := strconv.ParseInt(strings.TrimSpace(c.Param("id")), 10, 64)
	if err != nil || tableID <= 0 {
		respondErr(c, http.StatusBadRequest, "INVALID_TABLE_ID")
		return
	}

	var req struct {
		TableNumber *string     `json:"table_number"`
		TableName   *string     `json:"table_name"`
		Section     *string     `json:"section"`
		Capacity    *int        `json:"capacity"`
		IsActive    *bool       `json:"is_active"`
		Status      *string     `json:"status"`
		Metadata    interface{} `json:"metadata"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		respondErr(c, http.StatusBadRequest, "INVALID_JSON_PAYLOAD")
		return
	}

	if req.TableNumber != nil && strings.TrimSpace(*req.TableNumber) == "" {
		respondErr(c, http.StatusBadRequest, "TABLE_NUMBER_REQUIRED")
		return
	}
	if req.Capacity != nil && *req.Capacity <= 0 {
		respondErr(c, http.StatusBadRequest, "INVALID_CAPACITY")
		return
	}

	ctx := c.Request.Context()
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "DB_TX_BEGIN_FAILED")
		return
	}
	defer func() { _ = tx.Rollback() }()

	var storeID int64
	var curNumber, curName, curSection, curMetaRaw, createdAt string
	var curCapacity int
	var curActive bool
	err = tx.QueryRowContext(ctx, `
		SELECT store_id, table_number, COALESCE(table_name, ''), COALESCE(section, ''),
		       COALESCE(capacity, 4), is_active, COALESCE(metadata, '{}'), COALESCE(created_at, '')
		FROM restaurant_tables WHERE id = ?
	`, tableID).Scan(&storeID, &curNumber, &curName, &curSection, &curCapacity, &curActive, &curMetaRaw, &createdAt)
	if errors.Is(err, sql.ErrNoRows) {
		respondErr(c, http.StatusNotFound, "TABLE_NOT_FOUND")
		return
	}
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "DB_QUERY_FAILED")
		return
	}

	if req.TableNumber != nil {
		curNumber = strings.TrimSpace(*req.TableNumber)
	}
	if req.TableName != nil {
		curName = strings.TrimSpace(*req.TableName)
	}
	if req.Section != nil {
		curSection = strings.TrimSpace(*req.Section)
	}
	if req.Capacity != nil {
		curCapacity = *req.Capacity
	}
	if req.IsActive != nil {
		curActive = *req.IsActive
	}

	meta := parseJSONMap(curMetaRaw)
	if req.Metadata != nil {
		meta = parseJSONMap(marshalJSONOrDefault(req.Metadata, "{}"))
	}
	if req.Status != nil {
		st := strings.ToLower(strings.TrimSpace(*req.Status))
		if st != "" {
			if st != "available" && st != "occupied" && st != "reserved" && st != "maintenance" {
				respondErr(c, http.StatusBadRequest, "INVALID_TABLE_STATUS")
				return
			}
			meta["status"] = st
			meta["is_occupied"] = st == "occupied"
		}
	}
	metaBytes, _ := json.Marshal(meta)
	now := nowRFC3339()

	_, err = tx.ExecContext(ctx, `
		UPDATE restaurant_tables
		SET table_number = ?, table_name = ?, section = ?, capacity = ?, is_active = ?, metadata = ?, updated_at = ?
		WHERE id = ?
	`, curNumber, nullStr(curName), nullStr(curSection), curCapacity, curActive, string(metaBytes), now, tableID)
	if err != nil {
		if strings.Contains(strings.ToLower(err.Error()), "unique") {
			respondErr(c, http.StatusConflict, "TABLE_NUMBER_ALREADY_EXISTS")
			return
		}
		respondErr(c, http.StatusInternalServerError, "DB_UPDATE_FAILED")
		return
	}

	isOccupied, _ := meta["is_occupied"].(bool)
	status, _ := meta["status"].(string)
	if status == "" {
		if isOccupied {
			status = "occupied"
		} else {
			status = "available"
		}
	}

	record := map[string]interface{}{
		"id":           tableID,
		"store_id":     storeID,
		"table_number": curNumber,
		"table_name":   curName,
		"section":      curSection,
		"capacity":     curCapacity,
		"is_active":    curActive,
		"is_occupied":  isOccupied,
		"status":       status,
		"metadata":     meta,
		"created_at":   createdAt,
		"updated_at":   now,
	}
	if err := enqueueOutboxTx(ctx, tx, "restaurant_tables", strconv.FormatInt(tableID, 10), "UPDATE", record, 10, curNumber); err != nil {
		respondErr(c, http.StatusInternalServerError, "OUTBOX_ENQUEUE_FAILED")
		return
	}
	if err := tx.Commit(); err != nil {
		respondErr(c, http.StatusInternalServerError, "DB_TX_COMMIT_FAILED")
		return
	}
	respondOK(c, record)
}

// ============================================================================
// 2. Menu, Modifiers, Combos
// ============================================================================

func (e *EngineInstance) handleGetRestaurantMenu(c *gin.Context) {
	db, ok := e.requireDB(c)
	if !ok {
		return
	}

	ctx := c.Request.Context()
	var storeID int64
	if raw := strings.TrimSpace(c.Query("store_id")); raw != "" {
		n, err := strconv.ParseInt(raw, 10, 64)
		if err != nil || n <= 0 {
			respondErr(c, http.StatusBadRequest, "INVALID_STORE_ID")
			return
		}
		storeID = n
	}
	var categoryID int64
	if raw := strings.TrimSpace(c.Query("category_id")); raw != "" {
		n, err := strconv.ParseInt(raw, 10, 64)
		if err != nil || n <= 0 {
			respondErr(c, http.StatusBadRequest, "INVALID_CATEGORY_ID")
			return
		}
		categoryID = n
	}
	itemType := strings.TrimSpace(c.Query("item_type"))
	availableOnly := strings.TrimSpace(c.Query("available_only")) == "true" || strings.TrimSpace(c.Query("available_only")) == "1"
	search := strings.TrimSpace(c.Query("search"))

	// 1. Load categories
	catWhere := []string{"is_active = 1"}
	catArgs := []interface{}{}
	if storeID > 0 {
		catWhere = append(catWhere, "store_id = ?")
		catArgs = append(catArgs, storeID)
	}
	catRows, err := db.QueryContext(ctx, fmt.Sprintf(`
		SELECT id, store_id, parent_category_id, name, code, COALESCE(description, ''),
		       COALESCE(category_level, 1), COALESCE(display_order, 0),
		       COALESCE(icon, ''), COALESCE(image_url, ''), is_active, COALESCE(metadata, '{}')
		FROM menu_categories
		WHERE %s
		ORDER BY display_order ASC, name ASC, id ASC
	`, strings.Join(catWhere, " AND ")), catArgs...)
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "DB_QUERY_FAILED")
		return
	}
	defer catRows.Close()

	categories := make([]map[string]interface{}, 0)
	for catRows.Next() {
		var id, sid int64
		var parentID sql.NullInt64
		var name, code, desc, icon, imgURL, metaRaw string
		var level, order int
		var isActive bool
		if err := catRows.Scan(&id, &sid, &parentID, &name, &code, &desc, &level, &order, &icon, &imgURL, &isActive, &metaRaw); err != nil {
			respondErr(c, http.StatusInternalServerError, "DB_SCAN_FAILED")
			return
		}
		var parentVal interface{}
		if parentID.Valid {
			parentVal = parentID.Int64
		}
		categories = append(categories, map[string]interface{}{
			"id":                 id,
			"store_id":           sid,
			"parent_category_id": parentVal,
			"name":               name,
			"code":               code,
			"description":        desc,
			"category_level":     level,
			"display_order":      order,
			"icon":               icon,
			"image_url":          imgURL,
			"is_active":          isActive,
			"metadata":           parseJSONMap(metaRaw),
		})
	}
	if err := catRows.Err(); err != nil {
		respondErr(c, http.StatusInternalServerError, "DB_ROWS_FAILED")
		return
	}

	// 2. Load menu items
	itemWhere := []string{"mi.is_active = 1"}
	itemArgs := []interface{}{}
	if storeID > 0 {
		itemWhere = append(itemWhere, "mi.store_id = ?")
		itemArgs = append(itemArgs, storeID)
	}
	if categoryID > 0 {
		itemWhere = append(itemWhere, "mi.menu_category_id = ?")
		itemArgs = append(itemArgs, categoryID)
	}
	if itemType != "" {
		itemWhere = append(itemWhere, "mi.item_type = ?")
		itemArgs = append(itemArgs, itemType)
	}
	if availableOnly {
		itemWhere = append(itemWhere, "mi.is_available = 1")
	}
	if search != "" {
		like := "%" + search + "%"
		itemWhere = append(itemWhere, "(mi.name LIKE ? OR COALESCE(mi.short_name, '') LIKE ? OR COALESCE(mi.description, '') LIKE ?)")
		itemArgs = append(itemArgs, like, like, like)
	}

	itemRows, err := db.QueryContext(ctx, fmt.Sprintf(`
		SELECT mi.id, mi.store_id, mi.menu_category_id, mi.product_id, mi.product_variant_id,
		       mi.name, COALESCE(mi.short_name, ''), COALESCE(mi.description, ''), COALESCE(mi.image_url, ''),
		       mi.base_price, COALESCE(mi.cost_price, 0), COALESCE(mi.preparation_time_min, 0),
		       mi.tax_category_id, COALESCE(tc.tax_rate, 0), mi.is_available, mi.is_active,
		       COALESCE(mi.display_order, 0), COALESCE(mi.item_type, 'standard'), COALESCE(mi.metadata, '{}')
		FROM menu_items mi
		LEFT JOIN tax_categories tc ON tc.id = mi.tax_category_id
		WHERE %s
		ORDER BY mi.display_order ASC, mi.name ASC, mi.id ASC
	`, strings.Join(itemWhere, " AND ")), itemArgs...)
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "DB_QUERY_FAILED")
		return
	}
	defer itemRows.Close()

	items := make([]map[string]interface{}, 0)
	itemIDs := make([]int64, 0)
	for itemRows.Next() {
		var id, sid, catID int64
		var prodID, varID, taxCatID sql.NullInt64
		var name, shortName, desc, imgURL, iType, metaRaw string
		var basePrice, costPrice, taxRate float64
		var prepMin, dispOrder int
		var isAvail, isActive bool
		if err := itemRows.Scan(
			&id, &sid, &catID, &prodID, &varID,
			&name, &shortName, &desc, &imgURL,
			&basePrice, &costPrice, &prepMin,
			&taxCatID, &taxRate, &isAvail, &isActive,
			&dispOrder, &iType, &metaRaw,
		); err != nil {
			respondErr(c, http.StatusInternalServerError, "DB_SCAN_FAILED")
			return
		}
		var prodVal, varVal, taxCatVal interface{}
		if prodID.Valid {
			prodVal = prodID.Int64
		}
		if varID.Valid {
			varVal = varID.Int64
		}
		if taxCatID.Valid {
			taxCatVal = taxCatID.Int64
		}
		itemIDs = append(itemIDs, id)
		items = append(items, map[string]interface{}{
			"id":                   id,
			"store_id":             sid,
			"menu_category_id":     catID,
			"product_id":           prodVal,
			"product_variant_id":   varVal,
			"name":                 name,
			"short_name":           shortName,
			"description":          desc,
			"image_url":            imgURL,
			"base_price":           round2(basePrice),
			"cost_price":           round2(costPrice),
			"preparation_time_min": prepMin,
			"tax_category_id":      taxCatVal,
			"tax_rate":             taxRate,
			"is_available":         isAvail,
			"is_active":            isActive,
			"display_order":        dispOrder,
			"item_type":            iType,
			"metadata":             parseJSONMap(metaRaw),
			"modifiers":            []map[string]interface{}{},
			"combo_components":     []map[string]interface{}{},
		})
	}
	if err := itemRows.Err(); err != nil {
		respondErr(c, http.StatusInternalServerError, "DB_ROWS_FAILED")
		return
	}

	// Attach modifiers and combo components for loaded items
	if len(itemIDs) > 0 {
		modsByItem := loadModifiersByItemIDs(ctx, db, itemIDs)
		combosByItem := loadCombosByParentIDs(ctx, db, itemIDs)
		for _, item := range items {
			id := item["id"].(int64)
			if mods, ok := modsByItem[id]; ok {
				item["modifiers"] = mods
			}
			if combos, ok := combosByItem[id]; ok {
				item["combo_components"] = combos
			}
		}
	}

	respondOK(c, map[string]interface{}{
		"categories": categories,
		"items":      items,
	})
}

func loadModifiersByItemIDs(ctx context.Context, db *sql.DB, itemIDs []int64) map[int64][]map[string]interface{} {
	res := make(map[int64][]map[string]interface{})
	if len(itemIDs) == 0 {
		return res
	}
	placeholders := make([]string, len(itemIDs))
	args := make([]interface{}, len(itemIDs))
	for i, id := range itemIDs {
		placeholders[i] = "?"
		args[i] = id
	}
	rows, err := db.QueryContext(ctx, fmt.Sprintf(`
		SELECT id, menu_item_id, modifier_name, COALESCE(modifier_type, 'addon'),
		       COALESCE(price_adjustment, 0), is_active, COALESCE(display_order, 0), COALESCE(metadata, '{}')
		FROM menu_item_modifiers
		WHERE is_active = 1 AND menu_item_id IN (%s)
		ORDER BY display_order ASC, id ASC
	`, strings.Join(placeholders, ",")), args...)
	if err != nil {
		return res
	}
	defer rows.Close()
	for rows.Next() {
		var id, menuItemID int64
		var name, mType, metaRaw string
		var priceAdj float64
		var isActive bool
		var dispOrder int
		if err := rows.Scan(&id, &menuItemID, &name, &mType, &priceAdj, &isActive, &dispOrder, &metaRaw); err == nil {
			res[menuItemID] = append(res[menuItemID], map[string]interface{}{
				"id":               id,
				"menu_item_id":     menuItemID,
				"modifier_name":    name,
				"modifier_type":    mType,
				"price_adjustment": round2(priceAdj),
				"is_active":        isActive,
				"display_order":    dispOrder,
				"metadata":         parseJSONMap(metaRaw),
			})
		}
	}
	return res
}

func loadCombosByParentIDs(ctx context.Context, db *sql.DB, parentIDs []int64) map[int64][]map[string]interface{} {
	res := make(map[int64][]map[string]interface{})
	if len(parentIDs) == 0 {
		return res
	}
	placeholders := make([]string, len(parentIDs))
	args := make([]interface{}, len(parentIDs))
	for i, id := range parentIDs {
		placeholders[i] = "?"
		args[i] = id
	}
	rows, err := db.QueryContext(ctx, fmt.Sprintf(`
		SELECT c.id, c.parent_menu_item_id, c.component_menu_item_id, COALESCE(mi.name, ''),
		       c.group_name, COALESCE(c.min_selection, 1), COALESCE(c.max_selection, 1),
		       COALESCE(c.price_adjustment, 0), COALESCE(c.display_order, 0), COALESCE(c.metadata, '{}')
		FROM menu_item_combo_components c
		LEFT JOIN menu_items mi ON mi.id = c.component_menu_item_id
		WHERE c.parent_menu_item_id IN (%s)
		ORDER BY c.display_order ASC, c.id ASC
	`, strings.Join(placeholders, ",")), args...)
	if err != nil {
		return res
	}
	defer rows.Close()
	for rows.Next() {
		var id, parentID, compID int64
		var compName, groupName, metaRaw string
		var minSel, maxSel, dispOrder int
		var priceAdj float64
		if err := rows.Scan(&id, &parentID, &compID, &compName, &groupName, &minSel, &maxSel, &priceAdj, &dispOrder, &metaRaw); err == nil {
			res[parentID] = append(res[parentID], map[string]interface{}{
				"id":                     id,
				"parent_menu_item_id":    parentID,
				"component_menu_item_id": compID,
				"component_name":         compName,
				"group_name":             groupName,
				"min_selection":          minSel,
				"max_selection":          maxSel,
				"price_adjustment":       round2(priceAdj),
				"display_order":          dispOrder,
				"metadata":               parseJSONMap(metaRaw),
			})
		}
	}
	return res
}

func (e *EngineInstance) handleListRestaurantModifiers(c *gin.Context) {
	db, ok := e.requireDB(c)
	if !ok {
		return
	}

	ctx := c.Request.Context()
	modWhere := []string{"1=1"}
	modArgs := []interface{}{}
	groupWhere := []string{"1=1"}
	groupArgs := []interface{}{}

	if raw := strings.TrimSpace(c.Query("store_id")); raw != "" {
		n, err := strconv.ParseInt(raw, 10, 64)
		if err != nil || n <= 0 {
			respondErr(c, http.StatusBadRequest, "INVALID_STORE_ID")
			return
		}
		modWhere = append(modWhere, "mi.store_id = ?")
		modArgs = append(modArgs, n)
		groupWhere = append(groupWhere, "store_id = ?")
		groupArgs = append(groupArgs, n)
	}
	if raw := strings.TrimSpace(c.Query("menu_item_id")); raw != "" {
		n, err := strconv.ParseInt(raw, 10, 64)
		if err != nil || n <= 0 {
			respondErr(c, http.StatusBadRequest, "INVALID_MENU_ITEM_ID")
			return
		}
		modWhere = append(modWhere, "m.menu_item_id = ?")
		modArgs = append(modArgs, n)
	}
	if active := strings.TrimSpace(c.Query("is_active")); active != "" {
		val := active == "true" || active == "1"
		modWhere = append(modWhere, "m.is_active = ?")
		modArgs = append(modArgs, val)
		groupWhere = append(groupWhere, "is_active = ?")
		groupArgs = append(groupArgs, val)
	}

	rows, err := db.QueryContext(ctx, fmt.Sprintf(`
		SELECT m.id, m.menu_item_id, COALESCE(mi.name, ''), m.modifier_name,
		       COALESCE(m.modifier_type, 'addon'), COALESCE(m.price_adjustment, 0),
		       m.is_active, COALESCE(m.display_order, 0), COALESCE(m.metadata, '{}')
		FROM menu_item_modifiers m
		JOIN menu_items mi ON mi.id = m.menu_item_id
		WHERE %s
		ORDER BY m.menu_item_id ASC, m.display_order ASC, m.id ASC
	`, strings.Join(modWhere, " AND ")), modArgs...)
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "DB_QUERY_FAILED")
		return
	}
	defer rows.Close()

	modifiers := make([]map[string]interface{}, 0)
	for rows.Next() {
		var id, menuItemID int64
		var itemName, modName, modType, metaRaw string
		var priceAdj float64
		var isActive bool
		var dispOrder int
		if err := rows.Scan(&id, &menuItemID, &itemName, &modName, &modType, &priceAdj, &isActive, &dispOrder, &metaRaw); err != nil {
			respondErr(c, http.StatusInternalServerError, "DB_SCAN_FAILED")
			return
		}
		modifiers = append(modifiers, map[string]interface{}{
			"id":               id,
			"menu_item_id":     menuItemID,
			"menu_item_name":   itemName,
			"modifier_name":    modName,
			"modifier_type":    modType,
			"price_adjustment": round2(priceAdj),
			"is_active":        isActive,
			"display_order":    dispOrder,
			"metadata":         parseJSONMap(metaRaw),
		})
	}
	if err := rows.Err(); err != nil {
		respondErr(c, http.StatusInternalServerError, "DB_ROWS_FAILED")
		return
	}

	gRows, err := db.QueryContext(ctx, fmt.Sprintf(`
		SELECT id, store_id, name, code, COALESCE(selection_type, 'optional'),
		       COALESCE(min_selections, 0), max_selections, is_active,
		       COALESCE(display_order, 0), COALESCE(metadata, '{}')
		FROM menu_modifier_groups
		WHERE %s
		ORDER BY display_order ASC, id ASC
	`, strings.Join(groupWhere, " AND ")), groupArgs...)
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "DB_QUERY_FAILED")
		return
	}
	defer gRows.Close()

	groups := make([]map[string]interface{}, 0)
	for gRows.Next() {
		var id, sid int64
		var name, code, selType, metaRaw string
		var minSel, dispOrder int
		var maxSel sql.NullInt64
		var isActive bool
		if err := gRows.Scan(&id, &sid, &name, &code, &selType, &minSel, &maxSel, &isActive, &dispOrder, &metaRaw); err != nil {
			respondErr(c, http.StatusInternalServerError, "DB_SCAN_FAILED")
			return
		}
		var maxVal interface{}
		if maxSel.Valid {
			maxVal = maxSel.Int64
		}
		groups = append(groups, map[string]interface{}{
			"id":             id,
			"store_id":       sid,
			"name":           name,
			"code":           code,
			"selection_type": selType,
			"min_selections": minSel,
			"max_selections": maxVal,
			"is_active":      isActive,
			"display_order":  dispOrder,
			"metadata":       parseJSONMap(metaRaw),
		})
	}
	if err := gRows.Err(); err != nil {
		respondErr(c, http.StatusInternalServerError, "DB_ROWS_FAILED")
		return
	}

	respondOK(c, map[string]interface{}{
		"modifiers": modifiers,
		"groups":    groups,
	})
}

func (e *EngineInstance) handleListRestaurantCombos(c *gin.Context) {
	db, ok := e.requireDB(c)
	if !ok {
		return
	}

	where := []string{"1=1"}
	args := []interface{}{}
	if raw := strings.TrimSpace(c.Query("store_id")); raw != "" {
		n, err := strconv.ParseInt(raw, 10, 64)
		if err != nil || n <= 0 {
			respondErr(c, http.StatusBadRequest, "INVALID_STORE_ID")
			return
		}
		where = append(where, "p.store_id = ?")
		args = append(args, n)
	}
	parentParam := strings.TrimSpace(c.Query("parent_menu_item_id"))
	if parentParam == "" {
		parentParam = strings.TrimSpace(c.Query("menu_item_id"))
	}
	if parentParam != "" {
		n, err := strconv.ParseInt(parentParam, 10, 64)
		if err != nil || n <= 0 {
			respondErr(c, http.StatusBadRequest, "INVALID_MENU_ITEM_ID")
			return
		}
		where = append(where, "c.parent_menu_item_id = ?")
		args = append(args, n)
	}

	rows, err := db.QueryContext(c.Request.Context(), fmt.Sprintf(`
		SELECT c.id, c.parent_menu_item_id, COALESCE(p.name, ''), p.store_id,
		       c.component_menu_item_id, COALESCE(comp.name, ''),
		       c.group_name, COALESCE(c.min_selection, 1), COALESCE(c.max_selection, 1),
		       COALESCE(c.price_adjustment, 0), COALESCE(c.display_order, 0), COALESCE(c.metadata, '{}')
		FROM menu_item_combo_components c
		JOIN menu_items p ON p.id = c.parent_menu_item_id
		LEFT JOIN menu_items comp ON comp.id = c.component_menu_item_id
		WHERE %s
		ORDER BY c.parent_menu_item_id ASC, c.display_order ASC, c.id ASC
	`, strings.Join(where, " AND ")), args...)
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "DB_QUERY_FAILED")
		return
	}
	defer rows.Close()

	combos := make([]map[string]interface{}, 0)
	for rows.Next() {
		var id, parentID, storeID, compID int64
		var parentName, compName, groupName, metaRaw string
		var minSel, maxSel, dispOrder int
		var priceAdj float64
		if err := rows.Scan(&id, &parentID, &parentName, &storeID, &compID, &compName, &groupName, &minSel, &maxSel, &priceAdj, &dispOrder, &metaRaw); err != nil {
			respondErr(c, http.StatusInternalServerError, "DB_SCAN_FAILED")
			return
		}
		combos = append(combos, map[string]interface{}{
			"id":                     id,
			"store_id":               storeID,
			"parent_menu_item_id":    parentID,
			"parent_menu_item_name":  parentName,
			"component_menu_item_id": compID,
			"component_name":         compName,
			"group_name":             groupName,
			"min_selection":          minSel,
			"max_selection":          maxSel,
			"price_adjustment":       round2(priceAdj),
			"display_order":          dispOrder,
			"metadata":               parseJSONMap(metaRaw),
		})
	}
	if err := rows.Err(); err != nil {
		respondErr(c, http.StatusInternalServerError, "DB_ROWS_FAILED")
		return
	}
	respondOK(c, combos)
}

// ============================================================================
// 3. Restaurant Carts
// ============================================================================

type restaurantItemInput struct {
	MenuItemID              int64       `json:"menu_item_id"`
	Quantity                float64     `json:"quantity"`
	UnitPrice               *float64    `json:"unit_price"`
	ModifiersSnapshot       interface{} `json:"modifiers_snapshot"`
	Modifiers               interface{} `json:"modifiers"`
	ModifiersTotal          float64     `json:"modifiers_total"`
	ComboComponentsSnapshot interface{} `json:"combo_components_snapshot"`
	ComboComponents         interface{} `json:"combo_components"`
	ComboTotal              float64     `json:"combo_total"`
	DiscountAmount          float64     `json:"discount_amount"`
	Notes                   string      `json:"notes"`
	Metadata                interface{} `json:"metadata"`
}

type resolvedMenuItemLine struct {
	MenuItemID     int64
	MenuItemName   string
	Quantity       float64
	UnitPrice      float64
	ModifiersJSON  string
	ModifiersTotal float64
	ComboJSON      string
	ComboTotal     float64
	DiscountAmount float64
	TaxCategoryID  sql.NullInt64
	TaxRate        float64
	TaxAmount      float64
	Subtotal       float64
	LineTotal      float64
	Notes          string
	MetadataJSON   string
}

func resolveMenuItemLineTx(ctx context.Context, tx *sql.Tx, in restaurantItemInput) (*resolvedMenuItemLine, int, string) {
	if in.MenuItemID <= 0 {
		return nil, http.StatusBadRequest, "MENU_ITEM_ID_REQUIRED"
	}
	if !isFinitePos(in.Quantity) {
		return nil, http.StatusBadRequest, "INVALID_QUANTITY"
	}
	if !isFiniteNonNeg(in.ModifiersTotal) || !isFiniteNonNeg(in.ComboTotal) || !isFiniteNonNeg(in.DiscountAmount) {
		return nil, http.StatusBadRequest, "INVALID_ITEM_AMOUNTS"
	}
	if in.UnitPrice != nil && !isFiniteNonNeg(*in.UnitPrice) {
		return nil, http.StatusBadRequest, "INVALID_UNIT_PRICE"
	}

	var name string
	var basePrice, taxRate float64
	var taxCatID sql.NullInt64
	err := tx.QueryRowContext(ctx, `
		SELECT mi.name, mi.base_price, mi.tax_category_id, COALESCE(tc.tax_rate, 0)
		FROM menu_items mi
		LEFT JOIN tax_categories tc ON tc.id = mi.tax_category_id
		WHERE mi.id = ?
	`, in.MenuItemID).Scan(&name, &basePrice, &taxCatID, &taxRate)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, http.StatusNotFound, "MENU_ITEM_NOT_FOUND"
	}
	if err != nil {
		return nil, http.StatusInternalServerError, "DB_QUERY_FAILED"
	}

	unitPrice := basePrice
	if in.UnitPrice != nil {
		unitPrice = *in.UnitPrice
	}

	modsVal := in.ModifiersSnapshot
	if modsVal == nil {
		modsVal = in.Modifiers
	}
	combosVal := in.ComboComponentsSnapshot
	if combosVal == nil {
		combosVal = in.ComboComponents
	}

	subtotal := round2((unitPrice + in.ModifiersTotal + in.ComboTotal) * in.Quantity)
	taxable := math.Max(0, subtotal-in.DiscountAmount)
	taxAmount := round2(taxable * taxRate / 100.0)
	lineTotal := round2(taxable + taxAmount)

	return &resolvedMenuItemLine{
		MenuItemID:     in.MenuItemID,
		MenuItemName:   name,
		Quantity:       in.Quantity,
		UnitPrice:      round2(unitPrice),
		ModifiersJSON:  marshalJSONOrDefault(modsVal, "[]"),
		ModifiersTotal: round2(in.ModifiersTotal),
		ComboJSON:      marshalJSONOrDefault(combosVal, "[]"),
		ComboTotal:     round2(in.ComboTotal),
		DiscountAmount: round2(in.DiscountAmount),
		TaxCategoryID:  taxCatID,
		TaxRate:        taxRate,
		TaxAmount:      taxAmount,
		Subtotal:       subtotal,
		LineTotal:      lineTotal,
		Notes:          strings.TrimSpace(in.Notes),
		MetadataJSON:   marshalJSONOrDefault(in.Metadata, "{}"),
	}, http.StatusOK, ""
}

func loadRestaurantCartItemsQuery(ctx context.Context, q interface {
	QueryContext(context.Context, string, ...interface{}) (*sql.Rows, error)
}, cartID string) ([]map[string]interface{}, error) {
	rows, err := q.QueryContext(ctx, `
		SELECT ci.id, ci.cart_id, ci.menu_item_id, COALESCE(mi.name, ''),
		       ci.quantity, ci.unit_price, COALESCE(ci.modifiers_snapshot, '[]'),
		       COALESCE(ci.modifiers_total, 0), COALESCE(ci.combo_components_snapshot, '[]'),
		       COALESCE(ci.combo_total, 0), COALESCE(ci.discount_amount, 0),
		       ci.tax_category_id, COALESCE(ci.tax_rate, 0), COALESCE(ci.tax_amount, 0),
		       ci.line_total, COALESCE(ci.notes, ''), COALESCE(ci.metadata, '{}'),
		       COALESCE(ci.added_at, ''), COALESCE(ci.updated_at, '')
		FROM restaurant_cart_items ci
		LEFT JOIN menu_items mi ON mi.id = ci.menu_item_id
		WHERE ci.cart_id = ?
		ORDER BY ci.added_at ASC, ci.id ASC
	`, cartID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	items := make([]map[string]interface{}, 0)
	for rows.Next() {
		var id, cid, itemName, modsRaw, comboRaw, notes, metaRaw, addedAt, updatedAt string
		var menuItemID int64
		var taxCatID sql.NullInt64
		var qty, unitPrice, modsTotal, comboTotal, discAmt, taxRate, taxAmt, lineTotal float64
		if err := rows.Scan(
			&id, &cid, &menuItemID, &itemName,
			&qty, &unitPrice, &modsRaw, &modsTotal, &comboRaw, &comboTotal,
			&discAmt, &taxCatID, &taxRate, &taxAmt, &lineTotal,
			&notes, &metaRaw, &addedAt, &updatedAt,
		); err != nil {
			return nil, err
		}
		var taxCatVal interface{}
		if taxCatID.Valid {
			taxCatVal = taxCatID.Int64
		}
		items = append(items, map[string]interface{}{
			"id":                        id,
			"cart_id":                   cid,
			"menu_item_id":              menuItemID,
			"menu_item_name":            itemName,
			"quantity":                  qty,
			"unit_price":                round2(unitPrice),
			"modifiers_snapshot":        parseJSONSlice(modsRaw),
			"modifiers_total":           round2(modsTotal),
			"combo_components_snapshot": parseJSONSlice(comboRaw),
			"combo_total":               round2(comboTotal),
			"discount_amount":           round2(discAmt),
			"tax_category_id":           taxCatVal,
			"tax_rate":                  taxRate,
			"tax_amount":                round2(taxAmt),
			"line_total":                round2(lineTotal),
			"notes":                     notes,
			"metadata":                  parseJSONMap(metaRaw),
			"added_at":                  addedAt,
			"updated_at":                updatedAt,
		})
	}
	return items, rows.Err()
}

func loadRestaurantCartQuery(ctx context.Context, q interface {
	QueryRowContext(context.Context, string, ...interface{}) *sql.Row
	QueryContext(context.Context, string, ...interface{}) (*sql.Rows, error)
}, cartID string) (map[string]interface{}, error) {
	var id, cartNumber, orderType, cartStatus, channel, notes, metaRaw, createdAt, updatedAt string
	var storeID int64
	var orgID, tableID, cashierID, posTerminalID sql.NullInt64
	var customerID, guestName, guestEmail, guestPhone, couponCode, discountCode, convertedOrderID sql.NullString
	var subtotal, discountAmt, taxAmt, totalAmt float64

	err := q.QueryRowContext(ctx, `
		SELECT id, COALESCE(cart_number, ''), organization_id, store_id, table_id,
		       order_type, customer_id, guest_name, guest_email, guest_phone,
		       cart_status, COALESCE(channel, 'pos'), cashier_id, pos_terminal_id,
		       subtotal, discount_amount, tax_amount, total_amount,
		       coupon_code, discount_code, converted_to_order_id,
		       COALESCE(notes, ''), COALESCE(metadata, '{}'),
		       COALESCE(created_at, ''), COALESCE(updated_at, '')
		FROM restaurant_carts
		WHERE id = ?
	`, cartID).Scan(
		&id, &cartNumber, &orgID, &storeID, &tableID,
		&orderType, &customerID, &guestName, &guestEmail, &guestPhone,
		&cartStatus, &channel, &cashierID, &posTerminalID,
		&subtotal, &discountAmt, &taxAmt, &totalAmt,
		&couponCode, &discountCode, &convertedOrderID,
		&notes, &metaRaw, &createdAt, &updatedAt,
	)
	if err != nil {
		return nil, err
	}

	items, err := loadRestaurantCartItemsQuery(ctx, q, cartID)
	if err != nil {
		return nil, err
	}

	cart := map[string]interface{}{
		"id":                    id,
		"cart_number":           cartNumber,
		"organization_id":       nullInt64Interface(orgID),
		"store_id":              storeID,
		"table_id":              nullInt64Interface(tableID),
		"order_type":            orderType,
		"customer_id":           nullStringInterface(customerID),
		"guest_name":            nullStringInterface(guestName),
		"guest_email":           nullStringInterface(guestEmail),
		"guest_phone":           nullStringInterface(guestPhone),
		"cart_status":           cartStatus,
		"channel":               channel,
		"cashier_id":            nullInt64Interface(cashierID),
		"pos_terminal_id":       nullInt64Interface(posTerminalID),
		"subtotal":              round2(subtotal),
		"discount_amount":       round2(discountAmt),
		"tax_amount":            round2(taxAmt),
		"total_amount":          round2(totalAmt),
		"coupon_code":           nullStringInterface(couponCode),
		"discount_code":         nullStringInterface(discountCode),
		"converted_to_order_id": nullStringInterface(convertedOrderID),
		"notes":                 notes,
		"metadata":              parseJSONMap(metaRaw),
		"items":                 items,
		"created_at":            createdAt,
		"updated_at":            updatedAt,
	}
	return cart, nil
}

func recalculateRestaurantCartTotalsTx(ctx context.Context, tx *sql.Tx, cartID string) error {
	var subtotal, discountAmt, taxAmt, totalAmt float64
	err := tx.QueryRowContext(ctx, `
		SELECT
			COALESCE(SUM((unit_price + modifiers_total + combo_total) * quantity), 0),
			COALESCE(SUM(discount_amount), 0),
			COALESCE(SUM(tax_amount), 0),
			COALESCE(SUM(line_total), 0)
		FROM restaurant_cart_items
		WHERE cart_id = ?
	`, cartID).Scan(&subtotal, &discountAmt, &taxAmt, &totalAmt)
	if err != nil {
		return err
	}
	now := nowRFC3339()
	_, err = tx.ExecContext(ctx, `
		UPDATE restaurant_carts
		SET subtotal = ?, discount_amount = ?, tax_amount = ?, total_amount = ?,
		    last_activity_at = ?, updated_at = ?
		WHERE id = ?
	`, round2(subtotal), round2(discountAmt), round2(taxAmt), round2(totalAmt), now, now, cartID)
	return err
}

func nullInt64Interface(v sql.NullInt64) interface{} {
	if !v.Valid {
		return nil
	}
	return v.Int64
}

func nullStringInterface(v sql.NullString) interface{} {
	if !v.Valid {
		return nil
	}
	return v.String
}

func (e *EngineInstance) handleListRestaurantCarts(c *gin.Context) {
	db, ok := e.requireDB(c)
	if !ok {
		return
	}

	where := []string{"1=1"}
	args := []interface{}{}
	if raw := strings.TrimSpace(c.Query("store_id")); raw != "" {
		n, err := strconv.ParseInt(raw, 10, 64)
		if err != nil || n <= 0 {
			respondErr(c, http.StatusBadRequest, "INVALID_STORE_ID")
			return
		}
		where = append(where, "store_id = ?")
		args = append(args, n)
	}
	if raw := strings.TrimSpace(c.Query("table_id")); raw != "" {
		n, err := strconv.ParseInt(raw, 10, 64)
		if err != nil || n <= 0 {
			respondErr(c, http.StatusBadRequest, "INVALID_TABLE_ID")
			return
		}
		where = append(where, "table_id = ?")
		args = append(args, n)
	}
	status := strings.TrimSpace(c.Query("cart_status"))
	if status == "" {
		status = strings.TrimSpace(c.Query("status"))
	}
	if status != "" {
		where = append(where, "cart_status = ?")
		args = append(args, status)
	}

	limit, offset := parsePagination(c, 100)
	rows, err := db.QueryContext(c.Request.Context(), fmt.Sprintf(`
		SELECT id FROM restaurant_carts
		WHERE %s
		ORDER BY updated_at DESC, created_at DESC
		LIMIT ? OFFSET ?
	`, strings.Join(where, " AND ")), append(args, limit, offset)...)
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "DB_QUERY_FAILED")
		return
	}
	var ids []string
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			_ = rows.Close()
			respondErr(c, http.StatusInternalServerError, "DB_SCAN_FAILED")
			return
		}
		ids = append(ids, id)
	}
	if err := rows.Err(); err != nil {
		_ = rows.Close()
		respondErr(c, http.StatusInternalServerError, "DB_ROWS_FAILED")
		return
	}
	_ = rows.Close()

	carts := make([]map[string]interface{}, 0, len(ids))
	for _, id := range ids {
		cart, err := loadRestaurantCartQuery(c.Request.Context(), db, id)
		if err == nil {
			carts = append(carts, cart)
		}
	}
	respondOK(c, carts)
}

func (e *EngineInstance) handleCreateRestaurantCart(c *gin.Context) {
	db, ok := e.requireDB(c)
	if !ok {
		return
	}

	var req struct {
		ID             string                `json:"id"`
		OrganizationID int64                 `json:"organization_id"`
		StoreID        int64                 `json:"store_id"`
		TableID        *int64                `json:"table_id"`
		OrderType      string                `json:"order_type"`
		CustomerID     string                `json:"customer_id"`
		GuestName      string                `json:"guest_name"`
		GuestEmail     string                `json:"guest_email"`
		GuestPhone     string                `json:"guest_phone"`
		Channel        string                `json:"channel"`
		CashierID      *int64                `json:"cashier_id"`
		POSTerminalID  *int64                `json:"pos_terminal_id"`
		Notes          string                `json:"notes"`
		Metadata       interface{}           `json:"metadata"`
		Items          []restaurantItemInput `json:"items"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		respondErr(c, http.StatusBadRequest, "INVALID_JSON_PAYLOAD")
		return
	}

	if req.StoreID <= 0 {
		respondErr(c, http.StatusBadRequest, "STORE_ID_REQUIRED")
		return
	}
	orderType := strings.ToLower(strings.TrimSpace(req.OrderType))
	if orderType == "" {
		orderType = "dine_in"
	}
	if !validRestaurantOrderTypes[orderType] {
		respondErr(c, http.StatusBadRequest, "INVALID_ORDER_TYPE")
		return
	}
	channel := strings.TrimSpace(req.Channel)
	if channel == "" {
		channel = "pos"
	}

	cartID := ensureOrResolveUUID(req.ID)
	cartNumber := generateRestaurantRef("RCART")
	now := nowRFC3339()

	ctx := c.Request.Context()
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "DB_TX_BEGIN_FAILED")
		return
	}
	defer func() { _ = tx.Rollback() }()

	orgID := resolveStoreOrgIDTx(ctx, tx, req.StoreID, req.OrganizationID)
	_, err = tx.ExecContext(ctx, `
		INSERT INTO restaurant_carts (
			id, cart_number, organization_id, store_id, table_id, order_type,
			customer_id, guest_name, guest_email, guest_phone,
			cart_status, channel, cashier_id, pos_terminal_id,
			subtotal, discount_amount, tax_amount, total_amount,
			notes, metadata, last_activity_at, created_at, updated_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, 0, 0, 0, 0, ?, ?, ?, ?, ?)
	`,
		cartID, cartNumber, orgID, req.StoreID, nullInt64(req.TableID), orderType,
		nullStr(req.CustomerID), nullStr(req.GuestName), nullStr(req.GuestEmail), nullStr(req.GuestPhone),
		channel, nullInt64(req.CashierID), nullInt64(req.POSTerminalID),
		nullStr(req.Notes), marshalJSONOrDefault(req.Metadata, "{}"), now, now, now,
	)
	if err != nil {
		if strings.Contains(strings.ToLower(err.Error()), "foreign key") {
			respondErr(c, http.StatusBadRequest, "INVALID_FOREIGN_KEY_REFERENCE")
			return
		}
		respondErr(c, http.StatusInternalServerError, "DB_INSERT_FAILED")
		return
	}

	for _, itemIn := range req.Items {
		line, code, msg := resolveMenuItemLineTx(ctx, tx, itemIn)
		if msg != "" {
			respondErr(c, code, msg)
			return
		}
		lineID := uuid.NewString()
		_, err = tx.ExecContext(ctx, `
			INSERT INTO restaurant_cart_items (
				id, cart_id, organization_id, menu_item_id, quantity, unit_price,
				modifiers_snapshot, modifiers_total, combo_components_snapshot, combo_total,
				discount_amount, tax_category_id, tax_rate, tax_amount, line_total,
				notes, metadata, added_at, updated_at
			) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
		`,
			lineID, cartID, orgID, line.MenuItemID, line.Quantity, line.UnitPrice,
			line.ModifiersJSON, line.ModifiersTotal, line.ComboJSON, line.ComboTotal,
			line.DiscountAmount, line.TaxCategoryID, line.TaxRate, line.TaxAmount, line.LineTotal,
			nullStr(line.Notes), line.MetadataJSON, now, now,
		)
		if err != nil {
			respondErr(c, http.StatusInternalServerError, "DB_INSERT_FAILED")
			return
		}
	}

	if err := recalculateRestaurantCartTotalsTx(ctx, tx, cartID); err != nil {
		respondErr(c, http.StatusInternalServerError, "DB_UPDATE_FAILED")
		return
	}

	cart, err := loadRestaurantCartQuery(ctx, tx, cartID)
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "DB_QUERY_FAILED")
		return
	}
	if err := tx.Commit(); err != nil {
		respondErr(c, http.StatusInternalServerError, "DB_TX_COMMIT_FAILED")
		return
	}
	respondCreated(c, cart)
}

func (e *EngineInstance) handleGetRestaurantCart(c *gin.Context) {
	db, ok := e.requireDB(c)
	if !ok {
		return
	}

	cartID := strings.TrimSpace(c.Param("id"))
	if cartID == "" {
		respondErr(c, http.StatusBadRequest, "INVALID_CART_ID")
		return
	}

	cart, err := loadRestaurantCartQuery(c.Request.Context(), db, cartID)
	if errors.Is(err, sql.ErrNoRows) {
		respondErr(c, http.StatusNotFound, "CART_NOT_FOUND")
		return
	}
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "DB_QUERY_FAILED")
		return
	}
	respondOK(c, cart)
}

func (e *EngineInstance) handleUpdateRestaurantCart(c *gin.Context) {
	db, ok := e.requireDB(c)
	if !ok {
		return
	}

	cartID := strings.TrimSpace(c.Param("id"))
	if cartID == "" {
		respondErr(c, http.StatusBadRequest, "INVALID_CART_ID")
		return
	}

	var req struct {
		TableID      *int64      `json:"table_id"`
		OrderType    *string     `json:"order_type"`
		CustomerID   *string     `json:"customer_id"`
		GuestName    *string     `json:"guest_name"`
		GuestEmail   *string     `json:"guest_email"`
		GuestPhone   *string     `json:"guest_phone"`
		CartStatus   *string     `json:"cart_status"`
		CouponCode   *string     `json:"coupon_code"`
		DiscountCode *string     `json:"discount_code"`
		Notes        *string     `json:"notes"`
		Metadata     interface{} `json:"metadata"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		respondErr(c, http.StatusBadRequest, "INVALID_JSON_PAYLOAD")
		return
	}

	if req.OrderType != nil {
		ot := strings.ToLower(strings.TrimSpace(*req.OrderType))
		if !validRestaurantOrderTypes[ot] {
			respondErr(c, http.StatusBadRequest, "INVALID_ORDER_TYPE")
			return
		}
		*req.OrderType = ot
	}
	if req.CartStatus != nil {
		cs := strings.ToLower(strings.TrimSpace(*req.CartStatus))
		if !validRestaurantCartStatuses[cs] {
			respondErr(c, http.StatusBadRequest, "INVALID_CART_STATUS")
			return
		}
		*req.CartStatus = cs
	}

	ctx := c.Request.Context()
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "DB_TX_BEGIN_FAILED")
		return
	}
	defer func() { _ = tx.Rollback() }()

	var cartStatus string
	if err := tx.QueryRowContext(ctx, `SELECT COALESCE(cart_status, '') FROM restaurant_carts WHERE id = ?`, cartID).Scan(&cartStatus); errors.Is(err, sql.ErrNoRows) {
		respondErr(c, http.StatusNotFound, "CART_NOT_FOUND")
		return
	} else if err != nil {
		respondErr(c, http.StatusInternalServerError, "DB_QUERY_FAILED")
		return
	}
	if strings.EqualFold(strings.TrimSpace(cartStatus), "converted") {
		respondErr(c, http.StatusConflict, "CART_ALREADY_CONVERTED")
		return
	}

	sets := []string{"updated_at = ?", "last_activity_at = ?"}
	now := nowRFC3339()
	args := []interface{}{now, now}

	if req.TableID != nil {
		sets = append(sets, "table_id = ?")
		args = append(args, nullInt64(req.TableID))
	}
	if req.OrderType != nil {
		sets = append(sets, "order_type = ?")
		args = append(args, *req.OrderType)
	}
	if req.CustomerID != nil {
		sets = append(sets, "customer_id = ?")
		args = append(args, nullStr(*req.CustomerID))
	}
	if req.GuestName != nil {
		sets = append(sets, "guest_name = ?")
		args = append(args, nullStr(*req.GuestName))
	}
	if req.GuestEmail != nil {
		sets = append(sets, "guest_email = ?")
		args = append(args, nullStr(*req.GuestEmail))
	}
	if req.GuestPhone != nil {
		sets = append(sets, "guest_phone = ?")
		args = append(args, nullStr(*req.GuestPhone))
	}
	if req.CartStatus != nil {
		sets = append(sets, "cart_status = ?")
		args = append(args, *req.CartStatus)
	}
	if req.CouponCode != nil {
		sets = append(sets, "coupon_code = ?")
		args = append(args, nullStr(*req.CouponCode))
	}
	if req.DiscountCode != nil {
		sets = append(sets, "discount_code = ?")
		args = append(args, nullStr(*req.DiscountCode))
	}
	if req.Notes != nil {
		sets = append(sets, "notes = ?")
		args = append(args, nullStr(*req.Notes))
	}
	if req.Metadata != nil {
		sets = append(sets, "metadata = ?")
		args = append(args, marshalJSONOrDefault(req.Metadata, "{}"))
	}

	args = append(args, cartID)
	if _, err := tx.ExecContext(ctx, fmt.Sprintf(`UPDATE restaurant_carts SET %s WHERE id = ?`, strings.Join(sets, ", ")), args...); err != nil {
		if strings.Contains(strings.ToLower(err.Error()), "foreign key") {
			respondErr(c, http.StatusBadRequest, "INVALID_FOREIGN_KEY_REFERENCE")
			return
		}
		respondErr(c, http.StatusInternalServerError, "DB_UPDATE_FAILED")
		return
	}

	cart, err := loadRestaurantCartQuery(ctx, tx, cartID)
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "DB_QUERY_FAILED")
		return
	}
	if err := tx.Commit(); err != nil {
		respondErr(c, http.StatusInternalServerError, "DB_TX_COMMIT_FAILED")
		return
	}
	respondOK(c, cart)
}

func (e *EngineInstance) handleDeleteRestaurantCart(c *gin.Context) {
	db, ok := e.requireDB(c)
	if !ok {
		return
	}

	cartID := strings.TrimSpace(c.Param("id"))
	if cartID == "" {
		respondErr(c, http.StatusBadRequest, "INVALID_CART_ID")
		return
	}

	res, err := db.ExecContext(c.Request.Context(), `DELETE FROM restaurant_carts WHERE id = ?`, cartID)
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "DB_DELETE_FAILED")
		return
	}
	affected, _ := res.RowsAffected()
	if affected == 0 {
		respondErr(c, http.StatusNotFound, "CART_NOT_FOUND")
		return
	}
	respondOK(c, map[string]interface{}{
		"id":      cartID,
		"deleted": true,
	})
}

func (e *EngineInstance) handleAddRestaurantCartItem(c *gin.Context) {
	db, ok := e.requireDB(c)
	if !ok {
		return
	}

	cartID := strings.TrimSpace(c.Param("id"))
	if cartID == "" {
		respondErr(c, http.StatusBadRequest, "INVALID_CART_ID")
		return
	}

	var req restaurantItemInput
	if err := c.ShouldBindJSON(&req); err != nil {
		respondErr(c, http.StatusBadRequest, "INVALID_JSON_PAYLOAD")
		return
	}

	ctx := c.Request.Context()
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "DB_TX_BEGIN_FAILED")
		return
	}
	defer func() { _ = tx.Rollback() }()

	var cartStatus string
	var orgID sql.NullInt64
	err = tx.QueryRowContext(ctx, `SELECT cart_status, organization_id FROM restaurant_carts WHERE id = ?`, cartID).Scan(&cartStatus, &orgID)
	if errors.Is(err, sql.ErrNoRows) {
		respondErr(c, http.StatusNotFound, "CART_NOT_FOUND")
		return
	}
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "DB_QUERY_FAILED")
		return
	}
	if cartStatus == "converted" {
		respondErr(c, http.StatusConflict, "CART_ALREADY_CONVERTED")
		return
	}

	line, code, msg := resolveMenuItemLineTx(ctx, tx, req)
	if msg != "" {
		respondErr(c, code, msg)
		return
	}

	lineID := uuid.NewString()
	now := nowRFC3339()
	_, err = tx.ExecContext(ctx, `
		INSERT INTO restaurant_cart_items (
			id, cart_id, organization_id, menu_item_id, quantity, unit_price,
			modifiers_snapshot, modifiers_total, combo_components_snapshot, combo_total,
			discount_amount, tax_category_id, tax_rate, tax_amount, line_total,
			notes, metadata, added_at, updated_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
	`,
		lineID, cartID, orgID, line.MenuItemID, line.Quantity, line.UnitPrice,
		line.ModifiersJSON, line.ModifiersTotal, line.ComboJSON, line.ComboTotal,
		line.DiscountAmount, line.TaxCategoryID, line.TaxRate, line.TaxAmount, line.LineTotal,
		nullStr(line.Notes), line.MetadataJSON, now, now,
	)
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "DB_INSERT_FAILED")
		return
	}

	if err := recalculateRestaurantCartTotalsTx(ctx, tx, cartID); err != nil {
		respondErr(c, http.StatusInternalServerError, "DB_UPDATE_FAILED")
		return
	}

	cart, err := loadRestaurantCartQuery(ctx, tx, cartID)
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "DB_QUERY_FAILED")
		return
	}
	if err := tx.Commit(); err != nil {
		respondErr(c, http.StatusInternalServerError, "DB_TX_COMMIT_FAILED")
		return
	}
	respondCreated(c, map[string]interface{}{
		"item_id": lineID,
		"cart":    cart,
	})
}

func (e *EngineInstance) handleCheckoutRestaurantCart(c *gin.Context) {
	db, ok := e.requireDB(c)
	if !ok {
		return
	}

	cartID := strings.TrimSpace(c.Param("id"))
	if cartID == "" {
		respondErr(c, http.StatusBadRequest, "INVALID_CART_ID")
		return
	}

	var req struct {
		OrderSource      string  `json:"order_source"`
		OrderNumber      string  `json:"order_number"`
		CashierID        *int64  `json:"cashier_id"`
		CashierSessionID string  `json:"cashier_session_id"`
		Notes            string  `json:"notes"`
		ChangedByUserID  *int64  `json:"changed_by_user_id"`
	}
	// Body is optional for cart checkout
	if c.Request.ContentLength > 0 {
		if err := c.ShouldBindJSON(&req); err != nil {
			respondErr(c, http.StatusBadRequest, "INVALID_JSON_PAYLOAD")
			return
		}
	}

	ctx := c.Request.Context()
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "DB_TX_BEGIN_FAILED")
		return
	}
	defer func() { _ = tx.Rollback() }()

	var storeID int64
	var orgID, tableID, cartCashierID, posTerminalID sql.NullInt64
	var orderType, cartStatus, cartNotes, cartMetaRaw string
	var customerID, guestName, guestEmail, guestPhone, couponCode, discountCode sql.NullString
	var subtotal, discountAmt, taxAmt, totalAmt float64

	err = tx.QueryRowContext(ctx, `
		SELECT organization_id, store_id, table_id, order_type, cart_status,
		       customer_id, guest_name, guest_email, guest_phone,
		       cashier_id, pos_terminal_id, subtotal, discount_amount, tax_amount, total_amount,
		       coupon_code, discount_code, COALESCE(notes, ''), COALESCE(metadata, '{}')
		FROM restaurant_carts
		WHERE id = ?
	`, cartID).Scan(
		&orgID, &storeID, &tableID, &orderType, &cartStatus,
		&customerID, &guestName, &guestEmail, &guestPhone,
		&cartCashierID, &posTerminalID, &subtotal, &discountAmt, &taxAmt, &totalAmt,
		&couponCode, &discountCode, &cartNotes, &cartMetaRaw,
	)
	if errors.Is(err, sql.ErrNoRows) {
		respondErr(c, http.StatusNotFound, "CART_NOT_FOUND")
		return
	}
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "DB_QUERY_FAILED")
		return
	}
	if cartStatus == "converted" {
		respondErr(c, http.StatusConflict, "CART_ALREADY_CONVERTED")
		return
	}

	cartItems, err := loadRestaurantCartItemsQuery(ctx, tx, cartID)
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "DB_QUERY_FAILED")
		return
	}
	if len(cartItems) == 0 {
		respondErr(c, http.StatusBadRequest, "CART_EMPTY")
		return
	}

	orderID := uuid.NewString()
	orderNumber := strings.TrimSpace(req.OrderNumber)
	if orderNumber == "" {
		orderNumber = generateRestaurantRef("RORD")
	}
	orderSource := strings.TrimSpace(req.OrderSource)
	if orderSource == "" {
		orderSource = "counter"
	}
	cashierVal := cartCashierID
	if req.CashierID != nil && *req.CashierID > 0 {
		cashierVal = sql.NullInt64{Int64: *req.CashierID, Valid: true}
	}
	notes := strings.TrimSpace(req.Notes)
	if notes == "" {
		notes = cartNotes
	}
	now := nowRFC3339()

	_, err = tx.ExecContext(ctx, `
		INSERT INTO restaurant_orders (
			id, organization_id, store_id, table_id, cashier_id, cashier_session_id,
			customer_id, pos_terminal_id, source_cart_id, order_number, order_source, order_type,
			status, payment_status, customer_name, customer_email, customer_phone,
			subtotal, discount_amount, tax_amount, total_amount, amount_paid, change_given,
			coupon_code, discount_code, notes, ordered_at, metadata, created_at, updated_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', 'unpaid', ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?, ?, ?, ?, ?, ?)
	`,
		orderID, orgID, storeID, tableID, cashierVal, nullStr(req.CashierSessionID),
		customerID, posTerminalID, cartID, orderNumber, orderSource, orderType,
		guestName, guestEmail, guestPhone,
		round2(subtotal), round2(discountAmt), round2(taxAmt), round2(totalAmt),
		couponCode, discountCode, nullStr(notes), now, cartMetaRaw, now, now,
	)
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "DB_INSERT_FAILED")
		return
	}

	for idx, ci := range cartItems {
		itemID := uuid.NewString()
		qty, _ := ci["quantity"].(float64)
		unitPrice, _ := ci["unit_price"].(float64)
		modsTotal, _ := ci["modifiers_total"].(float64)
		comboTotal, _ := ci["combo_total"].(float64)
		discAmt, _ := ci["discount_amount"].(float64)
		taxRate, _ := ci["tax_rate"].(float64)
		taxAmtItem, _ := ci["tax_amount"].(float64)
		lineTotal, _ := ci["line_total"].(float64)
		lineSub := round2((unitPrice + modsTotal + comboTotal) * qty)
		menuItemID, _ := ci["menu_item_id"].(int64)
		menuItemName, _ := ci["menu_item_name"].(string)
		itemNotes, _ := ci["notes"].(string)
		modsJSON := marshalJSONOrDefault(ci["modifiers_snapshot"], "[]")
		comboJSON := marshalJSONOrDefault(ci["combo_components_snapshot"], "[]")
		metaJSON := marshalJSONOrDefault(ci["metadata"], "{}")

		var taxCatID sql.NullInt64
		if tc, ok := ci["tax_category_id"].(int64); ok && tc > 0 {
			taxCatID = sql.NullInt64{Int64: tc, Valid: true}
		}

		_, err = tx.ExecContext(ctx, `
			INSERT INTO restaurant_order_items (
				id, order_id, menu_item_id, menu_item_name, quantity, unit_price,
				modifiers_snapshot, modifiers_total, combo_components_snapshot, combo_total,
				discount_amount, tax_category_id, tax_rate, tax_amount, subtotal, line_total,
				line_number, notes, status, metadata, created_at, updated_at
			) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?)
		`,
			itemID, orderID, menuItemID, menuItemName, qty, unitPrice,
			modsJSON, modsTotal, comboJSON, comboTotal,
			discAmt, taxCatID, taxRate, taxAmtItem, lineSub, lineTotal,
			idx+1, nullStr(itemNotes), metaJSON, now, now,
		)
		if err != nil {
			respondErr(c, http.StatusInternalServerError, "DB_INSERT_FAILED")
			return
		}
		if err := enqueueOutboxTx(ctx, tx, "restaurant_order_items", itemID, "INSERT", map[string]interface{}{
			"id":             itemID,
			"order_id":       orderID,
			"menu_item_id":   menuItemID,
			"menu_item_name": menuItemName,
			"quantity":       qty,
			"unit_price":     unitPrice,
			"subtotal":       lineSub,
			"tax_amount":     taxAmtItem,
			"line_total":     lineTotal,
			"status":         "pending",
		}, 18, orderNumber); err != nil {
			respondErr(c, http.StatusInternalServerError, "OUTBOX_ENQUEUE_FAILED")
			return
		}
	}

	_, err = tx.ExecContext(ctx, `
		INSERT INTO restaurant_order_status_history (
			restaurant_order_id, store_id, from_status, to_status, reason, notes, changed_by_user_id, metadata, changed_at
		) VALUES (?, ?, NULL, 'pending', 'cart_checkout', ?, ?, '{}', ?)
	`, orderID, storeID, nullStr(notes), nullInt64(req.ChangedByUserID), now)
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "DB_INSERT_FAILED")
		return
	}

	_, err = tx.ExecContext(ctx, `
		UPDATE restaurant_carts
		SET cart_status = 'converted', converted_to_order_id = ?, converted_at = ?, updated_at = ?
		WHERE id = ?
	`, orderID, now, now, cartID)
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "DB_UPDATE_FAILED")
		return
	}

	order, err := loadRestaurantOrderQuery(ctx, tx, orderID)
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "DB_QUERY_FAILED")
		return
	}
	if err := enqueueOutboxTx(ctx, tx, "restaurant_orders", orderID, "INSERT", order, 20, orderNumber); err != nil {
		respondErr(c, http.StatusInternalServerError, "OUTBOX_ENQUEUE_FAILED")
		return
	}
	if err := tx.Commit(); err != nil {
		respondErr(c, http.StatusInternalServerError, "DB_TX_COMMIT_FAILED")
		return
	}
	respondCreated(c, order)
}

// ============================================================================
// 4. Restaurant Orders & KDS
// ============================================================================

func loadRestaurantOrderItemsQuery(ctx context.Context, q interface {
	QueryContext(context.Context, string, ...interface{}) (*sql.Rows, error)
}, orderID string) ([]map[string]interface{}, error) {
	rows, err := q.QueryContext(ctx, `
		SELECT oi.id, oi.order_id, oi.menu_item_id, COALESCE(oi.menu_item_name, mi.name, ''),
		       oi.quantity, oi.unit_price, COALESCE(oi.modifiers_snapshot, '[]'),
		       COALESCE(oi.modifiers_total, 0), COALESCE(oi.combo_components_snapshot, '[]'),
		       COALESCE(oi.combo_total, 0), COALESCE(oi.discount_amount, 0),
		       oi.tax_category_id, COALESCE(oi.tax_rate, 0), COALESCE(oi.tax_amount, 0),
		       oi.subtotal, COALESCE(oi.line_total, oi.subtotal), COALESCE(oi.line_number, 0),
		       COALESCE(oi.notes, ''), COALESCE(oi.status, 'pending'), COALESCE(oi.metadata, '{}'),
		       mi.product_id, mi.product_variant_id, COALESCE(mi.cost_price, 0)
		FROM restaurant_order_items oi
		LEFT JOIN menu_items mi ON mi.id = oi.menu_item_id
		WHERE oi.order_id = ?
		ORDER BY COALESCE(oi.line_number, 0) ASC, oi.created_at ASC, oi.id ASC
	`, orderID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	items := make([]map[string]interface{}, 0)
	for rows.Next() {
		var id, oid, name, modsRaw, comboRaw, notes, status, metaRaw string
		var menuItemID int64
		var taxCatID, prodID, varID sql.NullInt64
		var qty, unitPrice, modsTotal, comboTotal, discAmt, taxRate, taxAmt, subtotal, lineTotal, costPrice float64
		var lineNum int
		if err := rows.Scan(
			&id, &oid, &menuItemID, &name,
			&qty, &unitPrice, &modsRaw, &modsTotal, &comboRaw, &comboTotal,
			&discAmt, &taxCatID, &taxRate, &taxAmt, &subtotal, &lineTotal,
			&lineNum, &notes, &status, &metaRaw, &prodID, &varID, &costPrice,
		); err != nil {
			return nil, err
		}
		items = append(items, map[string]interface{}{
			"id":                        id,
			"order_id":                  oid,
			"menu_item_id":              menuItemID,
			"menu_item_name":            name,
			"quantity":                  qty,
			"unit_price":                round2(unitPrice),
			"modifiers_snapshot":        parseJSONSlice(modsRaw),
			"modifiers_total":           round2(modsTotal),
			"combo_components_snapshot": parseJSONSlice(comboRaw),
			"combo_total":               round2(comboTotal),
			"discount_amount":           round2(discAmt),
			"tax_category_id":           nullInt64Interface(taxCatID),
			"tax_rate":                  taxRate,
			"tax_amount":                round2(taxAmt),
			"subtotal":                  round2(subtotal),
			"line_total":                round2(lineTotal),
			"line_number":               lineNum,
			"notes":                     notes,
			"status":                    status,
			"metadata":                  parseJSONMap(metaRaw),
			"product_id":                nullInt64Interface(prodID),
			"product_variant_id":        nullInt64Interface(varID),
			"cost_price":                round2(costPrice),
		})
	}
	return items, rows.Err()
}

func loadRestaurantOrderQuery(ctx context.Context, q interface {
	QueryRowContext(context.Context, string, ...interface{}) *sql.Row
	QueryContext(context.Context, string, ...interface{}) (*sql.Rows, error)
}, orderID string) (map[string]interface{}, error) {
	var id, orderNumber, orderSource, orderType, status, paymentStatus, notes, metaRaw, orderedAt, createdAt, updatedAt string
	var storeID int64
	var orgID, tableID, cashierID, posTerminalID sql.NullInt64
	var cashierSessionID, customerID, sourceCartID, customerName, customerEmail, customerPhone, posTxnID sql.NullString
	var confirmedAt, servedAt, paidAt, tableNumber, tableName sql.NullString
	var subtotal, discountAmt, taxAmt, totalAmt, amountPaid, changeGiven float64

	err := q.QueryRowContext(ctx, `
		SELECT ro.id, ro.organization_id, ro.store_id, ro.table_id, ro.cashier_id, ro.cashier_session_id,
		       ro.customer_id, ro.pos_terminal_id, ro.source_cart_id, ro.order_number, ro.order_source,
		       ro.order_type, ro.status, ro.payment_status, ro.customer_name, ro.customer_email, ro.customer_phone,
		       COALESCE(ro.subtotal, 0), COALESCE(ro.discount_amount, 0), COALESCE(ro.tax_amount, 0),
		       COALESCE(ro.total_amount, 0), COALESCE(ro.amount_paid, 0), COALESCE(ro.change_given, 0),
		       COALESCE(ro.notes, ''), ro.pos_transaction_id, COALESCE(ro.ordered_at, ''),
		       ro.confirmed_at, ro.served_at, ro.paid_at, COALESCE(ro.metadata, '{}'),
		       COALESCE(ro.created_at, ''), COALESCE(ro.updated_at, ''),
		       rt.table_number, rt.table_name
		FROM restaurant_orders ro
		LEFT JOIN restaurant_tables rt ON rt.id = ro.table_id
		WHERE ro.id = ?
	`, orderID).Scan(
		&id, &orgID, &storeID, &tableID, &cashierID, &cashierSessionID,
		&customerID, &posTerminalID, &sourceCartID, &orderNumber, &orderSource,
		&orderType, &status, &paymentStatus, &customerName, &customerEmail, &customerPhone,
		&subtotal, &discountAmt, &taxAmt, &totalAmt, &amountPaid, &changeGiven,
		&notes, &posTxnID, &orderedAt, &confirmedAt, &servedAt, &paidAt, &metaRaw,
		&createdAt, &updatedAt, &tableNumber, &tableName,
	)
	if err != nil {
		return nil, err
	}

	items, err := loadRestaurantOrderItemsQuery(ctx, q, orderID)
	if err != nil {
		return nil, err
	}

	return map[string]interface{}{
		"id":                 id,
		"organization_id":    nullInt64Interface(orgID),
		"store_id":           storeID,
		"table_id":           nullInt64Interface(tableID),
		"table_number":       nullStringInterface(tableNumber),
		"table_name":         nullStringInterface(tableName),
		"cashier_id":         nullInt64Interface(cashierID),
		"cashier_session_id": nullStringInterface(cashierSessionID),
		"customer_id":        nullStringInterface(customerID),
		"pos_terminal_id":    nullInt64Interface(posTerminalID),
		"source_cart_id":     nullStringInterface(sourceCartID),
		"order_number":       orderNumber,
		"order_source":       orderSource,
		"order_type":         orderType,
		"status":             status,
		"payment_status":     paymentStatus,
		"customer_name":      nullStringInterface(customerName),
		"customer_email":     nullStringInterface(customerEmail),
		"customer_phone":     nullStringInterface(customerPhone),
		"subtotal":           round2(subtotal),
		"discount_amount":    round2(discountAmt),
		"tax_amount":         round2(taxAmt),
		"total_amount":       round2(totalAmt),
		"amount_paid":        round2(amountPaid),
		"change_given":       round2(changeGiven),
		"notes":              notes,
		"pos_transaction_id": nullStringInterface(posTxnID),
		"ordered_at":         orderedAt,
		"confirmed_at":       nullStringInterface(confirmedAt),
		"served_at":          nullStringInterface(servedAt),
		"paid_at":            nullStringInterface(paidAt),
		"metadata":           parseJSONMap(metaRaw),
		"items":              items,
		"created_at":         createdAt,
		"updated_at":         updatedAt,
	}, nil
}

func (e *EngineInstance) handleListRestaurantOrders(c *gin.Context) {
	db, ok := e.requireDB(c)
	if !ok {
		return
	}

	where := []string{"1=1"}
	args := []interface{}{}
	if raw := strings.TrimSpace(c.Query("store_id")); raw != "" {
		n, err := strconv.ParseInt(raw, 10, 64)
		if err != nil || n <= 0 {
			respondErr(c, http.StatusBadRequest, "INVALID_STORE_ID")
			return
		}
		where = append(where, "store_id = ?")
		args = append(args, n)
	}
	if raw := strings.TrimSpace(c.Query("table_id")); raw != "" {
		n, err := strconv.ParseInt(raw, 10, 64)
		if err != nil || n <= 0 {
			respondErr(c, http.StatusBadRequest, "INVALID_TABLE_ID")
			return
		}
		where = append(where, "table_id = ?")
		args = append(args, n)
	}
	if st := strings.TrimSpace(c.Query("status")); st != "" {
		where = append(where, "status = ?")
		args = append(args, normalizeKitchenStatus(st))
	}
	if ps := strings.TrimSpace(c.Query("payment_status")); ps != "" {
		where = append(where, "payment_status = ?")
		args = append(args, strings.ToLower(ps))
	}
	if ot := strings.TrimSpace(c.Query("order_type")); ot != "" {
		where = append(where, "order_type = ?")
		args = append(args, strings.ToLower(ot))
	}

	limit, offset := parsePagination(c, 100)
	rows, err := db.QueryContext(c.Request.Context(), fmt.Sprintf(`
		SELECT id FROM restaurant_orders
		WHERE %s
		ORDER BY ordered_at DESC, created_at DESC
		LIMIT ? OFFSET ?
	`, strings.Join(where, " AND ")), append(args, limit, offset)...)
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "DB_QUERY_FAILED")
		return
	}
	var ids []string
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			_ = rows.Close()
			respondErr(c, http.StatusInternalServerError, "DB_SCAN_FAILED")
			return
		}
		ids = append(ids, id)
	}
	if err := rows.Err(); err != nil {
		_ = rows.Close()
		respondErr(c, http.StatusInternalServerError, "DB_ROWS_FAILED")
		return
	}
	_ = rows.Close()

	orders := make([]map[string]interface{}, 0, len(ids))
	for _, id := range ids {
		order, err := loadRestaurantOrderQuery(c.Request.Context(), db, id)
		if err == nil {
			orders = append(orders, order)
		}
	}
	respondOK(c, orders)
}

func (e *EngineInstance) handleCreateRestaurantOrder(c *gin.Context) {
	db, ok := e.requireDB(c)
	if !ok {
		return
	}

	var req struct {
		ID               string                `json:"id"`
		OrganizationID   int64                 `json:"organization_id"`
		StoreID          int64                 `json:"store_id"`
		TableID          *int64                `json:"table_id"`
		CashierID        *int64                `json:"cashier_id"`
		CashierSessionID string                `json:"cashier_session_id"`
		CustomerID       string                `json:"customer_id"`
		POSTerminalID    *int64                `json:"pos_terminal_id"`
		OrderNumber      string                `json:"order_number"`
		OrderSource      string                `json:"order_source"`
		OrderType        string                `json:"order_type"`
		CustomerName     string                `json:"customer_name"`
		CustomerEmail    string                `json:"customer_email"`
		CustomerPhone    string                `json:"customer_phone"`
		Notes            string                `json:"notes"`
		Metadata         interface{}           `json:"metadata"`
		ChangedByUserID  *int64                `json:"changed_by_user_id"`
		Items            []restaurantItemInput `json:"items"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		respondErr(c, http.StatusBadRequest, "INVALID_JSON_PAYLOAD")
		return
	}

	if req.StoreID <= 0 {
		respondErr(c, http.StatusBadRequest, "STORE_ID_REQUIRED")
		return
	}
	if len(req.Items) == 0 {
		respondErr(c, http.StatusBadRequest, "ORDER_ITEMS_REQUIRED")
		return
	}
	orderType := strings.ToLower(strings.TrimSpace(req.OrderType))
	if orderType == "" {
		orderType = "dine_in"
	}
	if !validRestaurantOrderTypes[orderType] {
		respondErr(c, http.StatusBadRequest, "INVALID_ORDER_TYPE")
		return
	}
	orderSource := strings.TrimSpace(req.OrderSource)
	if orderSource == "" {
		orderSource = "counter"
	}
	orderID := ensureOrResolveUUID(req.ID)
	orderNumber := strings.TrimSpace(req.OrderNumber)
	if orderNumber == "" {
		orderNumber = generateRestaurantRef("RORD")
	}

	ctx := c.Request.Context()
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "DB_TX_BEGIN_FAILED")
		return
	}
	defer func() { _ = tx.Rollback() }()

	resolved := make([]*resolvedMenuItemLine, 0, len(req.Items))
	var subtotal, discountAmt, taxAmt, totalAmt float64
	for _, in := range req.Items {
		line, code, msg := resolveMenuItemLineTx(ctx, tx, in)
		if msg != "" {
			respondErr(c, code, msg)
			return
		}
		resolved = append(resolved, line)
		subtotal += line.Subtotal
		discountAmt += line.DiscountAmount
		taxAmt += line.TaxAmount
		totalAmt += line.LineTotal
	}

	orgID := resolveStoreOrgIDTx(ctx, tx, req.StoreID, req.OrganizationID)
	now := nowRFC3339()

	_, err = tx.ExecContext(ctx, `
		INSERT INTO restaurant_orders (
			id, organization_id, store_id, table_id, cashier_id, cashier_session_id,
			customer_id, pos_terminal_id, order_number, order_source, order_type,
			status, payment_status, customer_name, customer_email, customer_phone,
			subtotal, discount_amount, tax_amount, total_amount, amount_paid, change_given,
			notes, ordered_at, metadata, created_at, updated_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', 'unpaid', ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?, ?, ?, ?)
	`,
		orderID, orgID, req.StoreID, nullInt64(req.TableID), nullInt64(req.CashierID), nullStr(req.CashierSessionID),
		nullStr(req.CustomerID), nullInt64(req.POSTerminalID), orderNumber, orderSource, orderType,
		nullStr(req.CustomerName), nullStr(req.CustomerEmail), nullStr(req.CustomerPhone),
		round2(subtotal), round2(discountAmt), round2(taxAmt), round2(totalAmt),
		nullStr(req.Notes), now, marshalJSONOrDefault(req.Metadata, "{}"), now, now,
	)
	if err != nil {
		if strings.Contains(strings.ToLower(err.Error()), "unique") {
			respondErr(c, http.StatusConflict, "ORDER_NUMBER_ALREADY_EXISTS")
			return
		}
		if strings.Contains(strings.ToLower(err.Error()), "foreign key") {
			respondErr(c, http.StatusBadRequest, "INVALID_FOREIGN_KEY_REFERENCE")
			return
		}
		respondErr(c, http.StatusInternalServerError, "DB_INSERT_FAILED")
		return
	}

	for idx, line := range resolved {
		itemID := uuid.NewString()
		_, err = tx.ExecContext(ctx, `
			INSERT INTO restaurant_order_items (
				id, order_id, menu_item_id, menu_item_name, quantity, unit_price,
				modifiers_snapshot, modifiers_total, combo_components_snapshot, combo_total,
				discount_amount, tax_category_id, tax_rate, tax_amount, subtotal, line_total,
				line_number, notes, status, metadata, created_at, updated_at
			) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?)
		`,
			itemID, orderID, line.MenuItemID, line.MenuItemName, line.Quantity, line.UnitPrice,
			line.ModifiersJSON, line.ModifiersTotal, line.ComboJSON, line.ComboTotal,
			line.DiscountAmount, line.TaxCategoryID, line.TaxRate, line.TaxAmount, line.Subtotal, line.LineTotal,
			idx+1, nullStr(line.Notes), line.MetadataJSON, now, now,
		)
		if err != nil {
			respondErr(c, http.StatusInternalServerError, "DB_INSERT_FAILED")
			return
		}
		if err := enqueueOutboxTx(ctx, tx, "restaurant_order_items", itemID, "INSERT", map[string]interface{}{
			"id":             itemID,
			"order_id":       orderID,
			"menu_item_id":   line.MenuItemID,
			"menu_item_name": line.MenuItemName,
			"quantity":       line.Quantity,
			"unit_price":     line.UnitPrice,
			"subtotal":       line.Subtotal,
			"tax_amount":     line.TaxAmount,
			"line_total":     line.LineTotal,
			"status":         "pending",
		}, 18, orderNumber); err != nil {
			respondErr(c, http.StatusInternalServerError, "OUTBOX_ENQUEUE_FAILED")
			return
		}
	}

	_, err = tx.ExecContext(ctx, `
		INSERT INTO restaurant_order_status_history (
			restaurant_order_id, store_id, from_status, to_status, reason, notes, changed_by_user_id, metadata, changed_at
		) VALUES (?, ?, NULL, 'pending', 'order_created', ?, ?, '{}', ?)
	`, orderID, req.StoreID, nullStr(req.Notes), nullInt64(req.ChangedByUserID), now)
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "DB_INSERT_FAILED")
		return
	}

	order, err := loadRestaurantOrderQuery(ctx, tx, orderID)
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "DB_QUERY_FAILED")
		return
	}
	if err := enqueueOutboxTx(ctx, tx, "restaurant_orders", orderID, "INSERT", order, 20, orderNumber); err != nil {
		respondErr(c, http.StatusInternalServerError, "OUTBOX_ENQUEUE_FAILED")
		return
	}
	if err := tx.Commit(); err != nil {
		respondErr(c, http.StatusInternalServerError, "DB_TX_COMMIT_FAILED")
		return
	}
	respondCreated(c, order)
}

func (e *EngineInstance) handleGetRestaurantOrder(c *gin.Context) {
	db, ok := e.requireDB(c)
	if !ok {
		return
	}

	orderID := strings.TrimSpace(c.Param("id"))
	if orderID == "" {
		respondErr(c, http.StatusBadRequest, "INVALID_ORDER_ID")
		return
	}

	order, err := loadRestaurantOrderQuery(c.Request.Context(), db, orderID)
	if errors.Is(err, sql.ErrNoRows) {
		respondErr(c, http.StatusNotFound, "ORDER_NOT_FOUND")
		return
	}
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "DB_QUERY_FAILED")
		return
	}
	respondOK(c, order)
}

func (e *EngineInstance) transitionRestaurantOrderStatus(c *gin.Context) {
	db, ok := e.requireDB(c)
	if !ok {
		return
	}

	orderID := strings.TrimSpace(c.Param("id"))
	if orderID == "" {
		respondErr(c, http.StatusBadRequest, "INVALID_ORDER_ID")
		return
	}

	var req struct {
		Status          string      `json:"status"`
		Reason          string      `json:"reason"`
		Notes           string      `json:"notes"`
		ChangedByUserID *int64      `json:"changed_by_user_id"`
		Metadata        interface{} `json:"metadata"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		respondErr(c, http.StatusBadRequest, "INVALID_JSON_PAYLOAD")
		return
	}

	newStatus := normalizeKitchenStatus(req.Status)
	if newStatus == "" || !isValidKitchenStatus(newStatus) {
		respondErr(c, http.StatusBadRequest, "INVALID_ORDER_STATUS")
		return
	}

	ctx := c.Request.Context()
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "DB_TX_BEGIN_FAILED")
		return
	}
	defer func() { _ = tx.Rollback() }()

	var curStatus, paymentStatus, orderNumber string
	var posTxnID sql.NullString
	var storeID int64
	err = tx.QueryRowContext(ctx, `
		SELECT status, COALESCE(payment_status, 'unpaid'), pos_transaction_id, store_id, order_number
		FROM restaurant_orders WHERE id = ?
	`, orderID).Scan(&curStatus, &paymentStatus, &posTxnID, &storeID, &orderNumber)
	if errors.Is(err, sql.ErrNoRows) {
		respondErr(c, http.StatusNotFound, "ORDER_NOT_FOUND")
		return
	}
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "DB_QUERY_FAILED")
		return
	}

	fromStatus := normalizeKitchenStatus(curStatus)
	if fromStatus == newStatus || !isValidKitchenTransition(fromStatus, newStatus) {
		respondErr(c, http.StatusBadRequest, fmt.Sprintf("INVALID_STATUS_TRANSITION: %s -> %s", fromStatus, newStatus))
		return
	}

	isPaid := strings.EqualFold(strings.TrimSpace(paymentStatus), "paid")
	hasTxn := posTxnID.Valid && strings.TrimSpace(posTxnID.String) != ""
	if (newStatus == "cancelled" || newStatus == "voided") && (isPaid || hasTxn) {
		respondErr(c, http.StatusConflict, "CANNOT_CANCEL_OR_VOID_PAID_ORDER")
		return
	}
	if newStatus == "completed" && !isPaid {
		respondErr(c, http.StatusConflict, "CANNOT_COMPLETE_UNPAID_ORDER")
		return
	}

	now := nowRFC3339()
	_, err = tx.ExecContext(ctx, `
		UPDATE restaurant_orders
		SET status = ?,
		    confirmed_at = CASE WHEN ? IN ('confirmed', 'preparing') THEN COALESCE(confirmed_at, ?) ELSE confirmed_at END,
		    served_at = CASE WHEN ? = 'served' THEN COALESCE(served_at, ?) ELSE served_at END,
		    updated_at = ?
		WHERE id = ?
	`, newStatus, newStatus, now, newStatus, now, now, orderID)
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "DB_UPDATE_FAILED")
		return
	}

	if _, err := tx.ExecContext(ctx, `
		UPDATE restaurant_order_items SET status = ?, updated_at = ? WHERE order_id = ?
	`, newStatus, now, orderID); err != nil {
		respondErr(c, http.StatusInternalServerError, "DB_UPDATE_FAILED")
		return
	}

	_, err = tx.ExecContext(ctx, `
		INSERT INTO restaurant_order_status_history (
			restaurant_order_id, store_id, from_status, to_status, reason, notes, changed_by_user_id, metadata, changed_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
	`, orderID, storeID, fromStatus, newStatus, nullStr(req.Reason), nullStr(req.Notes), nullInt64(req.ChangedByUserID), marshalJSONOrDefault(req.Metadata, "{}"), now)
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "DB_INSERT_FAILED")
		return
	}

	order, err := loadRestaurantOrderQuery(ctx, tx, orderID)
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "DB_QUERY_FAILED")
		return
	}
	if err := enqueueOutboxTx(ctx, tx, "restaurant_orders", orderID, "UPDATE", order, 15, orderNumber); err != nil {
		respondErr(c, http.StatusInternalServerError, "OUTBOX_ENQUEUE_FAILED")
		return
	}
	if err := tx.Commit(); err != nil {
		respondErr(c, http.StatusInternalServerError, "DB_TX_COMMIT_FAILED")
		return
	}
	respondOK(c, order)
}

func (e *EngineInstance) handleUpdateRestaurantOrderStatus(c *gin.Context) {
	e.transitionRestaurantOrderStatus(c)
}

func (e *EngineInstance) handleUpdateKDSOrderStatus(c *gin.Context) {
	e.transitionRestaurantOrderStatus(c)
}

func (e *EngineInstance) handleSettleRestaurantOrder(c *gin.Context) {
	db, ok := e.requireDB(c)
	if !ok {
		return
	}

	orderID := strings.TrimSpace(c.Param("id"))
	if orderID == "" {
		respondErr(c, http.StatusBadRequest, "INVALID_ORDER_ID")
		return
	}

	var req struct {
		PaymentMethod    string   `json:"payment_method"`
		PaymentGateway   string   `json:"payment_gateway"`
		ReferenceNumber  string   `json:"reference_number"`
		AmountPaid       *float64 `json:"amount_paid"`
		CashierID        *int64   `json:"cashier_id"`
		CashierSessionID string   `json:"cashier_session_id"`
		POSTerminalID    *int64   `json:"pos_terminal_id"`
	}
	if c.Request.ContentLength > 0 {
		if err := c.ShouldBindJSON(&req); err != nil {
			respondErr(c, http.StatusBadRequest, "INVALID_JSON_PAYLOAD")
			return
		}
	}

	paymentMethod := strings.ToLower(strings.TrimSpace(req.PaymentMethod))
	if paymentMethod == "" {
		paymentMethod = "cash"
	}

	ctx := c.Request.Context()
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "DB_TX_BEGIN_FAILED")
		return
	}
	defer func() { _ = tx.Rollback() }()

	var storeID int64
	var orderNumber, curStatus, paymentStatus string
	var orderCashierID, orderTerminalID sql.NullInt64
	var orderSessionID, customerID, existingTxnID sql.NullString
	var subtotal, discountAmt, taxAmt, totalAmt float64

	err = tx.QueryRowContext(ctx, `
		SELECT store_id, order_number, status, payment_status,
		       cashier_id, cashier_session_id, customer_id, pos_terminal_id, pos_transaction_id,
		       COALESCE(subtotal, 0), COALESCE(discount_amount, 0), COALESCE(tax_amount, 0), COALESCE(total_amount, 0)
		FROM restaurant_orders
		WHERE id = ?
	`, orderID).Scan(
		&storeID, &orderNumber, &curStatus, &paymentStatus,
		&orderCashierID, &orderSessionID, &customerID, &orderTerminalID, &existingTxnID,
		&subtotal, &discountAmt, &taxAmt, &totalAmt,
	)
	if errors.Is(err, sql.ErrNoRows) {
		respondErr(c, http.StatusNotFound, "ORDER_NOT_FOUND")
		return
	}
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "DB_QUERY_FAILED")
		return
	}

	if curStatus == "voided" || curStatus == "cancelled" {
		respondErr(c, http.StatusBadRequest, "CANNOT_SETTLE_VOIDED_OR_CANCELLED_ORDER")
		return
	}

	if strings.EqualFold(strings.TrimSpace(paymentStatus), "paid") ||
		(existingTxnID.Valid && strings.TrimSpace(existingTxnID.String) != "") {
		respondErr(c, http.StatusConflict, "ORDER_ALREADY_PAID")
		return
	}

	amountPaid := round2(totalAmt)
	if req.AmountPaid != nil {
		if !isFiniteNonNeg(*req.AmountPaid) {
			respondErr(c, http.StatusBadRequest, "INVALID_AMOUNT_PAID")
			return
		}
		amountPaid = round2(*req.AmountPaid)
	}
	if amountPaid+0.009 < round2(totalAmt) {
		respondErr(c, http.StatusBadRequest, "INSUFFICIENT_PAYMENT_AMOUNT")
		return
	}
	changeGiven := round2(math.Max(0, amountPaid-totalAmt))
	now := nowRFC3339()

	// Resolve cashier & open session for POS transaction creation if present
	var cashierID int64
	if req.CashierID != nil && *req.CashierID > 0 {
		cashierID = *req.CashierID
	} else if orderCashierID.Valid {
		cashierID = orderCashierID.Int64
	}
	sessionID := strings.TrimSpace(req.CashierSessionID)
	if sessionID == "" && orderSessionID.Valid {
		sessionID = strings.TrimSpace(orderSessionID.String)
	}
	var terminalID sql.NullInt64 = orderTerminalID
	if req.POSTerminalID != nil && *req.POSTerminalID > 0 {
		terminalID = sql.NullInt64{Int64: *req.POSTerminalID, Valid: true}
	}

	if sessionID == "" {
		var openSessID string
		var openCashierID int64
		var openTermID sql.NullInt64
		if qErr := tx.QueryRowContext(ctx, `
			SELECT cs.id, cs.cashier_id, cs.pos_terminal_id
			FROM cashier_sessions cs
			JOIN cashiers c ON c.id = cs.cashier_id
			WHERE c.store_id = ? AND cs.status = 'open'
			ORDER BY cs.opening_time DESC LIMIT 1
		`, storeID).Scan(&openSessID, &openCashierID, &openTermID); qErr == nil && openSessID != "" {
			sessionID = openSessID
			if cashierID <= 0 {
				cashierID = openCashierID
			}
			if !terminalID.Valid && openTermID.Valid {
				terminalID = openTermID
			}
		}
	}

	var createdTxnID sql.NullString
	if sessionID != "" && cashierID > 0 {
		txnID := uuid.NewString()
		txnNumber := "TXN-" + orderNumber
		var dupCount int
		_ = tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM pos_transactions WHERE transaction_number = ?`, txnNumber).Scan(&dupCount)
		if dupCount > 0 {
			txnNumber = fmt.Sprintf("%s-%s", txnNumber, strings.ToUpper(txnID[:4]))
		}

		orderItems, err := loadRestaurantOrderItemsQuery(ctx, tx, orderID)
		if err != nil {
			respondErr(c, http.StatusInternalServerError, "DB_QUERY_FAILED")
			return
		}
		totalCost := 0.0
		for _, it := range orderItems {
			qty, _ := it["quantity"].(float64)
			cp, _ := it["cost_price"].(float64)
			totalCost += qty * cp
		}

		txnMeta, _ := json.Marshal(map[string]interface{}{
			"restaurant_order_id": orderID,
			"order_number":        orderNumber,
		})
		_, err = tx.ExecContext(ctx, `
			INSERT INTO pos_transactions (
				id, store_id, cashier_id, cashier_session_id, customer_id, pos_terminal_id,
				transaction_number, transaction_date, transaction_type,
				subtotal, discount_amount, tax_amount, total_amount, total_cost,
				amount_paid, change_given, status, metadata, created_at, updated_at
			) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'restaurant_sale', ?, ?, ?, ?, ?, ?, ?, 'completed', ?, ?, ?)
		`,
			txnID, storeID, cashierID, sessionID, customerID, terminalID,
			txnNumber, now,
			round2(subtotal), round2(discountAmt), round2(taxAmt), round2(totalAmt), round2(totalCost),
			amountPaid, changeGiven, string(txnMeta), now, now,
		)
		if err != nil {
			respondErr(c, http.StatusInternalServerError, "DB_INSERT_FAILED")
			return
		}

		for idx, it := range orderItems {
			lineID := uuid.NewString()
			qty, _ := it["quantity"].(float64)
			unitPrice, _ := it["unit_price"].(float64)
			discAmt, _ := it["discount_amount"].(float64)
			lineTax, _ := it["tax_amount"].(float64)
			lineSub, _ := it["subtotal"].(float64)
			lineTot, _ := it["line_total"].(float64)
			cp, _ := it["cost_price"].(float64)
			lineMeta, _ := json.Marshal(map[string]interface{}{
				"menu_item_id":   it["menu_item_id"],
				"menu_item_name": it["menu_item_name"],
				"modifiers":      it["modifiers_snapshot"],
			})
			_, err = tx.ExecContext(ctx, `
				INSERT INTO pos_transaction_lines (
					id, transaction_id, product_id, product_variant_id,
					quantity, unit_price, discount_amount, tax_amount,
					subtotal, line_total, cost_price, line_number, metadata, created_at, updated_at
				) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
			`,
				lineID, txnID, it["product_id"], it["product_variant_id"],
				qty, unitPrice, round2(discAmt), round2(lineTax),
				round2(lineSub), round2(lineTot), round2(cp), idx+1, string(lineMeta), now, now,
			)
			if err != nil {
				respondErr(c, http.StatusInternalServerError, "DB_INSERT_FAILED")
				return
			}
			if err := enqueueOutboxTx(ctx, tx, "pos_transaction_lines", lineID, "INSERT", map[string]interface{}{
				"id":                 lineID,
				"transaction_id":     txnID,
				"product_id":         it["product_id"],
				"product_variant_id": it["product_variant_id"],
				"quantity":           qty,
				"unit_price":         unitPrice,
				"discount_amount":    round2(discAmt),
				"tax_amount":         round2(lineTax),
				"subtotal":           round2(lineSub),
				"line_total":         round2(lineTot),
				"cost_price":         round2(cp),
				"line_number":        idx + 1,
				"metadata":           string(lineMeta),
			}, 20, txnNumber); err != nil {
				respondErr(c, http.StatusInternalServerError, "OUTBOX_ENQUEUE_FAILED")
				return
			}
		}

		payID := uuid.NewString()
		payRef := strings.TrimSpace(req.ReferenceNumber)
		if payRef == "" {
			payRef = txnNumber
		}
		_, err = tx.ExecContext(ctx, `
			INSERT INTO pos_payments (
				id, transaction_id, payment_method, payment_gateway, amount,
				payment_reference, reference_number, status, payment_date, metadata, created_at, updated_at
			) VALUES (?, ?, ?, ?, ?, ?, ?, 'completed', ?, '{}', ?, ?)
		`, payID, txnID, paymentMethod, nullStr(req.PaymentGateway), round2(totalAmt), payRef, nullStr(req.ReferenceNumber), now, now, now)
		if err != nil {
			respondErr(c, http.StatusInternalServerError, "DB_INSERT_FAILED")
			return
		}
		if err := enqueueOutboxTx(ctx, tx, "pos_payments", payID, "INSERT", map[string]interface{}{
			"id":                payID,
			"transaction_id":    txnID,
			"payment_method":    paymentMethod,
			"payment_gateway":   strings.TrimSpace(req.PaymentGateway),
			"amount":            round2(totalAmt),
			"payment_reference": payRef,
			"reference_number":  strings.TrimSpace(req.ReferenceNumber),
			"status":            "completed",
			"payment_date":      now,
		}, 20, txnNumber); err != nil {
			respondErr(c, http.StatusInternalServerError, "OUTBOX_ENQUEUE_FAILED")
			return
		}

		if paymentMethod == "cash" {
			if _, err = tx.ExecContext(ctx, `
				UPDATE cashier_sessions
				SET expected_balance = COALESCE(expected_balance, COALESCE(opening_balance, 0)) + ?,
				    updated_at = ?
				WHERE id = ?
			`, round2(totalAmt), now, sessionID); err != nil {
				respondErr(c, http.StatusInternalServerError, "DB_UPDATE_FAILED")
				return
			}
		}

		if err := enqueueOutboxTx(ctx, tx, "pos_transactions", txnID, "INSERT", map[string]interface{}{
			"id":                 txnID,
			"store_id":           storeID,
			"cashier_id":         cashierID,
			"cashier_session_id": sessionID,
			"transaction_number": txnNumber,
			"transaction_type":   "restaurant_sale",
			"total_amount":       round2(totalAmt),
			"amount_paid":        amountPaid,
			"change_given":       changeGiven,
			"status":             "completed",
		}, 22, txnNumber); err != nil {
			respondErr(c, http.StatusInternalServerError, "OUTBOX_ENQUEUE_FAILED")
			return
		}
		createdTxnID = sql.NullString{String: txnID, Valid: true}
	}

	// Strictly preserve kitchen order.status while marking payment_status = 'paid'
	_, err = tx.ExecContext(ctx, `
		UPDATE restaurant_orders
		SET pos_transaction_id = COALESCE(?, pos_transaction_id),
		    payment_status = 'paid',
		    amount_paid = ?,
		    change_given = ?,
		    paid_at = COALESCE(paid_at, ?),
		    updated_at = ?
		WHERE id = ?
	`, createdTxnID, amountPaid, changeGiven, now, now, orderID)
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "DB_UPDATE_FAILED")
		return
	}

	updatedOrder, err := loadRestaurantOrderQuery(ctx, tx, orderID)
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "DB_QUERY_FAILED")
		return
	}
	if err := enqueueOutboxTx(ctx, tx, "restaurant_orders", orderID, "UPDATE", updatedOrder, 18, orderNumber); err != nil {
		respondErr(c, http.StatusInternalServerError, "OUTBOX_ENQUEUE_FAILED")
		return
	}
	if err := tx.Commit(); err != nil {
		respondErr(c, http.StatusInternalServerError, "DB_TX_COMMIT_FAILED")
		return
	}

	respondOK(c, map[string]interface{}{
		"order":              updatedOrder,
		"pos_transaction_id": nullStringInterface(createdTxnID),
	})
}

func (e *EngineInstance) handleListKDSOrders(c *gin.Context) {
	db, ok := e.requireDB(c)
	if !ok {
		return
	}

	where := []string{"1=1"}
	args := []interface{}{}
	if raw := strings.TrimSpace(c.Query("store_id")); raw != "" {
		n, err := strconv.ParseInt(raw, 10, 64)
		if err != nil || n <= 0 {
			respondErr(c, http.StatusBadRequest, "INVALID_STORE_ID")
			return
		}
		where = append(where, "store_id = ?")
		args = append(args, n)
	}
	if ot := strings.TrimSpace(c.Query("order_type")); ot != "" {
		where = append(where, "order_type = ?")
		args = append(args, strings.ToLower(ot))
	}

	statusParam := strings.TrimSpace(c.Query("status"))
	statuses := []string{"pending", "confirmed", "preparing", "ready"}
	if statusParam != "" {
		parts := strings.Split(statusParam, ",")
		statuses = statuses[:0]
		for _, p := range parts {
			st := normalizeKitchenStatus(p)
			if st == "" {
				continue
			}
			if !isValidKitchenStatus(st) {
				respondErr(c, http.StatusBadRequest, "INVALID_ORDER_STATUS")
				return
			}
			statuses = append(statuses, st)
		}
	}
	if len(statuses) > 0 {
		ph := make([]string, len(statuses))
		for i, st := range statuses {
			ph[i] = "?"
			args = append(args, st)
		}
		where = append(where, fmt.Sprintf("status IN (%s)", strings.Join(ph, ",")))
	}

	limit, offset := parsePagination(c, 100)
	rows, err := db.QueryContext(c.Request.Context(), fmt.Sprintf(`
		SELECT id FROM restaurant_orders
		WHERE %s
		ORDER BY ordered_at ASC, created_at ASC
		LIMIT ? OFFSET ?
	`, strings.Join(where, " AND ")), append(args, limit, offset)...)
	if err != nil {
		respondErr(c, http.StatusInternalServerError, "DB_QUERY_FAILED")
		return
	}
	var ids []string
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			_ = rows.Close()
			respondErr(c, http.StatusInternalServerError, "DB_SCAN_FAILED")
			return
		}
		ids = append(ids, id)
	}
	if err := rows.Err(); err != nil {
		_ = rows.Close()
		respondErr(c, http.StatusInternalServerError, "DB_ROWS_FAILED")
		return
	}
	_ = rows.Close()

	tickets := make([]map[string]interface{}, 0, len(ids))
	for _, id := range ids {
		order, err := loadRestaurantOrderQuery(c.Request.Context(), db, id)
		if err == nil {
			tickets = append(tickets, order)
		}
	}
	respondOK(c, tickets)
}
