package middleware

import (
	"crypto/sha256"
	"crypto/subtle"
	"net/http"
	"os"

	"github.com/gin-gonic/gin"
)

// M2MAPIKey overrides the shared key used by clients to request M2M tokens.
// When empty, the key is resolved from the M2M_API_KEY environment variable.
// There is no built-in default: deployments must provision it via their
// secret manager and the middleware fails closed when it is unset.
var M2MAPIKey string

// M2MKey returns the configured shared M2M key, or "" when unset.
func M2MKey() string {
	if M2MAPIKey != "" {
		return M2MAPIKey
	}
	return os.Getenv("M2M_API_KEY")
}

// M2MAPIKeyMiddleware authenticates token issuance without a user JWT.
func M2MAPIKeyMiddleware() gin.HandlerFunc {
	return func(c *gin.Context) {
		c.Header("Cache-Control", "no-store")
		expected := M2MKey()
		if expected == "" {
			c.AbortWithStatusJSON(http.StatusServiceUnavailable, gin.H{"error": "M2M API key is not configured"})
			return
		}
		provided := c.GetHeader("x-m2m-key")
		expectedHash := sha256.Sum256([]byte(expected))
		providedHash := sha256.Sum256([]byte(provided))
		if provided == "" || subtle.ConstantTimeCompare(expectedHash[:], providedHash[:]) != 1 {
			c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{"error": "Invalid or missing x-m2m-key"})
			return
		}
		c.Next()
	}
}
