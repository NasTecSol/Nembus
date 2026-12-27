package handler

import (
	"context"
	"encoding/json"
	"math"
	"net/http"
	"strconv"
	"strings"

	"github.com/NasTecSol/nembus-core/middleware"
	"github.com/NasTecSol/nembus-core/repository"
	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5/pgtype"
)

// StorefrontProductDTO represents a strictly public catalog item exposed to
// authenticated headless storefront clients. Cost, supplier, and internal
// accounting fields are omitted by design.
type StorefrontProductDTO struct {
	ProductID         int32          `json:"product_id"`
	SKU               string         `json:"sku"`
	Name              string         `json:"name"`
	Description       string         `json:"description,omitempty"`
	CategoryName      string         `json:"category_name,omitempty"`
	BrandName         string         `json:"brand_name,omitempty"`
	VariantID         *int32         `json:"variant_id,omitempty"`
	VariantSKU        *string        `json:"variant_sku,omitempty"`
	VariantName       *string        `json:"variant_name,omitempty"`
	Price             float64        `json:"price"`
	CompareAtPrice    *float64       `json:"compare_at_price,omitempty"`
	CurrencyCode      string         `json:"currency_code"`
	QuantityAvailable float64        `json:"quantity_available"`
	TrackInventory    bool           `json:"track_inventory"`
	ImageURL          string         `json:"image_url,omitempty"`
	Images            []string       `json:"images,omitempty"`
	Attributes        map[string]any `json:"attributes,omitempty"`
	Metadata          map[string]any `json:"metadata,omitempty"`
}

// StorefrontCategoryDTO is a public catalog category with its sellable product count.
type StorefrontCategoryDTO struct {
	CategoryID       int32  `json:"category_id"`
	Name             string `json:"name"`
	Code             string `json:"code"`
	ParentCategoryID *int32 `json:"parent_category_id,omitempty"`
	ProductCount     int64  `json:"product_count"`
}

// StorefrontCatalogHandler serves read-only public storefront endpoints.
type StorefrontCatalogHandler struct{}

// NewStorefrontCatalogHandler constructs a StorefrontCatalogHandler.
func NewStorefrontCatalogHandler() *StorefrontCatalogHandler {
	return &StorefrontCatalogHandler{}
}

// storefrontRequestContext resolves the tenant repository and organization ID.
// It checks StorefrontAPIKeyAuth first, then falls back to
// StorefrontCustomerAuth context for customer JWT authenticated requests.
func storefrontRequestContext(c *gin.Context) (*repository.Queries, int32, bool) {
	// Check for StorefrontAPIKeyAuth context first
	repo, ok := c.Request.Context().Value(middleware.RepoKey).(*repository.Queries)
	if ok && repo != nil {
		orgID, ok := middleware.GetOrganizationIDFromContext(c)
		if ok && orgID > 0 {
			return repo, orgID, true
		}
	}

	// Fall back to StorefrontCustomerAuth context
	orgIDFromCustomer, ok := c.Get("organization_id")
	if ok {
		switch v := orgIDFromCustomer.(type) {
		case int32:
			// Need a repository; try to get it from context
			if c.Request.Context().Value(middleware.RepoKey) != nil {
				repo := c.Request.Context().Value(middleware.RepoKey).(*repository.Queries)
				return repo, v, true
			}
		case float64:
			if intVal := int32(v); intVal > 0 {
				if c.Request.Context().Value(middleware.RepoKey) != nil {
					repo := c.Request.Context().Value(middleware.RepoKey).(*repository.Queries)
					return repo, intVal, true
				}
			}
		}
	}

	c.JSON(http.StatusUnauthorized, gin.H{"error": "Unauthorized: tenant/organization context missing"})
	return nil, 0, false
}

// parseStorefrontPriceListID resolves the optional price_list_id query param.
func parseStorefrontPriceListID(c *gin.Context) pgtype.Int4 {
	if id := parseOptionalStorefrontInt(c.Query("price_list_id")); id != nil {
		return pgtype.Int4{Int32: *id, Valid: true}
	}
	return pgtype.Int4{}
}

