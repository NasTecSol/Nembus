package offline

import (
	"database/sql"
	"encoding/json"
	"fmt"
	"strings"
	"time"
)

// ============================================================================
// OFFLINE CASHIER SESSION HANDLERS (SQLite-native, integer primary keys)
// ============================================================================

func handleCashierSessionOfflineAction(db *sql.DB, action string, payload []byte) map[string]interface{} {
	if db == nil {
		return offlineErr(500, "database not initialized")
	}
	ensureRestaurantSQLiteSchema(db)

	req := map[string]interface{}{}
	if len(payload) > 0 {
		_ = json.Unmarshal(payload, &req)
	}

	switch action {
	case "open", "openSession", "openCashierSession":
		return offlineOpenCashierSession(db, req)
	case "close", "closeSession", "closeCashierSession":
		return offlineCloseCashierSession(db, req)
	case "getActive", "getActiveSession", "getActiveCashierSession":
		return offlineGetActiveCashierSession(db, req)
	case "get", "getSession", "getSessionByID":
		return offlineGetCashierSessionByID(db, req)
	case "summary", "getSessionSummary":
		return offlineGetCashierSessionSummary(db, req)
	case "list", "getCashierSessions", "listSessions":
		return offlineListCashierSessions(db, req)
	default:
		return offlineErr(400, fmt.Sprintf("Action '%s' not supported on cashier_session handler", action))
	}
}

type cashierSessionMetrics struct {
	TransactionCount     int64
	RestaurantOrderCount int64
	TotalSales           float64
	CashSales            float64
	NonCashSales         float64
	CardSales            float64
	TotalTax             float64
	TotalDiscount        float64
	PaymentBreakdown     map[string]float64
}

func computeCashierSessionMetrics(db *sql.DB, sessionID int64) cashierSessionMetrics {
	m := cashierSessionMetrics{
		PaymentBreakdown: map[string]float64{},
	}
	if sessionID <= 0 {
		return m
	}

	// Aggregate completed POS transactions linked to this session
	_ = db.QueryRow(`
		SELECT
			COUNT(*),
			COALESCE(SUM(total_amount), 0),
			COALESCE(SUM(tax_amount), 0),
			COALESCE(SUM(discount_amount), 0)
		FROM pos_transactions
		WHERE cashier_session_id = ?
		  AND LOWER(COALESCE(status, 'completed')) NOT IN ('cancelled', 'voided', 'draft')
	`, sessionID).Scan(&m.TransactionCount, &m.TotalSales, &m.TotalTax, &m.TotalDiscount)

	// Aggregate payments by method for this session's transactions
	rows, err := db.Query(`
		SELECT
			LOWER(COALESCE(p.payment_method, 'cash')) AS method,
			COALESCE(SUM(p.amount), 0) AS amt
		FROM pos_payments p
		JOIN pos_transactions t ON t.id = p.transaction_id
		WHERE t.cashier_session_id = ?
		  AND LOWER(COALESCE(t.status, 'completed')) NOT IN ('cancelled', 'voided', 'draft')
		  AND LOWER(COALESCE(p.status, 'completed')) NOT IN ('failed', 'cancelled', 'voided')
		GROUP BY LOWER(COALESCE(p.payment_method, 'cash'))
	`, sessionID)
	if err == nil {
		defer rows.Close()
		for rows.Next() {
			var method string
			var amt float64
			if scanErr := rows.Scan(&method, &amt); scanErr == nil {
				amt = round2(amt)
				m.PaymentBreakdown[method] = round2(m.PaymentBreakdown[method] + amt)
				if strings.Contains(method, "cash") {
					m.CashSales = round2(m.CashSales + amt)
				} else {
					m.NonCashSales = round2(m.NonCashSales + amt)
					if strings.Contains(method, "card") || strings.Contains(method, "credit") || strings.Contains(method, "debit") || strings.Contains(method, "mada") || strings.Contains(method, "visa") {
						m.CardSales = round2(m.CardSales + amt)
					}
				}
			}
		}
	}

	// Fallback: if transactions exist with totals but no pos_payments rows recorded, infer cash sales from total_sales
	if m.TransactionCount > 0 && m.CashSales == 0 && m.NonCashSales == 0 && m.TotalSales > 0 {
		m.CashSales = round2(m.TotalSales)
		m.PaymentBreakdown["cash"] = m.CashSales
	}

	// Count restaurant orders linked to this session (ignore error if table doesn't exist)
	_ = db.QueryRow(`
		SELECT COUNT(*) FROM restaurant_orders WHERE cashier_session_id = ?
	`, sessionID).Scan(&m.RestaurantOrderCount)

	m.TotalSales = round2(m.TotalSales)
	m.CashSales = round2(m.CashSales)
	m.NonCashSales = round2(m.NonCashSales)
	m.CardSales = round2(m.CardSales)
	m.TotalTax = round2(m.TotalTax)
	m.TotalDiscount = round2(m.TotalDiscount)
	return m
}

