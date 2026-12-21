package router

import (
	"github.com/NasTecSol/nembus-core/handler"

	"github.com/gin-gonic/gin"
)

// RegisterProductCatalogRoutes registers admin product catalog routes.
func RegisterProductCatalogRoutes(r *gin.RouterGroup, h *handler.ProductCatalogHandler) {
	products := r.Group("/products")
	{
		// Admin catalog: products with embedded variants
		products.GET("/catalog", h.ListProductsWithVariants)
		products.GET("/catalog/page", h.GetProductCatalogPage)
		// Master catalog: full product details including variants, pricing, barcodes, UOMs, conversions
		products.GET("/master-catalog", h.GetMasterProductCatalog)
		products.GET("/master-catalog/stock", h.GetMasterProductStockCatalog)
		// Master catalog by category: full product details filtered by category
		products.GET("/master-catalog/category/:categoryID", h.GetMasterProductCatalogByCategory)
		// Master catalog search: search products with full details by SKU, name, barcode, variant, etc.
		products.GET("/master-catalog/search", h.SearchMasterProductCatalog)
		// Master catalog by product ID: full product details for a single product
		products.GET("/master-catalog/product/:productID", h.GetMasterProductCatalogByID)
		products.PATCH("/master-catalog/product/:productID", h.UpdateMasterProductCatalogDetails)
	}
}
