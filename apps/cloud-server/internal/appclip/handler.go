package appclip

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/NasTecSol/nembus-core/middleware"
	"github.com/NasTecSol/nembus-core/middleware/manager"
	"github.com/NasTecSol/nembus-core/repository"
	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
)

// Config holds public domain, Apple Team/Bundle ID, and Android App Links settings.
type Config struct {
	PublicBaseURL             string
	AppleTeamID               string
	AppBundleID               string
	ClipBundleID              string
	AndroidPackageName        string
	AndroidSHA256Fingerprints []string
}

func DefaultConfig() Config {
	return Config{
		PublicBaseURL:      "https://nembus.nashrms.com",
		AppleTeamID:        "4Y49KAWKZE",
		AppBundleID:        "com.nastecsol.nembus",
		ClipBundleID:       "com.nastecsol.nembus.Clip",
		AndroidPackageName: "com.nastecsol.nembus",
		AndroidSHA256Fingerprints: []string{
			"E0:AB:1C:59:D1:93:D2:52:69:90:8E:FB:05:00:85:A8:F3:1E:0E:CE:D1:A6:06:D8:2D:28:8D:92:FB:9A:7A:24",
		},
	}
}

// TenantDataResolver abstracts live tenant DB lookups so handlers are cleanly testable.
type TenantDataResolver interface {
	LookupOrder(ctx context.Context, tenantSlug, orderID string) (*LiveOrderData, error)
	LookupProductByBarcode(ctx context.Context, tenantSlug string, storeID int64, barcode string) (*PriceCheckProduct, error)
	LookupStoreMeta(ctx context.Context, tenantSlug string, storeID int64) (shopName string, currency string, err error)
}

// LiveOrderData holds live order state retrieved from a tenant DB.
type LiveOrderData struct {
	OrderID      string
	OrderNumber  string
	ShopName     string
	Status       string
	ETAMinutes   int
	ItemsSummary string
	UpdatedAt    int64
}

// PriceCheckProduct is the minimal price-tag view returned to retail customers.
type PriceCheckProduct struct {
	Found     bool    `json:"found"`
	Name      string  `json:"name"`
	SKU       string  `json:"sku"`
	Barcode   string  `json:"barcode"`
	Price     float64 `json:"price"`
	Currency  string  `json:"currency"`
	StoreName string  `json:"storeName,omitempty"`
}

// PublicOrderResponse is returned to the iOS App Clip and web fallback tracker.
type PublicOrderResponse struct {
	Token        string `json:"token"`
	OrderID      string `json:"orderId"`
	OrderNumber  string `json:"orderNumber"`
	ShopName     string `json:"shopName"`
	Status       string `json:"status"`
	ETAMinutes   int    `json:"etaMinutes"`
	ItemsSummary string `json:"itemsSummary"`
	UpdatedAt    int64  `json:"updatedAt"`
	Synced       bool   `json:"synced"`
}

// PGResolver resolves live order & product pricing from tenant PostgreSQL pools.
type PGResolver struct {
	tenantManager *manager.Manager
}

func NewPGResolver(tm *manager.Manager) *PGResolver {
	return &PGResolver{tenantManager: tm}
}

