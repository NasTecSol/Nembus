package router

import (
	"github.com/NasTecSol/nembus-core/handler"
	"github.com/NasTecSol/nembus-core/middleware"
	"github.com/gin-gonic/gin"
)

func RegisterJournalEntryRoutes(r *gin.RouterGroup, h *handler.JournalEntriesHandler) {
	org := r.Group("/organizations/:id")
	// Read-only trial balance is allowed with either the accounting access module
	// permission or the narrower accounting:read permission.
	org.GET("/accounting/trial-balance", middleware.RequirePermission("accounting:access", "accounting:read"), h.GetTrialBalance)
	je := org.Group("/journal-entries", middleware.RequirePermission("accounting:access"))
	{
		je.POST("", middleware.RequirePermission("accounting:write"), h.CreateJournalEntry)
		je.GET("", h.ListJournalEntries)
		je.POST("/from-shift-close", middleware.RequirePermission("accounting:write"), h.PostShiftCloseJournal)
		je.GET("/:entryId", h.GetJournalEntry)
	}
}
