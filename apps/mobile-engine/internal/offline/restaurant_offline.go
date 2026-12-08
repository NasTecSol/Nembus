package offline

import (
	"database/sql"
	"encoding/json"
	"fmt"
	"math"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"
)

// ============================================================================
// OFFLINE SQLITE SCHEMA AUTO-UPGRADE (Idempotent)
// ============================================================================

func ensureRestaurantSQLiteSchema(db *sql.DB) {
	stmts := []string{
		`CREATE TABLE IF NOT EXISTS menu_item_combo_components (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			parent_menu_item_id INTEGER NOT NULL,
			component_menu_item_id INTEGER NOT NULL,
			group_name VARCHAR(100) NOT NULL,
			min_selection INTEGER DEFAULT 1,
			max_selection INTEGER DEFAULT 1,
			price_adjustment DECIMAL(15,2) DEFAULT 0.00,
			display_order INTEGER DEFAULT 0,
			metadata TEXT DEFAULT '{}',
			created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
		)`,
		`CREATE TABLE IF NOT EXISTS restaurant_promotions (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			store_id INTEGER NOT NULL,
			code VARCHAR(50) NOT NULL,
			name VARCHAR(255) NOT NULL,
			description TEXT,
			promotion_type VARCHAR(50) NOT NULL,
			action_metadata TEXT DEFAULT '{}',
			valid_from TIMESTAMP,
			valid_to TIMESTAMP,
			schedule_json TEXT DEFAULT '{}',
			applies_to VARCHAR(50) DEFAULT 'all',
			target_menu_item_ids TEXT DEFAULT '{}',
			target_menu_category_ids TEXT DEFAULT '{}',
			target_customer_types TEXT DEFAULT '{}',
			target_customer_tiers TEXT DEFAULT '{}',
			min_order_amount DECIMAL(15,2),
			min_quantity DECIMAL(15,3),
			coupon_code VARCHAR(50),
			usage_limit INTEGER,
			usage_count INTEGER DEFAULT 0,
			usage_per_customer INTEGER,
			discount_value DECIMAL(15,4),
			is_stackable BOOLEAN DEFAULT 0,
			is_active BOOLEAN DEFAULT 1,
			created_by INTEGER,
			metadata TEXT DEFAULT '{}',
			created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
			updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
			UNIQUE(store_id, code)
		)`,
		`CREATE TABLE IF NOT EXISTS restaurant_carts (
			id TEXT PRIMARY KEY,
			cart_number VARCHAR(50) UNIQUE,
			organization_id INTEGER,
			store_id INTEGER NOT NULL,
			table_id INTEGER,
			order_type VARCHAR(30) NOT NULL DEFAULT 'dine_in',
			customer_id INTEGER,
			guest_identifier VARCHAR(255),
			guest_name VARCHAR(255),
			guest_email VARCHAR(255),
			guest_phone VARCHAR(50),
			cart_status VARCHAR(50) NOT NULL DEFAULT 'active',
			channel VARCHAR(50) DEFAULT 'pos',
			payment_method VARCHAR(100),
			payment_gateway VARCHAR(100),
			device_info TEXT DEFAULT '{}',
			created_by_user_id INTEGER,
			cashier_id INTEGER,
			pos_terminal_id INTEGER,
			kiosk_session_id TEXT,
			subtotal DECIMAL(15,2) NOT NULL DEFAULT 0.00,
			discount_amount DECIMAL(15,2) NOT NULL DEFAULT 0.00,
			tax_amount DECIMAL(15,2) NOT NULL DEFAULT 0.00,
			total_amount DECIMAL(15,2) NOT NULL DEFAULT 0.00,
			coupon_code VARCHAR(100),
			discount_code VARCHAR(100),
			delivery_address TEXT DEFAULT '{}',
			converted_to_order_id INTEGER,
			converted_at TIMESTAMP,
			last_activity_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
			expires_at TIMESTAMP,
			notes TEXT,
			metadata TEXT DEFAULT '{}',
			created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
			updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
		)`,
		`CREATE TABLE IF NOT EXISTS restaurant_cart_items (
			id TEXT PRIMARY KEY,
			cart_id TEXT NOT NULL,
			organization_id INTEGER,
			menu_item_id INTEGER NOT NULL,
			quantity DECIMAL(15,3) NOT NULL,
			unit_price DECIMAL(15,4) NOT NULL,
			modifiers_snapshot TEXT DEFAULT '[]',
			modifiers_total DECIMAL(15,2) NOT NULL DEFAULT 0.00,
			combo_components_snapshot TEXT DEFAULT '[]',
			combo_total DECIMAL(15,2) NOT NULL DEFAULT 0.00,
			discount_amount DECIMAL(15,2) NOT NULL DEFAULT 0.00,
			tax_category_id INTEGER,
			tax_rate DECIMAL(5,2) DEFAULT 0.00,
			tax_amount DECIMAL(15,2) NOT NULL DEFAULT 0.00,
			line_total DECIMAL(15,2) NOT NULL,
			customization_details TEXT DEFAULT '{}',
			notes TEXT,
			metadata TEXT DEFAULT '{}',
			added_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
			updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
		)`,
		`CREATE TABLE IF NOT EXISTS restaurant_order_status_history (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			restaurant_order_id INTEGER NOT NULL,
			store_id INTEGER NOT NULL,
			from_status VARCHAR(30),
			to_status VARCHAR(30) NOT NULL,
			reason VARCHAR(255),
			notes TEXT,
			changed_by_user_id INTEGER,
			metadata TEXT DEFAULT '{}',
			changed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
		)`,
		`ALTER TABLE menu_items ADD COLUMN product_variant_id INTEGER`,
		`ALTER TABLE menu_items ADD COLUMN item_type VARCHAR(20) NOT NULL DEFAULT 'standard'`,
		`ALTER TABLE restaurant_orders ADD COLUMN organization_id INTEGER`,
		`ALTER TABLE restaurant_orders ADD COLUMN pos_terminal_id INTEGER`,
		`ALTER TABLE restaurant_orders ADD COLUMN kiosk_session_id TEXT`,
		`ALTER TABLE restaurant_orders ADD COLUMN created_by_user_id INTEGER`,
		`ALTER TABLE restaurant_orders ADD COLUMN source_cart_id TEXT`,
		`ALTER TABLE restaurant_orders ADD COLUMN order_type VARCHAR(30) NOT NULL DEFAULT 'dine_in'`,
		`ALTER TABLE restaurant_orders ADD COLUMN payment_status VARCHAR(30) NOT NULL DEFAULT 'unpaid'`,
		`ALTER TABLE restaurant_orders ADD COLUMN customer_name VARCHAR(255)`,
		`ALTER TABLE restaurant_orders ADD COLUMN customer_email VARCHAR(255)`,
		`ALTER TABLE restaurant_orders ADD COLUMN customer_phone VARCHAR(50)`,
		`ALTER TABLE restaurant_orders ADD COLUMN delivery_address TEXT DEFAULT '{}'`,
		`ALTER TABLE restaurant_orders ADD COLUMN coupon_code VARCHAR(100)`,
		`ALTER TABLE restaurant_orders ADD COLUMN discount_code VARCHAR(100)`,
		`ALTER TABLE restaurant_order_items ADD COLUMN menu_item_name VARCHAR(255)`,
		`ALTER TABLE restaurant_order_items ADD COLUMN combo_components_snapshot TEXT DEFAULT '[]'`,
		`ALTER TABLE restaurant_order_items ADD COLUMN combo_total DECIMAL(15,2) DEFAULT 0`,
		`ALTER TABLE restaurant_order_items ADD COLUMN tax_category_id INTEGER`,
		`ALTER TABLE restaurant_order_items ADD COLUMN tax_rate DECIMAL(5,2) DEFAULT 0`,
		`ALTER TABLE restaurant_order_items ADD COLUMN line_total DECIMAL(15,2) DEFAULT 0`,
		`ALTER TABLE pos_transactions ADD COLUMN source_cart_id TEXT`,
		`ALTER TABLE pos_transactions ADD COLUMN sales_order_id TEXT`,
		`ALTER TABLE pos_transactions ADD COLUMN updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP`,
		`ALTER TABLE pos_transaction_lines ADD COLUMN line_total DECIMAL(15,2) DEFAULT 0`,
		`ALTER TABLE pos_transaction_lines ADD COLUMN updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP`,
		`ALTER TABLE pos_payments ADD COLUMN payment_gateway VARCHAR(50)`,
		`ALTER TABLE pos_payments ADD COLUMN reference_number VARCHAR(100)`,
		`ALTER TABLE pos_payments ADD COLUMN status VARCHAR(30) DEFAULT 'completed'`,
		`ALTER TABLE pos_payments ADD COLUMN updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP`,
	}

	for _, s := range stmts {
		_, _ = db.Exec(s)
	}

	// Ensure pos_transaction_lines.product_id is nullable so restaurant items without retail product_id can be inserted
	rows, err := db.Query("PRAGMA table_info('pos_transaction_lines')")
	if err == nil {
		needMigrate := false
		for rows.Next() {
			var cid, notnull, pk int
			var name, ctype string
			var dflt sql.NullString
			if scanErr := rows.Scan(&cid, &name, &ctype, &notnull, &dflt, &pk); scanErr == nil {
				if strings.EqualFold(name, "product_id") && notnull == 1 {
					needMigrate = true
				}
			}
		}
		rows.Close()
		if needMigrate {
			_, _ = db.Exec("PRAGMA foreign_keys = OFF;")
			_, _ = db.Exec("ALTER TABLE pos_transaction_lines RENAME TO pos_transaction_lines_legacy;")
			_, _ = db.Exec(`CREATE TABLE pos_transaction_lines (
				id INTEGER PRIMARY KEY AUTOINCREMENT,
				transaction_id INTEGER NOT NULL REFERENCES pos_transactions(id) ON DELETE CASCADE,
				product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
				product_variant_id INTEGER REFERENCES product_variants(id) ON DELETE SET NULL,
				quantity DECIMAL(15,3) NOT NULL,
				uom_id INTEGER REFERENCES units_of_measure(id) ON DELETE SET NULL,
				unit_price DECIMAL(15,4) NOT NULL,
				discount_amount DECIMAL(15,2) DEFAULT 0,
				tax_amount DECIMAL(15,2) DEFAULT 0,
				subtotal DECIMAL(15,2) NOT NULL,
				line_total DECIMAL(15,2) DEFAULT 0,
				cost_price DECIMAL(15,2) DEFAULT 0,
				line_number INTEGER,
				serial_number VARCHAR(100),
				batch_number VARCHAR(100),
				metadata TEXT DEFAULT '{}',
				created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
				updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
			)`)
			_, _ = db.Exec(`INSERT INTO pos_transaction_lines (
				id, transaction_id, product_id, product_variant_id, quantity, uom_id,
				unit_price, discount_amount, tax_amount, subtotal, line_total, cost_price,
				line_number, serial_number, batch_number, metadata, created_at
			) SELECT
				id, transaction_id, product_id, product_variant_id, quantity, uom_id,
				unit_price, discount_amount, tax_amount, subtotal, line_total, cost_price,
				line_number, serial_number, batch_number, metadata, created_at
			FROM pos_transaction_lines_legacy`)
			_, _ = db.Exec("DROP TABLE pos_transaction_lines_legacy;")
			_, _ = db.Exec("PRAGMA foreign_keys = ON;")
		}
	}
}

// ============================================================================
// HELPERS
// ============================================================================

func offlineOK(code int, msg string, data interface{}) map[string]interface{} {
	return map[string]interface{}{
		"success":     code >= 200 && code < 300,
		"statusCode":  code,
		"status_code": code,
		"message":     msg,
		"data":        data,
	}
}

func offlineErr(code int, msg string) map[string]interface{} {
	return map[string]interface{}{
		"success":     false,
		"statusCode":  code,
		"status_code": code,
		"message":     msg,
		"error":       msg,
		"data":        nil,
	}
}

func round2(v float64) float64 {
	return math.Round(v*100) / 100
}

func nowISO() string {
	return time.Now().UTC().Format(time.RFC3339Nano)
}

func generateOfflineRef(prefix string) string {
	u := strings.ToUpper(strings.ReplaceAll(uuid.New().String(), "-", ""))
	return fmt.Sprintf("%s-%s-%s", prefix, time.Now().UTC().Format("20060102-150405"), u[:6])
}

func jsonStringOrDefault(v interface{}, fallback string) string {
	if v == nil {
		return fallback
	}
	switch t := v.(type) {
	case string:
		trimmed := strings.TrimSpace(t)
		if trimmed == "" {
			return fallback
		}
		return trimmed
	case []byte:
		trimmed := strings.TrimSpace(string(t))
		if trimmed == "" {
			return fallback
		}
		return trimmed
	default:
		b, err := json.Marshal(v)
		if err != nil || len(b) == 0 || string(b) == "null" {
			return fallback
		}
		return string(b)
	}
}

func parseJSONObject(raw string) map[string]interface{} {
	out := map[string]interface{}{}
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" || trimmed == "null" {
		return out
	}
	_ = json.Unmarshal([]byte(trimmed), &out)
	if out == nil {
		return map[string]interface{}{}
	}
	return out
}

func parseJSONArray(raw string) []interface{} {
	out := []interface{}{}
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" || trimmed == "null" {
		return out
	}
	_ = json.Unmarshal([]byte(trimmed), &out)
	if out == nil {
		return []interface{}{}
	}
	return out
}

func parseIntListFromText(raw string) []int64 {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" || trimmed == "{}" || trimmed == "[]" || trimmed == "null" {
		return nil
	}
	var jsonNums []int64
	if strings.HasPrefix(trimmed, "[") {
		if err := json.Unmarshal([]byte(trimmed), &jsonNums); err == nil {
			return jsonNums
		}
	}
	trimmed = strings.TrimPrefix(trimmed, "{")
	trimmed = strings.TrimSuffix(trimmed, "}")
	trimmed = strings.TrimPrefix(trimmed, "[")
	trimmed = strings.TrimSuffix(trimmed, "]")
	if strings.TrimSpace(trimmed) == "" {
		return nil
	}
	parts := strings.Split(trimmed, ",")
	var out []int64
	for _, p := range parts {
		p = strings.Trim(strings.TrimSpace(p), `"'`)
		if n, err := strconv.ParseInt(p, 10, 64); err == nil {
			out = append(out, n)
		}
	}
	return out
}

func containsInt64(slice []int64, target int64) bool {
	for _, v := range slice {
		if v == target {
			return true
		}
	}
	return false
}

func mapInt64(m map[string]interface{}, keys ...string) (int64, bool) {
	for _, k := range keys {
		v, ok := m[k]
		if !ok || v == nil {
			continue
		}
		switch t := v.(type) {
		case float64:
			return int64(t), true
		case int64:
			return t, true
		case int:
			return int64(t), true
		case json.Number:
			if n, err := t.Int64(); err == nil {
				return n, true
			}
		case string:
			s := strings.TrimSpace(t)
			if s == "" || s == "null" {
				continue
			}
			if n, err := strconv.ParseInt(s, 10, 64); err == nil {
				return n, true
			}
			if f, err := strconv.ParseFloat(s, 64); err == nil {
				return int64(f), true
			}
		}
	}
	return 0, false
}

func mapFloat64(m map[string]interface{}, keys ...string) (float64, bool) {
	for _, k := range keys {
		v, ok := m[k]
		if !ok || v == nil {
			continue
		}
		switch t := v.(type) {
		case float64:
			return t, true
		case int64:
			return float64(t), true
		case int:
			return float64(t), true
		case json.Number:
			if f, err := t.Float64(); err == nil {
				return f, true
			}
		case string:
			s := strings.TrimSpace(t)
			if s == "" || s == "null" {
				continue
			}
			if f, err := strconv.ParseFloat(s, 64); err == nil {
				return f, true
			}
		}
	}
	return 0, false
}

func mapString(m map[string]interface{}, keys ...string) string {
	for _, k := range keys {
		v, ok := m[k]
		if !ok || v == nil {
			continue
		}
		s := strings.TrimSpace(fmt.Sprintf("%v", v))
		if s != "" && s != "<nil>" && s != "null" {
			return s
		}
	}
	return ""
}

func mapInt64Slice(m map[string]interface{}, keys ...string) []int64 {
	for _, k := range keys {
		v, ok := m[k]
		if !ok || v == nil {
			continue
		}
		arr, ok := v.([]interface{})
		if !ok {
			continue
		}
		out := make([]int64, 0, len(arr))
		for _, elem := range arr {
			switch e := elem.(type) {
			case float64:
				out = append(out, int64(e))
			case int64:
				out = append(out, e)
			case int:
				out = append(out, int64(e))
			case string:
				if n, err := strconv.ParseInt(strings.TrimSpace(e), 10, 64); err == nil {
					out = append(out, n)
				}
			}
		}
		return out
	}
	return nil
}

func nullableInt64(v int64, ok bool) interface{} {
	if !ok || v <= 0 {
		return nil
	}
	return v
}

// nullableExistingFK returns id if it exists in the referenced SQLite table, else nil.
// Prevents optional foreign-key failures on offline mobile databases when IDs like
// organization_id=1, cashier_id=1, or walk-in customer_id=0 are absent locally.
func nullableExistingFK(db *sql.DB, table string, id int64, ok bool) interface{} {
	if !ok || id <= 0 {
		return nil
	}
	var exists int
	if err := db.QueryRow(fmt.Sprintf("SELECT 1 FROM %s WHERE id = ? LIMIT 1", table), id).Scan(&exists); err == nil && exists == 1 {
		return id
	}
	return nil
}

func resolveStoreOrgID(db *sql.DB, storeID int64, reqOrgID int64, hasReqOrg bool) (int64, bool) {
	if hasReqOrg && reqOrgID > 0 {
		if nullableExistingFK(db, "organizations", reqOrgID, true) != nil {
			return reqOrgID, true
		}
	}
	var storeOrg sql.NullInt64
	if err := db.QueryRow(`SELECT organization_id FROM stores WHERE id = ? LIMIT 1`, storeID).Scan(&storeOrg); err == nil && storeOrg.Valid && storeOrg.Int64 > 0 {
		if nullableExistingFK(db, "organizations", storeOrg.Int64, true) != nil {
			return storeOrg.Int64, true
		}
	}
	var anyOrg int64
	if err := db.QueryRow(`SELECT id FROM organizations ORDER BY id ASC LIMIT 1`).Scan(&anyOrg); err == nil && anyOrg > 0 {
		return anyOrg, true
	}
	return 0, false
}

func nullableStr(s string) interface{} {
	if strings.TrimSpace(s) == "" {
		return nil
	}
	return strings.TrimSpace(s)
}

func nullInt64Val(n sql.NullInt64) interface{} {
	if n.Valid {
		return n.Int64
	}
	return nil
}

func nullStringVal(s sql.NullString) interface{} {
	if s.Valid {
		return s.String
	}
	return nil
}

func nullStringOrEmpty(s sql.NullString) string {
	if s.Valid {
		return s.String
	}
	return ""
}

func nullFloat64OrZero(f sql.NullFloat64) float64 {
	if f.Valid {
		return f.Float64
	}
	return 0
}

// ============================================================================
// ITEM & TAX RESOLUTION (MODIFIERS + COMBO COMPONENTS + TAX)
// ============================================================================

type offlineResolvedLine struct {
	MenuItemID              int64
	MenuItemName            string
	MenuCategoryID          int64
	ProductID               sql.NullInt64
	ProductVariantID        sql.NullInt64
	CostPrice               float64
	Quantity                float64
	UnitPrice               float64
	ModifiersSnapshot       string
	ModifiersTotal          float64
	ComboComponentsSnapshot string
	ComboTotal              float64
	DiscountAmount          float64
	TaxCategoryID           sql.NullInt64
	TaxRate                 float64
	TaxIsInclusive          bool
	TaxAmount               float64
	Subtotal                float64
	LineTotal               float64
	CustomizationDetails    string
	Notes                   string
	Status                  string
	Metadata                string
}

func computeOfflineLineTotals(qty, unitPrice, modTotal, comboTotal, discount, taxRate float64, taxInclusive bool) (taxAmt, subtotal, lineTotal float64) {
	gross := round2(qty * (unitPrice + modTotal + comboTotal))
	if discount < 0 {
		discount = 0
	}
	if discount > gross {
		discount = gross
	}
	net := round2(gross - discount)
	if taxRate <= 0 {
		return 0, net, net
	}
	if taxInclusive {
		lineTotal = net
		subtotal = round2(net / (1.0 + taxRate/100.0))
		taxAmt = round2(lineTotal - subtotal)
		return taxAmt, subtotal, lineTotal
	}
	subtotal = net
	taxAmt = round2(subtotal * taxRate / 100.0)
	lineTotal = round2(subtotal + taxAmt)
	return taxAmt, subtotal, lineTotal
}

