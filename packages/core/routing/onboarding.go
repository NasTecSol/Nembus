package router

import (
	"github.com/NasTecSol/nembus-core/handler"

	"github.com/gin-gonic/gin"
)

func RegisterOnboardingRoutes(r *gin.RouterGroup, h *handler.OnboardingHandler) {
	g := r.Group("/onboarding")
	{
		g.GET("/profiles", h.ListProfiles)
		g.POST("/provision", h.ProvisionTenant)
		g.POST("/seed-master", h.SeedMasterCatalog)
	}
}