// ListProducts handles GET /api/storefront/v1/catalog/products using the tenant
// repository and organization ID injected by StorefrontAPIKeyAuth.
func (h *StorefrontCatalogHandler) ListProducts(c *gin.Context) {
	repo, orgID, ok := storefrontRequestContext(c)
	if !ok {
		return
	}

	limit, offset := parseStorefrontPagination(c)

	ctx := c.Request.Context()
	rows, err := repo.ListStorefrontCatalogProducts(ctx, repository.ListStorefrontCatalogProductsParams{
		OrganizationID: orgID,
		Limit:          limit,
		Offset:         offset,
		PriceListID:    parseStorefrontPriceListID(c),
	})
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to load storefront catalog products"})
		return
	}

	total, err := repo.CountStorefrontCatalogProducts(ctx, orgID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to count storefront catalog products"})
		return
	}

	items := make([]StorefrontProductDTO, 0, len(rows))
	for _, r := range rows {
		items = append(items, mapStorefrontProductRow(ctx, r))
	}

	c.JSON(http.StatusOK, gin.H{
		"products": items,
		"total":    total,
		"limit":    limit,
		"offset":   offset,
	})
}

// ListCategories handles GET /api/storefront/v1/catalog/categories.
func (h *StorefrontCatalogHandler) ListCategories(c *gin.Context) {
	repo, orgID, ok := storefrontRequestContext(c)
	if !ok {
		return
	}

	rows, err := repo.ListStorefrontCatalogCategories(c.Request.Context(), orgID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to load storefront catalog categories"})
		return
	}

	items := make([]StorefrontCategoryDTO, 0, len(rows))
	for _, r := range rows {
		dto := StorefrontCategoryDTO{
			CategoryID:   r.CategoryID,
			Name:         r.Name,
			Code:         r.Code,
			ProductCount: r.ProductCount,
		}
		if r.ParentCategoryID.Valid {
			parent := r.ParentCategoryID.Int32
			dto.ParentCategoryID = &parent
		}
		items = append(items, dto)
	}

	c.JSON(http.StatusOK, gin.H{"categories": items, "total": len(items)})
}

// GetProduct handles GET /api/storefront/v1/catalog/products/:id. The product
// is returned with every active variant; unknown or non-public ids yield 404.
func (h *StorefrontCatalogHandler) GetProduct(c *gin.Context) {
	repo, orgID, ok := storefrontRequestContext(c)
	if !ok {
		return
	}

	id, err := strconv.ParseInt(c.Param("id"), 10, 32)
	if err != nil || id <= 0 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid product id"})
		return
	}

	rows, err := repo.GetStorefrontCatalogProduct(c.Request.Context(), repository.GetStorefrontCatalogProductParams{
		OrganizationID: orgID,
		ID:             int32(id),
		PriceListID:    parseStorefrontPriceListID(c),
	})
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to load storefront catalog product"})
		return
	}
	if len(rows) == 0 {
		c.JSON(http.StatusNotFound, gin.H{"error": "product not found"})
		return
	}

	variants := make([]StorefrontProductDTO, 0, len(rows))
	for _, r := range rows {
		variants = append(variants, mapStorefrontCatalogProductRow(r))
	}

	c.JSON(http.StatusOK, gin.H{
		"product":  variants[0],
		"variants": variants,
	})
}

func parseStorefrontPagination(c *gin.Context) (limit int32, offset int32) {
	limit = 50
	if raw := c.Query("limit"); raw != "" {
		if v, err := strconv.Atoi(raw); err == nil {
			if v < 1 {
				v = 1
			} else if v > 200 {
				v = 200
			}
			limit = int32(v)
		}
	}

	if raw := c.Query("offset"); raw != "" {
		if v, err := strconv.Atoi(raw); err == nil && v >= 0 {
			offset = int32(v)
		}
		return limit, offset
	}

	if raw := c.Query("page"); raw != "" {
		if p, err := strconv.Atoi(raw); err == nil && p > 1 {
			offset = int32(p-1) * limit
		}
	}
	return limit, offset
}

