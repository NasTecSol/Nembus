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

// StorefrontCatalogHandler serves read-only public storefront endpoints.
type StorefrontCatalogHandler struct{}

// NewStorefrontCatalogHandler constructs a StorefrontCatalogHandler.
func NewStorefrontCatalogHandler() *StorefrontCatalogHandler {
	return &StorefrontCatalogHandler{}
}

// ListProducts handles GET /api/storefront/v1/catalog/products using the tenant
// repository and organization ID injected by StorefrontAPIKeyAuth.
func (h *StorefrontCatalogHandler) ListProducts(c *gin.Context) {
	repo, ok := c.Request.Context().Value(middleware.RepoKey).(*repository.Queries)
	if !ok || repo == nil {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "Unauthorized: tenant context missing"})
		return
	}

	orgID, ok := middleware.GetOrganizationIDFromContext(c)
	if !ok || orgID <= 0 {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "Unauthorized: organization context missing"})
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

func mapStorefrontProductRow(_ context.Context, r repository.ListStorefrontCatalogProductsRow) StorefrontProductDTO {
	dto := StorefrontProductDTO{
		ProductID:         r.ProductID,
		SKU:               r.Sku,
		Name:              r.Name,
		Price:             numericToFloat64(r.Price),
		QuantityAvailable: numericToFloat64(r.QuantityAvailable),
	}
	if r.Description.Valid {
		dto.Description = r.Description.String
	}
	if r.CategoryName.Valid {
		dto.CategoryName = r.CategoryName.String
	}
	if r.BrandName.Valid {
		dto.BrandName = r.BrandName.String
	}
	if r.VariantID.Valid {
		vid := r.VariantID.Int32
		dto.VariantID = &vid
	}
	if r.VariantSku.Valid {
		vsku := r.VariantSku.String
		dto.VariantSKU = &vsku
	}
	if r.VariantName.Valid {
		vname := r.VariantName.String
		dto.VariantName = &vname
	}
	return dto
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
