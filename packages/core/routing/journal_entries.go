package router

import (
	"github.com/NasTecSol/nembus-core/handler"
	"github.com/NasTecSol/nembus-core/middleware"
	"github.com/gin-gonic/gin"
)

func RegisterJournalEntryRoutes(r *gin.RouterGroup, h *handler.JournalEntriesHandler) {
	org := r.Group("/organizations/:id", middleware.RequirePermission("accounting:access"))
	je := org.Group("/journal-entries")
	{
		je.POST("", h.CreateJournalEntry)
		je.GET("", h.ListJournalEntries)
		je.POST("/from-shift-close", h.PostShiftCloseJournal)
		je.GET("/:entryId", h.GetJournalEntry)
	}
	org.GET("/accounting/trial-balance", h.GetTrialBalance)
}