// storefrontProductSource is the normalized row shape shared by list and get queries.
type storefrontProductSource struct {
	ProductID         int32
	SKU               string
	Name              string
	Description       pgtype.Text
	CategoryName      pgtype.Text
	BrandName         pgtype.Text
	VariantID         pgtype.Int4
	VariantSKU        pgtype.Text
	VariantName       pgtype.Text
	Price             pgtype.Numeric
	CurrencyCode      string
	QuantityAvailable pgtype.Numeric
	TrackInventory    bool
	CompareAtPrice    string
	ImageURL          string
	ProductImages     string
	ProductMetadata   json.RawMessage
	VariantAttributes json.RawMessage
	VariantMetadata   json.RawMessage
}

// storefrontPublicMetadataKeys is the strict allowlist of product metadata keys
// that may be exposed to public storefront clients.
var storefrontPublicMetadataKeys = map[string]bool{
	"fabric_details":     true,
	"material":           true,
	"care_instructions":  true,
	"is_featured":        true,
	"is_new_arrival":     true,
	"tags":               true,
	"badges":             true,
	"spec_template":      true,
	"spec_template_code": true,
	"lead_time_days":     true,
	"stitching":          true,
	"color_family":       true,
	"short_description":  true,
}

// storefrontForbiddenVariantKeys are internal keys never exposed on variant attributes.
var storefrontForbiddenVariantKeys = map[string]bool{
	"cost_price":      true,
	"cost":            true,
	"supplier":        true,
	"supplier_id":     true,
	"supplier_name":   true,
	"internal":        true,
	"internal_note":   true,
	"internal_notes":  true,
	"organization_id": true,
}

func buildStorefrontProductDTO(s storefrontProductSource) StorefrontProductDTO {
	dto := StorefrontProductDTO{
		ProductID:         s.ProductID,
		SKU:               s.SKU,
		Name:              s.Name,
		Price:             numericToFloat64(s.Price),
		CurrencyCode:      s.CurrencyCode,
		QuantityAvailable: numericToFloat64(s.QuantityAvailable),
		TrackInventory:    s.TrackInventory,
	}
	if s.Description.Valid {
		dto.Description = s.Description.String
	}
	if s.CategoryName.Valid {
		dto.CategoryName = s.CategoryName.String
	}
	if s.BrandName.Valid {
		dto.BrandName = s.BrandName.String
	}
	if s.VariantID.Valid {
		vid := s.VariantID.Int32
		dto.VariantID = &vid
	}
	if s.VariantSKU.Valid {
		vsku := s.VariantSKU.String
		dto.VariantSKU = &vsku
	}
	if s.VariantName.Valid {
		vname := s.VariantName.String
		dto.VariantName = &vname
	}
	if s.CompareAtPrice != "" {
		if v, err := strconv.ParseFloat(strings.TrimSpace(s.CompareAtPrice), 64); err == nil && v > 0 {
			dto.CompareAtPrice = &v
		}
	}

	productMeta := decodeJSONObject(s.ProductMetadata)
	variantAttrs := decodeJSONObject(s.VariantAttributes)
	variantMeta := decodeJSONObject(s.VariantMetadata)

	dto.Metadata = filterStorefrontMetadata(productMeta)
	dto.Attributes = sanitizeStorefrontAttributes(variantAttrs)

	dto.Images = collectStorefrontImages(s.ImageURL, s.ProductImages, productMeta, variantAttrs, variantMeta)
	if len(dto.Images) > 0 {
		dto.ImageURL = dto.Images[0]
	}
	return dto
}

func mapStorefrontProductRow(_ context.Context, r repository.ListStorefrontCatalogProductsRow) StorefrontProductDTO {
	return buildStorefrontProductDTO(storefrontProductSource{
		ProductID:         r.ProductID,
		SKU:               r.Sku,
		Name:              r.Name,
		Description:       r.Description,
		CategoryName:      r.CategoryName,
		BrandName:         r.BrandName,
		VariantID:         r.VariantID,
		VariantSKU:        r.VariantSku,
		VariantName:       r.VariantName,
		Price:             r.Price,
		CurrencyCode:      r.CurrencyCode,
		QuantityAvailable: r.QuantityAvailable,
		TrackInventory:    r.TrackInventory,
		CompareAtPrice:    r.CompareAtPrice,
		ImageURL:          r.ImageUrl,
		ProductImages:     r.ProductImages,
		ProductMetadata:   r.ProductMetadata,
		VariantAttributes: r.VariantAttributes,
		VariantMetadata:   r.VariantMetadata,
	})
}