func (r *PGResolver) LookupOrder(ctx context.Context, tenantSlug, orderID string) (*LiveOrderData, error) {
	if r.tenantManager == nil || tenantSlug == "" || orderID == "" {
		return nil, pgx.ErrNoRows
	}
	pool, err := r.tenantManager.GetPool(ctx, tenantSlug)
	if err != nil {
		return nil, err
	}

	var (
		id          string
		orderNumber string
		status      string
		updatedAt   time.Time
		shopName    string
		etaMinutes  int
	)

	// Query restaurant_orders first (primary cafe/restaurant use case).
	err = pool.QueryRow(ctx, `
		SELECT
			ro.id::text,
			COALESCE(ro.order_number, ro.id::text),
			COALESCE(ro.status, 'received'),
			COALESCE(ro.updated_at, ro.created_at, NOW()),
			COALESCE(s.name, ''),
			COALESCE((ro.metadata->>'eta_minutes')::int, 10)
		FROM restaurant_orders ro
		LEFT JOIN stores s ON s.id = ro.store_id
		WHERE ro.id::text = $1 OR ro.order_number = $1
		ORDER BY ro.created_at DESC
		LIMIT 1
	`, orderID).Scan(&id, &orderNumber, &status, &updatedAt, &shopName, &etaMinutes)

	if err != nil {
		return nil, err
	}

	// Build concise items summary.
	rows, err := pool.Query(ctx, `
		SELECT COALESCE(mi.name, 'Item'), COALESCE(roi.quantity, 1)
		FROM restaurant_order_items roi
		LEFT JOIN menu_items mi ON mi.id = roi.menu_item_id
		WHERE roi.order_id::text = $1
		ORDER BY roi.id ASC
		LIMIT 10
	`, id)
	var parts []string
	if err == nil {
		defer rows.Close()
		for rows.Next() {
			var name string
			var qty float64
			if scanErr := rows.Scan(&name, &qty); scanErr == nil {
				if qty == float64(int(qty)) {
					parts = append(parts, fmt.Sprintf("%d× %s", int(qty), name))
				} else {
					parts = append(parts, fmt.Sprintf("%.1f× %s", qty, name))
				}
			}
		}
	}

	return &LiveOrderData{
		OrderID:      id,
		OrderNumber:  orderNumber,
		ShopName:     shopName,
		Status:       normalizeOrderStatus(status),
		ETAMinutes:   etaMinutes,
		ItemsSummary: strings.Join(parts, ", "),
		UpdatedAt:    updatedAt.UTC().Unix(),
	}, nil
}

func (r *PGResolver) LookupProductByBarcode(ctx context.Context, tenantSlug string, storeID int64, barcode string) (*PriceCheckProduct, error) {
	if r.tenantManager == nil || tenantSlug == "" || barcode == "" {
		return nil, pgx.ErrNoRows
	}
	pool, err := r.tenantManager.GetPool(ctx, tenantSlug)
	if err != nil {
		return nil, err
	}

	// Prefer direct SQL lookup so it works reliably across all tenant DBs even if
	// fn_pos_get_product_by_barcode has an older PL/pgSQL definition.
	// Respect store_price_lists (store default → store assigned) when storeID > 0,
	// falling back to global retail/default price lists if no store price list matches
	// or if store_price_lists has not been migrated yet.
	var (
		name         string
		sku          string
		matchedCode  string
		priceNum     pgtype.Numeric
		currencyCode string
	)
	err = pool.QueryRow(ctx, `
		SELECT
			COALESCE(p.name, ''),
			COALESCE(p.sku, ''),
			COALESCE(pb.barcode, $1),
			COALESCE(pp.price, 0),
			COALESCE(pl.currency_code, '')
		FROM product_barcodes pb
		JOIN products p ON p.id = pb.product_id AND p.is_active = true
		LEFT JOIN product_prices pp
			ON pp.product_id = p.id
			AND pp.is_active = true
			AND (pb.product_variant_id IS NULL OR pp.product_variant_id IS NULL OR pp.product_variant_id = pb.product_variant_id)
		LEFT JOIN price_lists pl
			ON pl.id = pp.price_list_id
			AND pl.is_active = true
		LEFT JOIN store_price_lists spl
			ON spl.price_list_id = pl.id
			AND spl.store_id = $2
			AND spl.is_active = true
		WHERE pb.barcode = $1
		ORDER BY
			(pp.product_variant_id IS NOT DISTINCT FROM pb.product_variant_id) DESC,
			COALESCE(spl.is_default, false) DESC,
			(spl.id IS NOT NULL) DESC,
			(pl.price_list_type = 'retail') DESC,
			COALESCE(pl.is_default, false) DESC,
			COALESCE(pp.min_quantity, 1) ASC,
			pp.id ASC
		LIMIT 1
	`, barcode, storeID).Scan(&name, &sku, &matchedCode, &priceNum, &currencyCode)
	if err != nil && strings.Contains(err.Error(), "store_price_lists") {
		err = pool.QueryRow(ctx, `
			SELECT
				COALESCE(p.name, ''),
				COALESCE(p.sku, ''),
				COALESCE(pb.barcode, $1),
				COALESCE(pp.price, 0),
				COALESCE(pl.currency_code, '')
			FROM product_barcodes pb
			JOIN products p ON p.id = pb.product_id AND p.is_active = true
			LEFT JOIN product_prices pp
				ON pp.product_id = p.id
				AND pp.is_active = true
				AND (pb.product_variant_id IS NULL OR pp.product_variant_id IS NULL OR pp.product_variant_id = pb.product_variant_id)
			LEFT JOIN price_lists pl
				ON pl.id = pp.price_list_id
				AND pl.is_active = true
			WHERE pb.barcode = $1
			ORDER BY
				(pp.product_variant_id IS NOT DISTINCT FROM pb.product_variant_id) DESC,
				(pl.price_list_type = 'retail') DESC,
				COALESCE(pl.is_default, false) DESC,
				COALESCE(pp.min_quantity, 1) ASC,
				pp.id ASC
			LIMIT 1
		`, barcode).Scan(&name, &sku, &matchedCode, &priceNum, &currencyCode)
	}
	if err == nil {
		return &PriceCheckProduct{
			Found:    true,
			Name:     name,
			SKU:      sku,
			Barcode:  firstNonEmpty(matchedCode, barcode),
			Price:    numericToFloat64(priceNum),
			Currency: currencyCode,
		}, nil
	}

	// Fallback to SQLC POS helper if direct lookup returned no rows.
	queries := repository.New(pool)
	row, fbErr := queries.PosGetProductByBarcode(ctx, barcode, int32(storeID))
	if fbErr != nil {
		return nil, err
	}

	price := numericToFloat64(row.EffectivePrice)
	if price <= 0 {
		price = numericToFloat64(row.RetailPrice)
	}
	bc := barcode
	if row.Barcode.Valid && strings.TrimSpace(row.Barcode.String) != "" {
		bc = row.Barcode.String
	}

	return &PriceCheckProduct{
		Found:   true,
		Name:    row.ProductName,
		SKU:     row.Sku,
		Barcode: bc,
		Price:   price,
	}, nil
}

