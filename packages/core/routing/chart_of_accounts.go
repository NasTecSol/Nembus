package router

import (
	"github.com/NasTecSol/nembus-core/handler"
	"github.com/gin-gonic/gin"
)

func RegisterChartOfAccountRoutes(r *gin.RouterGroup, h *handler.ChartOfAccountsHandler) {
	org := r.Group("/organizations/:orgId")
	coa := org.Group("/chart-of-accounts")
	{
		coa.POST("", h.CreateChartOfAccount)
		coa.GET("", h.ListChartOfAccounts)
		coa.GET("/:id", h.GetChartOfAccount)
		coa.PATCH("/:id", h.UpdateChartOfAccount)
	}
}