func loadCashierSessionRecord(db *sql.DB, sessionID int64) (map[string]interface{}, error) {
	var (
		id              int64
		cashierID       int64
		posTerminalID   int64
		sessionNumber   string
		openingTime     sql.NullString
		closingTime     sql.NullString
		openingBalance  sql.NullFloat64
		closingBalance  sql.NullFloat64
		expectedBalance sql.NullFloat64
		variance        sql.NullFloat64
		status          sql.NullString
		metadataRaw     sql.NullString
		createdAt       sql.NullString
		updatedAt       sql.NullString
		cashierCode     sql.NullString
		cashierStoreID  sql.NullInt64
		userID          sql.NullInt64
		username        sql.NullString
		firstName       sql.NullString
		lastName        sql.NullString
		terminalCode    sql.NullString
		terminalName    sql.NullString
		terminalStoreID sql.NullInt64
	)

	err := db.QueryRow(`
		SELECT
			cs.id,
			cs.cashier_id,
			cs.pos_terminal_id,
			cs.session_number,
			cs.opening_time,
			cs.closing_time,
			cs.opening_balance,
			cs.closing_balance,
			cs.expected_balance,
			cs.variance,
			cs.status,
			cs.metadata,
			cs.created_at,
			cs.updated_at,
			c.cashier_code,
			c.store_id,
			c.user_id,
			u.username,
			u.first_name,
			u.last_name,
			pt.terminal_code,
			pt.terminal_name,
			pt.store_id
		FROM cashier_sessions cs
		LEFT JOIN cashiers c ON c.id = cs.cashier_id
		LEFT JOIN users u ON u.id = c.user_id
		LEFT JOIN pos_terminals pt ON pt.id = cs.pos_terminal_id
		WHERE cs.id = ?
	`, sessionID).Scan(
		&id, &cashierID, &posTerminalID, &sessionNumber,
		&openingTime, &closingTime, &openingBalance, &closingBalance,
		&expectedBalance, &variance, &status, &metadataRaw,
		&createdAt, &updatedAt,
		&cashierCode, &cashierStoreID, &userID,
		&username, &firstName, &lastName,
		&terminalCode, &terminalName, &terminalStoreID,
	)
	if err != nil {
		return nil, err
	}

	metrics := computeCashierSessionMetrics(db, id)
	meta := parseJSONObject(metadataRaw.String)

	openBal := round2(openingBalance.Float64)
	statusStr := strings.ToLower(strings.TrimSpace(status.String))
	if statusStr == "" {
		statusStr = "open"
	}

	var expBal float64
	if statusStr == "open" {
		// Live expected balance for open sessions = opening_balance + cash_sales
		expBal = round2(openBal + metrics.CashSales)
	} else if expectedBalance.Valid {
		expBal = round2(expectedBalance.Float64)
	} else {
		expBal = round2(openBal + metrics.CashSales)
	}

	var closeBal interface{}
	if closingBalance.Valid {
		closeBal = round2(closingBalance.Float64)
	}
	var varVal interface{}
	if variance.Valid {
		varVal = round2(variance.Float64)
	}
	var closeTimeVal interface{}
	if closingTime.Valid && strings.TrimSpace(closingTime.String) != "" {
		closeTimeVal = closingTime.String
	}

	cashierName := strings.TrimSpace(strings.TrimSpace(firstName.String) + " " + strings.TrimSpace(lastName.String))
	if cashierName == "" {
		cashierName = strings.TrimSpace(username.String)
	}
	if cashierName == "" {
		cashierName = strings.TrimSpace(cashierCode.String)
	}
	if cashierName == "" {
		cashierName = fmt.Sprintf("Cashier #%d", cashierID)
	}

	termName := strings.TrimSpace(terminalName.String)
	if termName == "" {
		termName = strings.TrimSpace(terminalCode.String)
	}
	if termName == "" {
		termName = fmt.Sprintf("Terminal #%d", posTerminalID)
	}

	var storeID int64
	if cashierStoreID.Valid && cashierStoreID.Int64 > 0 {
		storeID = cashierStoreID.Int64
	} else if terminalStoreID.Valid && terminalStoreID.Int64 > 0 {
		storeID = terminalStoreID.Int64
	}

	rec := map[string]interface{}{
		"id":                     id,
		"cashier_id":             cashierID,
		"pos_terminal_id":        posTerminalID,
		"store_id":               storeID,
		"session_number":         sessionNumber,
		"opening_time":           openingTime.String,
		"closing_time":           closeTimeVal,
		"opening_balance":        openBal,
		"closing_balance":        closeBal,
		"expected_balance":       expBal,
		"variance":               varVal,
		"status":                 statusStr,
		"is_active":              statusStr == "open",
		"cashier_code":           cashierCode.String,
		"cashier_name":           cashierName,
		"username":               username.String,
		"terminal_code":          terminalCode.String,
		"terminal_name":          termName,
		"transaction_count":      metrics.TransactionCount,
		"restaurant_order_count": metrics.RestaurantOrderCount,
		"total_sales":            metrics.TotalSales,
		"cash_sales":             metrics.CashSales,
		"non_cash_sales":         metrics.NonCashSales,
		"card_sales":             metrics.CardSales,
		"total_tax":              metrics.TotalTax,
		"total_discount":         metrics.TotalDiscount,
		"payment_breakdown":      metrics.PaymentBreakdown,
		"closing_note":           mapString(meta, "closing_note", "notes"),
		"closed_by":              meta["closed_by"],
		"metadata":               meta,
		"created_at":             createdAt.String,
		"updated_at":             updatedAt.String,
	}
	if userID.Valid {
		rec["user_id"] = userID.Int64
	}
	return rec, nil
}

