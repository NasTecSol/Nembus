package handler

import (
	"context"
	"encoding/json"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/NasTecSol/nembus-core/repository"
	"github.com/NasTecSol/nembus-core/usecase"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
)

// StorefrontManufacturingHandler serves public storefront Backend APIs for
// product specs, customer spec profiles and order production tracking. Auth is
// provided by StorefrontAPIKeyAuth (X-Storefront-Key + catalog:read); account
// endpoints additionally require X-Customer-ID (UUID) or X-Customer-Code.
type StorefrontManufacturingHandler struct{}

// NewStorefrontManufacturingHandler constructs a StorefrontManufacturingHandler.
func NewStorefrontManufacturingHandler() *StorefrontManufacturingHandler {
	return &StorefrontManufacturingHandler{}
}

func storefrontSpecNumeric(n pgtype.Numeric) float64 {
	f, err := n.Float64Value()
	if err != nil || !f.Valid {
		return 0
	}
	return f.Float64
}

func storefrontSlugify(s string) string {
	var b strings.Builder
	prevDash := false
	for _, r := range strings.ToLower(strings.TrimSpace(s)) {
		switch {
		case r >= 'a' && r <= 'z', r >= '0' && r <= '9':
			b.WriteRune(r)
			prevDash = false
		default:
			if !prevDash && b.Len() > 0 {
				b.WriteByte('-')
				prevDash = true
			}
		}
	}
	return strings.Trim(b.String(), "-")
}

func storefrontProductByID(ctx context.Context, repo *repository.Queries, orgID int32, id int64) (repository.Product, bool) {
	if id <= 0 || id > 2147483647 {
		return repository.Product{}, false
	}
	p, err := repo.GetProduct(ctx, int32(id))
	if err != nil || p.OrganizationID != orgID || (p.IsActive.Valid && !p.IsActive.Bool) {
		return repository.Product{}, false
	}
	return p, true
}

func resolveStorefrontProduct(ctx context.Context, repo *repository.Queries, orgID int32, slug string) (repository.Product, bool) {
	slug = strings.TrimSpace(slug)
	if slug == "" {
		return repository.Product{}, false
	}
	// 1. Direct numeric product_id.
	if id, err := strconv.ParseInt(slug, 10, 32); err == nil && id > 0 {
		if p, ok := storefrontProductByID(ctx, repo, orgID, id); ok {
			return p, true
		}
	}
	// 2. Trailing numeric product_id from storefront URLs like
	//    `${slugify(name)}-${id}` (Hunar-store Product.slug contract).
	if idx := strings.LastIndex(slug, "-"); idx > 0 && idx < len(slug)-1 {
		if id, err := strconv.ParseInt(slug[idx+1:], 10, 32); err == nil && id > 0 {
			if p, ok := storefrontProductByID(ctx, repo, orgID, id); ok {
				prefix := storefrontSlugify(slug[:idx])
				if prefix == "" || storefrontSlugify(p.Name) == prefix || storefrontSlugify(p.Sku) == prefix {
					return p, true
				}
			}
		}
	}
	candidates := []string{slug, strings.ToUpper(slug), strings.ReplaceAll(slug, "-", " ")}
	for _, sku := range candidates {
		if p, err := repo.GetProductBySKU(ctx, repository.GetProductBySKUParams{OrganizationID: orgID, Sku: sku}); err == nil && p.OrganizationID == orgID {
			return p, true
		}
	}
	rows, err := repo.ListProducts(ctx, repository.ListProductsParams{
		OrganizationID: orgID,
		Limit:          500,
		Offset:         0,
		IsActive:       pgtype.Bool{Bool: true, Valid: true},
	})
	if err != nil {
		return repository.Product{}, false
	}
	target := storefrontSlugify(slug)
	for _, p := range rows {
		if strings.EqualFold(p.Sku, slug) || storefrontSlugify(p.Sku) == target || storefrontSlugify(p.Name) == target {
			return p, true
		}
	}
	return repository.Product{}, false
}

type storefrontSpecDTO struct {
	LinkID                uuid.UUID       `json:"link_id"`
	SpecTemplateID        uuid.UUID       `json:"spec_template_id"`
	Code                  string          `json:"code"`
	Name                  string          `json:"name"`
	Schema                json.RawMessage `json:"schema"`
	PricingRules          json.RawMessage `json:"pricing_rules"`
	UiSchema              json.RawMessage `json:"ui_schema"`
	IsRequired            bool            `json:"is_required"`
	AddonServiceProductID *int32          `json:"addon_service_product_id,omitempty"`
	AddonSku              string          `json:"addon_sku,omitempty"`
	AddonName             string          `json:"addon_name,omitempty"`
}

