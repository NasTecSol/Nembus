package usecase

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"sort"
	"strings"
	"time"

	"github.com/NasTecSol/nembus-core/repository"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
)

var ErrStockAlertValidation = errors.New("invalid stock alert request")

type StockAlertSeverity string

const (
	StockSeverityOutOfStock StockAlertSeverity = "out_of_stock"
	StockSeverityLowStock   StockAlertSeverity = "low_stock"
	StockSeverityAll        StockAlertSeverity = "all"
)

func (s StockAlertSeverity) Valid() bool {
	switch s {
	case StockSeverityOutOfStock, StockSeverityLowStock, StockSeverityAll, "":
		return true
	default:
		return false
	}
}

func (s StockAlertSeverity) normalized() StockAlertSeverity {
	if s == "" {
		return StockSeverityAll
	}
	return s
}

type StockAlertFilter struct {
	OrganizationID int32
	StoreID        int32
	Severity       StockAlertSeverity
}

func (f StockAlertFilter) Validate() error {
	if f.OrganizationID <= 0 {
		return fmt.Errorf("%w: organization_id is required", ErrStockAlertValidation)
	}
	if !f.Severity.Valid() {
		return fmt.Errorf("%w: severity must be out_of_stock, low_stock, or all", ErrStockAlertValidation)
	}
	return nil
}

type StockAlertItem struct {
	ProductID    int32   `json:"product_id"`
	SKU          string  `json:"sku"`
	Barcode      string  `json:"barcode"`
	Name         string  `json:"name"`
	StoreID      int32   `json:"store_id"`
	OnHandQty    float64 `json:"on_hand_qty"`
	ReorderLevel float64 `json:"reorder_level"`
	DeficitQty   float64 `json:"deficit_qty"`
	CostPrice    float64 `json:"cost_price"`
	SellingPrice float64 `json:"selling_price"`
	Severity     string  `json:"severity"`
}

type StockAlertReport struct {
	StoreID         int32            `json:"store_id,omitempty"`
	Severity        string           `json:"severity"`
	OutOfStockCount int              `json:"out_of_stock_count"`
	LowStockCount   int              `json:"low_stock_count"`
	AlertCount      int              `json:"alert_count"`
	Items           []StockAlertItem `json:"items"`
}

type stockAlertRow struct {
	ProductID    int32
	SKU          string
	Barcode      string
	Name         string
	StoreID      int32
	OnHandQty    float64
	ReorderLevel float64
	CostPrice    float64
	SellingPrice float64
}

