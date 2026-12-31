package router

import (
	"github.com/NasTecSol/nembus-core/handler"

	"github.com/gin-gonic/gin"
)

// RegisterPrintRoutes registers the ESC/POS print and discovery endpoints.
func RegisterPrintRoutes(r *gin.RouterGroup, h *handler.PrintHandler) {
	print := r.Group("/print")
	{
		// POST /api/print/receipt – send a receipt to the thermal printer
		print.POST("/receipt", h.PrintReceipt)
		// GET /api/print/discover – discover local USB/OS printers, COM ports, and host IPs
		print.GET("/discover", h.DiscoverPrinters)
		// POST /api/print/test-connection – verify printer reachability/health without printing paper
		print.POST("/test-connection", h.TestPrinterConnection)
	}
}
