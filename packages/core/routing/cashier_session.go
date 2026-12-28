package router

import (
	"github.com/NasTecSol/nembus-core/handler"

	"github.com/gin-gonic/gin"
)

func RegisterCashierSessionRoutes(r *gin.RouterGroup, h *handler.CashierSessionHandler) {
	r.GET("/reports/z-report", h.GetZReport)
	cashierSessions := r.Group("/cashier-sessions")
	{
		cashierSessions.POST("", h.OpenCashierSession)
		cashierSessions.GET("/active/:cashier_id", h.GetActiveCashierSession)
		cashierSessions.POST("/restore-open", h.RestoreOpenCashierSession)
		cashierSessions.GET("/store/:store_id", h.GetStoreSessionHistory)
		cashierSessions.GET("/:id", h.GetSessionByID)
		cashierSessions.PUT("/:id/close", h.CloseCashierSession)
		cashierSessions.GET("/:id/summary", h.GetSessionSummary)
		cashierSessions.GET("/list/:cashier_id", h.GetCashierSessions)
	}
}
