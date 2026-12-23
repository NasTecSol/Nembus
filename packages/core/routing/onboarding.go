package router

import (
	"github.com/NasTecSol/nembus-core/handler"

	"github.com/gin-gonic/gin"
)

func RegisterOnboardingRoutes(r *gin.RouterGroup, h *handler.OnboardingHandler) {
	g := r.Group("/onboarding")
	{
		g.GET("/profiles", h.ListProfiles)
		g.GET("/slug-check", h.CheckSlug)
		g.POST("/provision", h.ProvisionTenant)
		g.GET("/jobs/:id", h.GetProvisionJob)
		g.POST("/jobs/:id/retry", h.RetryProvisionJob)
		g.POST("/jobs/:id/reset", h.ResetProvisionJob)
		g.POST("/publish", h.PublishCatalog)
		g.POST("/seed-master", h.SeedMasterCatalog)
		g.GET("/verify/:slug", h.VerifyTenant)
		g.GET("/upgrade-dry-run/:slug", h.UpgradeDryRun)
		g.GET("/catalog/releases", h.ListCatalogReleases)
		g.GET("/catalog/profiles/:code", h.GetCatalogProfile)
		g.PUT("/catalog/profiles/:code", h.UpdateCatalogProfile)
		g.POST("/catalog/rollout/:slug", h.RolloutCatalog)
	}
}