func offlineOpenCashierSession(db *sql.DB, req map[string]interface{}) map[string]interface{} {
	cashierID, okC := mapInt64(req, "cashier_id")
	if !okC || cashierID <= 0 {
		return offlineErr(400, "cashier_id is required")
	}
	posTerminalID, okT := mapInt64(req, "pos_terminal_id", "terminal_id")
	if !okT || posTerminalID <= 0 {
		return offlineErr(400, "pos_terminal_id is required")
	}

	openingBalance, _ := mapFloat64(req, "opening_balance", "opening_float")
	openingBalance = round2(openingBalance)

	sessionNumber := mapString(req, "session_number")
	if sessionNumber == "" {
		sessionNumber = fmt.Sprintf("SES-%d", time.Now().UnixMilli())
	}

	// Idempotency: if a session with the exact same session_number already exists, return it
	var existingID int64
	if err := db.QueryRow(`SELECT id FROM cashier_sessions WHERE session_number = ? LIMIT 1`, sessionNumber).Scan(&existingID); err == nil && existingID > 0 {
		if rec, loadErr := loadCashierSessionRecord(db, existingID); loadErr == nil {
			return offlineOK(200, "cashier session already exists", rec)
		}
	}

	meta := map[string]interface{}{}
	if rawMeta, ok := req["metadata"].(map[string]interface{}); ok {
		for k, v := range rawMeta {
			meta[k] = v
		}
	}
	if note := mapString(req, "notes", "opening_note"); note != "" {
		meta["opening_note"] = note
	}
	metaJSON := jsonStringOrDefault(meta, "{}")

	now := nowISO()
	res, err := db.Exec(`
		INSERT INTO cashier_sessions (
			cashier_id, pos_terminal_id, session_number,
			opening_time, opening_balance, expected_balance,
			status, metadata, created_at, updated_at
		) VALUES (?, ?, ?, ?, ?, ?, 'open', ?, ?, ?)
	`, cashierID, posTerminalID, sessionNumber, now, openingBalance, openingBalance, metaJSON, now, now)
	if err != nil {
		return offlineErr(500, fmt.Sprintf("failed to open cashier session: %v", err))
	}

	newID, err := res.LastInsertId()
	if err != nil || newID <= 0 {
		return offlineErr(500, "failed to retrieve new cashier session id")
	}

	rec, err := loadCashierSessionRecord(db, newID)
	if err != nil {
		return offlineErr(500, fmt.Sprintf("failed to load opened cashier session: %v", err))
	}

	_ = EnqueueOutboxRecord(db, "cashier_sessions", fmt.Sprintf("%d", newID), "INSERT", map[string]interface{}{
		"id":               newID,
		"cashier_id":       cashierID,
		"pos_terminal_id":  posTerminalID,
		"session_number":   sessionNumber,
		"opening_time":     now,
		"opening_balance":  openingBalance,
		"expected_balance": openingBalance,
		"status":           "open",
		"metadata":         metaJSON,
		"created_at":       now,
		"updated_at":       now,
	}, 25, sessionNumber)

	return offlineOK(201, "cashier session opened successfully", rec)
}

