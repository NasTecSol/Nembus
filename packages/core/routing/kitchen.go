package router

import (
	"github.com/NasTecSol/nembus-core/handler"
	"github.com/gin-gonic/gin"
)

func RegisterKitchenRoutes(api *gin.RouterGroup, h *handler.KitchenHandler) {
	kitchen := api.Group("/kitchen")
	kitchen.GET("/stores/:store_id/stations", h.ListStations)
	kitchen.POST("/stores/:store_id/stations", h.CreateStation)
	kitchen.PATCH("/stations/:station_id", h.UpdateStation)
	kitchen.POST("/stations/:station_id/pair-codes", h.CreatePairCode)
	kitchen.GET("/menu-items/:menu_item_id/stations", h.GetMenuItemRoutes)
	kitchen.PUT("/stores/:store_id/menu-items/:menu_item_id/stations", h.SetMenuItemRoutes)
	kitchen.POST("/orders/:order_id/submit", h.SubmitOrder)
	kitchen.GET("/stations/:station_id/tasks", h.ListStationTasks)
	kitchen.GET("/stations/:station_id/print-jobs", h.ListStationPrintJobs)
	kitchen.GET("/display/tasks", h.ListDisplayTasks)
	kitchen.PATCH("/tasks/:task_id/status", h.UpdateTaskStatus)
	kitchen.PATCH("/display/tasks/:task_id/status", h.UpdateTaskStatus)
	kitchen.POST("/print-jobs/claim", h.ClaimPrintJob)
	kitchen.PATCH("/print-jobs/:job_id/result", h.CompletePrintJob)
	kitchen.POST("/print-jobs/:job_id/retry", h.RetryPrintJob)
	kitchen.POST("/print-jobs/:job_id/reprint", h.ReprintJob)
}
