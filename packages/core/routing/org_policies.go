package router

import (
	"github.com/NasTecSol/nembus-core/handler"
	"github.com/NasTecSol/nembus-core/middleware"
	"github.com/gin-gonic/gin"
)

func RegisterOrgPolicyRoutes(r *gin.RouterGroup, h *handler.OrgPoliciesHandler) {
	policies := r.Group("/organizations/:id/policies")
	{
		policies.GET("", h.ListOrgPolicies)
		policies.PATCH("/:policyKey", middleware.RequirePermission("policies:manage"), h.UpdateOrgPolicy)
	}
}