// GetProductSpecs handles GET /api/storefront/products/:slug/specs (also under
// /api/storefront/v1). The product is resolved by SKU or slugified SKU/name and
// only active spec template links are exposed.
func (h *StorefrontManufacturingHandler) GetProductSpecs(c *gin.Context) {
	repo, orgID, ok := storefrontRequestContext(c)
	if !ok {
		return
	}
	product, found := resolveStorefrontProduct(c.Request.Context(), repo, orgID, c.Param("slug"))
	if !found {
		c.JSON(http.StatusNotFound, gin.H{"error": "product not found"})
		return
	}
	rows, err := repo.ListProductSpecLinksByProduct(c.Request.Context(), repository.ListProductSpecLinksByProductParams{
		OrganizationID: orgID,
		ProductID:      product.ID,
	})
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to load product specs"})
		return
	}
	specs := make([]storefrontSpecDTO, 0, len(rows))
	for _, r := range rows {
		if !r.IsActive || !r.TemplateIsActive {
			continue
		}
		dto := storefrontSpecDTO{
			LinkID:         r.ID,
			SpecTemplateID: r.SpecTemplateID,
			Code:           r.TemplateCode,
			Name:           r.TemplateName,
			Schema:         r.TemplateSchema,
			PricingRules:   r.TemplatePricingRules,
			UiSchema:       r.TemplateUiSchema,
			IsRequired:     r.IsRequired,
		}
		if r.AddonServiceProductID.Valid && r.AddonServiceProductID.Int32 > 0 {
			v := r.AddonServiceProductID.Int32
			dto.AddonServiceProductID = &v
		}
		if r.AddonSku.Valid {
			dto.AddonSku = r.AddonSku.String
		}
		if r.AddonName.Valid {
			dto.AddonName = r.AddonName.String
		}
		specs = append(specs, dto)
	}
	c.JSON(http.StatusOK, gin.H{
		"product_id":  product.ID,
		"sku":         product.Sku,
		"slug":        storefrontSlugify(product.Sku),
		"name":        product.Name,
		"description": product.Description.String,
		"specs":       specs,
		"total":       len(specs),
	})
}

// storefrontCustomer resolves the customer identity from the authenticated
// storefront_customer JWT (set by StorefrontCustomerAuth middleware) and
// verifies org ownership. This replaces the deprecated spoofable
// X-Customer-ID / X-Customer-Code headers.
func storefrontCustomer(c *gin.Context, repo *repository.Queries, orgID int32) (*repository.Customer, bool) {
	// Extract customer identity from JWT claims set by StorefrontCustomerAuth
	customerID, _ := c.Get("customer_id")
	if customerID == "" {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "Unauthorized: customer identity not found in JWT claims"})
		return nil, false
	}

	custID, ok := customerID.(string)
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "Unauthorized: invalid customer ID in token"})
		return nil, false
	}

	cust, err := repo.GetCustomer(c.Request.Context(), uuid.MustParse(custID))
	if err != nil || cust.OrganizationID != orgID || (cust.IsActive.Valid && !cust.IsActive.Bool) {
		c.JSON(http.StatusNotFound, gin.H{"error": "customer not found"})
		return nil, false
	}
	return &cust, true
}

// ListSpecProfiles handles GET /api/storefront/account/spec-profiles.
func (h *StorefrontManufacturingHandler) ListSpecProfiles(c *gin.Context) {
	repo, orgID, ok := storefrontRequestContext(c)
	if !ok {
		return
	}
	cust, ok := storefrontCustomer(c, repo, orgID)
	if !ok {
		return
	}
	rows, err := repo.ListCustomerSpecProfilesByCustomer(c.Request.Context(), repository.ListCustomerSpecProfilesByCustomerParams{
		OrganizationID: orgID,
		CustomerID:     cust.ID,
	})
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to load spec profiles"})
		return
	}
	c.JSON(http.StatusOK, gin.H{
		"customer_id": cust.ID,
		"profiles":    rows,
		"total":       len(rows),
	})
}

type storefrontSpecProfileRequest struct {
	ID             uuid.UUID       `json:"id,omitempty"`
	SpecTemplateID uuid.UUID       `json:"spec_template_id,omitempty"`
	ProfileName    string          `json:"profile_name,omitempty"`
	SpecValues     json.RawMessage `json:"spec_values,omitempty"`
	IsDefault      *bool           `json:"is_default,omitempty"`
	Metadata       json.RawMessage `json:"metadata,omitempty"`
}