func numericToFloat64(n interface{ Float64Value() (pgtype.Float8, error) }) float64 {
	if f, err := n.Float64Value(); err == nil && f.Valid {
		return f.Float64
	}
	return 0
}

func (r *PGResolver) LookupStoreMeta(ctx context.Context, tenantSlug string, storeID int64) (string, string, error) {
	if r.tenantManager == nil || tenantSlug == "" || storeID <= 0 {
		return "", "SAR", nil
	}
	pool, err := r.tenantManager.GetPool(ctx, tenantSlug)
	if err != nil {
		return "", "SAR", err
	}
	var name, currency string
	err = pool.QueryRow(ctx, `
		SELECT COALESCE(s.name, ''), COALESCE(o.currency_code, 'SAR')
		FROM stores s
		LEFT JOIN organizations o ON o.id = s.organization_id
		WHERE s.id = $1
		LIMIT 1
	`, storeID).Scan(&name, &currency)
	if err != nil {
		return "", "SAR", err
	}
	if currency == "" {
		currency = "SAR"
	}
	return name, currency, nil
}

// normalizeOrderStatus maps internal restaurant order statuses to the 5 App Clip states.
func normalizeOrderStatus(raw string) string {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case "pending", "confirmed", "received", "new", "open":
		return "received"
	case "preparing", "in_progress", "cooking", "kitchen":
		return "preparing"
	case "ready", "ready_for_pickup", "prepared":
		return "ready"
	case "picked_up", "completed", "served", "delivered", "closed":
		return "picked_up"
	case "cancelled", "canceled", "void", "voided":
		return "cancelled"
	default:
		return "preparing"
	}
}

// Handler serves AASA, public App Clip APIs, web fallback pages, and authenticated token endpoints.
type Handler struct {
	cfg      Config
	store    Store
	resolver TenantDataResolver
}