func offlineCloseCashierSession(db *sql.DB, req map[string]interface{}) map[string]interface{} {
	sessionID, ok := mapInt64(req, "id", "session_id", "cashier_session_id")
	if !ok || sessionID <= 0 {
		return offlineErr(400, "cashier session id is required")
	}

	var (
		cashierID      int64
		posTerminalID  int64
		openingTime    sql.NullString
		openingBalance float64
		sessionNumber  string
		metadataRaw    sql.NullString
		createdAt      sql.NullString
	)
	err := db.QueryRow(`
		SELECT cashier_id, pos_terminal_id, opening_time, COALESCE(opening_balance, 0), session_number, metadata, created_at
		FROM cashier_sessions
		WHERE id = ?
	`, sessionID).Scan(&cashierID, &posTerminalID, &openingTime, &openingBalance, &sessionNumber, &metadataRaw, &createdAt)
	if err == sql.ErrNoRows {
		return offlineErr(404, fmt.Sprintf("cashier session %d not found", sessionID))
	}
	if err != nil {
		return offlineErr(500, fmt.Sprintf("failed to query cashier session: %v", err))
	}

	metrics := computeCashierSessionMetrics(db, sessionID)
	computedExpected := round2(openingBalance + metrics.CashSales)

	expectedBalance, hasExpected := mapFloat64(req, "expected_balance")
	if !hasExpected {
		expectedBalance = computedExpected
	} else {
		expectedBalance = round2(expectedBalance)
	}

	closingBalance, hasClosing := mapFloat64(req, "closing_balance", "actual_balance")
	if !hasClosing {
		closingBalance = expectedBalance
	} else {
		closingBalance = round2(closingBalance)
	}

	variance, hasVar := mapFloat64(req, "variance")
	if !hasVar {
		variance = round2(closingBalance - expectedBalance)
	} else {
		variance = round2(variance)
	}

	meta := parseJSONObject(metadataRaw.String)
	if note := mapString(req, "closing_note", "notes"); note != "" {
		meta["closing_note"] = note
	}
	if closedBy, hasClosedBy := mapInt64(req, "closed_by", "closed_by_user_id"); hasClosedBy && closedBy > 0 {
		meta["closed_by"] = closedBy
	}
	meta["total_sales"] = metrics.TotalSales
	meta["cash_sales"] = metrics.CashSales
	meta["non_cash_sales"] = metrics.NonCashSales
	meta["transaction_count"] = metrics.TransactionCount
	metaJSON := jsonStringOrDefault(meta, "{}")

	now := nowISO()
	_, err = db.Exec(`
		UPDATE cashier_sessions
		SET closing_time = ?,
		    closing_balance = ?,
		    expected_balance = ?,
		    variance = ?,
		    status = 'closed',
		    metadata = ?,
		    updated_at = ?
		WHERE id = ?
	`, now, closingBalance, expectedBalance, variance, metaJSON, now, sessionID)
	if err != nil {
		return offlineErr(500, fmt.Sprintf("failed to close cashier session: %v", err))
	}

	rec, err := loadCashierSessionRecord(db, sessionID)
	if err != nil {
		return offlineErr(500, fmt.Sprintf("failed to load closed cashier session: %v", err))
	}

	openTimeVal := strings.TrimSpace(openingTime.String)
	if openTimeVal == "" {
		openTimeVal = now
	}
	createdAtVal := strings.TrimSpace(createdAt.String)
	if createdAtVal == "" {
		createdAtVal = openTimeVal
	}

	_ = EnqueueOutboxRecord(db, "cashier_sessions", fmt.Sprintf("%d", sessionID), "UPDATE", map[string]interface{}{
		"id":               sessionID,
		"cashier_id":       cashierID,
		"pos_terminal_id":  posTerminalID,
		"session_number":   sessionNumber,
		"opening_time":     openTimeVal,
		"opening_balance":  openingBalance,
		"closing_time":     now,
		"closing_balance":  closingBalance,
		"expected_balance": expectedBalance,
		"variance":         variance,
		"status":           "closed",
		"metadata":         metaJSON,
		"created_at":       createdAtVal,
		"updated_at":       now,
	}, 25, sessionNumber)

	return offlineOK(200, "cashier session closed successfully", rec)
}

