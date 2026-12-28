package router

import (
	"github.com/NasTecSol/nembus-core/handler"
	"github.com/NasTecSol/nembus-core/middleware"
	"github.com/gin-gonic/gin"
)

// RegisterOrgLocalizationRoutes registers org-scoped tax categories (+ stacked components)
// and tenant payment methods settings under /api/organizations/:id.
func RegisterOrgLocalizationRoutes(r *gin.RouterGroup, h *handler.OrgLocalizationHandler) {
	// inherited-auth: JWTAuthMiddleware, TenantMiddleware (mounted on /api group)
	org := r.Group("/organizations/:id")
	{
		taxRead := middleware.RequirePermission("tax:view", "tax:manage", "accounting:access", "accounting:read")
		taxWrite := middleware.RequirePermission("tax:manage", "accounting:write")

		org.GET("/tax-categories", taxRead, h.ListTaxCategories)
		org.POST("/tax-categories", taxWrite, h.CreateTaxCategory)
		org.PATCH("/tax-categories/:taxId", taxWrite, h.UpdateTaxCategory)
		org.GET("/tax-categories/:taxId/components", taxRead, h.ListTaxCategoryComponents)
		org.POST("/tax-categories/:taxId/components", taxWrite, h.UpsertTaxCategoryComponent)

		org.GET("/payment-methods", middleware.RequirePermission("accounting:access", "accounting:read", "tax:manage"), h.ListPaymentMethods)
		org.PATCH("/payment-methods/:pmId", middleware.RequirePermission("accounting:write", "tax:manage"), h.UpdatePaymentMethod)
	}
}
