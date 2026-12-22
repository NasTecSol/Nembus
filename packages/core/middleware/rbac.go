package middleware

import (
	"net/http"
	"strconv"

	"github.com/NasTecSol/nembus-core/repository"
	"github.com/NasTecSol/nembus-core/utils"
	"github.com/gin-gonic/gin"
)

// RequirePermission enforces that the authenticated caller holds at least one of permissionCodes.
// Machine-to-machine tokens validated by JWTAuthMiddleware retain explicit M2M exemption.
func RequirePermission(permissionCodes ...string) gin.HandlerFunc {
	return func(c *gin.Context) {
		if c.GetBool("is_m2m") {
			c.Next()
			return
		}
		if len(permissionCodes) == 0 {
			c.Next()
			return
		}
		userIDStr, ok := GetUserIDFromContext(c)
		if !ok || userIDStr == "" {
			c.JSON(http.StatusUnauthorized, utils.NewResponse(utils.CodeUnauthorized, "authentication required", nil))
			c.Abort()
			return
		}
		uid64, err := strconv.ParseInt(userIDStr, 10, 32)
		if err != nil || uid64 <= 0 {
			c.JSON(http.StatusUnauthorized, utils.NewResponse(utils.CodeUnauthorized, "invalid user identity in token", nil))
			c.Abort()
			return
		}
		repo, ok := c.Request.Context().Value(RepoKey).(*repository.Queries)
		if !ok || repo == nil {
			c.JSON(http.StatusInternalServerError, utils.NewResponse(utils.CodeError, "tenant repository unavailable", nil))
			c.Abort()
			return
		}
		uid := int32(uid64)
		for _, code := range permissionCodes {
			has, err := repo.CheckUserHasPermission(c.Request.Context(), repository.CheckUserHasPermissionParams{
				UserID: uid,
				Code:   code,
			})
			if err == nil && has {
				c.Next()
				return
			}
		}
		// Super admins (master control-plane operators) bypass granular permission checks.
		if roles, err := repo.GetUserRoles(c.Request.Context(), uid); err == nil {
			for _, role := range roles {
				if role.Code == "super_admin" || role.Code == "master_admin" {
					c.Next()
					return
				}
			}
		}
		c.JSON(http.StatusForbidden, utils.NewResponse(utils.CodeForbidden, "insufficient permissions", gin.H{
			"required_any": permissionCodes,
		}))
		c.Abort()
	}
}
