package handler

import (
	"context"
	"math"
	"net/http"
	"strconv"

	"github.com/NasTecSol/nembus-core/middleware"
	"github.com/NasTecSol/nembus-core/repository"
	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5/pgtype"
)

// StorefrontProductDTO represents a strictly public catalog item exposed to
// authenticated headless storefront clients. Cost, supplier, and internal
// accounting fields are omitted by design.
type StorefrontProductDTO struct {
	ProductID         int32   `json:"product_id"`
	SKU               string  `json:"sku"`
	Name              string  `json:"name"`
	Description       string  `json:"description,omitempty"`
	CategoryName      string  `json:"category_name,omitempty"`
	BrandName         string  `json:"brand_name,omitempty"`
	VariantID         *int32  `json:"variant_id,omitempty"`
	VariantSKU        *string `json:"variant_sku,omitempty"`
	VariantName       *string `json:"variant_name,omitempty"`
	Price             float64 `json:"price"`
	QuantityAvailable float64 `json:"quantity_available"`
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

// storefrontRequestContext resolves the tenant repository and organization ID
// injected by StorefrontAPIKeyAuth. It writes the error response itself.
func storefrontRequestContext(c *gin.Context) (*repository.Queries, int32, bool) {
	repo, ok := c.Request.Context().Value(middleware.RepoKey).(*repository.Queries)
	if !ok || repo == nil {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "Unauthorized: tenant context missing"})
		return nil, 0, false
	}

	orgID, ok := middleware.GetOrganizationIDFromContext(c)
	if !ok || orgID <= 0 {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "Unauthorized: organization context missing"})
		return nil, 0, false
	}
	return repo, orgID, true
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
		variants = append(variants, buildStorefrontProductDTO(
			r.ProductID, r.Sku, r.Name,
			r.Description, r.CategoryName, r.BrandName,
			r.VariantID, r.VariantSku, r.VariantName,
			r.Price, r.QuantityAvailable,
		))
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

func buildStorefrontProductDTO(
	productID int32,
	sku, name string,
	description, categoryName, brandName pgtype.Text,
	variantID pgtype.Int4,
	variantSKU, variantName pgtype.Text,
	price, quantityAvailable pgtype.Numeric,
) StorefrontProductDTO {
	dto := StorefrontProductDTO{
		ProductID:         productID,
		SKU:               sku,
		Name:              name,
		Price:             numericToFloat64(price),
		QuantityAvailable: numericToFloat64(quantityAvailable),
	}
	if description.Valid {
		dto.Description = description.String
	}
	if categoryName.Valid {
		dto.CategoryName = categoryName.String
	}
	if brandName.Valid {
		dto.BrandName = brandName.String
	}
	if variantID.Valid {
		vid := variantID.Int32
		dto.VariantID = &vid
	}
	if variantSKU.Valid {
		vsku := variantSKU.String
		dto.VariantSKU = &vsku
	}
	if variantName.Valid {
		vname := variantName.String
		dto.VariantName = &vname
	}
	return dto
}

func mapStorefrontProductRow(_ context.Context, r repository.ListStorefrontCatalogProductsRow) StorefrontProductDTO {
	return buildStorefrontProductDTO(
		r.ProductID, r.Sku, r.Name,
		r.Description, r.CategoryName, r.BrandName,
		r.VariantID, r.VariantSku, r.VariantName,
		r.Price, r.QuantityAvailable,
	)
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