func offlineGetActiveCashierSession(db *sql.DB, req map[string]interface{}) map[string]interface{} {
	cashierID, _ := mapInt64(req, "cashier_id")
	posTerminalID, _ := mapInt64(req, "pos_terminal_id", "terminal_id")
	storeID, _ := mapInt64(req, "store_id")

	where := []string{"LOWER(COALESCE(cs.status, 'open')) = 'open'"}
	args := []interface{}{}

	if cashierID > 0 {
		where = append(where, "cs.cashier_id = ?")
		args = append(args, cashierID)
	}
	if posTerminalID > 0 {
		where = append(where, "cs.pos_terminal_id = ?")
		args = append(args, posTerminalID)
	}
	if storeID > 0 {
		where = append(where, "(c.store_id = ? OR pt.store_id = ?)")
		args = append(args, storeID, storeID)
	}

	query := fmt.Sprintf(`
		SELECT cs.id
		FROM cashier_sessions cs
		LEFT JOIN cashiers c ON c.id = cs.cashier_id
		LEFT JOIN pos_terminals pt ON pt.id = cs.pos_terminal_id
		WHERE %s
		ORDER BY cs.opening_time DESC, cs.id DESC
		LIMIT 1
	`, strings.Join(where, " AND "))

	var id int64
	err := db.QueryRow(query, args...).Scan(&id)
	if err == sql.ErrNoRows {
		return offlineOK(200, "no active cashier session found", nil)
	}
	if err != nil {
		return offlineErr(500, fmt.Sprintf("failed to query active cashier session: %v", err))
	}

	rec, err := loadCashierSessionRecord(db, id)
	if err != nil {
		return offlineErr(500, fmt.Sprintf("failed to load active cashier session: %v", err))
	}
	return offlineOK(200, "active cashier session fetched successfully", rec)
}