func resolveOfflineMenuItemLine(db *sql.DB, itemMap map[string]interface{}) (*offlineResolvedLine, error) {
	menuItemID, ok := mapInt64(itemMap, "menu_item_id", "menuItemId")
	if !ok || menuItemID <= 0 {
		return nil, fmt.Errorf("valid menu_item_id is required")
	}

	qty, hasQty := mapFloat64(itemMap, "quantity", "qty")
	if !hasQty || qty <= 0 {
		qty = 1
	}

	var name string
	var basePrice, costPrice float64
	var menuCatID int64
	var prodID, prodVarID, taxCatID sql.NullInt64

	err := db.QueryRow(`
		SELECT name, COALESCE(base_price, 0), COALESCE(cost_price, 0),
		       COALESCE(menu_category_id, 0), product_id, product_variant_id, tax_category_id
		FROM menu_items WHERE id = ? LIMIT 1
	`, menuItemID).Scan(&name, &basePrice, &costPrice, &menuCatID, &prodID, &prodVarID, &taxCatID)
	if err != nil {
		return nil, fmt.Errorf("menu_item %d not found: %v", menuItemID, err)
	}

	unitPrice := basePrice
	if explicitPrice, hasPrice := mapFloat64(itemMap, "unit_price", "unitPrice"); hasPrice && explicitPrice > 0 {
		unitPrice = explicitPrice
	}

	// 1. Resolve modifiers from modifier_ids and/or explicit modifiers array
	modSnapshots := make([]map[string]interface{}, 0)
	modTotal := 0.0
	seenModIDs := map[int64]bool{}

	for _, mid := range mapInt64Slice(itemMap, "modifier_ids", "modifierIds") {
		if mid <= 0 || seenModIDs[mid] {
			continue
		}
		var mName, mType string
		var mPrice float64
		if qErr := db.QueryRow(`
			SELECT modifier_name, COALESCE(modifier_type, 'addon'), COALESCE(price_adjustment, 0)
			FROM menu_item_modifiers WHERE id = ? LIMIT 1
		`, mid).Scan(&mName, &mType, &mPrice); qErr == nil {
			seenModIDs[mid] = true
			modTotal += mPrice
			modSnapshots = append(modSnapshots, map[string]interface{}{
				"modifier_id":      mid,
				"modifier_name":    mName,
				"name":             mName,
				"modifier_type":    mType,
				"price_adjustment": round2(mPrice),
				"price":            round2(mPrice),
			})
		}
	}

	if rawMods, ok := itemMap["modifiers"].([]interface{}); ok {
		for _, rm := range rawMods {
			mm, ok := rm.(map[string]interface{})
			if !ok {
				continue
			}
			mid, hasID := mapInt64(mm, "modifier_id", "id")
			if hasID && mid > 0 && seenModIDs[mid] {
				continue
			}
			if hasID && mid > 0 {
				var mName, mType string
				var mPrice float64
				if qErr := db.QueryRow(`
					SELECT modifier_name, COALESCE(modifier_type, 'addon'), COALESCE(price_adjustment, 0)
					FROM menu_item_modifiers WHERE id = ? LIMIT 1
				`, mid).Scan(&mName, &mType, &mPrice); qErr == nil {
					seenModIDs[mid] = true
					modTotal += mPrice
					modSnapshots = append(modSnapshots, map[string]interface{}{
						"modifier_id":      mid,
						"modifier_name":    mName,
						"name":             mName,
						"modifier_type":    mType,
						"price_adjustment": round2(mPrice),
						"price":            round2(mPrice),
					})
					continue
				}
			}
			mName := mapString(mm, "modifier_name", "name")
			mPrice, _ := mapFloat64(mm, "price_adjustment", "price", "price_delta")
			if mName != "" {
				modTotal += mPrice
				modSnapshots = append(modSnapshots, map[string]interface{}{
					"modifier_id":      mid,
					"modifier_name":    mName,
					"name":             mName,
					"price_adjustment": round2(mPrice),
					"price":            round2(mPrice),
				})
			}
		}
	}

	// 2. Resolve combo components from combo_component_ids and/or combo_components array
	comboSnapshots := make([]map[string]interface{}, 0)
	comboTotal := 0.0
	seenComboIDs := map[int64]bool{}

	for _, ccID := range mapInt64Slice(itemMap, "combo_component_ids", "comboComponentIds") {
		if ccID <= 0 || seenComboIDs[ccID] {
			continue
		}
		var groupName, compName string
		var compMenuItemID int64
		var priceAdj float64
		qErr := db.QueryRow(`
			SELECT cc.group_name, cc.component_menu_item_id, COALESCE(mi.name, 'Component #' || cc.component_menu_item_id), COALESCE(cc.price_adjustment, 0)
			FROM menu_item_combo_components cc
			LEFT JOIN menu_items mi ON mi.id = cc.component_menu_item_id
			WHERE cc.id = ? LIMIT 1
		`, ccID).Scan(&groupName, &compMenuItemID, &compName, &priceAdj)
		if qErr == nil {
			seenComboIDs[ccID] = true
			comboTotal += priceAdj
			comboSnapshots = append(comboSnapshots, map[string]interface{}{
				"group_name":             groupName,
				"component_name":         compName,
				"price_adjustment":       round2(priceAdj),
				"combo_component_id":     ccID,
				"component_menu_item_id": compMenuItemID,
			})
		}
	}

	if rawCombos, ok := itemMap["combo_components"].([]interface{}); ok {
		for _, rc := range rawCombos {
			cm, ok := rc.(map[string]interface{})
			if !ok {
				continue
			}
			ccID, hasID := mapInt64(cm, "combo_component_id", "id")
			if hasID && ccID > 0 && seenComboIDs[ccID] {
				continue
			}
			if hasID && ccID > 0 {
				var groupName, compName string
				var compMenuItemID int64
				var priceAdj float64
				qErr := db.QueryRow(`
					SELECT cc.group_name, cc.component_menu_item_id, COALESCE(mi.name, 'Component #' || cc.component_menu_item_id), COALESCE(cc.price_adjustment, 0)
					FROM menu_item_combo_components cc
					LEFT JOIN menu_items mi ON mi.id = cc.component_menu_item_id
					WHERE cc.id = ? LIMIT 1
				`, ccID).Scan(&groupName, &compMenuItemID, &compName, &priceAdj)
				if qErr == nil {
					seenComboIDs[ccID] = true
					comboTotal += priceAdj
					comboSnapshots = append(comboSnapshots, map[string]interface{}{
						"group_name":             groupName,
						"component_name":         compName,
						"price_adjustment":       round2(priceAdj),
						"combo_component_id":     ccID,
						"component_menu_item_id": compMenuItemID,
					})
					continue
				}
			}
			groupName := mapString(cm, "group_name")
			compName := mapString(cm, "component_name", "name")
			compMenuItemID, _ := mapInt64(cm, "component_menu_item_id")
			priceAdj, _ := mapFloat64(cm, "price_adjustment")
			if compName != "" || compMenuItemID > 0 {
				comboTotal += priceAdj
				comboSnapshots = append(comboSnapshots, map[string]interface{}{
					"group_name":             groupName,
					"component_name":         compName,
					"price_adjustment":       round2(priceAdj),
					"combo_component_id":     ccID,
					"component_menu_item_id": compMenuItemID,
				})
			}
		}
	}

	// 3. Resolve tax rate from menu item's tax_category_id
	taxRate := 0.0
	taxInclusive := false
	if taxCatID.Valid && taxCatID.Int64 > 0 {
		var isInc int
		if qErr := db.QueryRow(`SELECT COALESCE(tax_rate, 0), COALESCE(is_inclusive, 0) FROM tax_categories WHERE id = ? LIMIT 1`, taxCatID.Int64).Scan(&taxRate, &isInc); qErr == nil {
			taxInclusive = isInc != 0
		}
	}

	discount, _ := mapFloat64(itemMap, "discount_amount", "discountAmount")
	taxAmt, subtotal, lineTotal := computeOfflineLineTotals(qty, unitPrice, round2(modTotal), round2(comboTotal), round2(discount), taxRate, taxInclusive)

	modJSON, _ := json.Marshal(modSnapshots)
	comboJSON, _ := json.Marshal(comboSnapshots)

	status := mapString(itemMap, "status")
	if status == "" {
		status = "pending"
	}

	return &offlineResolvedLine{
		MenuItemID:              menuItemID,
		MenuItemName:            name,
		MenuCategoryID:          menuCatID,
		ProductID:               prodID,
		ProductVariantID:        prodVarID,
		CostPrice:               costPrice,
		Quantity:                qty,
		UnitPrice:               unitPrice,
		ModifiersSnapshot:       string(modJSON),
		ModifiersTotal:          round2(modTotal),
		ComboComponentsSnapshot: string(comboJSON),
		ComboTotal:              round2(comboTotal),
		DiscountAmount:          round2(discount),
		TaxCategoryID:           taxCatID,
		TaxRate:                 taxRate,
		TaxIsInclusive:          taxInclusive,
		TaxAmount:               taxAmt,
		Subtotal:                subtotal,
		LineTotal:               lineTotal,
		CustomizationDetails:    jsonStringOrDefault(itemMap["customization_details"], "{}"),
		Notes:                   mapString(itemMap, "notes"),
		Status:                  status,
		Metadata:                jsonStringOrDefault(itemMap["metadata"], "{}"),
	}, nil
}

// ============================================================================
// CART SERIALIZATION & TOTALS
// ============================================================================

func loadOfflineRestaurantCart(db *sql.DB, cartID string) (map[string]interface{}, error) {
	var (
		id, cartNumber, orderType, cartStatus, channel                               string
		guestID, guestName, guestEmail, guestPhone, payMethod, payGateway            sql.NullString
		deviceInfo, couponCode, discountCode, deliveryAddr, kioskSessID, notes, meta sql.NullString
		convertedAt, lastActAt, expiresAt, createdAt, updatedAt                      sql.NullString
		orgID, storeID, tableID, custID, createdBy, cashierID, termID, convOrderID   sql.NullInt64
		subtotal, discountAmt, taxAmt, totalAmt                                      float64
	)

	err := db.QueryRow(`
		SELECT
			id, COALESCE(cart_number, ''), organization_id, store_id, table_id,
			COALESCE(order_type, 'dine_in'), customer_id, guest_identifier, guest_name,
			guest_email, guest_phone, COALESCE(cart_status, 'active'), COALESCE(channel, 'pos'),
			payment_method, payment_gateway, device_info, created_by_user_id, cashier_id,
			pos_terminal_id, kiosk_session_id, COALESCE(subtotal, 0), COALESCE(discount_amount, 0),
			COALESCE(tax_amount, 0), COALESCE(total_amount, 0), coupon_code, discount_code,
			delivery_address, converted_to_order_id, converted_at, last_activity_at,
			expires_at, notes, metadata, created_at, updated_at
		FROM restaurant_carts WHERE id = ? LIMIT 1
	`, cartID).Scan(
		&id, &cartNumber, &orgID, &storeID, &tableID,
		&orderType, &custID, &guestID, &guestName,
		&guestEmail, &guestPhone, &cartStatus, &channel,
		&payMethod, &payGateway, &deviceInfo, &createdBy, &cashierID,
		&termID, &kioskSessID, &subtotal, &discountAmt,
		&taxAmt, &totalAmt, &couponCode, &discountCode,
		&deliveryAddr, &convOrderID, &convertedAt, &lastActAt,
		&expiresAt, &notes, &meta, &createdAt, &updatedAt,
	)
	if err != nil {
		return nil, err
	}

	return map[string]interface{}{
		"id":                    id,
		"cart_number":           cartNumber,
		"organization_id":       nullInt64Val(orgID),
		"store_id":              storeID.Int64,
		"table_id":              nullInt64Val(tableID),
		"order_type":            orderType,
		"customer_id":           nullInt64Val(custID),
		"guest_identifier":      nullStringOrEmpty(guestID),
		"guest_name":            nullStringOrEmpty(guestName),
		"guest_email":           nullStringOrEmpty(guestEmail),
		"guest_phone":           nullStringOrEmpty(guestPhone),
		"cart_status":           cartStatus,
		"channel":               channel,
		"payment_method":        nullStringOrEmpty(payMethod),
		"payment_gateway":       nullStringOrEmpty(payGateway),
		"device_info":           parseJSONObject(nullStringOrEmpty(deviceInfo)),
		"created_by_user_id":    nullInt64Val(createdBy),
		"cashier_id":            nullInt64Val(cashierID),
		"pos_terminal_id":       nullInt64Val(termID),
		"kiosk_session_id":      nullStringVal(kioskSessID),
		"subtotal":              round2(subtotal),
		"discount_amount":       round2(discountAmt),
		"tax_amount":            round2(taxAmt),
		"total_amount":          round2(totalAmt),
		"coupon_code":           nullStringOrEmpty(couponCode),
		"discount_code":         nullStringOrEmpty(discountCode),
		"delivery_address":      parseJSONObject(nullStringOrEmpty(deliveryAddr)),
		"converted_to_order_id": nullInt64Val(convOrderID),
		"converted_at":          nullStringVal(convertedAt),
		"last_activity_at":      nullStringVal(lastActAt),
		"expires_at":            nullStringVal(expiresAt),
		"notes":                 nullStringOrEmpty(notes),
		"metadata":              parseJSONObject(nullStringOrEmpty(meta)),
		"created_at":            nullStringVal(createdAt),
		"updated_at":            nullStringVal(updatedAt),
	}, nil
}