// GetStockAlerts evaluates current inventory_stock against product/store reorder thresholds.
func GetStockAlerts(ctx context.Context, pool *pgxpool.Pool, filter StockAlertFilter) (*StockAlertReport, error) {
	if err := filter.Validate(); err != nil {
		return nil, err
	}
	sev := filter.Severity.normalized()

	const q = `
SELECT
  p.id AS product_id,
  p.sku,
  COALESCE((
    SELECT pb.barcode FROM product_barcodes pb
    WHERE pb.product_id = p.id
    ORDER BY pb.is_primary DESC NULLS LAST, pb.id ASC
    LIMIT 1
  ), '') AS barcode,
  p.name,
  inv.store_id,
  COALESCE(inv.quantity_on_hand, 0)::float8 AS on_hand_qty,
  COALESCE(NULLIF(inv.reorder_level, 0), NULLIF(inv.min_stock_level, 0), NULLIF(p.reorder_level, 0), 0)::float8 AS reorder_level,
  COALESCE(p.cost_price, 0)::float8 AS cost_price,
  COALESCE(NULLIF(p.metadata->>'selling_price', '')::numeric, NULLIF(p.metadata->>'sale_price', '')::numeric, 0)::float8 AS selling_price
FROM inventory_stock inv
JOIN products p ON p.id = inv.product_id AND p.organization_id = $1
WHERE p.organization_id = $1
  AND COALESCE(p.is_active, true) = true
  AND COALESCE(p.track_inventory, true) = true
  AND ($2::int = 0 OR inv.store_id = $2::int)
  AND (
    COALESCE(inv.quantity_on_hand, 0) <= 0
    OR (
      COALESCE(NULLIF(inv.reorder_level, 0), NULLIF(inv.min_stock_level, 0), NULLIF(p.reorder_level, 0), 0) > 0
      AND COALESCE(inv.quantity_on_hand, 0) <= COALESCE(NULLIF(inv.reorder_level, 0), NULLIF(inv.min_stock_level, 0), NULLIF(p.reorder_level, 0), 0)
    )
  )
ORDER BY (COALESCE(inv.quantity_on_hand, 0) <= 0) DESC,
         (COALESCE(NULLIF(inv.reorder_level, 0), NULLIF(inv.min_stock_level, 0), NULLIF(p.reorder_level, 0), 0) - COALESCE(inv.quantity_on_hand, 0)) DESC,
         p.name ASC`

	rows, err := pool.Query(ctx, q, filter.OrganizationID, filter.StoreID)
	if err != nil {
		return nil, fmt.Errorf("stock alerts query: %w", err)
	}
	defer rows.Close()

	out := &StockAlertReport{
		StoreID:  filter.StoreID,
		Severity: string(sev),
		Items:    []StockAlertItem{},
	}
	for rows.Next() {
		var r stockAlertRow
		if err := rows.Scan(&r.ProductID, &r.SKU, &r.Barcode, &r.Name, &r.StoreID, &r.OnHandQty, &r.ReorderLevel, &r.CostPrice, &r.SellingPrice); err != nil {
			return nil, fmt.Errorf("stock alerts scan: %w", err)
		}
		item := StockAlertItem{
			ProductID:    r.ProductID,
			SKU:          r.SKU,
			Barcode:      r.Barcode,
			Name:         r.Name,
			StoreID:      r.StoreID,
			OnHandQty:    r.OnHandQty,
			ReorderLevel: r.ReorderLevel,
			CostPrice:    r.CostPrice,
			SellingPrice: r.SellingPrice,
		}
		if r.OnHandQty <= 0 {
			item.Severity = string(StockSeverityOutOfStock)
			item.DeficitQty = math.Max(r.ReorderLevel-r.OnHandQty, 0)
			if item.DeficitQty == 0 && r.OnHandQty < 0 {
				item.DeficitQty = -r.OnHandQty
			}
		} else {
			item.Severity = string(StockSeverityLowStock)
			item.DeficitQty = math.Max(r.ReorderLevel-r.OnHandQty, 0)
		}

		switch sev {
		case StockSeverityOutOfStock:
			if item.Severity != string(StockSeverityOutOfStock) {
				continue
			}
		case StockSeverityLowStock:
			if item.Severity != string(StockSeverityLowStock) {
				continue
			}
		}
		out.Items = append(out.Items, item)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("stock alerts rows: %w", err)
	}

	for _, it := range out.Items {
		switch it.Severity {
		case string(StockSeverityOutOfStock):
			out.OutOfStockCount++
		case string(StockSeverityLowStock):
			out.LowStockCount++
		}
	}
	out.AlertCount = len(out.Items)

	// Stable ranking: out_of_stock first, then deficit desc, then name.
	sort.SliceStable(out.Items, func(i, j int) bool {
		a, b := out.Items[i], out.Items[j]
		if a.Severity != b.Severity {
			return a.Severity == string(StockSeverityOutOfStock)
		}
		if a.DeficitQty != b.DeficitQty {
			return a.DeficitQty > b.DeficitQty
		}
		if a.OnHandQty != b.OnHandQty {
			return a.OnHandQty < b.OnHandQty
		}
		return strings.ToLower(a.Name) < strings.ToLower(b.Name)
	})

	return out, nil
}

type StockAlertThresholdUpdate struct {
	ProductID     int32    `json:"product_id"`
	StoreID       int32    `json:"store_id,omitempty"` // 0 => update product default reorder_level
	ReorderLevel  *float64 `json:"reorder_level,omitempty"`
	MinStockLevel *float64 `json:"min_stock_level,omitempty"`
}

type UpdateStockAlertThresholdsRequest struct {
	Items         []StockAlertThresholdUpdate `json:"items"`
	ProductID     int32                       `json:"product_id,omitempty"`
	StoreID       int32                       `json:"store_id,omitempty"`
	ReorderLevel  *float64                    `json:"reorder_level,omitempty"`
	MinStockLevel *float64                    `json:"min_stock_level,omitempty"`
}