func NewHandler(cfg Config, store Store, resolver TenantDataResolver) *Handler {
	def := DefaultConfig()
	if strings.TrimSpace(cfg.PublicBaseURL) == "" {
		cfg.PublicBaseURL = def.PublicBaseURL
	}
	cfg.PublicBaseURL = strings.TrimRight(cfg.PublicBaseURL, "/")
	if strings.TrimSpace(cfg.AppleTeamID) == "" {
		cfg.AppleTeamID = def.AppleTeamID
	}
	if strings.TrimSpace(cfg.AppBundleID) == "" {
		cfg.AppBundleID = def.AppBundleID
	}
	if strings.TrimSpace(cfg.ClipBundleID) == "" {
		cfg.ClipBundleID = def.ClipBundleID
	}
	if strings.TrimSpace(cfg.AndroidPackageName) == "" {
		cfg.AndroidPackageName = def.AndroidPackageName
	}
	if len(cfg.AndroidSHA256Fingerprints) == 0 {
		cfg.AndroidSHA256Fingerprints = def.AndroidSHA256Fingerprints
	}
	return &Handler{
		cfg:      cfg,
		store:    store,
		resolver: resolver,
	}
}

// RegisterPublicRoutes attaches unauthenticated App Clip, AASA, Asset Links, and fallback web routes on root router.
func (h *Handler) RegisterPublicRoutes(r *gin.Engine) {
	r.GET("/.well-known/apple-app-site-association", h.GetAASA)
	r.GET("/apple-app-site-association", h.GetAASA)
	r.GET("/.well-known/assetlinks.json", h.GetAssetLinks)

	// Non-iOS browser fallback pages
	r.GET("/clip/o/:token", h.GetOrderFallbackPage)
	r.GET("/clip/p/:storeToken", h.GetPriceCheckFallbackPage)

	// Public unauthenticated JSON & SSE endpoints
	pub := r.Group("/api/public/clip")
	{
		pub.GET("/orders/:token", h.GetPublicOrder)
		pub.GET("/orders/:token/events", h.StreamPublicOrderEvents)
		pub.POST("/orders/:token/push-token", h.RegisterPushToken)
		pub.GET("/price-check/:storeToken/lookup/:barcode", h.LookupPublicPriceCheck)
	}
}

// RegisterAuthenticatedRoutes attaches POS & Backoffice token management endpoints behind JWT + Tenant middleware.
func (h *Handler) RegisterAuthenticatedRoutes(api *gin.RouterGroup) {
	api.POST("/clip/order-token", h.CreateOrderToken)
	// Other store routes use :id at this path depth. Gin requires wildcard
	// names to match when route branches share a prefix.
	api.GET("/stores/:id/price-check-qr", h.GetStorePriceCheckQR)
	api.POST("/stores/:id/price-check-qr/regenerate", h.RegenerateStorePriceCheckQR)
}

// GetAASA serves /.well-known/apple-app-site-association with Apple Team ID prefix.
func (h *Handler) GetAASA(c *gin.Context) {
	appID := fmt.Sprintf("%s.%s", h.cfg.AppleTeamID, h.cfg.AppBundleID)
	clipID := fmt.Sprintf("%s.%s", h.cfg.AppleTeamID, h.cfg.ClipBundleID)

	payload := gin.H{
		"applinks": gin.H{
			"details": []gin.H{
				{
					"appIDs": []string{appID},
					"components": []gin.H{
						{"/": "/clip/o/*"},
						{"/": "/clip/p/*"},
					},
				},
			},
		},
		"appclips": gin.H{
			"apps": []string{clipID},
		},
	}

	c.Header("Cache-Control", "public, max-age=300")
	c.JSON(http.StatusOK, payload)
}

// GetAssetLinks serves /.well-known/assetlinks.json for Android App Links verification.
func (h *Handler) GetAssetLinks(c *gin.Context) {
	payload := []gin.H{
		{
			"relation": []string{
				"delegate_permission/common.handle_all_urls",
			},
			"target": gin.H{
				"namespace":                "android_app",
				"package_name":             h.cfg.AndroidPackageName,
				"sha256_cert_fingerprints": h.cfg.AndroidSHA256Fingerprints,
			},
		},
	}

	c.Header("Cache-Control", "public, max-age=300")
	c.JSON(http.StatusOK, payload)
}

func (h *Handler) GetOrderFallbackPage(c *gin.Context) {
	token := strings.TrimSpace(c.Param("token"))
	c.Header("Content-Type", "text/html; charset=utf-8")
	c.String(http.StatusOK, renderOrderFallbackHTML(token))
}