func loadOfflineRestaurantCartItems(db *sql.DB, cartID string) ([]map[string]interface{}, error) {
	rows, err := db.Query(`
		SELECT
			rci.id, rci.cart_id, rci.organization_id, rci.menu_item_id,
			COALESCE(mi.name, 'Item #' || rci.menu_item_id) AS menu_item_name,
			COALESCE(mi.item_type, 'standard') AS menu_item_type,
			rci.quantity, rci.unit_price,
			COALESCE(rci.modifiers_snapshot, '[]'), COALESCE(rci.modifiers_total, 0),
			COALESCE(rci.combo_components_snapshot, '[]'), COALESCE(rci.combo_total, 0),
			COALESCE(rci.discount_amount, 0), rci.tax_category_id,
			COALESCE(rci.tax_rate, 0), COALESCE(rci.tax_amount, 0),
			COALESCE(rci.line_total, 0),
			COALESCE(rci.customization_details, '{}'),
			rci.notes, COALESCE(rci.metadata, '{}'),
			rci.added_at, rci.updated_at
		FROM restaurant_cart_items rci
		LEFT JOIN menu_items mi ON mi.id = rci.menu_item_id
		WHERE rci.cart_id = ?
		ORDER BY rci.added_at ASC, rci.rowid ASC
	`, cartID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	items := make([]map[string]interface{}, 0)
	for rows.Next() {
		var (
			id, cid, menuItemName, menuItemType, modSnap, comboSnap, custDetails, meta string
			notes, addedAt, updatedAt                                                  sql.NullString
			orgID, taxCatID                                                            sql.NullInt64
			menuItemID                                                                 int64
			qty, unitPrice, modTotal, comboTotal, discAmt, taxRate, taxAmt, lineTotal  float64
		)
		if scanErr := rows.Scan(
			&id, &cid, &orgID, &menuItemID, &menuItemName, &menuItemType,
			&qty, &unitPrice, &modSnap, &modTotal, &comboSnap, &comboTotal,
			&discAmt, &taxCatID, &taxRate, &taxAmt, &lineTotal,
			&custDetails, &notes, &meta, &addedAt, &updatedAt,
		); scanErr != nil {
			continue
		}
		subtotal := round2(lineTotal - taxAmt)
		items = append(items, map[string]interface{}{
			"id":                        id,
			"cart_id":                   cid,
			"organization_id":           nullInt64Val(orgID),
			"menu_item_id":              menuItemID,
			"menu_item_name":            menuItemName,
			"name":                      menuItemName,
			"menu_item_type":            menuItemType,
			"quantity":                  qty,
			"unit_price":                unitPrice,
			"price":                     unitPrice,
			"modifiers_snapshot":        parseJSONArray(modSnap),
			"modifiers":                 parseJSONArray(modSnap),
			"modifiers_total":           round2(modTotal),
			"combo_components_snapshot": parseJSONArray(comboSnap),
			"combo_components":          parseJSONArray(comboSnap),
			"combo_total":               round2(comboTotal),
			"discount_amount":           round2(discAmt),
			"tax_category_id":           nullInt64Val(taxCatID),
			"tax_rate":                  taxRate,
			"tax_amount":                round2(taxAmt),
			"subtotal":                  subtotal,
			"line_total":                round2(lineTotal),
			"customization_details":     parseJSONObject(custDetails),
			"notes":                     nullStringOrEmpty(notes),
			"metadata":                  parseJSONObject(meta),
			"added_at":                  nullStringVal(addedAt),
			"updated_at":                nullStringVal(updatedAt),
		})
	}
	return items, nil
}

func recalculateOfflineRestaurantCartTotals(db *sql.DB, cartID string) error {
	var subtotal, discount, tax, total float64
	err := db.QueryRow(`
		SELECT
			COALESCE(SUM(line_total - tax_amount), 0),
			COALESCE(SUM(discount_amount), 0),
			COALESCE(SUM(tax_amount), 0),
			COALESCE(SUM(line_total), 0)
		FROM restaurant_cart_items
		WHERE cart_id = ?
	`, cartID).Scan(&subtotal, &discount, &tax, &total)
	if err != nil {
		return err
	}
	now := nowISO()
	_, err = db.Exec(`
		UPDATE restaurant_carts
		SET subtotal = ?, discount_amount = ?, tax_amount = ?, total_amount = ?,
		    last_activity_at = ?, updated_at = ?
		WHERE id = ?
	`, round2(subtotal), round2(discount), round2(tax), round2(total), now, now, cartID)
	return err
}

// ============================================================================
// COUPON / PROMOTION ENGINE (OFFLINE SQLITE)
// ============================================================================

type offlinePromo struct {
	ID                    int64
	Code                  string
	Name                  string
	PromotionType         string
	AppliesTo             string
	TargetMenuItemIDs     []int64
	TargetMenuCategoryIDs []int64
	MinOrderAmount        float64
	DiscountValue         float64
	CouponCode            string
	UsageLimit            sql.NullInt64
	UsageCount            int64
	ActionMetadata        map[string]interface{}
}

func lookupOfflineRestaurantPromotion(db *sql.DB, storeID int64, rawCode string) (*offlinePromo, error) {
	code := strings.TrimSpace(rawCode)
	if code == "" {
		return nil, fmt.Errorf("coupon_code is required")
	}

	var p offlinePromo
	var appliesTo, targetItems, targetCats, couponCode, actionMeta sql.NullString
	var minOrder, discVal sql.NullFloat64
	var validFrom, validTo sql.NullString

	err := db.QueryRow(`
		SELECT id, code, name, promotion_type, COALESCE(applies_to, 'all'),
		       COALESCE(target_menu_item_ids, '{}'), COALESCE(target_menu_category_ids, '{}'),
		       min_order_amount, discount_value, coupon_code, usage_limit, COALESCE(usage_count, 0),
		       COALESCE(action_metadata, '{}'), valid_from, valid_to
		FROM restaurant_promotions
		WHERE (store_id = ? OR ? = 0)
		  AND (is_active = 1 OR is_active IS NULL)
		  AND (UPPER(COALESCE(coupon_code, '')) = UPPER(?) OR UPPER(code) = UPPER(?))
		ORDER BY id DESC LIMIT 1
	`, storeID, storeID, code, code).Scan(
		&p.ID, &p.Code, &p.Name, &p.PromotionType, &appliesTo,
		&targetItems, &targetCats, &minOrder, &discVal, &couponCode,
		&p.UsageLimit, &p.UsageCount, &actionMeta, &validFrom, &validTo,
	)
	if err != nil {
		// Fallback to general promotions table
		err = db.QueryRow(`
			SELECT id, code, name, promotion_type, COALESCE(applies_to, 'all'),
			       COALESCE(target_product_ids, '{}'), COALESCE(target_category_ids, '{}'),
			       min_order_amount, discount_value, coupon_code, usage_limit, COALESCE(usage_count, 0),
			       COALESCE(action_metadata, '{}'), valid_from, valid_to
			FROM promotions
			WHERE (is_active = 1 OR is_active IS NULL)
			  AND (UPPER(COALESCE(coupon_code, '')) = UPPER(?) OR UPPER(code) = UPPER(?))
			ORDER BY id DESC LIMIT 1
		`, code, code).Scan(
			&p.ID, &p.Code, &p.Name, &p.PromotionType, &appliesTo,
			&targetItems, &targetCats, &minOrder, &discVal, &couponCode,
			&p.UsageLimit, &p.UsageCount, &actionMeta, &validFrom, &validTo,
		)
		if err != nil {
			return nil, fmt.Errorf("invalid or inactive coupon code '%s'", code)
		}
	}

	now := time.Now().UTC()
	if validFrom.Valid && strings.TrimSpace(validFrom.String) != "" {
		if t, parseErr := parseFlexibleTime(validFrom.String); parseErr == nil && now.Before(t) {
			return nil, fmt.Errorf("coupon '%s' is not active yet", code)
		}
	}
	if validTo.Valid && strings.TrimSpace(validTo.String) != "" {
		if t, parseErr := parseFlexibleTime(validTo.String); parseErr == nil && now.After(t) {
			return nil, fmt.Errorf("coupon '%s' has expired", code)
		}
	}
	if p.UsageLimit.Valid && p.UsageLimit.Int64 > 0 && p.UsageCount >= p.UsageLimit.Int64 {
		return nil, fmt.Errorf("coupon '%s' usage limit reached", code)
	}

	p.AppliesTo = strings.ToLower(strings.TrimSpace(nullStringOrEmpty(appliesTo)))
	if p.AppliesTo == "" {
		p.AppliesTo = "all"
	}
	p.TargetMenuItemIDs = parseIntListFromText(nullStringOrEmpty(targetItems))
	p.TargetMenuCategoryIDs = parseIntListFromText(nullStringOrEmpty(targetCats))
	p.MinOrderAmount = nullFloat64OrZero(minOrder)
	p.DiscountValue = nullFloat64OrZero(discVal)
	p.CouponCode = nullStringOrEmpty(couponCode)
	if p.CouponCode == "" {
		p.CouponCode = code
	}
	p.ActionMetadata = parseJSONObject(nullStringOrEmpty(actionMeta))
	return &p, nil
}

func parseFlexibleTime(raw string) (time.Time, error) {
	formats := []string{
		time.RFC3339Nano,
		time.RFC3339,
		"2006-01-02 15:04:05",
		"2006-01-02T15:04:05",
		"2006-01-02",
	}
	s := strings.TrimSpace(raw)
	for _, f := range formats {
		if t, err := time.Parse(f, s); err == nil {
			return t, nil
		}
	}
	return time.Time{}, fmt.Errorf("cannot parse time: %s", raw)
}

func clearOfflineCouponFromCartItems(db *sql.DB, cartID string) error {
	rows, err := db.Query(`
		SELECT rci.id, rci.quantity, rci.unit_price, COALESCE(rci.modifiers_total, 0),
		       COALESCE(rci.combo_total, 0), COALESCE(rci.discount_amount, 0),
		       COALESCE(rci.tax_rate, 0), COALESCE(tc.is_inclusive, 0),
		       COALESCE(rci.metadata, '{}')
		FROM restaurant_cart_items rci
		LEFT JOIN tax_categories tc ON tc.id = rci.tax_category_id
		WHERE rci.cart_id = ?
	`, cartID)
	if err != nil {
		return err
	}
	type rowData struct {
		id         string
		qty, unit  float64
		mod, combo float64
		disc, rate float64
		inc        bool
		meta       string
	}
	var list []rowData
	for rows.Next() {
		var r rowData
		var incInt int
		if err := rows.Scan(&r.id, &r.qty, &r.unit, &r.mod, &r.combo, &r.disc, &r.rate, &incInt, &r.meta); err == nil {
			r.inc = incInt != 0
			list = append(list, r)
		}
	}
	rows.Close()

	now := nowISO()
	for _, r := range list {
		meta := parseJSONObject(r.meta)
		couponDisc, _ := mapFloat64(meta, "coupon_discount_amount")
		if couponDisc > 0 || meta["applied_coupon_code"] != nil {
			newDisc := round2(math.Max(0, r.disc-couponDisc))
			delete(meta, "applied_coupon_code")
			delete(meta, "coupon_discount_amount")
			taxAmt, _, lineTotal := computeOfflineLineTotals(r.qty, r.unit, r.mod, r.combo, newDisc, r.rate, r.inc)
			metaBytes, _ := json.Marshal(meta)
			_, _ = db.Exec(`
				UPDATE restaurant_cart_items
				SET discount_amount = ?, tax_amount = ?, line_total = ?, metadata = ?, updated_at = ?
				WHERE id = ?
			`, newDisc, taxAmt, lineTotal, string(metaBytes), now, r.id)
		}
	}
	_, _ = db.Exec(`UPDATE restaurant_carts SET coupon_code = NULL, discount_code = NULL, updated_at = ? WHERE id = ?`, now, cartID)
	return recalculateOfflineRestaurantCartTotals(db, cartID)
}

func applyOfflineCouponToCart(db *sql.DB, cartID, rawCouponCode, explicitDiscountCode string) (*offlinePromo, error) {
	var storeID int64
	if err := db.QueryRow(`SELECT store_id FROM restaurant_carts WHERE id = ? LIMIT 1`, cartID).Scan(&storeID); err != nil {
		return nil, fmt.Errorf("cart not found")
	}

	promo, err := lookupOfflineRestaurantPromotion(db, storeID, rawCouponCode)
	if err != nil {
		return nil, err
	}

	// Clear any previous coupon first
	if err := clearOfflineCouponFromCartItems(db, cartID); err != nil {
		return nil, err
	}

	// Fetch cart items with menu_category_id & tax details
	rows, err := db.Query(`
		SELECT rci.id, rci.menu_item_id, COALESCE(mi.menu_category_id, 0),
		       rci.quantity, rci.unit_price, COALESCE(rci.modifiers_total, 0),
		       COALESCE(rci.combo_total, 0), COALESCE(rci.discount_amount, 0),
		       COALESCE(rci.tax_rate, 0), COALESCE(tc.is_inclusive, 0),
		       COALESCE(rci.metadata, '{}')
		FROM restaurant_cart_items rci
		LEFT JOIN menu_items mi ON mi.id = rci.menu_item_id
		LEFT JOIN tax_categories tc ON tc.id = rci.tax_category_id
		WHERE rci.cart_id = ?
		ORDER BY rci.added_at ASC, rci.rowid ASC
	`, cartID)
	if err != nil {
		return nil, err
	}
	type itemRec struct {
		id              string
		menuItemID      int64
		menuCategoryID  int64
		qty, unit       float64
		mod, combo      float64
		existingDisc    float64
		taxRate         float64
		taxInclusive    bool
		meta            map[string]interface{}
		grossAfterExist float64
		eligible        bool
	}
	var items []itemRec
	cartGross := 0.0
	eligibleGross := 0.0
	for rows.Next() {
		var it itemRec
		var incInt int
		var metaStr string
		if scanErr := rows.Scan(
			&it.id, &it.menuItemID, &it.menuCategoryID,
			&it.qty, &it.unit, &it.mod, &it.combo,
			&it.existingDisc, &it.taxRate, &incInt, &metaStr,
		); scanErr != nil {
			continue
		}
		it.taxInclusive = incInt != 0
		it.meta = parseJSONObject(metaStr)
		it.grossAfterExist = round2(math.Max(0, it.qty*(it.unit+it.mod+it.combo)-it.existingDisc))
		cartGross += it.grossAfterExist

		switch promo.AppliesTo {
		case "menu_item", "product":
			it.eligible = containsInt64(promo.TargetMenuItemIDs, it.menuItemID)
		case "menu_category", "category":
			it.eligible = containsInt64(promo.TargetMenuCategoryIDs, it.menuCategoryID)
		default:
			it.eligible = true
		}
		if it.eligible {
			eligibleGross += it.grossAfterExist
		}
		items = append(items, it)
	}
	rows.Close()

	if len(items) == 0 {
		return nil, fmt.Errorf("cannot apply coupon to an empty cart")
	}
	if promo.MinOrderAmount > 0 && cartGross < promo.MinOrderAmount {
		return nil, fmt.Errorf("minimum order amount of %.2f required for coupon '%s'", promo.MinOrderAmount, rawCouponCode)
	}
	if eligibleGross <= 0 {
		return nil, fmt.Errorf("no items in cart are eligible for coupon '%s'", rawCouponCode)
	}

	// Compute total discount for eligible items
	totalDiscount := 0.0
	promoType := strings.ToLower(promo.PromotionType)
	switch {
	case strings.Contains(promoType, "percent"):
		pct := promo.DiscountValue
		if pct <= 0 {
			if v, ok := mapFloat64(promo.ActionMetadata, "discount_percent", "percentage"); ok {
				pct = v
			}
		}
		totalDiscount = round2(eligibleGross * pct / 100.0)
	case strings.Contains(promoType, "fixed"):
		amt := promo.DiscountValue
		if amt <= 0 {
			if v, ok := mapFloat64(promo.ActionMetadata, "discount_amount", "amount"); ok {
				amt = v
			}
		}
		totalDiscount = round2(math.Min(amt, eligibleGross))
	default:
		if promo.DiscountValue > 0 {
			totalDiscount = round2(math.Min(promo.DiscountValue, eligibleGross))
		}
	}

	if maxDisc, ok := mapFloat64(promo.ActionMetadata, "max_discount_amount"); ok && maxDisc > 0 && totalDiscount > maxDisc {
		totalDiscount = round2(maxDisc)
	}

	// Prorate totalDiscount across eligible items
	now := nowISO()
	appliedCouponCode := strings.TrimSpace(rawCouponCode)
	remaining := totalDiscount
	eligibleIdx := make([]int, 0)
	for i, it := range items {
		if it.eligible {
			eligibleIdx = append(eligibleIdx, i)
		}
	}

	for pos, idx := range eligibleIdx {
		it := items[idx]
		var lineCouponDisc float64
		if pos == len(eligibleIdx)-1 {
			lineCouponDisc = round2(math.Min(remaining, it.grossAfterExist))
		} else {
			lineCouponDisc = round2(totalDiscount * (it.grossAfterExist / eligibleGross))
			if lineCouponDisc > it.grossAfterExist {
				lineCouponDisc = it.grossAfterExist
			}
			remaining = round2(remaining - lineCouponDisc)
		}

		newDisc := round2(it.existingDisc + lineCouponDisc)
		taxAmt, _, lineTotal := computeOfflineLineTotals(it.qty, it.unit, it.mod, it.combo, newDisc, it.taxRate, it.taxInclusive)
		it.meta["applied_coupon_code"] = appliedCouponCode
		it.meta["coupon_discount_amount"] = lineCouponDisc
		metaBytes, _ := json.Marshal(it.meta)

		_, _ = db.Exec(`
			UPDATE restaurant_cart_items
			SET discount_amount = ?, tax_amount = ?, line_total = ?, metadata = ?, updated_at = ?
			WHERE id = ?
		`, newDisc, taxAmt, lineTotal, string(metaBytes), now, it.id)
	}

	discCode := strings.TrimSpace(explicitDiscountCode)
	if discCode == "" {
		discCode = promo.Code
	}
	_, _ = db.Exec(`
		UPDATE restaurant_carts
		SET coupon_code = ?, discount_code = ?, last_activity_at = ?, updated_at = ?
		WHERE id = ?
	`, appliedCouponCode, discCode, now, now, cartID)

	if err := recalculateOfflineRestaurantCartTotals(db, cartID); err != nil {
		return nil, err
	}
	return promo, nil
}

// ============================================================================
// ORDER SERIALIZATION
// ============================================================================

func loadOfflineRestaurantOrder(db *sql.DB, orderID int64) (map[string]interface{}, error) {
	var (
		id, storeID                                                                           int64
		orgID, tableID, cashierID, cashierSessionID, customerID, posTerminalID, createdByUser sql.NullInt64
		posTxnID                                                                              sql.NullInt64
		kioskSessID, sourceCartID, orderNum, orderSource, orderType, status, paymentStatus    sql.NullString
		custName, custEmail, custPhone, deliveryAddr, couponCode, discountCode, notes, meta   sql.NullString
		orderedAt, confirmedAt, servedAt, paidAt, createdAt, updatedAt                        sql.NullString
		tableNumber, tableName, tableSection                                                  sql.NullString
		subtotal, discountAmt, taxAmt, totalAmt, amountPaid, changeGiven                      float64
	)

	err := db.QueryRow(`
		SELECT
			ro.id, ro.organization_id, ro.store_id, ro.table_id, ro.cashier_id,
			ro.cashier_session_id, ro.customer_id, ro.pos_terminal_id, ro.kiosk_session_id,
			ro.created_by_user_id, ro.source_cart_id, ro.order_number, ro.order_source,
			COALESCE(ro.order_type, 'dine_in'), ro.status, COALESCE(ro.payment_status, 'unpaid'),
			ro.customer_name, ro.customer_email, ro.customer_phone, ro.delivery_address,
			COALESCE(ro.subtotal, 0), COALESCE(ro.discount_amount, 0),
			COALESCE(ro.tax_amount, 0), COALESCE(ro.total_amount, 0),
			COALESCE(ro.amount_paid, 0), COALESCE(ro.change_given, 0),
			ro.coupon_code, ro.discount_code, ro.notes, ro.pos_transaction_id,
			ro.ordered_at, ro.confirmed_at, ro.served_at, ro.paid_at,
			ro.metadata, ro.created_at, ro.updated_at,
			rt.table_number, rt.table_name, rt.section
		FROM restaurant_orders ro
		LEFT JOIN restaurant_tables rt ON rt.id = ro.table_id
		WHERE ro.id = ? LIMIT 1
	`, orderID).Scan(
		&id, &orgID, &storeID, &tableID, &cashierID,
		&cashierSessionID, &customerID, &posTerminalID, &kioskSessID,
		&createdByUser, &sourceCartID, &orderNum, &orderSource,
		&orderType, &status, &paymentStatus,
		&custName, &custEmail, &custPhone, &deliveryAddr,
		&subtotal, &discountAmt, &taxAmt, &totalAmt, &amountPaid, &changeGiven,
		&couponCode, &discountCode, &notes, &posTxnID,
		&orderedAt, &confirmedAt, &servedAt, &paidAt,
		&meta, &createdAt, &updatedAt,
		&tableNumber, &tableName, &tableSection,
	)
	if err != nil {
		return nil, err
	}

	out := map[string]interface{}{
		"id":                 id,
		"organization_id":    nullInt64Val(orgID),
		"store_id":           storeID,
		"table_id":           nullInt64Val(tableID),
		"cashier_id":         nullInt64Val(cashierID),
		"cashier_session_id": nullInt64Val(cashierSessionID),
		"customer_id":        nullInt64Val(customerID),
		"pos_terminal_id":    nullInt64Val(posTerminalID),
		"kiosk_session_id":   nullStringVal(kioskSessID),
		"created_by_user_id": nullInt64Val(createdByUser),
		"source_cart_id":     nullStringVal(sourceCartID),
		"order_number":       nullStringOrEmpty(orderNum),
		"order_source":       nullStringOrEmpty(orderSource),
		"order_type":         nullStringOrEmpty(orderType),
		"status":             nullStringOrEmpty(status),
		"payment_status":     nullStringOrEmpty(paymentStatus),
		"customer_name":      nullStringOrEmpty(custName),
		"customer_email":     nullStringOrEmpty(custEmail),
		"customer_phone":     nullStringOrEmpty(custPhone),
		"delivery_address":   parseJSONObject(nullStringOrEmpty(deliveryAddr)),
		"subtotal":           round2(subtotal),
		"discount_amount":    round2(discountAmt),
		"tax_amount":         round2(taxAmt),
		"total_amount":       round2(totalAmt),
		"amount_paid":        round2(amountPaid),
		"change_given":       round2(changeGiven),
		"coupon_code":        nullStringOrEmpty(couponCode),
		"discount_code":      nullStringOrEmpty(discountCode),
		"notes":              nullStringOrEmpty(notes),
		"pos_transaction_id": nullInt64Val(posTxnID),
		"ordered_at":         nullStringVal(orderedAt),
		"confirmed_at":       nullStringVal(confirmedAt),
		"served_at":          nullStringVal(servedAt),
		"paid_at":            nullStringVal(paidAt),
		"metadata":           parseJSONObject(nullStringOrEmpty(meta)),
		"created_at":         nullStringVal(createdAt),
		"updated_at":         nullStringVal(updatedAt),
	}
	if tableNumber.Valid {
		out["table_number"] = tableNumber.String
	}
	if tableName.Valid {
		out["table_name"] = tableName.String
	}
	if tableSection.Valid {
		out["table_section"] = tableSection.String
	}
	return out, nil
}

func loadOfflineRestaurantOrderItems(db *sql.DB, orderID int64) ([]map[string]interface{}, error) {
	rows, err := db.Query(`
		SELECT
			roi.id, roi.order_id, roi.menu_item_id,
			COALESCE(NULLIF(roi.menu_item_name, ''), mi.name, 'Item #' || roi.menu_item_id) AS menu_item_name,
			roi.quantity, roi.unit_price,
			COALESCE(roi.modifiers_snapshot, '[]'), COALESCE(roi.modifiers_total, 0),
			COALESCE(roi.combo_components_snapshot, '[]'), COALESCE(roi.combo_total, 0),
			COALESCE(roi.discount_amount, 0), roi.tax_category_id,
			COALESCE(roi.tax_rate, 0), COALESCE(roi.tax_amount, 0),
			COALESCE(roi.subtotal, 0), COALESCE(NULLIF(roi.line_total, 0), roi.subtotal + COALESCE(roi.tax_amount, 0)),
			COALESCE(roi.line_number, 0), roi.notes, COALESCE(roi.status, 'pending'),
			COALESCE(roi.metadata, '{}'), roi.created_at, roi.updated_at,
			mi.product_id, mi.product_variant_id, COALESCE(mi.cost_price, 0)
		FROM restaurant_order_items roi
		LEFT JOIN menu_items mi ON mi.id = roi.menu_item_id
		WHERE roi.order_id = ?
		ORDER BY COALESCE(roi.line_number, roi.id) ASC, roi.id ASC
	`, orderID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	items := make([]map[string]interface{}, 0)
	lineSeq := 0
	for rows.Next() {
		lineSeq++
		var (
			id, oid, menuItemID, lineNumber                                                 int64
			taxCatID, prodID, prodVarID                                                     sql.NullInt64
			menuItemName, modSnap, comboSnap, status, meta                                  string
			notes, createdAt, updatedAt                                                     sql.NullString
			qty, unitPrice, modTotal, comboTotal, discAmt, taxRate, taxAmt, sub, lt, costPr float64
		)
		if scanErr := rows.Scan(
			&id, &oid, &menuItemID, &menuItemName,
			&qty, &unitPrice, &modSnap, &modTotal, &comboSnap, &comboTotal,
			&discAmt, &taxCatID, &taxRate, &taxAmt, &sub, &lt,
			&lineNumber, &notes, &status, &meta, &createdAt, &updatedAt,
			&prodID, &prodVarID, &costPr,
		); scanErr != nil {
			continue
		}
		if lineNumber <= 0 {
			lineNumber = int64(lineSeq)
		}
		items = append(items, map[string]interface{}{
			"id":                        id,
			"order_id":                  oid,
			"menu_item_id":              menuItemID,
			"menu_item_name":            menuItemName,
			"name":                      menuItemName,
			"quantity":                  qty,
			"unit_price":                unitPrice,
			"price":                     unitPrice,
			"modifiers_snapshot":        parseJSONArray(modSnap),
			"modifiers_total":           round2(modTotal),
			"combo_components_snapshot": parseJSONArray(comboSnap),
			"combo_total":               round2(comboTotal),
			"discount_amount":           round2(discAmt),
			"tax_category_id":           nullInt64Val(taxCatID),
			"tax_rate":                  taxRate,
			"tax_amount":                round2(taxAmt),
			"subtotal":                  round2(sub),
			"line_total":                round2(lt),
			"line_number":               lineNumber,
			"notes":                     nullStringOrEmpty(notes),
			"status":                    status,
			"metadata":                  parseJSONObject(meta),
			"created_at":                nullStringVal(createdAt),
			"updated_at":                nullStringVal(updatedAt),
			"_product_id":               nullInt64Val(prodID),
			"_product_variant_id":       nullInt64Val(prodVarID),
			"_cost_price":               costPr,
		})
	}
	return items, nil
}

func stripInternalOrderItemKeys(items []map[string]interface{}) []map[string]interface{} {
	out := make([]map[string]interface{}, 0, len(items))
	for _, it := range items {
		cleaned := make(map[string]interface{}, len(it))
		for k, v := range it {
			if strings.HasPrefix(k, "_") {
				continue
			}
			cleaned[k] = v
		}
		out = append(out, cleaned)
	}
	return out
}

func recordOfflineOrderStatusHistory(db *sql.DB, orderID, storeID int64, fromStatus, toStatus, reason, notes string, changedBy interface{}, metaJSON string) {
	_, _ = db.Exec(`
		INSERT INTO restaurant_order_status_history (
			restaurant_order_id, store_id, from_status, to_status, reason, notes, changed_by_user_id, metadata, changed_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
	`, orderID, storeID, nullableStr(fromStatus), toStatus, nullableStr(reason), nullableStr(notes), changedBy, jsonStringOrDefault(metaJSON, "{}"), nowISO())
}

// ============================================================================
// POS TRANSACTION + POPULATED TRANSACTION LINES FOR RESTAURANT ORDERS
// ============================================================================

func createOfflinePosTransactionForOrder(
	db *sql.DB,
	orderID int64,
	payload map[string]interface{},
) (int64, map[string]interface{}, error) {
	order, err := loadOfflineRestaurantOrder(db, orderID)
	if err != nil {
		return 0, nil, fmt.Errorf("order not found: %v", err)
	}

	storeID, _ := mapInt64(order, "store_id")
	orderNumber := mapString(order, "order_number")
	totalAmt, _ := mapFloat64(order, "total_amount")
	subtotalAmt, _ := mapFloat64(order, "subtotal")
	discountAmt, _ := mapFloat64(order, "discount_amount")
	taxAmt, _ := mapFloat64(order, "tax_amount")

	// Resolve amount_paid & change_given
	amountPaid, hasPaid := mapFloat64(payload, "amount_paid", "amountPaid")
	if !hasPaid {
		existingPaid, _ := mapFloat64(order, "amount_paid")
		if existingPaid > 0 {
			amountPaid = existingPaid
		} else {
			amountPaid = totalAmt
		}
	}
	if amountPaid < 0 {
		return 0, nil, fmt.Errorf("amount_paid cannot be negative")
	}
	if round2(amountPaid)+0.009 < round2(totalAmt) {
		return 0, nil, fmt.Errorf("insufficient payment: amount_paid (%.2f) is less than total_amount (%.2f)", amountPaid, totalAmt)
	}
	changeGiven := 0.0
	if amountPaid > totalAmt {
		changeGiven = round2(amountPaid - totalAmt)
	}
	netPaid := round2(amountPaid - changeGiven)

	// Resolve cashier, session, terminal
	cashierID, okCashier := mapInt64(payload, "cashier_id", "cashierId")
	if !okCashier || cashierID <= 0 {
		cashierID, okCashier = mapInt64(order, "cashier_id")
	}
	sessionID, okSession := mapInt64(payload, "cashier_session_id", "cashierSessionId", "session_id")
	if !okSession || sessionID <= 0 {
		sessionID, okSession = mapInt64(order, "cashier_session_id")
	}
	terminalID, okTerm := mapInt64(payload, "pos_terminal_id", "posTerminalId")
	if !okTerm || terminalID <= 0 {
		terminalID, okTerm = mapInt64(order, "pos_terminal_id")
	}

	if !okSession || sessionID <= 0 {
		var openSessID, openCashierID, openTermID int64
		qErr := db.QueryRow(`
			SELECT id, COALESCE(cashier_id, 1), COALESCE(pos_terminal_id, 1)
			FROM cashier_sessions
			WHERE status = 'open'
			ORDER BY id DESC LIMIT 1
		`).Scan(&openSessID, &openCashierID, &openTermID)
		if qErr == nil && openSessID > 0 {
			sessionID = openSessID
			if !okCashier || cashierID <= 0 {
				cashierID = openCashierID
			}
			if !okTerm || terminalID <= 0 {
				terminalID = openTermID
			}
		} else {
			sessionID = 1
		}
	}
	if cashierID <= 0 {
		cashierID = 1
	}

	paymentMethod := strings.ToLower(strings.TrimSpace(mapString(payload, "payment_method", "paymentMethod")))
	if paymentMethod == "" {
		paymentMethod = "cash"
	}
	paymentGateway := mapString(payload, "payment_gateway", "paymentGateway")
	referenceNumber := mapString(payload, "reference_number", "referenceNumber")

	txnNumber := "TXN-" + orderNumber
	if orderNumber == "" {
		txnNumber = generateOfflineRef("TXN-RORD")
	}
	// Avoid unique constraint collision if retrying
	var existingTxnCount int
	_ = db.QueryRow(`SELECT COUNT(*) FROM pos_transactions WHERE transaction_number = ?`, txnNumber).Scan(&existingTxnCount)
	if existingTxnCount > 0 {
		txnNumber = fmt.Sprintf("%s-%d", txnNumber, time.Now().Unix()%10000)
	}

	txnMeta := parseJSONObject(jsonStringOrDefault(order["metadata"], "{}"))
	if extraMeta, ok := payload["metadata"].(map[string]interface{}); ok {
		for k, v := range extraMeta {
			txnMeta[k] = v
		}
	}
	txnMeta["restaurant_order_id"] = orderID
	txnMeta["order_number"] = orderNumber
	txnMeta["order_type"] = order["order_type"]
	txnMeta["order_source"] = order["order_source"]
	if order["source_cart_id"] != nil {
		txnMeta["source_cart_id"] = order["source_cart_id"]
	}
	if cn := mapString(order, "customer_name"); cn != "" {
		txnMeta["customer_name"] = cn
	}
	txnMetaBytes, _ := json.Marshal(txnMeta)
	now := nowISO()

	custID, okCust := mapInt64(order, "customer_id")

	res, err := db.Exec(`
		INSERT INTO pos_transactions (
			store_id, cashier_id, cashier_session_id, customer_id, pos_terminal_id,
			transaction_number, transaction_date, transaction_type,
			subtotal, discount_amount, tax_amount, total_amount, total_cost,
			amount_paid, change_given, status, metadata, created_at, updated_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, 'restaurant_sale', ?, ?, ?, ?, 0, ?, ?, 'completed', ?, ?, ?)
	`,
		storeID, cashierID, sessionID, nullableInt64(custID, okCust), nullableInt64(terminalID, okTerm && terminalID > 0),
		txnNumber, now,
		round2(subtotalAmt), round2(discountAmt), round2(taxAmt), round2(totalAmt),
		round2(amountPaid), round2(changeGiven), string(txnMetaBytes), now, now,
	)
	if err != nil {
		return 0, nil, fmt.Errorf("failed to create pos_transaction: %v", err)
	}
	txnID, _ := res.LastInsertId()

	// Populate pos_transaction_lines automatically for EVERY ordered restaurant item (Message #3)
	orderItems, _ := loadOfflineRestaurantOrderItems(db, orderID)
	totalCost := 0.0
	for idx, it := range orderItems {
		lineNum, okLN := mapInt64(it, "line_number")
		if !okLN || lineNum <= 0 {
			lineNum = int64(idx + 1)
		}
		menuItemID, _ := mapInt64(it, "menu_item_id")
		menuItemName := mapString(it, "menu_item_name", "name")
		qty, _ := mapFloat64(it, "quantity")
		unitPrice, _ := mapFloat64(it, "unit_price")
		discAmt, _ := mapFloat64(it, "discount_amount")
		lineTax, _ := mapFloat64(it, "tax_amount")
		lineSub, _ := mapFloat64(it, "subtotal")
		lineTot, _ := mapFloat64(it, "line_total")
		costPrice, _ := mapFloat64(it, "_cost_price")
		totalCost += costPrice * qty

		lineMeta := map[string]interface{}{}
		if existingMeta, ok := it["metadata"].(map[string]interface{}); ok {
			for k, v := range existingMeta {
				lineMeta[k] = v
			}
		}
		lineMeta["menu_item_id"] = menuItemID
		lineMeta["menu_item_name"] = menuItemName
		lineMeta["product_name"] = menuItemName
		if mods, ok := it["modifiers_snapshot"]; ok {
			lineMeta["modifiers"] = mods
		} else {
			lineMeta["modifiers"] = []interface{}{}
		}
		if combos, ok := it["combo_components_snapshot"].([]interface{}); ok && len(combos) > 0 {
			lineMeta["combo_components"] = combos
		}
		if notes := mapString(it, "notes"); notes != "" {
			lineMeta["notes"] = notes
		}
		lineMetaBytes, _ := json.Marshal(lineMeta)

		var prodIDArg interface{} = nil
		if pid, ok := mapInt64(it, "_product_id"); ok && pid > 0 {
			prodIDArg = pid
		}
		var prodVarArg interface{} = nil
		if pvid, ok := mapInt64(it, "_product_variant_id"); ok && pvid > 0 {
			prodVarArg = pvid
		}

		lineRes, lineErr := db.Exec(`
			INSERT INTO pos_transaction_lines (
				transaction_id, line_number, product_id, product_variant_id,
				quantity, unit_price, discount_amount, tax_amount,
				subtotal, line_total, cost_price, metadata, created_at, updated_at
			) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
		`,
			txnID, lineNum, prodIDArg, prodVarArg,
			qty, unitPrice, round2(discAmt), round2(lineTax),
			round2(lineSub), round2(lineTot), round2(costPrice), string(lineMetaBytes), now, now,
		)
		if lineErr != nil {
			return 0, nil, fmt.Errorf("failed to insert pos_transaction_line %d: %v", lineNum, lineErr)
		}
		lineID, _ := lineRes.LastInsertId()
		_ = EnqueueOutboxRecord(db, "pos_transaction_lines", strconv.FormatInt(lineID, 10), "INSERT", map[string]interface{}{
			"id":              lineID,
			"transaction_id":  txnID,
			"line_number":     lineNum,
			"product_id":      prodIDArg,
			"quantity":        qty,
			"unit_price":      unitPrice,
			"discount_amount": round2(discAmt),
			"tax_amount":      round2(lineTax),
			"subtotal":        round2(lineSub),
			"line_total":      round2(lineTot),
			"metadata":        lineMeta,
		}, 12, txnNumber)
	}

	if totalCost > 0 {
		_, _ = db.Exec(`UPDATE pos_transactions SET total_cost = ? WHERE id = ?`, round2(totalCost), txnID)
	}

	// Insert pos_payments record
	payRef := referenceNumber
	if payRef == "" {
		payRef = txnNumber
	}
	payRes, _ := db.Exec(`
		INSERT INTO pos_payments (
			transaction_id, payment_method, payment_gateway, amount,
			payment_reference, reference_number, status, payment_date, metadata, created_at, updated_at
		) VALUES (?, ?, ?, ?, ?, ?, 'completed', ?, '{}', ?, ?)
	`, txnID, paymentMethod, nullableStr(paymentGateway), netPaid, payRef, nullableStr(referenceNumber), now, now, now)
	if payRes != nil {
		payID, _ := payRes.LastInsertId()
		_ = EnqueueOutboxRecord(db, "pos_payments", strconv.FormatInt(payID, 10), "INSERT", map[string]interface{}{
			"id":                payID,
			"transaction_id":    txnID,
			"payment_method":    paymentMethod,
			"payment_gateway":   paymentGateway,
			"amount":            netPaid,
			"payment_reference": payRef,
			"reference_number":  referenceNumber,
			"status":            "completed",
		}, 11, txnNumber)
	}

	// Update cashier session expected_balance if cash
	if paymentMethod == "cash" && sessionID > 0 {
		_, _ = db.Exec(`
			UPDATE cashier_sessions
			SET expected_balance = COALESCE(expected_balance, COALESCE(opening_balance, 0)) + ?,
			    updated_at = ?
			WHERE id = ?
		`, netPaid, now, sessionID)
	}

	// Link POS transaction & update payment_status = 'paid' ONLY — STRICTLY PRESERVING order.status (Message #2)
	_, err = db.Exec(`
		UPDATE restaurant_orders
		SET pos_transaction_id = ?,
		    payment_status = 'paid',
		    amount_paid = ?,
		    change_given = ?,
		    paid_at = COALESCE(paid_at, ?),
		    updated_at = ?
		WHERE id = ?
	`, txnID, round2(amountPaid), round2(changeGiven), now, now, orderID)
	if err != nil {
		return 0, nil, fmt.Errorf("failed to link restaurant order to pos transaction: %v", err)
	}

	// Enqueue outbox records for sync (pos_transactions must precede restaurant_orders because
	// restaurant_orders.pos_transaction_id references pos_transactions.id on Cloud PostgreSQL)
	txnOutboxPayload := map[string]interface{}{
		"id":                 txnID,
		"store_id":           storeID,
		"cashier_id":         cashierID,
		"cashier_session_id": sessionID,
		"customer_id":        nullableInt64(custID, okCust),
		"pos_terminal_id":    nullableInt64(terminalID, okTerm && terminalID > 0),
		"transaction_number": txnNumber,
		"transaction_date":   now,
		"transaction_type":   "restaurant_sale",
		"subtotal":           round2(subtotalAmt),
		"discount_amount":    round2(discountAmt),
		"tax_amount":         round2(taxAmt),
		"total_amount":       round2(totalAmt),
		"total_cost":         round2(totalCost),
		"amount_paid":        round2(amountPaid),
		"change_given":       round2(changeGiven),
		"status":             "completed",
		"metadata":           txnMeta,
		"created_at":         now,
		"updated_at":         now,
	}
	_ = EnqueueOutboxRecord(db, "pos_transactions", strconv.FormatInt(txnID, 10), "INSERT", txnOutboxPayload, 22, txnNumber)

	updatedOrder, _ := loadOfflineRestaurantOrder(db, orderID)
	_ = EnqueueOutboxRecord(db, "restaurant_orders", strconv.FormatInt(orderID, 10), "UPDATE", updatedOrder, 18, orderNumber)

	return txnID, updatedOrder, nil
}

// ============================================================================
// DISPATCHER: RESTAURANT & CAFE OFFLINE HANDLERS
// ============================================================================

func handleRestaurantOfflineAction(db *sql.DB, action string, payload map[string]interface{}) (map[string]interface{}, bool) {
	ensureRestaurantSQLiteSchema(db)
	if payload == nil {
		payload = map[string]interface{}{}
	}

	switch action {
	// ------------------------------------------------------------------------
	// 1. POST /api/restaurant/carts/new (Create Restaurant Cart)
	// ------------------------------------------------------------------------
	case "createNewCart", "createCart", "createRestaurantCart", "createNewRestaurantCart":
		storeID, okStore := mapInt64(payload, "store_id", "storeId")
		if !okStore || storeID <= 0 {
			return offlineErr(400, "valid store_id is required"), true
		}
		reqOrgID, okReqOrg := mapInt64(payload, "organization_id", "org_id", "orgId")
		orgID, okOrg := resolveStoreOrgID(db, storeID, reqOrgID, okReqOrg)

		cartID := mapString(payload, "id", "cart_id", "cartId")
		if cartID == "" {
			cartID = uuid.New().String()
		}
		cartNumber := mapString(payload, "cart_number", "cartNumber")
		if cartNumber == "" {
			cartNumber = generateOfflineRef("RCART")
		}
		orderType := mapString(payload, "order_type", "orderType")
		if orderType == "" {
			orderType = "dine_in"
		}
		cartStatus := mapString(payload, "cart_status", "cartStatus")
		if cartStatus == "" {
			cartStatus = "active"
		}
		channel := mapString(payload, "channel")
		if channel == "" {
			channel = "pos"
		}

		tableID, okTable := mapInt64(payload, "table_id", "tableId")
		custID, okCust := mapInt64(payload, "customer_id", "customerId")
		createdBy, okCreatedBy := mapInt64(payload, "created_by_user_id", "createdByUserId", "user_id")
		cashierID, okCashier := mapInt64(payload, "cashier_id", "cashierId")
		posTermID, okTerm := mapInt64(payload, "pos_terminal_id", "posTerminalId")
		now := nowISO()

		_, err := db.Exec(`
			INSERT INTO restaurant_carts (
				id, cart_number, organization_id, store_id, table_id, order_type,
				customer_id, guest_identifier, guest_name, guest_email, guest_phone,
				cart_status, channel, payment_method, payment_gateway, device_info,
				created_by_user_id, cashier_id, pos_terminal_id, kiosk_session_id,
				coupon_code, discount_code, delivery_address, notes, metadata,
				last_activity_at, created_at, updated_at
			) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
		`,
			cartID, cartNumber, nullableExistingFK(db, "organizations", orgID, okOrg), storeID, nullableExistingFK(db, "restaurant_tables", tableID, okTable), orderType,
			nullableExistingFK(db, "customers", custID, okCust), nullableStr(mapString(payload, "guest_identifier")),
			nullableStr(mapString(payload, "guest_name")), nullableStr(mapString(payload, "guest_email")),
			nullableStr(mapString(payload, "guest_phone")), cartStatus, channel,
			nullableStr(mapString(payload, "payment_method")), nullableStr(mapString(payload, "payment_gateway")),
			jsonStringOrDefault(payload["device_info"], "{}"),
			nullableExistingFK(db, "users", createdBy, okCreatedBy), nullableExistingFK(db, "cashiers", cashierID, okCashier),
			nullableExistingFK(db, "pos_terminals", posTermID, okTerm), nullableStr(mapString(payload, "kiosk_session_id")),
			nullableStr(mapString(payload, "coupon_code")), nullableStr(mapString(payload, "discount_code")),
			jsonStringOrDefault(payload["delivery_address"], "{}"),
			nullableStr(mapString(payload, "notes")), jsonStringOrDefault(payload["metadata"], "{}"),
			now, now, now,
		)
		if err != nil {
			return offlineErr(500, "failed to create restaurant cart: "+err.Error()), true
		}

		// Insert any initial items
		if rawItems, ok := payload["items"].([]interface{}); ok {
			for _, ri := range rawItems {
				im, ok := ri.(map[string]interface{})
				if !ok {
					continue
				}
				resolved, rErr := resolveOfflineMenuItemLine(db, im)
				if rErr != nil {
					_, _ = db.Exec(`DELETE FROM restaurant_carts WHERE id = ?`, cartID)
					return offlineErr(400, rErr.Error()), true
				}
				if _, insErr := insertOrMergeOfflineCartItem(db, cartID, orgID, resolved); insErr != nil {
					_, _ = db.Exec(`DELETE FROM restaurant_carts WHERE id = ?`, cartID)
					return offlineErr(500, insErr.Error()), true
				}
			}
		}

		_ = recalculateOfflineRestaurantCartTotals(db, cartID)

		// Apply coupon if supplied on create
		if couponCode := mapString(payload, "coupon_code", "couponCode"); couponCode != "" {
			if _, cErr := applyOfflineCouponToCart(db, cartID, couponCode, mapString(payload, "discount_code", "discountCode")); cErr != nil {
				return offlineErr(400, cErr.Error()), true
			}
		}

		cart, _ := loadOfflineRestaurantCart(db, cartID)
		items, _ := loadOfflineRestaurantCartItems(db, cartID)
		return offlineOK(201, "cart created successfully", map[string]interface{}{
			"cart":  cart,
			"items": items,
		}), true

	// ------------------------------------------------------------------------
	// 2. POST /api/restaurant/carts/:id/items & /carts/add (Add Item to Cart)
	// ------------------------------------------------------------------------
	case "addCartItem", "addToCart", "addToRestaurantCart", "addItemToRestaurantCart":
		cartID := mapString(payload, "cart_id", "cartId", "id")
		var orgID int64 = 1

		if cartID == "" {
			// Auto-create cart if cart_id omitted (mirrors /api/restaurant/carts/add)
			createResp, _ := handleRestaurantOfflineAction(db, "createNewCart", map[string]interface{}{
				"store_id":           payload["store_id"],
				"organization_id":    payload["organization_id"],
				"table_id":           payload["table_id"],
				"order_type":         payload["order_type"],
				"customer_id":        payload["customer_id"],
				"guest_identifier":   payload["guest_identifier"],
				"guest_name":         payload["guest_name"],
				"guest_email":        payload["guest_email"],
				"guest_phone":        payload["guest_phone"],
				"channel":            payload["channel"],
				"cashier_id":         payload["cashier_id"],
				"pos_terminal_id":    payload["pos_terminal_id"],
				"created_by_user_id": payload["created_by_user_id"],
			})
			if createResp["success"] != true {
				return createResp, true
			}
			if d, ok := createResp["data"].(map[string]interface{}); ok {
				if cMap, ok := d["cart"].(map[string]interface{}); ok {
					cartID = mapString(cMap, "id")
				}
			}
		}

		var cartStatus string
		var existingCoupon, existingDiscCode sql.NullString
		var cartOrgID sql.NullInt64
		if err := db.QueryRow(`SELECT cart_status, organization_id, coupon_code, discount_code FROM restaurant_carts WHERE id = ? LIMIT 1`, cartID).Scan(&cartStatus, &cartOrgID, &existingCoupon, &existingDiscCode); err != nil {
			return offlineErr(404, "restaurant cart not found"), true
		}
		if cartStatus != "active" && cartStatus != "draft" {
			return offlineErr(400, fmt.Sprintf("cannot modify cart with status '%s'", cartStatus)), true
		}
		if cartOrgID.Valid && cartOrgID.Int64 > 0 {
			orgID = cartOrgID.Int64
		}

		resolved, rErr := resolveOfflineMenuItemLine(db, payload)
		if rErr != nil {
			return offlineErr(400, rErr.Error()), true
		}

		itemID, insErr := insertOrMergeOfflineCartItem(db, cartID, orgID, resolved)
		if insErr != nil {
			return offlineErr(500, "failed to add cart item: "+insErr.Error()), true
		}

		_ = recalculateOfflineRestaurantCartTotals(db, cartID)
		if existingCoupon.Valid && strings.TrimSpace(existingCoupon.String) != "" {
			_, _ = applyOfflineCouponToCart(db, cartID, existingCoupon.String, nullStringOrEmpty(existingDiscCode))
		}

		cart, _ := loadOfflineRestaurantCart(db, cartID)
		items, _ := loadOfflineRestaurantCartItems(db, cartID)
		var addedItem map[string]interface{}
		for _, it := range items {
			if mapString(it, "id") == itemID {
				addedItem = it
				break
			}
		}
		return offlineOK(200, "item added to cart successfully", map[string]interface{}{
			"cart":  cart,
			"item":  addedItem,
			"items": items,
		}), true

	// ------------------------------------------------------------------------
	// 3. GET /api/restaurant/carts/:id
	// ------------------------------------------------------------------------
	case "getCart", "getRestaurantCart":
		cartID := mapString(payload, "cart_id", "cartId", "id")
		if cartID == "" {
			return offlineErr(400, "cart_id is required"), true
		}
		cart, err := loadOfflineRestaurantCart(db, cartID)
		if err != nil {
			return offlineErr(404, "restaurant cart not found"), true
		}
		items, _ := loadOfflineRestaurantCartItems(db, cartID)
		return offlineOK(200, "cart fetched successfully", map[string]interface{}{
			"cart":  cart,
			"items": items,
		}), true

	// ------------------------------------------------------------------------
	// 4. GET /api/restaurant/carts (Active cart by store + table/customer/guest)
	// ------------------------------------------------------------------------
	case "getActiveCart", "getActiveRestaurantCart":
		storeID, _ := mapInt64(payload, "store_id", "storeId")
		tableID, hasTable := mapInt64(payload, "table_id", "tableId")
		custID, hasCust := mapInt64(payload, "customer_id", "customerId")
		guestID := mapString(payload, "guest_identifier")

		var cartID string
		var err error
		if hasTable && tableID > 0 {
			err = db.QueryRow(`SELECT id FROM restaurant_carts WHERE store_id = ? AND table_id = ? AND cart_status = 'active' ORDER BY last_activity_at DESC LIMIT 1`, storeID, tableID).Scan(&cartID)
		} else if hasCust && custID > 0 {
			err = db.QueryRow(`SELECT id FROM restaurant_carts WHERE store_id = ? AND customer_id = ? AND cart_status = 'active' ORDER BY last_activity_at DESC LIMIT 1`, storeID, custID).Scan(&cartID)
		} else if guestID != "" {
			err = db.QueryRow(`SELECT id FROM restaurant_carts WHERE store_id = ? AND guest_identifier = ? AND cart_status = 'active' ORDER BY last_activity_at DESC LIMIT 1`, storeID, guestID).Scan(&cartID)
		} else {
			return offlineErr(400, "table_id, customer_id, or guest_identifier is required"), true
		}
		if err != nil || cartID == "" {
			return offlineErr(404, "active restaurant cart not found"), true
		}
		cart, _ := loadOfflineRestaurantCart(db, cartID)
		items, _ := loadOfflineRestaurantCartItems(db, cartID)
		return offlineOK(200, "active cart fetched", map[string]interface{}{
			"cart":  cart,
			"items": items,
		}), true

	// ------------------------------------------------------------------------
	// 5. GET /api/restaurant/carts/active & /carts/drafts
	// ------------------------------------------------------------------------
	case "listActiveCarts", "listActiveRestaurantCarts":
		storeID, _ := mapInt64(payload, "store_id", "storeId")
		rows, err := db.Query(`
			SELECT id FROM restaurant_carts
			WHERE (store_id = ? OR ? = 0) AND cart_status IN ('active', 'draft')
			ORDER BY last_activity_at DESC LIMIT 50
		`, storeID, storeID)
		if err != nil {
			return offlineErr(500, err.Error()), true
		}
		defer rows.Close()
		out := make([]map[string]interface{}, 0)
		for rows.Next() {
			var cid string
			if err := rows.Scan(&cid); err == nil {
				if cMap, err := loadOfflineRestaurantCart(db, cid); err == nil {
					out = append(out, cMap)
				}
			}
		}
		return offlineOK(200, "active carts fetched", out), true

	// ------------------------------------------------------------------------
	// 6. PUT /api/restaurant/cart-items/:item_id
	// ------------------------------------------------------------------------
	case "updateCartItem", "updateRestaurantCartItem", "updateCartItemQuantity":
		itemID := mapString(payload, "item_id", "itemId", "id")
		if itemID == "" {
			return offlineErr(400, "item_id is required"), true
		}
		var cartID string
		var menuItemID int64
		var curQty, curUnit, curMod, curCombo, curDisc, curRate float64
		var curTaxCat sql.NullInt64
		var curModSnap, curComboSnap, curCust, curNotes, curMeta sql.NullString
		err := db.QueryRow(`
			SELECT cart_id, menu_item_id, quantity, unit_price, modifiers_total, combo_total,
			       discount_amount, tax_category_id, tax_rate, modifiers_snapshot,
			       combo_components_snapshot, customization_details, notes, metadata
			FROM restaurant_cart_items WHERE id = ? LIMIT 1
		`, itemID).Scan(
			&cartID, &menuItemID, &curQty, &curUnit, &curMod, &curCombo,
			&curDisc, &curTaxCat, &curRate, &curModSnap, &curComboSnap, &curCust, &curNotes, &curMeta,
		)
		if err != nil {
			return offlineErr(404, "cart item not found"), true
		}

		newQty, hasQty := mapFloat64(payload, "quantity", "qty")
		if hasQty && newQty <= 0 {
			return handleRemoveOfflineCartItem(db, itemID, cartID), true
		}
		if !hasQty {
			newQty = curQty
		}

		var existingCoupon, existingDiscCode sql.NullString
		_ = db.QueryRow(`SELECT coupon_code, discount_code FROM restaurant_carts WHERE id = ?`, cartID).Scan(&existingCoupon, &existingDiscCode)

		taxInc := false
		if curTaxCat.Valid && curTaxCat.Int64 > 0 {
			var incInt int
			_ = db.QueryRow(`SELECT COALESCE(is_inclusive, 0) FROM tax_categories WHERE id = ?`, curTaxCat.Int64).Scan(&incInt)
			taxInc = incInt != 0
		}

		// Reset coupon discount before recalculating so coupon prorates freshly
		meta := parseJSONObject(nullStringOrEmpty(curMeta))
		couponDisc, _ := mapFloat64(meta, "coupon_discount_amount")
		baseDisc := round2(math.Max(0, curDisc-couponDisc))
		if explicitDisc, ok := mapFloat64(payload, "discount_amount"); ok {
			baseDisc = round2(explicitDisc)
		}
		delete(meta, "applied_coupon_code")
		delete(meta, "coupon_discount_amount")

		taxAmt, _, lineTotal := computeOfflineLineTotals(newQty, curUnit, curMod, curCombo, baseDisc, curRate, taxInc)
		metaBytes, _ := json.Marshal(meta)
		notesVal := nullStringOrEmpty(curNotes)
		if n := mapString(payload, "notes"); n != "" {
			notesVal = n
		}
		now := nowISO()
		_, err = db.Exec(`
			UPDATE restaurant_cart_items
			SET quantity = ?, discount_amount = ?, tax_amount = ?, line_total = ?,
			    notes = ?, metadata = ?, updated_at = ?
			WHERE id = ?
		`, newQty, baseDisc, taxAmt, lineTotal, nullableStr(notesVal), string(metaBytes), now, itemID)
		if err != nil {
			return offlineErr(500, err.Error()), true
		}

		_ = recalculateOfflineRestaurantCartTotals(db, cartID)
		if existingCoupon.Valid && strings.TrimSpace(existingCoupon.String) != "" {
			_, _ = applyOfflineCouponToCart(db, cartID, existingCoupon.String, nullStringOrEmpty(existingDiscCode))
		}

		cart, _ := loadOfflineRestaurantCart(db, cartID)
		items, _ := loadOfflineRestaurantCartItems(db, cartID)
		return offlineOK(200, "cart item updated successfully", map[string]interface{}{
			"cart":  cart,
			"items": items,
		}), true

	// ------------------------------------------------------------------------
	// 7. DELETE /api/restaurant/cart-items/:item_id
	// ------------------------------------------------------------------------
	case "removeCartItem", "removeRestaurantCartItem", "deleteCartItem":
		itemID := mapString(payload, "item_id", "itemId", "id")
		if itemID == "" {
			return offlineErr(400, "item_id is required"), true
		}
		var cartID string
		if err := db.QueryRow(`SELECT cart_id FROM restaurant_cart_items WHERE id = ? LIMIT 1`, itemID).Scan(&cartID); err != nil {
			return offlineErr(404, "cart item not found"), true
		}
		return handleRemoveOfflineCartItem(db, itemID, cartID), true

	// ------------------------------------------------------------------------
	// 8. DELETE /api/restaurant/carts/:id/items & DELETE /carts/:id
	// ------------------------------------------------------------------------
	case "clearCart", "clearRestaurantCart":
		cartID := mapString(payload, "cart_id", "cartId", "id")
		if cartID == "" {
			return offlineErr(400, "cart_id is required"), true
		}
		_, _ = db.Exec(`DELETE FROM restaurant_cart_items WHERE cart_id = ?`, cartID)
		_, _ = db.Exec(`UPDATE restaurant_carts SET coupon_code = NULL, discount_code = NULL WHERE id = ?`, cartID)
		_ = recalculateOfflineRestaurantCartTotals(db, cartID)
		cart, _ := loadOfflineRestaurantCart(db, cartID)
		return offlineOK(200, "cart cleared successfully", map[string]interface{}{
			"cart":  cart,
			"items": []interface{}{},
		}), true

	case "deleteCart", "deleteRestaurantCart":
		cartID := mapString(payload, "cart_id", "cartId", "id")
		if cartID == "" {
			return offlineErr(400, "cart_id is required"), true
		}
		_, _ = db.Exec(`DELETE FROM restaurant_cart_items WHERE cart_id = ?`, cartID)
		_, _ = db.Exec(`DELETE FROM restaurant_carts WHERE id = ?`, cartID)
		return offlineOK(200, "cart deleted successfully", nil), true

	case "updateCart", "updateRestaurantCart":
		cartID := mapString(payload, "cart_id", "cartId", "id")
		if cartID == "" {
			return offlineErr(400, "cart_id is required"), true
		}
		now := nowISO()
		if tid, ok := mapInt64(payload, "table_id", "tableId"); ok {
			_, _ = db.Exec(`UPDATE restaurant_carts SET table_id = ?, updated_at = ? WHERE id = ?`, nullableInt64(tid, tid > 0), now, cartID)
		}
		if cid, ok := mapInt64(payload, "customer_id", "customerId"); ok {
			_, _ = db.Exec(`UPDATE restaurant_carts SET customer_id = ?, updated_at = ? WHERE id = ?`, nullableInt64(cid, cid > 0), now, cartID)
		}
		if ot := mapString(payload, "order_type", "orderType"); ot != "" {
			_, _ = db.Exec(`UPDATE restaurant_carts SET order_type = ?, updated_at = ? WHERE id = ?`, ot, now, cartID)
		}
		if gn := mapString(payload, "guest_name"); gn != "" {
			_, _ = db.Exec(`UPDATE restaurant_carts SET guest_name = ?, updated_at = ? WHERE id = ?`, gn, now, cartID)
		}
		if gp := mapString(payload, "guest_phone"); gp != "" {
			_, _ = db.Exec(`UPDATE restaurant_carts SET guest_phone = ?, updated_at = ? WHERE id = ?`, gp, now, cartID)
		}
		if ge := mapString(payload, "guest_email"); ge != "" {
			_, _ = db.Exec(`UPDATE restaurant_carts SET guest_email = ?, updated_at = ? WHERE id = ?`, ge, now, cartID)
		}
		if notes := mapString(payload, "notes"); notes != "" {
			_, _ = db.Exec(`UPDATE restaurant_carts SET notes = ?, updated_at = ? WHERE id = ?`, notes, now, cartID)
		}
		cart, err := loadOfflineRestaurantCart(db, cartID)
		if err != nil {
			return offlineErr(404, "restaurant cart not found"), true
		}
		items, _ := loadOfflineRestaurantCartItems(db, cartID)
		return offlineOK(200, "cart updated successfully", map[string]interface{}{"cart": cart, "items": items}), true

	case "assignCartTable", "assignRestaurantCartTable":
		cartID := mapString(payload, "cart_id", "cartId", "id")
		if cartID == "" {
			return offlineErr(400, "cart_id is required"), true
		}
		tid, hasTid := mapInt64(payload, "table_id", "tableId")
		now := nowISO()
		_, _ = db.Exec(`UPDATE restaurant_carts SET table_id = ?, last_activity_at = ?, updated_at = ? WHERE id = ?`, nullableInt64(tid, hasTid && tid > 0), now, now, cartID)
		cart, err := loadOfflineRestaurantCart(db, cartID)
		if err != nil {
			return offlineErr(404, "restaurant cart not found"), true
		}
		items, _ := loadOfflineRestaurantCartItems(db, cartID)
		return offlineOK(200, "table assigned to cart", map[string]interface{}{"cart": cart, "items": items}), true

	case "holdCart", "holdRestaurantCart":
		cartID := mapString(payload, "cart_id", "cartId", "id")
		now := nowISO()
		_, _ = db.Exec(`UPDATE restaurant_carts SET cart_status = 'draft', last_activity_at = ?, updated_at = ? WHERE id = ?`, now, now, cartID)
		cart, err := loadOfflineRestaurantCart(db, cartID)
		if err != nil {
			return offlineErr(404, "restaurant cart not found"), true
		}
		return offlineOK(200, "cart placed on hold", cart), true

	case "reopenCart", "reopenRestaurantCart":
		cartID := mapString(payload, "cart_id", "cartId", "id")
		now := nowISO()
		_, _ = db.Exec(`UPDATE restaurant_carts SET cart_status = 'active', converted_to_order_id = NULL, converted_at = NULL, last_activity_at = ?, updated_at = ? WHERE id = ?`, now, now, cartID)
		cart, err := loadOfflineRestaurantCart(db, cartID)
		if err != nil {
			return offlineErr(404, "restaurant cart not found"), true
		}
		items, _ := loadOfflineRestaurantCartItems(db, cartID)
		return offlineOK(200, "cart reopened", map[string]interface{}{"cart": cart, "items": items}), true

	// ------------------------------------------------------------------------
	// 9. POST/DELETE /api/restaurant/carts/:id/coupon
	// ------------------------------------------------------------------------
	case "applyCoupon", "applyRestaurantCoupon":
		cartID := mapString(payload, "cart_id", "cartId", "id")
		couponCode := mapString(payload, "coupon_code", "couponCode", "code")
		if cartID == "" || couponCode == "" {
			return offlineErr(400, "cart_id and coupon_code are required"), true
		}
		promo, err := applyOfflineCouponToCart(db, cartID, couponCode, mapString(payload, "discount_code", "discountCode"))
		if err != nil {
			return offlineErr(400, err.Error()), true
		}
		cart, _ := loadOfflineRestaurantCart(db, cartID)
		items, _ := loadOfflineRestaurantCartItems(db, cartID)
		return offlineOK(200, "coupon applied successfully", map[string]interface{}{
			"cart":      cart,
			"items":     items,
			"promotion": map[string]interface{}{"id": promo.ID, "code": promo.Code, "name": promo.Name, "coupon_code": promo.CouponCode},
		}), true

	case "removeCoupon", "removeRestaurantCoupon":
		cartID := mapString(payload, "cart_id", "cartId", "id")
		if cartID == "" {
			return offlineErr(400, "cart_id is required"), true
		}
		if err := clearOfflineCouponFromCartItems(db, cartID); err != nil {
			return offlineErr(500, err.Error()), true
		}
		cart, _ := loadOfflineRestaurantCart(db, cartID)
		items, _ := loadOfflineRestaurantCartItems(db, cartID)
		return offlineOK(200, "coupon removed successfully", map[string]interface{}{
			"cart":  cart,
			"items": items,
		}), true

	// ------------------------------------------------------------------------
	// 10. POST /api/restaurant/carts/:id/checkout (Checkout Cart -> Order)
	// ------------------------------------------------------------------------
	case "checkoutCart", "convertCartToOrder", "convertRestaurantCartToOrder":
		return handleOfflineCheckoutRestaurantCart(db, payload), true

	// ------------------------------------------------------------------------
	// 11. GET /api/restaurant/orders/:order_id (Fetch Order + Items)
	// ------------------------------------------------------------------------
	case "getOrder":
		orderID, ok := mapInt64(payload, "order_id", "orderId", "id")
		if !ok || orderID <= 0 {
			return offlineErr(400, "valid order_id is required"), true
		}
		order, err := loadOfflineRestaurantOrder(db, orderID)
		if err != nil {
			return offlineErr(404, "order not found"), true
		}
		items, _ := loadOfflineRestaurantOrderItems(db, orderID)
		return offlineOK(200, "order fetched successfully", map[string]interface{}{
			"items": stripInternalOrderItemKeys(items),
			"order": order,
		}), true

	// ------------------------------------------------------------------------
	// 12. POST /api/restaurant/orders/:order_id/items (Add Item to Order)
	// ------------------------------------------------------------------------
	case "addOrderItem", "addRestaurantOrderItem":
		return handleOfflineAddRestaurantOrderItem(db, payload), true

	// ------------------------------------------------------------------------
	// 13. POST /api/restaurant/orders/:order_id/settle (Message #2 + #3)
	//     Strictly manages payment WITHOUT altering kitchen order.status!
	//     Automatically populates pos_transactions & pos_transaction_lines!
	// ------------------------------------------------------------------------
	case "settleOrder":
		orderID, ok := mapInt64(payload, "order_id", "orderId", "id")
		if !ok || orderID <= 0 {
			return offlineErr(400, "valid order_id is required"), true
		}
		order, err := loadOfflineRestaurantOrder(db, orderID)
		if err != nil {
			return offlineErr(404, "order not found"), true
		}
		curStatus := strings.ToLower(mapString(order, "status"))
		if curStatus == "voided" || curStatus == "cancelled" {
			return offlineErr(400, "cannot settle a voided or cancelled order"), true
		}

		// If order already linked to a POS transaction, just ensure payment_status='paid' preserving status
		if existingTxnID, hasTxn := mapInt64(order, "pos_transaction_id"); hasTxn && existingTxnID > 0 {
			totalAmt, _ := mapFloat64(order, "total_amount")
			paidAmt, hasPaid := mapFloat64(payload, "amount_paid", "amountPaid")
			if !hasPaid {
				paidAmt = totalAmt
			}
			if round2(paidAmt)+0.009 < round2(totalAmt) {
				return offlineErr(400, "amount_paid is less than total_amount"), true
			}
			changeAmt := round2(math.Max(0, paidAmt-totalAmt))
			now := nowISO()
			_, _ = db.Exec(`
				UPDATE restaurant_orders
				SET payment_status = 'paid', amount_paid = ?, change_given = ?,
				    paid_at = COALESCE(paid_at, ?), updated_at = ?
				WHERE id = ?
			`, round2(paidAmt), changeAmt, now, now, orderID)
			updatedOrder, _ := loadOfflineRestaurantOrder(db, orderID)
			return offlineOK(200, "order settled successfully", map[string]interface{}{
				"order":              updatedOrder,
				"pos_transaction_id": existingTxnID,
				"transaction_id":     existingTxnID,
			}), true
		}

		txnID, updatedOrder, err := createOfflinePosTransactionForOrder(db, orderID, payload)
		if err != nil {
			return offlineErr(400, err.Error()), true
		}
		return offlineOK(200, "order settled successfully", map[string]interface{}{
			"order":              updatedOrder,
			"pos_transaction_id": txnID,
			"transaction_id":     txnID,
		}), true

	// ------------------------------------------------------------------------
	// 14. PATCH /api/restaurant/orders/:order_id/status (Message #2)
	//     Kitchen status progression ONLY — preserves payment_status!
	// ------------------------------------------------------------------------
	case "updateOrderStatus":
		orderID, ok := mapInt64(payload, "order_id", "orderId", "id")
		if !ok || orderID <= 0 {
			return offlineErr(400, "valid order_id is required"), true
		}
		newStatus := strings.ToLower(strings.TrimSpace(mapString(payload, "status")))
		if newStatus == "" {
			return offlineErr(400, "status is required"), true
		}
		if newStatus == "in_preparation" {
			newStatus = "preparing"
		}
		if newStatus == "ready_to_serve" {
			newStatus = "ready"
		}

		order, err := loadOfflineRestaurantOrder(db, orderID)
		if err != nil {
			return offlineErr(404, "order not found"), true
		}
		fromStatus := strings.ToLower(mapString(order, "status"))
		if (fromStatus == "voided" || fromStatus == "cancelled") && fromStatus != newStatus {
			return offlineErr(400, "cannot transition order out of voided or cancelled status"), true
		}

		now := nowISO()
		_, err = db.Exec(`
			UPDATE restaurant_orders
			SET status = ?,
			    confirmed_at = CASE WHEN ? IN ('confirmed', 'preparing') THEN COALESCE(confirmed_at, ?) ELSE confirmed_at END,
			    served_at = CASE WHEN ? = 'served' THEN COALESCE(served_at, ?) ELSE served_at END,
			    updated_at = ?
			WHERE id = ?
		`, newStatus, newStatus, now, newStatus, now, now, orderID)
		if err != nil {
			return offlineErr(500, "failed to update order status: "+err.Error()), true
		}

		// Sync item kitchen status cleanly
		_, _ = db.Exec(`UPDATE restaurant_order_items SET status = ?, updated_at = ? WHERE order_id = ?`, newStatus, now, orderID)

		storeID, _ := mapInt64(order, "store_id")
		changedBy, okUser := mapInt64(payload, "changed_by_user_id", "changedByUserId", "user_id")
		reason := mapString(payload, "reason")
		notes := mapString(payload, "notes")
		recordOfflineOrderStatusHistory(db, orderID, storeID, fromStatus, newStatus, reason, notes, nullableInt64(changedBy, okUser), jsonStringOrDefault(payload["metadata"], "{}"))

		updatedOrder, _ := loadOfflineRestaurantOrder(db, orderID)
		_ = EnqueueOutboxRecord(db, "restaurant_orders", strconv.FormatInt(orderID, 10), "UPDATE", updatedOrder, 15, mapString(order, "order_number"))

		return offlineOK(200, "order status updated successfully", updatedOrder), true

	case "getOrderStatusHistory", "getRestaurantOrderStatusHistory":
		orderID, ok := mapInt64(payload, "order_id", "orderId", "id")
		if !ok || orderID <= 0 {
			return offlineErr(400, "valid order_id is required"), true
		}
		rows, err := db.Query(`
			SELECT h.id, h.restaurant_order_id, h.store_id, h.from_status, h.to_status,
			       h.reason, h.notes, h.changed_by_user_id,
			       COALESCE(u.username, ''), COALESCE(TRIM(COALESCE(u.first_name, '') || ' ' || COALESCE(u.last_name, '')), ''),
			       COALESCE(h.metadata, '{}'), h.changed_at
			FROM restaurant_order_status_history h
			LEFT JOIN users u ON u.id = h.changed_by_user_id
			WHERE h.restaurant_order_id = ?
			ORDER BY h.changed_at ASC, h.id ASC
		`, orderID)
		if err != nil {
			return offlineErr(500, err.Error()), true
		}
		defer rows.Close()
		history := make([]map[string]interface{}, 0)
		for rows.Next() {
			var hid, roid, sid int64
			var fromSt, reason, notes, changedAt sql.NullString
			var changedBy sql.NullInt64
			var toSt, uname, fullName, meta string
			if err := rows.Scan(&hid, &roid, &sid, &fromSt, &toSt, &reason, &notes, &changedBy, &uname, &fullName, &meta, &changedAt); err == nil {
				history = append(history, map[string]interface{}{
					"id":                  hid,
					"restaurant_order_id": roid,
					"store_id":            sid,
					"from_status":         nullStringVal(fromSt),
					"to_status":           toSt,
					"reason":              nullStringOrEmpty(reason),
					"notes":               nullStringOrEmpty(notes),
					"changed_by_user_id":  nullInt64Val(changedBy),
					"changed_by_username": uname,
					"changed_by_name":     fullName,
					"metadata":            parseJSONObject(meta),
					"changed_at":          nullStringVal(changedAt),
				})
			}
		}
		return offlineOK(200, "order status history fetched successfully", history), true

	case "updateOrderPaymentStatus", "updateRestaurantOrderPaymentStatus":
		orderID, ok := mapInt64(payload, "order_id", "orderId", "id")
		if !ok || orderID <= 0 {
			return offlineErr(400, "valid order_id is required"), true
		}
		payStatus := strings.ToLower(strings.TrimSpace(mapString(payload, "payment_status", "paymentStatus")))
		if payStatus == "" {
			return offlineErr(400, "payment_status is required"), true
		}
		now := nowISO()
		amountPaid, hasPaid := mapFloat64(payload, "amount_paid", "amountPaid")
		changeGiven, hasChange := mapFloat64(payload, "change_given", "changeGiven")
		if hasPaid {
			_, _ = db.Exec(`UPDATE restaurant_orders SET amount_paid = ? WHERE id = ?`, round2(amountPaid), orderID)
		}
		if hasChange {
			_, _ = db.Exec(`UPDATE restaurant_orders SET change_given = ? WHERE id = ?`, round2(changeGiven), orderID)
		}
		_, err := db.Exec(`
			UPDATE restaurant_orders
			SET payment_status = ?,
			    paid_at = CASE WHEN ? = 'paid' THEN COALESCE(paid_at, ?) ELSE paid_at END,
			    updated_at = ?
			WHERE id = ?
		`, payStatus, payStatus, now, now, orderID)
		if err != nil {
			return offlineErr(500, err.Error()), true
		}
		updatedOrder, _ := loadOfflineRestaurantOrder(db, orderID)
		return offlineOK(200, "order payment status updated", updatedOrder), true

	// ------------------------------------------------------------------------
	// 15. OFFLINE READ HANDLERS (Tables, Full Menu + Combos, KDS, Orders, Promos)
	// ------------------------------------------------------------------------
	case "listTables":
		return handleOfflineListTables(db, payload), true

	case "freeTable":
		tableID, ok := mapInt64(payload, "table_id", "tableId", "id")
		if !ok || tableID <= 0 {
			return offlineErr(400, "valid table_id is required"), true
		}
		now := nowISO()
		// Mark any paid+served orders on this table as completed if requested
		_, _ = db.Exec(`
			UPDATE restaurant_orders
			SET status = 'completed', updated_at = ?
			WHERE table_id = ? AND payment_status = 'paid' AND status NOT IN ('completed', 'voided', 'cancelled')
		`, now, tableID)
		_, _ = db.Exec(`UPDATE restaurant_tables SET metadata = '{"is_occupied":false,"status":"available"}', updated_at = ? WHERE id = ?`, now, tableID)
		return offlineOK(200, "table freed successfully", map[string]interface{}{"table_id": tableID, "status": "available"}), true

	case "getFullMenu", "getMenu":
		return handleOfflineGetFullMenu(db, payload), true

	case "listComboComponents":
		itemID, ok := mapInt64(payload, "item_id", "menu_item_id", "id")
		if !ok || itemID <= 0 {
			return offlineErr(400, "valid menu_item_id is required"), true
		}
		return offlineOK(200, "combo components fetched", loadOfflineComboComponentsForItem(db, itemID)), true

	case "getKdsOrders":
		return handleOfflineGetKdsOrders(db, payload), true

	case "listOrders", "listStoreOrders", "listBills":
		return handleOfflineListOrders(db, payload), true

	case "listActiveRestaurantPromotions":
		return handleOfflineListPromotions(db, payload), true

	case "getRestaurantPromotionByCode":
		storeID, _ := mapInt64(payload, "store_id", "storeId")
		code := mapString(payload, "code", "coupon_code")
		promo, err := lookupOfflineRestaurantPromotion(db, storeID, code)
		if err != nil {
			return offlineErr(404, err.Error()), true
		}
		return offlineOK(200, "promotion fetched", map[string]interface{}{
			"id":                       promo.ID,
			"code":                     promo.Code,
			"name":                     promo.Name,
			"promotion_type":           promo.PromotionType,
			"applies_to":               promo.AppliesTo,
			"target_menu_item_ids":     promo.TargetMenuItemIDs,
			"target_menu_category_ids": promo.TargetMenuCategoryIDs,
			"min_order_amount":         promo.MinOrderAmount,
			"discount_value":           promo.DiscountValue,
			"coupon_code":              promo.CouponCode,
		}), true
	}

	return nil, false
}

func insertOrMergeOfflineCartItem(db *sql.DB, cartID string, orgID int64, line *offlineResolvedLine) (string, error) {
	// Look for identical line to merge quantity
	var existingID string
	var existingQty, existingDisc float64
	err := db.QueryRow(`
		SELECT id, quantity, COALESCE(discount_amount, 0)
		FROM restaurant_cart_items
		WHERE cart_id = ?
		  AND menu_item_id = ?
		  AND COALESCE(modifiers_snapshot, '[]') = ?
		  AND COALESCE(combo_components_snapshot, '[]') = ?
		  AND COALESCE(notes, '') = ?
		  AND unit_price = ?
		  AND COALESCE(customization_details, '{}') = ?
		LIMIT 1
	`, cartID, line.MenuItemID, line.ModifiersSnapshot, line.ComboComponentsSnapshot, line.Notes, line.UnitPrice, line.CustomizationDetails).Scan(&existingID, &existingQty, &existingDisc)

	now := nowISO()
	if err == nil && existingID != "" {
		mergedQty := existingQty + line.Quantity
		mergedDisc := round2(existingDisc + line.DiscountAmount)
		taxAmt, _, lineTotal := computeOfflineLineTotals(mergedQty, line.UnitPrice, line.ModifiersTotal, line.ComboTotal, mergedDisc, line.TaxRate, line.TaxIsInclusive)
		_, uErr := db.Exec(`
			UPDATE restaurant_cart_items
			SET quantity = ?, discount_amount = ?, tax_amount = ?, line_total = ?, updated_at = ?
			WHERE id = ?
		`, mergedQty, mergedDisc, taxAmt, lineTotal, now, existingID)
		return existingID, uErr
	}

	newID := uuid.New().String()
	var taxCatArg interface{} = nil
	if line.TaxCategoryID.Valid && line.TaxCategoryID.Int64 > 0 {
		taxCatArg = nullableExistingFK(db, "tax_categories", line.TaxCategoryID.Int64, true)
	}
	_, insErr := db.Exec(`
		INSERT INTO restaurant_cart_items (
			id, cart_id, organization_id, menu_item_id, quantity, unit_price,
			modifiers_snapshot, modifiers_total, combo_components_snapshot, combo_total,
			discount_amount, tax_category_id, tax_rate, tax_amount, line_total,
			customization_details, notes, metadata, added_at, updated_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
	`,
		newID, cartID, nullableExistingFK(db, "organizations", orgID, orgID > 0), line.MenuItemID, line.Quantity, line.UnitPrice,
		line.ModifiersSnapshot, line.ModifiersTotal, line.ComboComponentsSnapshot, line.ComboTotal,
		line.DiscountAmount, taxCatArg, line.TaxRate, line.TaxAmount, line.LineTotal,
		line.CustomizationDetails, nullableStr(line.Notes), line.Metadata, now, now,
	)
	return newID, insErr
}

func handleRemoveOfflineCartItem(db *sql.DB, itemID, cartID string) map[string]interface{} {
	var existingCoupon, existingDiscCode sql.NullString
	_ = db.QueryRow(`SELECT coupon_code, discount_code FROM restaurant_carts WHERE id = ?`, cartID).Scan(&existingCoupon, &existingDiscCode)

	_, _ = db.Exec(`DELETE FROM restaurant_cart_items WHERE id = ?`, itemID)
	_ = recalculateOfflineRestaurantCartTotals(db, cartID)

	if existingCoupon.Valid && strings.TrimSpace(existingCoupon.String) != "" {
		// Re-apply coupon if items still remain, else clear coupon
		var count int
		_ = db.QueryRow(`SELECT COUNT(*) FROM restaurant_cart_items WHERE cart_id = ?`, cartID).Scan(&count)
		if count > 0 {
			if _, err := applyOfflineCouponToCart(db, cartID, existingCoupon.String, nullStringOrEmpty(existingDiscCode)); err != nil {
				_ = clearOfflineCouponFromCartItems(db, cartID)
			}
		} else {
			_, _ = db.Exec(`UPDATE restaurant_carts SET coupon_code = NULL, discount_code = NULL WHERE id = ?`, cartID)
		}
	}

	cart, _ := loadOfflineRestaurantCart(db, cartID)
	items, _ := loadOfflineRestaurantCartItems(db, cartID)
	return offlineOK(200, "cart item removed successfully", map[string]interface{}{
		"cart":  cart,
		"items": items,
	})
}

func handleOfflineCheckoutRestaurantCart(db *sql.DB, payload map[string]interface{}) map[string]interface{} {
	cartID := mapString(payload, "cart_id", "cartId", "id")
	if cartID == "" {
		return offlineErr(400, "cart_id is required")
	}

	cart, err := loadOfflineRestaurantCart(db, cartID)
	if err != nil {
		return offlineErr(404, "restaurant cart not found")
	}
	cartStatus := strings.ToLower(mapString(cart, "cart_status"))
	if cartStatus != "active" && cartStatus != "draft" {
		return offlineErr(400, fmt.Sprintf("cart is already '%s' and cannot be checked out", cartStatus))
	}

	// Apply coupon if passed on checkout
	reqCoupon := mapString(payload, "coupon_code", "couponCode")
	reqDiscCode := mapString(payload, "discount_code", "discountCode")
	cartCoupon := mapString(cart, "coupon_code")
	if reqCoupon != "" && !strings.EqualFold(reqCoupon, cartCoupon) {
		if _, cErr := applyOfflineCouponToCart(db, cartID, reqCoupon, reqDiscCode); cErr != nil {
			return offlineErr(400, cErr.Error())
		}
		cart, _ = loadOfflineRestaurantCart(db, cartID)
	} else if reqDiscCode != "" {
		_, _ = db.Exec(`UPDATE restaurant_carts SET discount_code = ? WHERE id = ?`, reqDiscCode, cartID)
		cart["discount_code"] = reqDiscCode
	}

	cartItems, err := loadOfflineRestaurantCartItems(db, cartID)
	if err != nil || len(cartItems) == 0 {
		return offlineErr(400, "cannot checkout an empty cart")
	}

	storeID, _ := mapInt64(cart, "store_id")
	orgID, okOrg := mapInt64(cart, "organization_id")
	tableID, okTable := mapInt64(payload, "table_id", "tableId")
	if !okTable {
		tableID, okTable = mapInt64(cart, "table_id")
	}
	cashierID, okCashier := mapInt64(payload, "cashier_id", "cashierId")
	if !okCashier {
		cashierID, okCashier = mapInt64(cart, "cashier_id")
	}
	cashierSessID, okSess := mapInt64(payload, "cashier_session_id", "cashierSessionId", "session_id")
	custID, okCust := mapInt64(payload, "customer_id", "customerId")
	if !okCust {
		custID, okCust = mapInt64(cart, "customer_id")
	}
	posTermID, okTerm := mapInt64(payload, "pos_terminal_id", "posTerminalId")
	if !okTerm {
		posTermID, okTerm = mapInt64(cart, "pos_terminal_id")
	}
	createdBy, okCreatedBy := mapInt64(payload, "created_by_user_id", "createdByUserId")
	if !okCreatedBy {
		createdBy, okCreatedBy = mapInt64(cart, "created_by_user_id")
	}
	kioskSessID := mapString(payload, "kiosk_session_id")
	if kioskSessID == "" {
		kioskSessID = mapString(cart, "kiosk_session_id")
	}

	orderNumber := mapString(payload, "order_number", "orderNumber")
	if orderNumber == "" {
		orderNumber = generateOfflineRef("RORD")
	}
	orderType := mapString(payload, "order_type", "orderType")
	if orderType == "" {
		orderType = mapString(cart, "order_type")
	}
	if orderType == "" {
		orderType = "dine_in"
	}
	orderSource := mapString(payload, "order_source", "orderSource")
	if orderSource == "" {
		if okTable && tableID > 0 {
			orderSource = "table"
		} else if orderType == "takeaway" {
			orderSource = "takeaway"
		} else {
			orderSource = "counter"
		}
	}

	// Kitchen status: NEVER set to "paid" — default "pending" (Message #1 & #2)
	orderStatus := strings.ToLower(mapString(payload, "status"))
	if orderStatus == "" || orderStatus == "paid" {
		orderStatus = "pending"
	}
	if orderStatus == "in_preparation" {
		orderStatus = "preparing"
	}
	paymentStatus := strings.ToLower(mapString(payload, "payment_status", "paymentStatus"))
	if paymentStatus == "" {
		paymentStatus = "unpaid"
	}

	custName := mapString(payload, "customer_name")
	if custName == "" {
		custName = mapString(cart, "guest_name")
	}
	custEmail := mapString(payload, "customer_email")
	if custEmail == "" {
		custEmail = mapString(cart, "guest_email")
	}
	custPhone := mapString(payload, "customer_phone")
	if custPhone == "" {
		custPhone = mapString(cart, "guest_phone")
	}
	if okCust && custID > 0 && (custName == "" || custEmail == "" || custPhone == "") {
		var dbName, dbEmail, dbPhone sql.NullString
		if db.QueryRow(`SELECT name, email, phone FROM customers WHERE id = ? LIMIT 1`, custID).Scan(&dbName, &dbEmail, &dbPhone) == nil {
			if custName == "" && dbName.Valid {
				custName = dbName.String
			}
			if custEmail == "" && dbEmail.Valid {
				custEmail = dbEmail.String
			}
			if custPhone == "" && dbPhone.Valid {
				custPhone = dbPhone.String
			}
		}
	}

	subtotal, _ := mapFloat64(cart, "subtotal")
	discountAmt, _ := mapFloat64(cart, "discount_amount")
	taxAmt, _ := mapFloat64(cart, "tax_amount")
	totalAmt, _ := mapFloat64(cart, "total_amount")

	couponCode := mapString(cart, "coupon_code")
	discountCode := mapString(cart, "discount_code")
	if reqDiscCode != "" {
		discountCode = reqDiscCode
	}
	notes := mapString(payload, "notes")
	if notes == "" {
		notes = mapString(cart, "notes")
	}
	deliveryAddr := jsonStringOrDefault(payload["delivery_address"], jsonStringOrDefault(cart["delivery_address"], "{}"))
	metaJSON := jsonStringOrDefault(payload["metadata"], jsonStringOrDefault(cart["metadata"], "{}"))
	now := nowISO()

	var confirmedAtArg interface{} = nil
	if orderStatus == "confirmed" || orderStatus == "preparing" {
		confirmedAtArg = now
	}

	res, err := db.Exec(`
		INSERT INTO restaurant_orders (
			organization_id, store_id, table_id, cashier_id, cashier_session_id,
			customer_id, pos_terminal_id, kiosk_session_id, created_by_user_id,
			source_cart_id, order_number, order_source, order_type, status, payment_status,
			customer_name, customer_email, customer_phone, delivery_address,
			subtotal, discount_amount, tax_amount, total_amount, amount_paid, change_given,
			coupon_code, discount_code, notes, ordered_at, confirmed_at, metadata, created_at, updated_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'unpaid', ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?, ?, ?, ?, ?, ?, ?)
	`,
		nullableExistingFK(db, "organizations", orgID, okOrg), storeID, nullableExistingFK(db, "restaurant_tables", tableID, okTable),
		nullableExistingFK(db, "cashiers", cashierID, okCashier), nullableExistingFK(db, "cashier_sessions", cashierSessID, okSess),
		nullableExistingFK(db, "customers", custID, okCust), nullableExistingFK(db, "pos_terminals", posTermID, okTerm),
		nullableStr(kioskSessID), nullableExistingFK(db, "users", createdBy, okCreatedBy),
		cartID, orderNumber, orderSource, orderType, orderStatus,
		nullableStr(custName), nullableStr(custEmail), nullableStr(custPhone), deliveryAddr,
		round2(subtotal), round2(discountAmt), round2(taxAmt), round2(totalAmt),
		nullableStr(couponCode), nullableStr(discountCode), nullableStr(notes),
		now, confirmedAtArg, metaJSON, now, now,
	)
	if err != nil {
		return offlineErr(500, "failed to create restaurant order: "+err.Error())
	}
	orderID, _ := res.LastInsertId()

	// Copy cart items into restaurant_order_items
	for idx, ci := range cartItems {
		lineNum := idx + 1
		menuItemID, _ := mapInt64(ci, "menu_item_id")
		menuItemName := mapString(ci, "menu_item_name", "name")
		qty, _ := mapFloat64(ci, "quantity")
		unitPrice, _ := mapFloat64(ci, "unit_price")
		modTotal, _ := mapFloat64(ci, "modifiers_total")
		comboTotal, _ := mapFloat64(ci, "combo_total")
		disc, _ := mapFloat64(ci, "discount_amount")
		taxCatID, okTaxCat := mapInt64(ci, "tax_category_id")
		taxRate, _ := mapFloat64(ci, "tax_rate")
		taxA, _ := mapFloat64(ci, "tax_amount")
		sub, _ := mapFloat64(ci, "subtotal")
		lt, _ := mapFloat64(ci, "line_total")
		itemNotes := mapString(ci, "notes")
		modJSON := jsonStringOrDefault(ci["modifiers_snapshot"], "[]")
		comboJSON := jsonStringOrDefault(ci["combo_components_snapshot"], "[]")
		itemMetaJSON := jsonStringOrDefault(ci["metadata"], "{}")

		oiRes, oiErr := db.Exec(`
			INSERT INTO restaurant_order_items (
				order_id, menu_item_id, menu_item_name, quantity, unit_price,
				modifiers_snapshot, modifiers_total, combo_components_snapshot, combo_total,
				discount_amount, tax_category_id, tax_rate, tax_amount, subtotal, line_total,
				line_number, notes, status, metadata, created_at, updated_at
			) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
		`,
			orderID, menuItemID, menuItemName, qty, unitPrice,
			modJSON, round2(modTotal), comboJSON, round2(comboTotal),
			round2(disc), nullableInt64(taxCatID, okTaxCat), taxRate, round2(taxA),
			round2(sub), round2(lt), lineNum, nullableStr(itemNotes), orderStatus,
			itemMetaJSON, now, now,
		)
		if oiErr == nil && oiRes != nil {
			oiID, _ := oiRes.LastInsertId()
			_ = EnqueueOutboxRecord(db, "restaurant_order_items", strconv.FormatInt(oiID, 10), "INSERT", map[string]interface{}{
				"id":                        oiID,
				"order_id":                  orderID,
				"menu_item_id":              menuItemID,
				"menu_item_name":            menuItemName,
				"quantity":                  qty,
				"unit_price":                unitPrice,
				"modifiers_snapshot":        parseJSONArray(modJSON),
				"combo_components_snapshot": parseJSONArray(comboJSON),
				"discount_amount":           round2(disc),
				"tax_amount":                round2(taxA),
				"subtotal":                  round2(sub),
				"line_total":                round2(lt),
				"line_number":               lineNum,
				"notes":                     itemNotes,
				"status":                    orderStatus,
			}, 19, orderNumber)
		}
	}

	// Mark cart converted
	_, _ = db.Exec(`
		UPDATE restaurant_carts
		SET cart_status = 'converted', converted_to_order_id = ?, converted_at = ?, last_activity_at = ?, updated_at = ?
		WHERE id = ?
	`, orderID, now, now, now, cartID)

	// Record initial status history
	recordOfflineOrderStatusHistory(db, orderID, storeID, "", orderStatus, "order_created", notes, nullableInt64(createdBy, okCreatedBy), "{}")

	// Increment promotion usage count if coupon used
	if couponCode != "" {
		_, _ = db.Exec(`UPDATE restaurant_promotions SET usage_count = COALESCE(usage_count, 0) + 1 WHERE UPPER(COALESCE(coupon_code, '')) = UPPER(?) OR UPPER(code) = UPPER(?)`, couponCode, couponCode)
	}

	// If paid immediately at checkout, create POS transaction + populated lines while preserving kitchen order.status!
	var posTxnID interface{} = nil
	if paymentStatus == "paid" {
		txnID, _, txnErr := createOfflinePosTransactionForOrder(db, orderID, payload)
		if txnErr != nil {
			return offlineErr(400, txnErr.Error())
		}
		posTxnID = txnID
	}

	order, _ := loadOfflineRestaurantOrder(db, orderID)
	orderItems, _ := loadOfflineRestaurantOrderItems(db, orderID)

	// Enqueue order to sync_queue
	_ = EnqueueOutboxRecord(db, "restaurant_orders", strconv.FormatInt(orderID, 10), "INSERT", order, 20, orderNumber)

	respData := map[string]interface{}{
		"order": order,
		"items": stripInternalOrderItemKeys(orderItems),
	}
	if posTxnID != nil {
		respData["pos_transaction_id"] = posTxnID
		respData["transaction_id"] = posTxnID
	}
	return offlineOK(201, "order created successfully", respData)
}

func handleOfflineAddRestaurantOrderItem(db *sql.DB, payload map[string]interface{}) map[string]interface{} {
	orderID, ok := mapInt64(payload, "order_id", "orderId")
	if !ok || orderID <= 0 {
		return offlineErr(400, "valid order_id is required")
	}
	order, err := loadOfflineRestaurantOrder(db, orderID)
	if err != nil {
		return offlineErr(404, "order not found")
	}
	curStatus := strings.ToLower(mapString(order, "status"))
	if curStatus == "voided" || curStatus == "cancelled" {
		return offlineErr(400, "cannot add items to a voided or cancelled order")
	}
	if strings.EqualFold(mapString(order, "payment_status"), "paid") {
		return offlineErr(400, "cannot add items to an already paid order")
	}

	resolved, rErr := resolveOfflineMenuItemLine(db, payload)
	if rErr != nil {
		return offlineErr(400, rErr.Error())
	}

	var maxLine int64
	_ = db.QueryRow(`SELECT COALESCE(MAX(line_number), 0) FROM restaurant_order_items WHERE order_id = ?`, orderID).Scan(&maxLine)
	lineNum := maxLine + 1
	now := nowISO()

	var taxCatArg interface{} = nil
	if resolved.TaxCategoryID.Valid && resolved.TaxCategoryID.Int64 > 0 {
		taxCatArg = resolved.TaxCategoryID.Int64
	}
	res, err := db.Exec(`
		INSERT INTO restaurant_order_items (
			order_id, menu_item_id, menu_item_name, quantity, unit_price,
			modifiers_snapshot, modifiers_total, combo_components_snapshot, combo_total,
			discount_amount, tax_category_id, tax_rate, tax_amount, subtotal, line_total,
			line_number, notes, status, metadata, created_at, updated_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?)
	`,
		orderID, resolved.MenuItemID, resolved.MenuItemName, resolved.Quantity, resolved.UnitPrice,
		resolved.ModifiersSnapshot, resolved.ModifiersTotal, resolved.ComboComponentsSnapshot, resolved.ComboTotal,
		resolved.DiscountAmount, taxCatArg, resolved.TaxRate, resolved.TaxAmount, resolved.Subtotal, resolved.LineTotal,
		lineNum, nullableStr(resolved.Notes), resolved.Metadata, now, now,
	)
	if err != nil {
		return offlineErr(500, "failed to add item to order: "+err.Error())
	}
	oiID, _ := res.LastInsertId()

	// Recalculate order totals
	var sub, disc, tax, tot float64
	_ = db.QueryRow(`
		SELECT COALESCE(SUM(subtotal), 0), COALESCE(SUM(discount_amount), 0),
		       COALESCE(SUM(tax_amount), 0), COALESCE(SUM(COALESCE(NULLIF(line_total, 0), subtotal + tax_amount)), 0)
		FROM restaurant_order_items WHERE order_id = ?
	`, orderID).Scan(&sub, &disc, &tax, &tot)
	_, _ = db.Exec(`
		UPDATE restaurant_orders
		SET subtotal = ?, discount_amount = ?, tax_amount = ?, total_amount = ?, updated_at = ?
		WHERE id = ?
	`, round2(sub), round2(disc), round2(tax), round2(tot), now, orderID)

	updatedOrder, _ := loadOfflineRestaurantOrder(db, orderID)
	allItems, _ := loadOfflineRestaurantOrderItems(db, orderID)
	_ = EnqueueOutboxRecord(db, "restaurant_orders", strconv.FormatInt(orderID, 10), "UPDATE", updatedOrder, 18, mapString(order, "order_number"))

	return offlineOK(201, "item added to order successfully", map[string]interface{}{
		"order":   updatedOrder,
		"item_id": oiID,
		"items":   stripInternalOrderItemKeys(allItems),
	})
}

func loadOfflineComboComponentsForItem(db *sql.DB, parentMenuItemID int64) []map[string]interface{} {
	rows, err := db.Query(`
		SELECT
			cc.id, cc.parent_menu_item_id, cc.component_menu_item_id,
			cc.group_name, COALESCE(cc.min_selection, 1), COALESCE(cc.max_selection, 1),
			COALESCE(cc.price_adjustment, 0), COALESCE(cc.display_order, 0),
			COALESCE(mi.name, 'Item #' || cc.component_menu_item_id) AS component_name,
			COALESCE(mi.base_price, 0) AS component_base_price
		FROM menu_item_combo_components cc
		LEFT JOIN menu_items mi ON mi.id = cc.component_menu_item_id
		WHERE cc.parent_menu_item_id = ?
		ORDER BY cc.display_order ASC, cc.group_name ASC, cc.id ASC
	`, parentMenuItemID)
	if err != nil {
		return []map[string]interface{}{}
	}
	defer rows.Close()

	out := make([]map[string]interface{}, 0)
	for rows.Next() {
		var id, parentID, compItemID, minSel, maxSel, dispOrder int64
		var groupName, compName string
		var priceAdj, compBasePrice float64
		if scanErr := rows.Scan(&id, &parentID, &compItemID, &groupName, &minSel, &maxSel, &priceAdj, &dispOrder, &compName, &compBasePrice); scanErr == nil {
			out = append(out, map[string]interface{}{
				"id":                     id,
				"combo_component_id":     id,
				"parent_menu_item_id":    parentID,
				"component_menu_item_id": compItemID,
				"group_name":             groupName,
				"component_name":         compName,
				"component_base_price":   round2(compBasePrice),
				"min_selection":          minSel,
				"max_selection":          maxSel,
				"price_adjustment":       round2(priceAdj),
				"display_order":          dispOrder,
			})
		}
	}
	return out
}

func handleOfflineGetFullMenu(db *sql.DB, payload map[string]interface{}) map[string]interface{} {
	storeID, _ := mapInt64(payload, "store_id", "storeId")

	// 1. Load active categories
	catQuery := `SELECT id, store_id, name, COALESCE(code, ''), COALESCE(description, ''), COALESCE(display_order, 0), COALESCE(image_url, '') FROM menu_categories WHERE (is_active = 1 OR is_active IS NULL)`
	var catArgs []interface{}
	if storeID > 0 {
		catQuery += ` AND store_id = ?`
		catArgs = append(catArgs, storeID)
	}
	catQuery += ` ORDER BY display_order ASC, name ASC`

	catRows, err := db.Query(catQuery, catArgs...)
	if err != nil {
		return offlineErr(500, err.Error())
	}
	categories := make([]map[string]interface{}, 0)
	for catRows.Next() {
		var id, sid, disp int64
		var name, code, desc, img string
		if err := catRows.Scan(&id, &sid, &name, &code, &desc, &disp, &img); err == nil {
			categories = append(categories, map[string]interface{}{
				"id":            id,
				"store_id":      sid,
				"name":          name,
				"code":          code,
				"description":   desc,
				"display_order": disp,
				"image_url":     img,
				"items":         make([]map[string]interface{}, 0),
			})
		}
	}
	catRows.Close()

	// Fallback if store-scoped returned empty
	if len(categories) == 0 && storeID > 0 {
		if allCats, qErr := db.Query(`SELECT id, store_id, name, COALESCE(code, ''), COALESCE(description, ''), COALESCE(display_order, 0), COALESCE(image_url, '') FROM menu_categories WHERE (is_active = 1 OR is_active IS NULL) ORDER BY display_order ASC, name ASC`); qErr == nil {
			for allCats.Next() {
				var id, sid, disp int64
				var name, code, desc, img string
				if err := allCats.Scan(&id, &sid, &name, &code, &desc, &disp, &img); err == nil {
					categories = append(categories, map[string]interface{}{
						"id": id, "store_id": sid, "name": name, "code": code,
						"description": desc, "display_order": disp, "image_url": img,
						"items": make([]map[string]interface{}, 0),
					})
				}
			}
			allCats.Close()
		}
	}

	// 2. Load all active modifiers grouped by menu_item_id
	modsByItem := map[int64][]map[string]interface{}{}
	if mRows, qErr := db.Query(`SELECT id, menu_item_id, modifier_name, COALESCE(modifier_type, 'addon'), COALESCE(price_adjustment, 0), COALESCE(display_order, 0) FROM menu_item_modifiers WHERE (is_active = 1 OR is_active IS NULL) ORDER BY display_order ASC, id ASC`); qErr == nil {
		for mRows.Next() {
			var id, mid, disp int64
			var mName, mType string
			var priceAdj float64
			if err := mRows.Scan(&id, &mid, &mName, &mType, &priceAdj, &disp); err == nil {
				modsByItem[mid] = append(modsByItem[mid], map[string]interface{}{
					"id":               id,
					"modifier_id":      id,
					"menu_item_id":     mid,
					"modifier_name":    mName,
					"name":             mName,
					"modifier_type":    mType,
					"price_adjustment": round2(priceAdj),
					"display_order":    disp,
				})
			}
		}
		mRows.Close()
	}

	// 3. Load all combo components grouped by parent_menu_item_id
	combosByItem := map[int64][]map[string]interface{}{}
	if cRows, qErr := db.Query(`
		SELECT cc.id, cc.parent_menu_item_id, cc.component_menu_item_id, cc.group_name,
		       COALESCE(cc.min_selection, 1), COALESCE(cc.max_selection, 1),
		       COALESCE(cc.price_adjustment, 0), COALESCE(cc.display_order, 0),
		       COALESCE(mi.name, 'Item #' || cc.component_menu_item_id)
		FROM menu_item_combo_components cc
		LEFT JOIN menu_items mi ON mi.id = cc.component_menu_item_id
		ORDER BY cc.display_order ASC, cc.group_name ASC, cc.id ASC
	`); qErr == nil {
		for cRows.Next() {
			var id, parentID, compID, minS, maxS, disp int64
			var groupName, compName string
			var priceAdj float64
			if err := cRows.Scan(&id, &parentID, &compID, &groupName, &minS, &maxS, &priceAdj, &disp, &compName); err == nil {
				combosByItem[parentID] = append(combosByItem[parentID], map[string]interface{}{
					"id":                     id,
					"combo_component_id":     id,
					"parent_menu_item_id":    parentID,
					"component_menu_item_id": compID,
					"group_name":             groupName,
					"component_name":         compName,
					"min_selection":          minS,
					"max_selection":          maxS,
					"price_adjustment":       round2(priceAdj),
					"display_order":          disp,
				})
			}
		}
		cRows.Close()
	}

	// 4. Load menu items
	itemQuery := `
		SELECT mi.id, mi.store_id, mi.menu_category_id, mi.name, COALESCE(mi.short_name, ''),
		       COALESCE(mi.description, ''), COALESCE(mi.image_url, ''),
		       COALESCE(mi.base_price, 0), COALESCE(mi.preparation_time_min, 10),
		       COALESCE(mi.item_type, 'standard'), mi.tax_category_id, COALESCE(tc.tax_rate, 0),
		       COALESCE(mi.is_available, 1)
		FROM menu_items mi
		LEFT JOIN tax_categories tc ON tc.id = mi.tax_category_id
		WHERE (mi.is_active = 1 OR mi.is_active IS NULL)
	`
	var itemArgs []interface{}
	if storeID > 0 && len(categories) > 0 {
		// Filter only if store actually has items
		var cnt int
		_ = db.QueryRow(`SELECT COUNT(*) FROM menu_items WHERE store_id = ? AND (is_active = 1 OR is_active IS NULL)`, storeID).Scan(&cnt)
		if cnt > 0 {
			itemQuery += ` AND mi.store_id = ?`
			itemArgs = append(itemArgs, storeID)
		}
	}
	itemQuery += ` ORDER BY mi.display_order ASC, mi.name ASC`

	iRows, err := db.Query(itemQuery, itemArgs...)
	if err != nil {
		return offlineErr(500, err.Error())
	}
	itemsByCat := map[int64][]map[string]interface{}{}
	allFlatItems := make([]map[string]interface{}, 0)
	for iRows.Next() {
		var id, sid, catID, prepMin int64
		var isAvail int
		var taxCatID sql.NullInt64
		var name, shortName, desc, img, itemType string
		var basePrice, taxRate float64
		if scanErr := iRows.Scan(&id, &sid, &catID, &name, &shortName, &desc, &img, &basePrice, &prepMin, &itemType, &taxCatID, &taxRate, &isAvail); scanErr == nil {
			mods := modsByItem[id]
			if mods == nil {
				mods = []map[string]interface{}{}
			}
			combos := combosByItem[id]
			if combos == nil {
				combos = []map[string]interface{}{}
			}
			if len(combos) > 0 && itemType == "standard" {
				itemType = "combo"
			}
			itemMap := map[string]interface{}{
				"id":                   id,
				"menu_item_id":         id,
				"store_id":             sid,
				"category_id":          catID,
				"menu_category_id":     catID,
				"name":                 name,
				"item_name":            name,
				"short_name":           shortName,
				"description":          desc,
				"image":                img,
				"image_url":            img,
				"base_price":           round2(basePrice),
				"price":                round2(basePrice),
				"preparation_time_min": prepMin,
				"item_type":            itemType,
				"is_combo":             itemType == "combo" || len(combos) > 0,
				"tax_category_id":      nullInt64Val(taxCatID),
				"tax_rate":             taxRate,
				"is_available":         isAvail != 0,
				"modifiers":            mods,
				"combo_components":     combos,
			}
			itemsByCat[catID] = append(itemsByCat[catID], itemMap)
			allFlatItems = append(allFlatItems, itemMap)
		}
	}
	iRows.Close()

	for _, cat := range categories {
		cid, _ := mapInt64(cat, "id")
		if list, ok := itemsByCat[cid]; ok {
			cat["items"] = list
		}
	}

	return offlineOK(200, "full menu fetched successfully", map[string]interface{}{
		"categories": categories,
		"items":      allFlatItems,
	})
}

func handleOfflineListTables(db *sql.DB, payload map[string]interface{}) map[string]interface{} {
	storeID, _ := mapInt64(payload, "store_id", "storeId")
	query := `SELECT id, store_id, table_number, COALESCE(table_name, table_number), COALESCE(section, 'Main'), COALESCE(capacity, 4), COALESCE(is_active, 1), COALESCE(metadata, '{}') FROM restaurant_tables WHERE (is_active = 1 OR is_active IS NULL)`
	var args []interface{}
	if storeID > 0 {
		var cnt int
		_ = db.QueryRow(`SELECT COUNT(*) FROM restaurant_tables WHERE store_id = ?`, storeID).Scan(&cnt)
		if cnt > 0 {
			query += ` AND store_id = ?`
			args = append(args, storeID)
		}
	}
	query += ` ORDER BY section ASC, table_number ASC`

	rows, err := db.Query(query, args...)
	if err != nil {
		return offlineErr(500, err.Error())
	}
	tables := make([]map[string]interface{}, 0)
	for rows.Next() {
		var id, sid, capVal int64
		var isActive int
		var tNum, tName, section, meta string
		if err := rows.Scan(&id, &sid, &tNum, &tName, &section, &capVal, &isActive, &meta); err == nil {
			tables = append(tables, map[string]interface{}{
				"id":           id,
				"store_id":     sid,
				"table_number": tNum,
				"table_name":   tName,
				"section":      section,
				"capacity":     capVal,
				"is_active":    isActive != 0,
				"status":       "available",
				"is_occupied":  false,
				"metadata":     parseJSONObject(meta),
			})
		}
	}
	rows.Close()

	// Attach real-time occupancy from active orders (decoupled: occupied until completed AND paid, or voided/cancelled)
	oRows, qErr := db.Query(`
		SELECT id, table_id, order_number, status, COALESCE(payment_status, 'unpaid'),
		       COALESCE(subtotal, 0), COALESCE(discount_amount, 0), COALESCE(tax_amount, 0),
		       COALESCE(total_amount, 0), ordered_at
		FROM restaurant_orders
		WHERE table_id IS NOT NULL
		  AND status NOT IN ('voided', 'cancelled')
		  AND NOT (status = 'completed' AND COALESCE(payment_status, 'unpaid') = 'paid')
		ORDER BY id DESC
	`)
	activeByTable := map[int64]map[string]interface{}{}
	if qErr == nil {
		for oRows.Next() {
			var oid, tid int64
			var orderNum, status, payStatus string
			var orderedAt sql.NullString
			var sub, disc, tax, tot float64
			if err := oRows.Scan(&oid, &tid, &orderNum, &status, &payStatus, &sub, &disc, &tax, &tot, &orderedAt); err == nil {
				if _, exists := activeByTable[tid]; !exists {
					activeByTable[tid] = map[string]interface{}{
						"id":              oid,
						"order_id":        oid,
						"order_number":    orderNum,
						"status":          status,
						"payment_status":  payStatus,
						"subtotal":        round2(sub),
						"discount_amount": round2(disc),
						"tax_amount":      round2(tax),
						"total_amount":    round2(tot),
						"ordered_at":      nullStringVal(orderedAt),
					}
				}
			}
		}
		oRows.Close()
	}

	for _, tbl := range tables {
		tid, _ := mapInt64(tbl, "id")
		if activeOrd, ok := activeByTable[tid]; ok {
			tbl["status"] = "occupied"
			tbl["is_occupied"] = true
			tbl["active_order"] = activeOrd
		}
	}

	return offlineOK(200, "tables fetched successfully", tables)
}

func handleOfflineGetKdsOrders(db *sql.DB, payload map[string]interface{}) map[string]interface{} {
	storeID, _ := mapInt64(payload, "store_id", "storeId")
	query := `
		SELECT ro.id
		FROM restaurant_orders ro
		WHERE ro.status NOT IN ('voided', 'cancelled')
	`
	var args []interface{}
	if storeID > 0 {
		query += ` AND ro.store_id = ?`
		args = append(args, storeID)
	}
	query += ` ORDER BY ro.ordered_at DESC, ro.id DESC LIMIT 100`

	rows, err := db.Query(query, args...)
	if err != nil {
		return offlineErr(500, err.Error())
	}
	var orderIDs []int64
	for rows.Next() {
		var oid int64
		if err := rows.Scan(&oid); err == nil {
			orderIDs = append(orderIDs, oid)
		}
	}
	rows.Close()

	kdsOrders := make([]map[string]interface{}, 0, len(orderIDs))
	for _, oid := range orderIDs {
		order, err := loadOfflineRestaurantOrder(db, oid)
		if err != nil {
			continue
		}
		items, _ := loadOfflineRestaurantOrderItems(db, oid)
		order["order_id"] = oid
		order["order_status"] = order["status"]
		order["items"] = stripInternalOrderItemKeys(items)
		kdsOrders = append(kdsOrders, order)
	}
	return offlineOK(200, "KDS orders fetched successfully", kdsOrders)
}

func handleOfflineListOrders(db *sql.DB, payload map[string]interface{}) map[string]interface{} {
	storeID, _ := mapInt64(payload, "store_id", "storeId")
	limit, hasLimit := mapInt64(payload, "limit")
	if !hasLimit || limit <= 0 || limit > 200 {
		limit = 50
	}

	query := `SELECT id FROM restaurant_orders`
	var args []interface{}
	if storeID > 0 {
		query += ` WHERE store_id = ?`
		args = append(args, storeID)
	}
	query += ` ORDER BY ordered_at DESC, id DESC LIMIT ?`
	args = append(args, limit)

	rows, err := db.Query(query, args...)
	if err != nil {
		return offlineErr(500, err.Error())
	}
	var orderIDs []int64
	for rows.Next() {
		var oid int64
		if err := rows.Scan(&oid); err == nil {
			orderIDs = append(orderIDs, oid)
		}
	}
	rows.Close()

	orders := make([]map[string]interface{}, 0, len(orderIDs))
	for _, oid := range orderIDs {
		order, err := loadOfflineRestaurantOrder(db, oid)
		if err != nil {
			continue
		}
		items, _ := loadOfflineRestaurantOrderItems(db, oid)
		cleanItems := stripInternalOrderItemKeys(items)
		order["items"] = cleanItems
		order["item_count"] = len(cleanItems)
		orders = append(orders, order)
	}
	return offlineOK(200, "orders fetched successfully", orders)
}

func handleOfflineListPromotions(db *sql.DB, payload map[string]interface{}) map[string]interface{} {
	storeID, _ := mapInt64(payload, "store_id", "storeId")
	out := make([]map[string]interface{}, 0)

	q := `SELECT id, code, name, COALESCE(description, ''), promotion_type, COALESCE(applies_to, 'all'), COALESCE(coupon_code, ''), COALESCE(min_order_amount, 0), COALESCE(discount_value, 0) FROM restaurant_promotions WHERE (is_active = 1 OR is_active IS NULL)`
	var args []interface{}
	if storeID > 0 {
		q += ` AND store_id = ?`
		args = append(args, storeID)
	}
	q += ` ORDER BY id DESC`
	if rows, err := db.Query(q, args...); err == nil {
		for rows.Next() {
			var id int64
			var code, name, desc, pType, appliesTo, coupon string
			var minOrd, discVal float64
			if err := rows.Scan(&id, &code, &name, &desc, &pType, &appliesTo, &coupon, &minOrd, &discVal); err == nil {
				out = append(out, map[string]interface{}{
					"id":               id,
					"code":             code,
					"name":             name,
					"description":      desc,
					"promotion_type":   pType,
					"applies_to":       appliesTo,
					"coupon_code":      coupon,
					"min_order_amount": round2(minOrd),
					"discount_value":   discVal,
				})
			}
		}
		rows.Close()
	}
	if len(out) == 0 {
		if rows, err := db.Query(`SELECT id, code, name, COALESCE(description, ''), promotion_type, COALESCE(applies_to, 'all'), COALESCE(coupon_code, ''), COALESCE(min_order_amount, 0), COALESCE(discount_value, 0) FROM promotions WHERE (is_active = 1 OR is_active IS NULL) ORDER BY id DESC`); err == nil {
			for rows.Next() {
				var id int64
				var code, name, desc, pType, appliesTo, coupon string
				var minOrd, discVal float64
				if err := rows.Scan(&id, &code, &name, &desc, &pType, &appliesTo, &coupon, &minOrd, &discVal); err == nil {
					out = append(out, map[string]interface{}{
						"id":               id,
						"code":             code,
						"name":             name,
						"description":      desc,
						"promotion_type":   pType,
						"applies_to":       appliesTo,
						"coupon_code":      coupon,
						"min_order_amount": round2(minOrd),
						"discount_value":   discVal,
					})
				}
			}
			rows.Close()
		}
	}
	return offlineOK(200, "active restaurant promotions fetched", out)
}

// ============================================================================
// MESSAGE #3: POS TRANSACTIONS OFFLINE HANDLERS
//   - GET /api/pos/transactions/by-cashier-session (populated lines array!)
//   - GET /api/pos/transactions/:id/full (itemized lines, zero null details!)
// ============================================================================

func handlePosTransactionOfflineAction(db *sql.DB, action string, payload map[string]interface{}) (map[string]interface{}, bool) {
	ensureRestaurantSQLiteSchema(db)
	if payload == nil {
		payload = map[string]interface{}{}
	}

	switch action {
	case "listTransactionsByCashierSession", "getTransactionsByCashierSession":
		cashierID, hasCashier := mapInt64(payload, "cashier_id", "cashierId")
		sessionID, hasSession := mapInt64(payload, "cashier_session_id", "cashierSessionId", "session_id", "sessionId")
		startDate := mapString(payload, "start_date", "from_date")
		endDate := mapString(payload, "end_date", "to_date")
		page, hasPage := mapInt64(payload, "page")
		if !hasPage || page <= 0 {
			page = 1
		}
		limit, hasLimit := mapInt64(payload, "limit")
		if !hasLimit || limit <= 0 || limit > 200 {
			limit = 50
		}
		offset := (page - 1) * limit

		where := []string{"1=1"}
		args := []interface{}{}
		if hasCashier && cashierID > 0 {
			where = append(where, "t.cashier_id = ?")
			args = append(args, cashierID)
		}
		if hasSession && sessionID > 0 {
			where = append(where, "t.cashier_session_id = ?")
			args = append(args, sessionID)
		}
		if startDate != "" {
			where = append(where, "t.transaction_date >= ?")
			args = append(args, startDate)
		}
		if endDate != "" {
			where = append(where, "t.transaction_date <= ?")
			args = append(args, endDate)
		}
		whereClause := strings.Join(where, " AND ")

		var totalCount int64
		_ = db.QueryRow("SELECT COUNT(*) FROM pos_transactions t WHERE "+whereClause, args...).Scan(&totalCount)

		query := fmt.Sprintf(`
			SELECT
				t.id, t.store_id, t.cashier_id, t.cashier_session_id, t.customer_id,
				t.pos_terminal_id, t.transaction_number, t.transaction_date,
				COALESCE(t.transaction_type, 'sale'),
				COALESCE(t.subtotal, 0), COALESCE(t.discount_amount, 0),
				COALESCE(t.tax_amount, 0), COALESCE(t.total_amount, 0),
				COALESCE(t.total_cost, 0), COALESCE(t.amount_paid, 0),
				COALESCE(t.change_given, 0), COALESCE(t.status, 'completed'),
				t.price_list_id, t.sales_order_id, t.source_cart_id,
				t.voided_by, t.voided_at, COALESCE(t.metadata, '{}'), t.created_at,
				COALESCE(TRIM(COALESCE(u.first_name, '') || ' ' || COALESCE(u.last_name, '')), 'Cashier') AS cashier_name,
				COALESCE(term.terminal_name, '') AS terminal_name,
				COALESCE(sess.session_number, '') AS session_number,
				COALESCE(cust.name, '') AS customer_name
			FROM pos_transactions t
			LEFT JOIN cashiers cshr ON t.cashier_id = cshr.id
			LEFT JOIN users u ON cshr.user_id = u.id
			LEFT JOIN pos_terminals term ON t.pos_terminal_id = term.id
			LEFT JOIN cashier_sessions sess ON t.cashier_session_id = sess.id
			LEFT JOIN customers cust ON t.customer_id = cust.id
			WHERE %s
			ORDER BY t.transaction_date DESC, t.id DESC
			LIMIT ? OFFSET ?
		`, whereClause)

		qArgs := append(append([]interface{}{}, args...), limit, offset)
		rows, err := db.Query(query, qArgs...)
		if err != nil {
			return offlineErr(500, err.Error()), true
		}

		txns := make([]map[string]interface{}, 0)
		txnIDs := make([]int64, 0)
		for rows.Next() {
			var (
				id, storeID, cID, csID                                                      int64
				custID, termID, plID, voidedBy                                              sql.NullInt64
				txnNum, txnType, status, meta, cashierName, termName, sessNum, custName     string
				txnDate, salesOrderID, sourceCartID, voidedAt, createdAt                    sql.NullString
				sub, disc, tax, tot, cost, paid, change                                     float64
			)
			if scanErr := rows.Scan(
				&id, &storeID, &cID, &csID, &custID, &termID, &txnNum, &txnDate, &txnType,
				&sub, &disc, &tax, &tot, &cost, &paid, &change, &status,
				&plID, &salesOrderID, &sourceCartID, &voidedBy, &voidedAt, &meta, &createdAt,
				&cashierName, &termName, &sessNum, &custName,
			); scanErr == nil {
				metaObj := parseJSONObject(meta)
				if custName == "" {
					custName = mapString(metaObj, "customer_name")
				}
				txnIDs = append(txnIDs, id)
				txns = append(txns, map[string]interface{}{
					"id":                 id,
					"store_id":           storeID,
					"cashier_id":         cID,
					"cashier_session_id": csID,
					"customer_id":        nullInt64Val(custID),
					"pos_terminal_id":    nullInt64Val(termID),
					"transaction_number": txnNum,
					"transaction_date":   nullStringVal(txnDate),
					"transaction_type":   txnType,
					"subtotal":           round2(sub),
					"discount_amount":    round2(disc),
					"tax_amount":         round2(tax),
					"total_amount":       round2(tot),
					"total_cost":         round2(cost),
					"amount_paid":        round2(paid),
					"change_given":       round2(change),
					"status":             status,
					"price_list_id":      nullInt64Val(plID),
					"sales_order_id":     nullStringVal(salesOrderID),
					"source_cart_id":     nullStringVal(sourceCartID),
					"voided_by":          nullInt64Val(voidedBy),
					"voided_at":          nullStringVal(voidedAt),
					"metadata":           metaObj,
					"created_at":         nullStringVal(createdAt),
					"cashier_name":       cashierName,
					"terminal_name":      termName,
					"session_number":     sessNum,
					"customer_name":      custName,
					"lines":              []map[string]interface{}{},
				})
			}
		}
		rows.Close()

		// Populate lines array for every transaction (including restaurant_sale with product_id=null!)
		for i, txnID := range txnIDs {
			lines := loadOfflinePosTransactionLines(db, txnID)
			txns[i]["lines"] = lines
		}

		totalPages := int64(0)
		if limit > 0 {
			totalPages = (totalCount + limit - 1) / limit
		}
		return offlineOK(200, "transactions fetched", map[string]interface{}{
			"data":        txns,
			"total_count": totalCount,
			"page":        page,
			"limit":       limit,
			"total_pages": totalPages,
		}), true

	case "getTransactionFull":
		txnID, ok := mapInt64(payload, "transaction_id", "transactionId", "id")
		if !ok || txnID <= 0 {
			return offlineErr(400, "valid transaction id is required"), true
		}

		var (
			id                                                        int64
			custID                                                    sql.NullInt64
			txnNum, txnType, status                                   string
			txnDate                                                   sql.NullString
			sub, tax, disc, tot, cost, paid, change                   float64
			cashierName, termName, sessNum, custName, metaStr         string
		)
		err := db.QueryRow(`
			SELECT
				t.id, t.transaction_number, t.transaction_date, COALESCE(t.transaction_type, 'sale'),
				COALESCE(t.status, 'completed'),
				COALESCE(t.subtotal, 0), COALESCE(t.tax_amount, 0), COALESCE(t.discount_amount, 0),
				COALESCE(t.total_amount, 0), COALESCE(t.total_cost, 0),
				COALESCE(t.amount_paid, 0), COALESCE(t.change_given, 0),
				t.customer_id, COALESCE(t.metadata, '{}'),
				COALESCE(TRIM(COALESCE(u.first_name, '') || ' ' || COALESCE(u.last_name, '')), 'Cashier'),
				COALESCE(term.terminal_name, ''),
				COALESCE(sess.session_number, ''),
				COALESCE(cust.name, '')
			FROM pos_transactions t
			LEFT JOIN cashiers cshr ON t.cashier_id = cshr.id
			LEFT JOIN users u ON cshr.user_id = u.id
			LEFT JOIN pos_terminals term ON t.pos_terminal_id = term.id
			LEFT JOIN cashier_sessions sess ON t.cashier_session_id = sess.id
			LEFT JOIN customers cust ON t.customer_id = cust.id
			WHERE t.id = ? LIMIT 1
		`, txnID).Scan(
			&id, &txnNum, &txnDate, &txnType, &status,
			&sub, &tax, &disc, &tot, &cost, &paid, &change,
			&custID, &metaStr, &cashierName, &termName, &sessNum, &custName,
		)
		if err != nil {
			return offlineErr(404, "transaction not found"), true
		}
		if custName == "" {
			custName = mapString(parseJSONObject(metaStr), "customer_name")
		}

		lines := loadOfflinePosTransactionLines(db, txnID)
		fullRows := make([]map[string]interface{}, 0, len(lines))
		for _, ln := range lines {
			fullRows = append(fullRows, map[string]interface{}{
				"id":                 id,
				"transaction_number": txnNum,
				"transaction_date":   nullStringVal(txnDate),
				"transaction_type":   txnType,
				"status":             status,
				"subtotal":           round2(sub),
				"tax_amount":         round2(tax),
				"discount_amount":    round2(disc),
				"total_amount":       round2(tot),
				"total_cost":         round2(cost),
				"amount_paid":        round2(paid),
				"change_given":       round2(change),
				"customer_id":        nullInt64Val(custID),
				"cashier_name":       cashierName,
				"terminal_name":      termName,
				"session_number":     sessNum,
				"customer_name":      custName,
				"line_id":            ln["id"],
				"line_number":        ln["line_number"],
				"product_id":         ln["product_id"],
				"product_name":       ln["product_name"],
				"quantity":           ln["quantity"],
				"unit_price":         ln["unit_price"],
				"line_discount":      ln["discount_amount"],
				"line_tax_amount":    ln["tax_amount"],
				"line_subtotal":      ln["subtotal"],
				"line_total":         ln["line_total"],
				"sku":                ln["product_sku"],
				"metadata":           ln["metadata"],
			})
		}
		// Sort deterministically by line_number
		sort.SliceStable(fullRows, func(i, j int) bool {
			li, _ := mapInt64(fullRows[i], "line_number")
			lj, _ := mapInt64(fullRows[j], "line_number")
			return li < lj
		})

		return offlineOK(200, "transaction details fetched", fullRows), true
	}

	return nil, false
}

func loadOfflinePosTransactionLines(db *sql.DB, txnID int64) []map[string]interface{} {
	rows, err := db.Query(`
		SELECT
			tl.id, tl.transaction_id, COALESCE(tl.line_number, 0),
			tl.product_id, tl.product_variant_id,
			tl.serial_number, tl.batch_number,
			tl.quantity, tl.uom_id, tl.unit_price,
			COALESCE(tl.discount_amount, 0), COALESCE(tl.tax_amount, 0),
			COALESCE(tl.subtotal, 0), COALESCE(tl.line_total, 0), COALESCE(tl.cost_price, 0),
			COALESCE(tl.metadata, '{}'),
			p.name AS db_product_name,
			p.sku AS db_product_sku
		FROM pos_transaction_lines tl
		LEFT JOIN products p ON p.id = tl.product_id
		WHERE tl.transaction_id = ?
		ORDER BY COALESCE(tl.line_number, tl.id) ASC, tl.id ASC
	`, txnID)
	if err != nil {
		return []map[string]interface{}{}
	}
	defer rows.Close()

	lines := make([]map[string]interface{}, 0)
	seq := 0
	for rows.Next() {
		seq++
		var (
			id, tid, lineNum                                         int64
			prodID, prodVarID, uomID                                 sql.NullInt64
			serialNum, batchNum, dbProdName, dbProdSKU               sql.NullString
			metaStr                                                  string
			qty, unitPrice, disc, tax, sub, lt, cost                 float64
		)
		if scanErr := rows.Scan(
			&id, &tid, &lineNum, &prodID, &prodVarID, &serialNum, &batchNum,
			&qty, &uomID, &unitPrice, &disc, &tax, &sub, &lt, &cost, &metaStr,
			&dbProdName, &dbProdSKU,
		); scanErr != nil {
			continue
		}
		if lineNum <= 0 {
			lineNum = int64(seq)
		}
		meta := parseJSONObject(metaStr)

		productName := ""
		if dbProdName.Valid && strings.TrimSpace(dbProdName.String) != "" {
			productName = strings.TrimSpace(dbProdName.String)
		} else if mn := mapString(meta, "menu_item_name", "product_name"); mn != "" {
			productName = mn
		}

		sku := ""
		if dbProdSKU.Valid && strings.TrimSpace(dbProdSKU.String) != "" {
			sku = strings.TrimSpace(dbProdSKU.String)
		} else if ms := mapString(meta, "sku"); ms != "" {
			sku = ms
		}

		lines = append(lines, map[string]interface{}{
			"id":                 id,
			"transaction_id":     tid,
			"line_number":        lineNum,
			"product_id":         nullInt64Val(prodID),
			"product_variant_id": nullInt64Val(prodVarID),
			"serial_number":      nullStringVal(serialNum),
			"batch_number":       nullStringVal(batchNum),
			"product_sku":        sku,
			"sku":                sku,
			"product_name":       productName,
			"quantity":           qty,
			"uom_id":             nullInt64Val(uomID),
			"unit_price":         unitPrice,
			"discount_amount":    round2(disc),
			"tax_amount":         round2(tax),
			"subtotal":           round2(sub),
			"line_total":         round2(lt),
			"cost_price":         round2(cost),
			"metadata":           meta,
		})
	}
	return lines
}