func (r UpdateStockAlertThresholdsRequest) Normalize() []StockAlertThresholdUpdate {
	items := make([]StockAlertThresholdUpdate, 0, len(r.Items)+1)
	items = append(items, r.Items...)
	// Support single-item payload
	if r.ProductID > 0 && (r.ReorderLevel != nil || r.MinStockLevel != nil) {
		items = append(items, StockAlertThresholdUpdate{
			ProductID:     r.ProductID,
			StoreID:       r.StoreID,
			ReorderLevel:  r.ReorderLevel,
			MinStockLevel: r.MinStockLevel,
		})
	}
	return items
}

type StockAlertThresholdUpdateResult struct {
	ProductID        int32   `json:"product_id"`
	StoreID          int32   `json:"store_id,omitempty"`
	ReorderLevel     float64 `json:"reorder_level"`
	MinStockLevel    float64 `json:"min_stock_level,omitempty"`
	UpdatedInventory bool    `json:"updated_inventory"`
	UpdatedProduct   bool    `json:"updated_product"`
}

type UpdateStockAlertThresholdsResponse struct {
	Updated int                               `json:"updated"`
	Items   []StockAlertThresholdUpdateResult `json:"items"`
}

// UpdateStockAlertThresholds updates product/store reorder thresholds.
// For store-specific updates it targets inventory_stock rows (org-scoped via product).
// For product-level updates (store_id==0) it updates products.reorder_level.
func UpdateStockAlertThresholds(ctx context.Context, pool *pgxpool.Pool, orgID int32, req UpdateStockAlertThresholdsRequest) (*UpdateStockAlertThresholdsResponse, error) {
	if orgID <= 0 {
		return nil, fmt.Errorf("%w: organization_id is required", ErrStockAlertValidation)
	}
	items := req.Normalize()
	if len(items) == 0 {
		return nil, fmt.Errorf("%w: at least one threshold update item is required", ErrStockAlertValidation)
	}
	out := &UpdateStockAlertThresholdsResponse{Items: []StockAlertThresholdUpdateResult{}}

	for _, it := range items {
		if it.ProductID <= 0 {
			return nil, fmt.Errorf("%w: product_id is required", ErrStockAlertValidation)
		}
		if it.ReorderLevel == nil && it.MinStockLevel == nil {
			return nil, fmt.Errorf("%w: reorder_level or min_stock_level is required", ErrStockAlertValidation)
		}
		if it.ReorderLevel != nil && *it.ReorderLevel < 0 {
			return nil, fmt.Errorf("%w: reorder_level must be >= 0", ErrStockAlertValidation)
		}
		if it.MinStockLevel != nil && *it.MinStockLevel < 0 {
			return nil, fmt.Errorf("%w: min_stock_level must be >= 0", ErrStockAlertValidation)
		}

		res := StockAlertThresholdUpdateResult{ProductID: it.ProductID, StoreID: it.StoreID}
		if it.ReorderLevel != nil {
			res.ReorderLevel = *it.ReorderLevel
		}
		if it.MinStockLevel != nil {
			res.MinStockLevel = *it.MinStockLevel
		}

		// Ensure product belongs to org.
		var exists bool
		if err := pool.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM products WHERE id=$1 AND organization_id=$2)`, it.ProductID, orgID).Scan(&exists); err != nil {
			return nil, fmt.Errorf("stock alert threshold product lookup: %w", err)
		}
		if !exists {
			return nil, fmt.Errorf("%w: product %d not found in organization", ErrStockAlertValidation, it.ProductID)
		}

		if it.StoreID > 0 {
			// Update store-specific inventory_stock thresholds (org-scoped via product join).
			const uq = `
UPDATE inventory_stock inv
SET reorder_level = COALESCE($4, inv.reorder_level),
    min_stock_level = COALESCE($5, inv.min_stock_level),
    updated_at = NOW()
FROM products p
WHERE inv.product_id = p.id
  AND p.organization_id = $1
  AND inv.product_id = $2
  AND inv.store_id = $3`
			tag, err := pool.Exec(ctx, uq, orgID, it.ProductID, it.StoreID, it.ReorderLevel, it.MinStockLevel)
			if err != nil {
				return nil, fmt.Errorf("stock alert threshold inventory update: %w", err)
			}
			res.UpdatedInventory = tag.RowsAffected() > 0

			// If no inventory_stock row existed for this store/product, fall back to product default
			// so the threshold is not silently lost.
			if !res.UpdatedInventory && it.ReorderLevel != nil {
				ct, err := pool.Exec(ctx, `UPDATE products SET reorder_level=$3, updated_at=NOW() WHERE id=$1 AND organization_id=$2`, it.ProductID, orgID, *it.ReorderLevel)
				if err != nil {
					return nil, fmt.Errorf("stock alert threshold product fallback update: %w", err)
				}
				res.UpdatedProduct = ct.RowsAffected() > 0
			}
		} else {
			// Product-level default
			if it.ReorderLevel != nil {
				ct, err := pool.Exec(ctx, `UPDATE products SET reorder_level=$3, updated_at=NOW() WHERE id=$1 AND organization_id=$2`, it.ProductID, orgID, *it.ReorderLevel)
				if err != nil {
					return nil, fmt.Errorf("stock alert threshold product update: %w", err)
				}
				res.UpdatedProduct = ct.RowsAffected() > 0
			}
			if it.MinStockLevel != nil {
				// Apply min_stock_level to all org inventory rows for this product when no store is specified.
				tag, err := pool.Exec(ctx, `
UPDATE inventory_stock inv
SET min_stock_level = $3, updated_at = NOW()
FROM products p
WHERE inv.product_id = p.id AND p.organization_id = $1 AND inv.product_id = $2`, orgID, it.ProductID, *it.MinStockLevel)
				if err != nil {
					return nil, fmt.Errorf("stock alert threshold product min_stock update: %w", err)
				}
				res.UpdatedInventory = tag.RowsAffected() > 0 || res.UpdatedInventory
			}
		}

		out.Items = append(out.Items, res)
		out.Updated++
	}
	return out, nil
}

// ---------------------------
// Notification Inbox (SME/Admin feed)
// ---------------------------

type NotificationInboxItem struct {
	ID        string  `json:"id"`
	Title     string  `json:"title"`
	Message   string  `json:"message"`
	ActionURL *string `json:"action_url,omitempty"`
	IsRead    bool    `json:"is_read"`
	ReadAt    *string `json:"read_at,omitempty"`
	CreatedAt *string `json:"created_at,omitempty"`
	Type      string  `json:"type"`
	Severity  string  `json:"severity"`
}

type NotificationInboxResponse struct {
	Items       []NotificationInboxItem `json:"items"`
	UnreadCount int64                   `json:"unread_count"`
	Limit       int32                   `json:"limit"`
	Offset      int32                   `json:"offset"`
}

func classifyInboxType(actionURL string, title string) (string, string) {
	lowerURL := strings.ToLower(actionURL)
	lowerTitle := strings.ToLower(title)
	switch {
	case strings.Contains(lowerURL, "/inventory/stock-alerts") || strings.Contains(lowerTitle, "low stock") || strings.Contains(lowerTitle, "out of stock"):
		sev := "warning"
		if strings.Contains(lowerTitle, "out of stock") {
			sev = "critical"
		}
		return "stock_alert", sev
	case strings.Contains(lowerURL, "digest=weekly") || strings.Contains(lowerTitle, "weekly") && strings.Contains(lowerTitle, "digest"):
		return "weekly_margin_digest", "info"
	case strings.Contains(lowerURL, "digest=monthly") || strings.Contains(lowerTitle, "monthly") && strings.Contains(lowerTitle, "digest"):
		return "monthly_margin_digest", "info"
	case strings.Contains(lowerTitle, "margin") && strings.Contains(lowerTitle, "digest"):
		return "margin_digest", "info"
	default:
		return "notification", "info"
	}
}

func ListNotificationInbox(ctx context.Context, repo *repository.Queries, orgID, userID int32, limit, offset int32, unreadOnly bool) (*NotificationInboxResponse, error) {
	if repo == nil {
		return nil, errors.New("repository not configured")
	}
	if orgID <= 0 || userID <= 0 {
		return nil, fmt.Errorf("%w: organization_id and user_id are required", ErrStockAlertValidation)
	}
	if limit <= 0 {
		limit = 20
	}
	if limit > 100 {
		limit = 100
	}
	if offset < 0 {
		offset = 0
	}

	var isRead *bool
	if unreadOnly {
		f := false
		isRead = &f
	}
	rows, err := repo.ListUserNotifications(ctx, repository.ListUserNotificationsParams{
		OrganizationID: orgID,
		UserID:         userID,
		IsRead:         boolPtrToPgBool(isRead),
		LimitCount:     limit,
		OffsetCount:    offset,
	})
	if err != nil {
		return nil, fmt.Errorf("list inbox: %w", err)
	}
	unread, err := repo.GetUnreadNotificationCount(ctx, repository.GetUnreadNotificationCountParams{
		OrganizationID: orgID,
		UserID:         userID,
	})
	if err != nil {
		return nil, fmt.Errorf("inbox unread count: %w", err)
	}

	items := make([]NotificationInboxItem, 0, len(rows))
	for _, n := range rows {
		var actionURL *string
		if n.ActionUrl.Valid && strings.TrimSpace(n.ActionUrl.String) != "" {
			v := n.ActionUrl.String
			actionURL = &v
		}
		var readAt *string
		if n.ReadAt.Valid {
			s := n.ReadAt.Time.UTC().Format(time.RFC3339)
			readAt = &s
		}
		var createdAt *string
		if n.CreatedAt.Valid {
			s := n.CreatedAt.Time.UTC().Format(time.RFC3339)
			createdAt = &s
		}
		typ, sev := classifyInboxType(stringOrEmpty(actionURL), n.Title)
		items = append(items, NotificationInboxItem{
			ID:        uuidString(n.ID),
			Title:     n.Title,
			Message:   n.Message,
			ActionURL: actionURL,
			IsRead:    n.IsRead.Valid && n.IsRead.Bool,
			ReadAt:    readAt,
			CreatedAt: createdAt,
			Type:      typ,
			Severity:  sev,
		})
	}
	return &NotificationInboxResponse{Items: items, UnreadCount: unread, Limit: limit, Offset: offset}, nil
}

func MarkInboxNotificationRead(ctx context.Context, repo *repository.Queries, orgID, userID int32, notifID uuid.UUID) (*NotificationInboxItem, error) {
	if repo == nil {
		return nil, errors.New("repository not configured")
	}
	n, err := repo.MarkUserNotificationAsRead(ctx, repository.MarkUserNotificationAsReadParams{ID: notifID, UserID: userID})
	if err != nil {
		return nil, err
	}
	if n.OrganizationID != orgID {
		return nil, fmt.Errorf("notification not found")
	}
	var actionURL *string
	if n.ActionUrl.Valid && strings.TrimSpace(n.ActionUrl.String) != "" {
		v := n.ActionUrl.String
		actionURL = &v
	}
	var readAt *string
	if n.ReadAt.Valid {
		s := n.ReadAt.Time.UTC().Format(time.RFC3339)
		readAt = &s
	}
	var createdAt *string
	if n.CreatedAt.Valid {
		s := n.CreatedAt.Time.UTC().Format(time.RFC3339)
		createdAt = &s
	}
	typ, sev := classifyInboxType(stringOrEmpty(actionURL), n.Title)
	return &NotificationInboxItem{
		ID:        uuidString(n.ID),
		Title:     n.Title,
		Message:   n.Message,
		ActionURL: actionURL,
		IsRead:    n.IsRead.Valid && n.IsRead.Bool,
		ReadAt:    readAt,
		CreatedAt: createdAt,
		Type:      typ,
		Severity:  sev,
	}, nil
}

func boolPtrToPgBool(b *bool) pgtype.Bool {
	if b == nil {
		return pgtype.Bool{}
	}
	return pgtype.Bool{Bool: *b, Valid: true}
}

func uuidString(id uuid.UUID) string { return id.String() }
func stringOrEmpty(s *string) string {
	if s == nil {
		return ""
	}
	return *s
}

type EvaluateAlertsRequest struct {
	StoreID int32 `json:"store_id,omitempty"`
	// If true, also emit weekly/monthly sales-margin digest cards.
	IncludeDigests *bool `json:"include_digests,omitempty"`
}

type EvaluateAlertsResponse struct {
	Created              int      `json:"created"`
	SkippedDuplicates    int      `json:"skipped_duplicates"`
	LowStockAlerts       int      `json:"low_stock_alerts"`
	OutOfStockAlerts     int      `json:"out_of_stock_alerts"`
	DigestsCreated       int      `json:"digests_created"`
	EvaluatedAt          string   `json:"evaluated_at"`
	GeneratedTypes       []string `json:"generated_types"`
}

func EvaluateStockAlertsAndDigests(ctx context.Context, pool *pgxpool.Pool, repo *repository.Queries, orgID, userID int32, req EvaluateAlertsRequest) (*EvaluateAlertsResponse, error) {
	if pool == nil {
		return nil, errors.New("database pool not configured")
	}
	if repo == nil {
		return nil, errors.New("repository not configured")
	}
	if orgID <= 0 || userID <= 0 {
		return nil, fmt.Errorf("%w: organization_id and user_id are required", ErrStockAlertValidation)
	}
	includeDigests := true
	if req.IncludeDigests != nil {
		includeDigests = *req.IncludeDigests
	}

	now := time.Now().UTC()
	resp := &EvaluateAlertsResponse{EvaluatedAt: now.Format(time.RFC3339), GeneratedTypes: []string{}}

	// 1) Stock alerts (low_stock + out_of_stock)
	alerts, err := GetStockAlerts(ctx, pool, StockAlertFilter{OrganizationID: orgID, StoreID: req.StoreID, Severity: StockSeverityAll})
	if err != nil {
		return nil, err
	}
	resp.OutOfStockAlerts = alerts.OutOfStockCount
	resp.LowStockAlerts = alerts.LowStockCount

	// Limit to avoid spamming inbox on large catalogs; prioritize out_of_stock then deficit.
	maxAlerts := 25
	for i, item := range alerts.Items {
		if i >= maxAlerts {
			break
		}
		actionURL := fmt.Sprintf("/inventory/stock-alerts?product_id=%d&store_id=%d", item.ProductID, item.StoreID)
		title := "Low stock alert"
		severity := "low_stock"
		if item.Severity == string(StockSeverityOutOfStock) {
			title = "Out of stock alert"
			severity = "out_of_stock"
		}
		title = fmt.Sprintf("%s: %s", title, item.Name)
		msg := fmt.Sprintf("%s (SKU %s) at store %d is %s. On hand: %.2f, reorder level: %.2f, deficit: %.2f.",
			item.Name, item.SKU, item.StoreID, strings.ReplaceAll(severity, "_", " "), item.OnHandQty, item.ReorderLevel, item.DeficitQty)

		created, err := createInboxNotificationIfNotDuplicate(ctx, pool, repo, orgID, userID, title, msg, actionURL, "stock_alert")
		if err != nil {
			return nil, err
		}
		if created {
			resp.Created++
		} else {
			resp.SkippedDuplicates++
		}
	}
	if resp.OutOfStockAlerts > 0 || resp.LowStockAlerts > 0 {
		resp.GeneratedTypes = append(resp.GeneratedTypes, "low_stock_alert")
	}

	// 2) Weekly / monthly margin digests
	if includeDigests {
		// Weekly digest (current ISO week)
		year, week := now.ISOWeek()
		weekKey := fmt.Sprintf("%04d-W%02d", year, week)
		weekAction := fmt.Sprintf("/reports/weekly?digest=%s", weekKey)
		weekTitle := fmt.Sprintf("Weekly sales & margin digest (%s)", weekKey)
		weekMsg, err := buildDigestMessage(ctx, pool, orgID, "weekly", now)
		if err != nil {
			// Do not fail whole evaluation for digest computation; emit a minimal digest.
			weekMsg = fmt.Sprintf("Weekly sales & margin digest for %s is ready. Open Reports to review sales, margins, and low-stock impact.", weekKey)
		}
		created, err := createInboxNotificationIfNotDuplicate(ctx, pool, repo, orgID, userID, weekTitle, weekMsg, weekAction, "weekly_margin_digest")
		if err != nil {
			return nil, err
		}
		if created {
			resp.Created++
			resp.DigestsCreated++
			resp.GeneratedTypes = append(resp.GeneratedTypes, "weekly_margin_digest")
		} else {
			resp.SkippedDuplicates++
		}

		// Monthly digest (current month)
		monthKey := now.Format("2006-01")
		monthAction := fmt.Sprintf("/reports/monthly?digest=%s", monthKey)
		monthTitle := fmt.Sprintf("Monthly sales & margin digest (%s)", monthKey)
		monthMsg, err := buildDigestMessage(ctx, pool, orgID, "monthly", now)
		if err != nil {
			monthMsg = fmt.Sprintf("Monthly sales & margin digest for %s is ready. Open Reports to review sales, margins, and P&L.", monthKey)
		}
		created, err = createInboxNotificationIfNotDuplicate(ctx, pool, repo, orgID, userID, monthTitle, monthMsg, monthAction, "monthly_margin_digest")
		if err != nil {
			return nil, err
		}
		if created {
			resp.Created++
			resp.DigestsCreated++
			resp.GeneratedTypes = append(resp.GeneratedTypes, "monthly_margin_digest")
		} else {
			resp.SkippedDuplicates++
		}
	}

	return resp, nil
}

func createInboxNotificationIfNotDuplicate(ctx context.Context, pool *pgxpool.Pool, repo *repository.Queries, orgID, userID int32, title, message, actionURL, kind string) (bool, error) {
	// Idempotency: skip if same user/org/action_url already exists (read or unread) to avoid spam.
	// For stock alerts we also skip if an unread one exists for same action_url.
	const existsQ = `SELECT EXISTS(
		SELECT 1 FROM user_notifications
		WHERE organization_id = $1 AND user_id = $2 AND action_url = $3
		  AND ($4 = 'stock_alert' AND is_read = false OR $4 <> 'stock_alert')
	)`
	var exists bool
	if err := pool.QueryRow(ctx, existsQ, orgID, userID, actionURL, kind).Scan(&exists); err != nil {
		return false, fmt.Errorf("inbox dedupe check: %w", err)
	}
	if exists {
		return false, nil
	}
	_, err := repo.CreateUserNotification(ctx, repository.CreateUserNotificationParams{
		OrganizationID: orgID,
		UserID:         userID,
		Title:          title,
		Message:        message,
		ActionUrl:      pgtype.Text{String: actionURL, Valid: true},
	})
	if err != nil {
		return false, fmt.Errorf("create inbox notification: %w", err)
	}
	return true, nil
}

func buildDigestMessage(ctx context.Context, pool *pgxpool.Pool, orgID int32, period string, now time.Time) (string, error) {
	var (
		from, to time.Time
		label    string
	)
	switch period {
	case "weekly":
		// current week (Mon-Sun) up to now
		weekday := int(now.Weekday())
		if weekday == 0 {
			weekday = 7
		}
		from = time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, time.UTC).AddDate(0, 0, -(weekday - 1))
		to = from.AddDate(0, 0, 7).Add(-time.Nanosecond)
		label = "Weekly"
	default:
		from = time.Date(now.Year(), now.Month(), 1, 0, 0, 0, 0, time.UTC)
		to = from.AddDate(0, 1, 0).Add(-time.Nanosecond)
		label = "Monthly"
		period = "monthly"
	}

	filter := SalesSummaryFilter{OrganizationID: orgID, Period: SalesSummaryPeriod(period), DateFrom: from, DateTo: to}
	if err := filter.Validate(); err != nil {
		// monthly is valid; weekly also valid
		filter.Period = PeriodMonthly
	}
	summary, err := GetSalesSummaryReport(ctx, pool, filter)
	if err != nil {
		return "", err
	}
	net := summary.KPIs.NetSales
	txn := summary.KPIs.TransactionCount
	tax := summary.KPIs.TaxTotal
	delta := "n/a"
	if summary.KPIs.PriorPeriodDeltaPct != nil {
		delta = fmt.Sprintf("%.2f%%", *summary.KPIs.PriorPeriodDeltaPct)
	}

	marginLine := ""
	margin, err := GetProductMarginReport(ctx, pool, ProductMarginFilter{OrganizationID: orgID, Period: MarginReportPeriod(period), DateFrom: from, DateTo: to})
	if err == nil {
		marginLine = fmt.Sprintf(" Gross profit: %.2f (margin %.2f%%).", margin.Summary.GrossProfit, margin.Summary.GrossMarginPct)
	}
	return fmt.Sprintf("%s digest: Net sales %.2f %s across %d transactions (tax %.2f). Prior-period delta: %s.%s Open Reports for full P&L and product margins.", label, net, summary.CurrencyCode, txn, tax, delta, marginLine), nil
}

// helper to keep json import used when we later extend; also used by potential callers.
var _ = json.Marshal
