package router

import (
	"github.com/NasTecSol/nembus-core/handler"
	"github.com/NasTecSol/nembus-core/middleware"
	"github.com/gin-gonic/gin"
)

func RegisterChartOfAccountRoutes(r *gin.RouterGroup, h *handler.ChartOfAccountsHandler) {
	org := r.Group("/organizations/:id", middleware.RequirePermission("accounting:access"))
	coa := org.Group("/chart-of-accounts")
	{
		coa.POST("", h.CreateChartOfAccount)
		coa.GET("", h.ListChartOfAccounts)
		coa.GET("/:accountId", h.GetChartOfAccount)
		coa.PATCH("/:accountId", h.UpdateChartOfAccount)
	}
}