// CreateSpecProfile handles POST /api/storefront/account/spec-profiles.
func (h *StorefrontManufacturingHandler) CreateSpecProfile(c *gin.Context) {
	repo, orgID, ok := storefrontRequestContext(c)
	if !ok {
		return
	}
	cust, ok := storefrontCustomer(c, repo, orgID)
	if !ok {
		return
	}
	var req storefrontSpecProfileRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	if req.SpecTemplateID == uuid.Nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "spec_template_id is required"})
		return
	}
	isDefault := false
	if req.IsDefault != nil {
		isDefault = *req.IsDefault
	}
	uc := usecase.NewSpecTemplateUseCase(repo)
	resp := uc.CreateCustomerSpecProfile(c.Request.Context(), usecase.CreateCustomerSpecProfileInput{
		OrganizationID: orgID,
		CustomerID:     cust.ID,
		SpecTemplateID: req.SpecTemplateID,
		ProfileName:    req.ProfileName,
		SpecValues:     req.SpecValues,
		IsDefault:      isDefault,
		Metadata:       req.Metadata,
	})
	if resp.StatusCode >= 400 {
		c.JSON(resp.StatusCode, resp)
		return
	}
	c.JSON(resp.StatusCode, gin.H{"profile": resp.Data, "message": resp.Message})
}

// UpdateSpecProfile handles PUT /api/storefront/account/spec-profiles (id in
// body or query) and PUT /api/storefront/account/spec-profiles/:id.
func (h *StorefrontManufacturingHandler) UpdateSpecProfile(c *gin.Context) {
	repo, orgID, ok := storefrontRequestContext(c)
	if !ok {
		return
	}
	cust, ok := storefrontCustomer(c, repo, orgID)
	if !ok {
		return
	}
	var req storefrontSpecProfileRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	profileID := req.ID
	if raw := c.Param("id"); raw != "" {
		if parsed, pErr := uuid.Parse(raw); pErr == nil {
			profileID = parsed
		}
	}
	if profileID == uuid.Nil {
		if raw := c.Query("id"); raw != "" {
			if parsed, pErr := uuid.Parse(raw); pErr == nil {
				profileID = parsed
			}
		}
	}
	if profileID == uuid.Nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "profile id is required"})
		return
	}
	existing, err := repo.GetCustomerSpecProfileByID(c.Request.Context(), repository.GetCustomerSpecProfileByIDParams{
		ID:             profileID,
		OrganizationID: orgID,
	})
	if err != nil || existing.CustomerID != cust.ID {
		c.JSON(http.StatusNotFound, gin.H{"error": "spec profile not found"})
		return
	}
	input := usecase.UpdateCustomerSpecProfileInput{
		SpecValues: req.SpecValues,
		Metadata:   req.Metadata,
	}
	if req.ProfileName != "" {
		name := req.ProfileName
		input.ProfileName = &name
	}
	if req.IsDefault != nil {
		input.IsDefault = req.IsDefault
	}
	uc := usecase.NewSpecTemplateUseCase(repo)
	resp := uc.UpdateCustomerSpecProfile(c.Request.Context(), orgID, profileID, input)
	if resp.StatusCode >= 400 {
		c.JSON(resp.StatusCode, resp)
		return
	}
	c.JSON(resp.StatusCode, gin.H{"profile": resp.Data, "message": resp.Message})
}

type storefrontStageHistoryDTO struct {
	ToStageCode string `json:"to_stage_code"`
	ToStatus    string `json:"to_status"`
	Notes       string `json:"notes,omitempty"`
	ChangedAt   string `json:"changed_at,omitempty"`
}

type storefrontProductionWorkOrderDTO struct {
	WorkOrderNumber string                      `json:"work_order_number"`
	ProductID       int32                       `json:"product_id"`
	ProductName     string                      `json:"product_name,omitempty"`
	Quantity        float64                     `json:"quantity"`
	Status          string                      `json:"status"`
	StageCode       string                      `json:"stage_code"`
	StageName       string                      `json:"stage_name,omitempty"`
	SpecSnapshot    json.RawMessage             `json:"spec_snapshot,omitempty"`
	LeadTimeDays    *int32                      `json:"lead_time_days,omitempty"`
	DueDate         string                      `json:"due_date,omitempty"`
	StartedAt       string                      `json:"started_at,omitempty"`
	CompletedAt     string                      `json:"completed_at,omitempty"`
	StageHistory    []storefrontStageHistoryDTO `json:"stage_history"`
}