func offlineGetCashierSessionByID(db *sql.DB, req map[string]interface{}) map[string]interface{} {
	sessionID, ok := mapInt64(req, "id", "session_id", "cashier_session_id")
	if !ok || sessionID <= 0 {
		return offlineErr(400, "cashier session id is required")
	}

	rec, err := loadCashierSessionRecord(db, sessionID)
	if err == sql.ErrNoRows {
		return offlineErr(404, fmt.Sprintf("cashier session %d not found", sessionID))
	}
	if err != nil {
		return offlineErr(500, fmt.Sprintf("failed to load cashier session: %v", err))
	}
	return offlineOK(200, "cashier session fetched successfully", rec)
}

func offlineGetCashierSessionSummary(db *sql.DB, req map[string]interface{}) map[string]interface{} {
	sessionID, ok := mapInt64(req, "id", "session_id", "cashier_session_id")
	if !ok || sessionID <= 0 {
		return offlineErr(400, "cashier session id is required")
	}

	rec, err := loadCashierSessionRecord(db, sessionID)
	if err == sql.ErrNoRows {
		return offlineErr(404, fmt.Sprintf("cashier session %d not found", sessionID))
	}
	if err != nil {
		return offlineErr(500, fmt.Sprintf("failed to load cashier session: %v", err))
	}

	// Fetch itemized POS transactions for this session (includes populated restaurant order lines)
	txResp, _ := handlePosTransactionOfflineAction(db, "listTransactionsByCashierSession", map[string]interface{}{
		"cashier_session_id": sessionID,
		"limit":              200,
		"page":               1,
	})
	var transactions interface{} = []interface{}{}
	if txResp != nil {
		if txData, ok := txResp["data"]; ok && txData != nil {
			switch v := txData.(type) {
			case map[string]interface{}:
				if inner, ok := v["data"]; ok && inner != nil {
					transactions = inner
				}
			default:
				transactions = v
			}
		}
	}

	summary := map[string]interface{}{
		"session":                rec,
		"id":                     rec["id"],
		"session_number":         rec["session_number"],
		"status":                 rec["status"],
		"opening_time":           rec["opening_time"],
		"closing_time":           rec["closing_time"],
		"opening_balance":        rec["opening_balance"],
		"closing_balance":        rec["closing_balance"],
		"expected_balance":       rec["expected_balance"],
		"variance":               rec["variance"],
		"cash_sales":             rec["cash_sales"],
		"non_cash_sales":         rec["non_cash_sales"],
		"card_sales":             rec["card_sales"],
		"total_sales":            rec["total_sales"],
		"total_tax":              rec["total_tax"],
		"total_discount":         rec["total_discount"],
		"transaction_count":      rec["transaction_count"],
		"restaurant_order_count": rec["restaurant_order_count"],
		"payment_breakdown":      rec["payment_breakdown"],
		"transactions":           transactions,
	}
	return offlineOK(200, "cashier session summary fetched successfully", summary)
}