func (h *Handler) GetPriceCheckFallbackPage(c *gin.Context) {
	token := strings.TrimSpace(c.Param("storeToken"))
	c.Header("Content-Type", "text/html; charset=utf-8")
	c.String(http.StatusOK, renderPriceCheckFallbackHTML(token))
}

type createOrderTokenRequest struct {
	OrderID      string `json:"order_id"`
	OrderNumber  string `json:"order_number"`
	StoreID      int64  `json:"store_id"`
	ShopName     string `json:"shop_name"`
	Currency     string `json:"currency"`
	ETAMinutes   int    `json:"eta_minutes"`
	ItemsSummary string `json:"items_summary"`
	Items        []struct {
		Name     string  `json:"name"`
		Quantity float64 `json:"quantity"`
		Price    float64 `json:"price"`
	} `json:"items"`
	TotalAmount float64 `json:"total_amount"`
}

func (h *Handler) CreateOrderToken(c *gin.Context) {
	tenantSlug, _ := c.Request.Context().Value(middleware.TenantSlugKey).(string)
	if tenantSlug == "" {
		tenantSlug = strings.TrimSpace(c.GetHeader("x-tenant-id"))
	}
	if tenantSlug == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "missing tenant context"})
		return
	}

	var req createOrderTokenRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid request body"})
		return
	}
	if strings.TrimSpace(req.OrderID) == "" && strings.TrimSpace(req.OrderNumber) == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "order_id or order_number is required"})
		return
	}

	itemsSummary := strings.TrimSpace(req.ItemsSummary)
	if itemsSummary == "" && len(req.Items) > 0 {
		parts := make([]string, 0, len(req.Items))
		for _, it := range req.Items {
			qty := it.Quantity
			if qty <= 0 {
				qty = 1
			}
			if qty == float64(int(qty)) {
				parts = append(parts, fmt.Sprintf("%d× %s", int(qty), it.Name))
			} else {
				parts = append(parts, fmt.Sprintf("%.1f× %s", qty, it.Name))
			}
		}
		itemsSummary = strings.Join(parts, ", ")
	}

	eta := req.ETAMinutes
	if eta <= 0 {
		eta = 10
	}

	snapshotObj := map[string]any{
		"orderNumber":  req.OrderNumber,
		"shopName":     req.ShopName,
		"status":       "received",
		"etaMinutes":   eta,
		"itemsSummary": itemsSummary,
		"totalAmount":  req.TotalAmount,
		"currency":     req.Currency,
		"updatedAt":    time.Now().UTC().Unix(),
	}
	snapshotBytes, _ := json.Marshal(snapshotObj)

	rec, err := h.store.CreateOrderToken(c.Request.Context(), CreateOrderTokenInput{
		TenantSlug:   tenantSlug,
		StoreID:      req.StoreID,
		OrderID:      strings.TrimSpace(req.OrderID),
		OrderNumber:  strings.TrimSpace(req.OrderNumber),
		ShopName:     strings.TrimSpace(req.ShopName),
		Currency:     strings.TrimSpace(req.Currency),
		SnapshotJSON: snapshotBytes,
		TTL:          24 * time.Hour,
	})
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"token":      rec.Token,
		"url":        fmt.Sprintf("%s/clip/o/%s", h.cfg.PublicBaseURL, rec.Token),
		"expires_at": rec.ExpiresAt,
	})
}

func (h *Handler) GetStorePriceCheckQR(c *gin.Context) {
	h.handleStorePriceCheckQR(c, false)
}

func (h *Handler) RegenerateStorePriceCheckQR(c *gin.Context) {
	h.handleStorePriceCheckQR(c, true)
}

