package router

import (
	"github.com/NasTecSol/nembus-core/handler"
	"github.com/NasTecSol/nembus-core/middleware"
	"github.com/gin-gonic/gin"
)

// RegisterWorkOrderRoutes registers work order stage and work order routes
// under an authenticated /api/v1 tenant group.
func RegisterWorkOrderRoutes(r *gin.RouterGroup, h *handler.WorkOrdersHandler) {
	readPerm := middleware.RequirePermission(
		"products:view", "products:access",
		"inventory:view", "inventory:access",
		"sales:view", "sales:access",
		"purchasing:view", "purchasing:access",
		"manufacturing:view", "manufacturing:access",
	)
	writePerm := middleware.RequirePermission(
		"products:create", "products:update",
		"inventory:create", "inventory:update",
		"sales:create", "sales:update",
		"purchasing:create", "purchasing:update",
		"manufacturing:create", "manufacturing:update",
	)

	stages := r.Group("/work-order-stages")
	{
		stages.GET("", readPerm, h.ListWorkOrderStages)
		stages.POST("", writePerm, h.CreateWorkOrderStage)
		stages.PUT("/:id", writePerm, h.UpdateWorkOrderStage)
		stages.DELETE("/:id", writePerm, h.DeleteWorkOrderStage)
	}

	wo := r.Group("/work-orders")
	{
		wo.GET("", readPerm, h.ListWorkOrders)
		wo.POST("", writePerm, h.CreateWorkOrder)
		wo.POST("/batch-service-po", writePerm, h.BatchServicePO)
		wo.GET("/:id", readPerm, h.GetWorkOrder)
		wo.PUT("/:id", writePerm, h.UpdateWorkOrder)
		wo.DELETE("/:id", writePerm, h.DeleteWorkOrder)
		wo.POST("/:id/transition", writePerm, h.TransitionWorkOrderStage)
		wo.GET("/:id/materials", readPerm, h.GetWorkOrderMaterials)
		wo.POST("/:id/materials/explode", writePerm, h.ExplodeWorkOrderMaterials)
		wo.POST("/:id/materials/issue", writePerm, h.IssueWorkOrderMaterials)
	}

	r.GET("/sales-orders/:id/work-orders", readPerm, h.ListSalesOrderWorkOrders)
}