func mapStorefrontCatalogProductRow(r repository.GetStorefrontCatalogProductRow) StorefrontProductDTO {
	return buildStorefrontProductDTO(storefrontProductSource{
		ProductID:         r.ProductID,
		SKU:               r.Sku,
		Name:              r.Name,
		Description:       r.Description,
		CategoryName:      r.CategoryName,
		BrandName:         r.BrandName,
		VariantID:         r.VariantID,
		VariantSKU:        r.VariantSku,
		VariantName:       r.VariantName,
		Price:             r.Price,
		CurrencyCode:      r.CurrencyCode,
		QuantityAvailable: r.QuantityAvailable,
		TrackInventory:    r.TrackInventory,
		CompareAtPrice:    r.CompareAtPrice,
		ImageURL:          r.ImageUrl,
		ProductImages:     r.ProductImages,
		ProductMetadata:   r.ProductMetadata,
		VariantAttributes: r.VariantAttributes,
		VariantMetadata:   r.VariantMetadata,
	})
}

func decodeJSONObject(raw json.RawMessage) map[string]any {
	if len(raw) == 0 {
		return nil
	}
	var m map[string]any
	if err := json.Unmarshal(raw, &m); err != nil {
		return nil
	}
	return m
}

// filterStorefrontMetadata returns only allowlisted public keys.
func filterStorefrontMetadata(meta map[string]any) map[string]any {
	if len(meta) == 0 {
		return nil
	}
	out := make(map[string]any)
	for key, val := range meta {
		if storefrontPublicMetadataKeys[key] {
			out[key] = val
		}
	}
	if len(out) == 0 {
		return nil
	}
	return out
}

// sanitizeStorefrontAttributes copies variant attributes while stripping internal fields.
func sanitizeStorefrontAttributes(attrs map[string]any) map[string]any {
	if len(attrs) == 0 {
		return nil
	}
	out := make(map[string]any, len(attrs))
	for key, val := range attrs {
		if storefrontForbiddenVariantKeys[key] {
			continue
		}
		out[key] = val
	}
	if len(out) == 0 {
		return nil
	}
	return out
}

// collectStorefrontImages gathers public image URLs from SQL-derived values,
// product-level and variant-level metadata, deduplicated in stable order.
func collectStorefrontImages(
	sqlImageURL, sqlProductImages string,
	productMeta, variantAttrs, variantMeta map[string]any,
) []string {
	seen := map[string]bool{}
	out := make([]string, 0, 4)
	var add func(raw any)
	add = func(raw any) {
		switch v := raw.(type) {
		case string:
			if trimmed := strings.TrimSpace(v); trimmed != "" && !seen[trimmed] {
				seen[trimmed] = true
				out = append(out, trimmed)
			}
		case []any:
			for _, item := range v {
				add(item)
			}
		case map[string]any:
			for _, k := range []string{"url", "image_url", "src", "path"} {
				if s, ok := v[k].(string); ok {
					add(s)
					break
				}
			}
		}
	}

	add(sqlImageURL)
	if trimmed := strings.TrimSpace(sqlProductImages); trimmed != "" && trimmed != "[]" {
		var arr any
		if err := json.Unmarshal([]byte(trimmed), &arr); err == nil {
			add(arr)
		}
	}
	for _, src := range []map[string]any{productMeta, variantMeta, variantAttrs} {
		if len(src) == 0 {
			continue
		}
		for _, key := range []string{"image_url", "image", "thumbnail_url", "primary_image"} {
			if v, ok := src[key]; ok {
				add(v)
			}
		}
		for _, key := range []string{"images", "media", "gallery"} {
			if v, ok := src[key]; ok {
				add(v)
			}
		}
	}
	if len(out) == 0 {
		return nil
	}
	return out
}

func numericToFloat64(n pgtype.Numeric) float64 {
	if !n.Valid || n.NaN {
		return 0
	}
	f, err := n.Float64Value()
	if err != nil || !f.Valid || math.IsNaN(f.Float64) || math.IsInf(f.Float64, 0) {
		return 0
	}
	return f.Float64
}