func (h *Handler) handleStorePriceCheckQR(c *gin.Context, regenerate bool) {
	tenantSlug, _ := c.Request.Context().Value(middleware.TenantSlugKey).(string)
	if tenantSlug == "" {
		tenantSlug = strings.TrimSpace(c.GetHeader("x-tenant-id"))
	}
	if tenantSlug == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "missing tenant context"})
		return
	}

	storeID, err := strconv.ParseInt(c.Param("id"), 10, 64)
	if err != nil || storeID <= 0 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid store_id"})
		return
	}

	shopName, currency := "", "SAR"
	if h.resolver != nil {
		if sn, cur, lookupErr := h.resolver.LookupStoreMeta(c.Request.Context(), tenantSlug, storeID); lookupErr == nil {
			shopName = sn
			currency = cur
		}
	}

	var rec *TokenRecord
	if regenerate {
		rec, err = h.store.RegeneratePriceCheckToken(c.Request.Context(), tenantSlug, storeID, shopName, currency)
	} else {
		rec, err = h.store.GetOrCreatePriceCheckToken(c.Request.Context(), tenantSlug, storeID, shopName, currency)
	}
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"token":      rec.Token,
		"store_id":   rec.StoreID,
		"store_name": rec.ShopName,
		"currency":   rec.Currency,
		"url":        fmt.Sprintf("%s/clip/p/%s", h.cfg.PublicBaseURL, rec.Token),
		"created_at": rec.CreatedAt,
	})
}

func (h *Handler) buildPublicOrderResponse(ctx context.Context, rec *TokenRecord) PublicOrderResponse {
	// Parse offline fallback snapshot first.
	var snap struct {
		OrderNumber  string `json:"orderNumber"`
		ShopName     string `json:"shopName"`
		Status       string `json:"status"`
		ETAMinutes   int    `json:"etaMinutes"`
		ItemsSummary string `json:"itemsSummary"`
		UpdatedAt    int64  `json:"updatedAt"`
	}
	_ = json.Unmarshal(rec.SnapshotJSON, &snap)

	resp := PublicOrderResponse{
		Token:        rec.Token,
		OrderID:      rec.OrderID,
		OrderNumber:  firstNonEmpty(rec.OrderNumber, snap.OrderNumber, rec.OrderID),
		ShopName:     firstNonEmpty(rec.ShopName, snap.ShopName, "Nembus"),
		Status:       normalizeOrderStatus(firstNonEmpty(snap.Status, "received")),
		ETAMinutes:   snap.ETAMinutes,
		ItemsSummary: snap.ItemsSummary,
		UpdatedAt:    snap.UpdatedAt,
		Synced:       false,
	}
	if resp.UpdatedAt == 0 {
		resp.UpdatedAt = rec.CreatedAt.UTC().Unix()
	}

	if h.resolver != nil && rec.OrderID != "" {
		if live, err := h.resolver.LookupOrder(ctx, rec.TenantSlug, rec.OrderID); err == nil && live != nil {
			resp.OrderID = firstNonEmpty(live.OrderID, resp.OrderID)
			resp.OrderNumber = firstNonEmpty(live.OrderNumber, resp.OrderNumber)
			resp.ShopName = firstNonEmpty(live.ShopName, resp.ShopName)
			resp.Status = live.Status
			if live.ETAMinutes > 0 || live.Status == "ready" || live.Status == "picked_up" || live.Status == "cancelled" {
				if live.Status == "ready" || live.Status == "picked_up" || live.Status == "cancelled" {
					resp.ETAMinutes = 0
				} else {
					resp.ETAMinutes = live.ETAMinutes
				}
			}
			if live.ItemsSummary != "" {
				resp.ItemsSummary = live.ItemsSummary
			}
			if live.UpdatedAt > 0 {
				resp.UpdatedAt = live.UpdatedAt
			}
			resp.Synced = true
		}
	}

	return resp
}

func (h *Handler) GetPublicOrder(c *gin.Context) {
	token := strings.TrimSpace(c.Param("token"))
	rec, err := h.store.GetActiveToken(c.Request.Context(), token, TokenTypeOrder)
	if errors.Is(err, ErrTokenNotFound) || errors.Is(err, ErrTokenExpired) {
		c.JSON(http.StatusNotFound, gin.H{"error": "order not found or expired"})
		return
	}
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to load order"})
		return
	}

	c.JSON(http.StatusOK, h.buildPublicOrderResponse(c.Request.Context(), rec))
}

