package router

import (
	"github.com/NasTecSol/nembus-core/handler"
	"github.com/NasTecSol/nembus-core/middleware"
	"github.com/gin-gonic/gin"
)

// RegisterStockAlertRoutes registers stock alert and notification inbox endpoints.
func RegisterStockAlertRoutes(r *gin.RouterGroup, h *handler.StockAlertsHandler) {
	inv := r.Group("/v1/inventory")
	{
		alerts := inv.Group("/stock-alerts")
		alerts.GET("", middleware.RequirePermission("inventory:view", "inventory:read", "inventory:update", "products:read", "products:write", "reports:view"), h.GetStockAlerts)
		alerts.PUT("/thresholds", middleware.RequirePermission("inventory:update", "products:write"), h.UpdateStockAlertThresholds)
	}

	inbox := r.Group("/v1/notifications")
	{
		inbox.GET("/inbox", h.ListInbox)
		inbox.POST("/inbox/evaluate-alerts", h.EvaluateAlerts)
		inbox.POST("/inbox/:id/read", h.MarkInboxRead)
	}
}
