package router

import (
	"github.com/NasTecSol/nembus-core/handler"
	"github.com/gin-gonic/gin"
)

func RegisterProductVariantAxesRoutes(r *gin.RouterGroup, h *handler.ProductVariantAxesHandler) {
	products := r.Group("/products")
	products.GET("/:product_id/variant-axes", h.List)
	products.PUT("/:product_id/variant-axes", h.Replace)
}