func (h *Handler) StreamPublicOrderEvents(c *gin.Context) {
	token := strings.TrimSpace(c.Param("token"))
	rec, err := h.store.GetActiveToken(c.Request.Context(), token, TokenTypeOrder)
	if errors.Is(err, ErrTokenNotFound) || errors.Is(err, ErrTokenExpired) {
		c.JSON(http.StatusNotFound, gin.H{"error": "order not found or expired"})
		return
	}
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to load order"})
		return
	}

	c.Header("Content-Type", "text/event-stream")
	c.Header("Cache-Control", "no-cache")
	c.Header("Connection", "keep-alive")
	c.Header("X-Accel-Buffering", "no")

	sendSnapshot := func() (PublicOrderResponse, bool) {
		resp := h.buildPublicOrderResponse(c.Request.Context(), rec)
		b, err := json.Marshal(resp)
		if err != nil {
			return resp, false
		}
		_, _ = fmt.Fprintf(c.Writer, "data: %s\n\n", b)
		c.Writer.Flush()
		return resp, true
	}

	last, ok := sendSnapshot()
	if !ok || last.Status == "picked_up" || last.Status == "cancelled" {
		return
	}

	ticker := time.NewTicker(4 * time.Second)
	defer ticker.Stop()

	ctx := c.Request.Context()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			curr := h.buildPublicOrderResponse(ctx, rec)
			if curr.Status != last.Status || curr.ETAMinutes != last.ETAMinutes || curr.UpdatedAt != last.UpdatedAt {
				b, err := json.Marshal(curr)
				if err == nil {
					_, _ = fmt.Fprintf(c.Writer, "data: %s\n\n", b)
					c.Writer.Flush()
				}
				last = curr
			} else {
				// Keep-alive comment for proxies
				_, _ = fmt.Fprint(c.Writer, ": ping\n\n")
				c.Writer.Flush()
			}
			if curr.Status == "picked_up" || curr.Status == "cancelled" {
				return
			}
		}
	}
}

type registerPushTokenRequest struct {
	Token       string `json:"token" binding:"required"`
	Platform    string `json:"platform"`
	Environment string `json:"environment"`
}

func (h *Handler) RegisterPushToken(c *gin.Context) {
	orderToken := strings.TrimSpace(c.Param("token"))
	if _, err := h.store.GetActiveToken(c.Request.Context(), orderToken, TokenTypeOrder); err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "order token not found or expired"})
		return
	}

	var req registerPushTokenRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "token is required"})
		return
	}

	if err := h.store.UpsertPushToken(c.Request.Context(), orderToken, req.Token, req.Platform, req.Environment); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to save push token"})
		return
	}

	c.JSON(http.StatusOK, gin.H{"registered": true})
}

func (h *Handler) LookupPublicPriceCheck(c *gin.Context) {
	storeToken := strings.TrimSpace(c.Param("storeToken"))
	barcode := strings.TrimSpace(c.Param("barcode"))
	if barcode == "" {
		c.JSON(http.StatusBadRequest, gin.H{"found": false, "message": "barcode is required"})
		return
	}

	rec, err := h.store.GetActiveToken(c.Request.Context(), storeToken, TokenTypePriceCheck)
	if errors.Is(err, ErrTokenNotFound) || errors.Is(err, ErrTokenExpired) {
		c.JSON(http.StatusNotFound, gin.H{"found": false, "message": "Store QR code is invalid or has been replaced."})
		return
	}
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"found": false, "message": "failed to validate store QR"})
		return
	}

	if h.resolver == nil {
		c.JSON(http.StatusNotFound, gin.H{"found": false, "message": "Product not found."})
		return
	}

	product, err := h.resolver.LookupProductByBarcode(c.Request.Context(), rec.TenantSlug, rec.StoreID, barcode)
	if err != nil || product == nil {
		c.JSON(http.StatusNotFound, gin.H{"found": false, "message": "No product found for this barcode.", "barcode": barcode})
		return
	}

	if product.Currency == "" {
		product.Currency = firstNonEmpty(rec.Currency, "SAR")
	}
	if product.StoreName == "" {
		product.StoreName = rec.ShopName
	}

	c.JSON(http.StatusOK, product)
}

func firstNonEmpty(values ...string) string {
	for _, v := range values {
		if strings.TrimSpace(v) != "" {
			return strings.TrimSpace(v)
		}
	}
	return ""
}