func offlineListCashierSessions(db *sql.DB, req map[string]interface{}) map[string]interface{} {
	statusFilter := strings.ToLower(strings.TrimSpace(mapString(req, "status", "tab", "filter")))
	cashierID, _ := mapInt64(req, "cashier_id")
	posTerminalID, _ := mapInt64(req, "pos_terminal_id", "terminal_id")
	storeID, _ := mapInt64(req, "store_id")
	search := strings.ToLower(strings.TrimSpace(mapString(req, "search", "query")))
	limit, okLim := mapInt64(req, "limit")
	if !okLim || limit <= 0 {
		limit = 200
	}
	offset, _ := mapInt64(req, "offset")
	if offset < 0 {
		offset = 0
	}

	baseWhere := []string{"1=1"}
	baseArgs := []interface{}{}

	if cashierID > 0 {
		baseWhere = append(baseWhere, "cs.cashier_id = ?")
		baseArgs = append(baseArgs, cashierID)
	}
	if posTerminalID > 0 {
		baseWhere = append(baseWhere, "cs.pos_terminal_id = ?")
		baseArgs = append(baseArgs, posTerminalID)
	}
	if storeID > 0 {
		baseWhere = append(baseWhere, "(c.store_id = ? OR pt.store_id = ? OR (c.store_id IS NULL AND pt.store_id IS NULL))")
		baseArgs = append(argsCopy(baseArgs), storeID, storeID)
	}
	if search != "" {
		like := "%" + search + "%"
		baseWhere = append(baseWhere, "(LOWER(cs.session_number) LIKE ? OR LOWER(COALESCE(c.cashier_code, '')) LIKE ? OR LOWER(COALESCE(u.username, '')) LIKE ? OR LOWER(COALESCE(pt.terminal_name, '')) LIKE ?)")
		baseArgs = append(argsCopy(baseArgs), like, like, like, like)
	}

	// Compute counts across all matching sessions (regardless of status filter) for tab badges
	var openCount, closedCount, totalCount int64
	countQuery := fmt.Sprintf(`
		SELECT
			COUNT(*) AS total_count,
			COALESCE(SUM(CASE WHEN LOWER(COALESCE(cs.status, 'open')) = 'open' THEN 1 ELSE 0 END), 0) AS open_count,
			COALESCE(SUM(CASE WHEN LOWER(COALESCE(cs.status, 'open')) = 'closed' THEN 1 ELSE 0 END), 0) AS closed_count
		FROM cashier_sessions cs
		LEFT JOIN cashiers c ON c.id = cs.cashier_id
		LEFT JOIN users u ON u.id = c.user_id
		LEFT JOIN pos_terminals pt ON pt.id = cs.pos_terminal_id
		WHERE %s
	`, strings.Join(baseWhere, " AND "))
	_ = db.QueryRow(countQuery, baseArgs...).Scan(&totalCount, &openCount, &closedCount)

	where := append([]string{}, baseWhere...)
	args := argsCopy(baseArgs)

	switch statusFilter {
	case "active", "open":
		where = append(where, "LOWER(COALESCE(cs.status, 'open')) = 'open'")
	case "close", "closed":
		where = append(where, "LOWER(COALESCE(cs.status, 'open')) = 'closed'")
	case "", "all", "history":
		// no status filter
	default:
		where = append(where, "LOWER(COALESCE(cs.status, 'open')) = ?")
		args = append(args, statusFilter)
	}

	query := fmt.Sprintf(`
		SELECT cs.id
		FROM cashier_sessions cs
		LEFT JOIN cashiers c ON c.id = cs.cashier_id
		LEFT JOIN users u ON u.id = c.user_id
		LEFT JOIN pos_terminals pt ON pt.id = cs.pos_terminal_id
		WHERE %s
		ORDER BY cs.opening_time DESC, cs.id DESC
		LIMIT ? OFFSET ?
	`, strings.Join(where, " AND "))
	args = append(args, limit, offset)

	rows, err := db.Query(query, args...)
	if err != nil {
		return offlineErr(500, fmt.Sprintf("failed to list cashier sessions: %v", err))
	}
	defer rows.Close()

	var ids []int64
	for rows.Next() {
		var id int64
		if scanErr := rows.Scan(&id); scanErr == nil {
			ids = append(ids, id)
		}
	}
	rows.Close()

	sessions := make([]map[string]interface{}, 0, len(ids))
	for _, id := range ids {
		if rec, loadErr := loadCashierSessionRecord(db, id); loadErr == nil {
			sessions = append(sessions, rec)
		}
	}

	resp := offlineOK(200, "cashier sessions fetched successfully", sessions)
	resp["counts"] = map[string]interface{}{
		"active":  openCount,
		"open":    openCount,
		"closed":  closedCount,
		"history": totalCount,
		"total":   totalCount,
	}
	return resp
}

func argsCopy(in []interface{}) []interface{} {
	out := make([]interface{}, len(in))
	copy(out, in)
	return out
}
