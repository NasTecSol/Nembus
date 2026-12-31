package router

import (
	"github.com/NasTecSol/nembus-core/handler"
	"github.com/NasTecSol/nembus-core/middleware"
	"github.com/gin-gonic/gin"
)

func RegisterTenantPaymentMethodRoutes(r *gin.RouterGroup, h *handler.TenantPaymentMethodsHandler) {
	g := r.Group("/v1/settings/payment-methods")
	{
		perm := middleware.RequirePermission("accounting:access", "settings:access", "accounting:read")
		g.GET("", perm, h.List)
		g.GET("/:code", perm, h.GetByCode)
		g.PUT("/:code", middleware.RequirePermission("accounting:access", "settings:access", "accounting:update"), h.Update)
	}
}