// GetOrderProduction handles GET /api/storefront/orders/:orderNumber/production.
func (h *StorefrontManufacturingHandler) GetOrderProduction(c *gin.Context) {
	repo, orgID, ok := storefrontRequestContext(c)
	if !ok {
		return
	}
	orderNumber := strings.TrimSpace(c.Param("orderNumber"))
	if orderNumber == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "order number is required"})
		return
	}
	order, err := repo.GetSalesOrderV2ByNumber(c.Request.Context(), orderNumber)
	if err != nil || order.OrganizationID != orgID {
		if err == nil || err == pgx.ErrNoRows {
			c.JSON(http.StatusNotFound, gin.H{"error": "order not found"})
		} else {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to load order"})
		}
		return
	}
	rows, err := repo.ListWorkOrdersBySalesOrder(c.Request.Context(), repository.ListWorkOrdersBySalesOrderParams{
		OrganizationID: orgID,
		SalesOrderID:   pgtype.UUID{Bytes: order.ID, Valid: true},
	})
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to load production work orders"})
		return
	}
	wos := make([]storefrontProductionWorkOrderDTO, 0, len(rows))
	allCompleted := len(rows) > 0
	inProduction := false
	for _, wo := range rows {
		if wo.Status != "completed" && wo.Status != "cancelled" {
			allCompleted = false
		}
		if wo.Status == "in_progress" || (wo.StageCode != "" && wo.StageCode != "queued") {
			inProduction = true
		}
		dto := storefrontProductionWorkOrderDTO{
			WorkOrderNumber: wo.WorkOrderNumber,
			ProductID:       wo.ProductID,
			Quantity:        storefrontSpecNumeric(wo.Quantity),
			Status:          wo.Status,
			StageCode:       wo.StageCode,
			SpecSnapshot:    wo.SpecSnapshot,
			StageHistory:    []storefrontStageHistoryDTO{},
		}
		if prod, pErr := repo.GetProduct(c.Request.Context(), wo.ProductID); pErr == nil && prod.OrganizationID == orgID {
			dto.ProductName = prod.Name
		}
		if wo.LeadTimeDays.Valid {
			v := wo.LeadTimeDays.Int32
			dto.LeadTimeDays = &v
		}
		if wo.DueDate.Valid {
			dto.DueDate = wo.DueDate.Time.Format("2006-01-02")
		}
		if wo.StartedAt.Valid {
			dto.StartedAt = wo.StartedAt.Time.UTC().Format(time.RFC3339)
		}
		if wo.CompletedAt.Valid {
			dto.CompletedAt = wo.CompletedAt.Time.UTC().Format(time.RFC3339)
		}
		if wo.StageID.Valid {
			if stage, sErr := repo.GetWorkOrderStageByID(c.Request.Context(), repository.GetWorkOrderStageByIDParams{
				ID:             uuid.UUID(wo.StageID.Bytes),
				OrganizationID: orgID,
			}); sErr == nil {
				dto.StageName = stage.Name
			}
		}
		if hist, hErr := repo.ListWorkOrderStageHistory(c.Request.Context(), repository.ListWorkOrderStageHistoryParams{
			OrganizationID: orgID,
			WorkOrderID:    wo.ID,
		}); hErr == nil {
			for _, hRow := range hist {
				item := storefrontStageHistoryDTO{
					ToStageCode: hRow.ToStageCode,
					ToStatus:    hRow.ToStatus,
				}
				if hRow.Notes.Valid {
					item.Notes = hRow.Notes.String
				}
				if hRow.ChangedAt.Valid {
					item.ChangedAt = hRow.ChangedAt.Time.UTC().Format(time.RFC3339)
				}
				dto.StageHistory = append(dto.StageHistory, item)
			}
		}
		wos = append(wos, dto)
	}
	productionStatus := "not_scheduled"
	if len(wos) > 0 {
		switch {
		case allCompleted:
			productionStatus = "completed"
		case inProduction:
			productionStatus = "in_production"
		default:
			productionStatus = "queued"
		}
	}
	c.JSON(http.StatusOK, gin.H{
		"order_number":      order.OrderNumber,
		"order_status":      string(order.OrderStatus),
		"production_status": productionStatus,
		"work_orders":       wos,
		"total":             len(wos),
	})
}

// parseOptionalStorefrontInt parses an optional integer query parameter.
func parseOptionalStorefrontInt(raw string) *int32 {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return nil
	}
	v, err := strconv.ParseInt(raw, 10, 32)
	if err != nil || v <= 0 {
		return nil
	}
	n := int32(v)
	return &n
}
