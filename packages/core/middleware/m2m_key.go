package middleware

import (
	"crypto/sha256"
	"crypto/subtle"
	"net/http"
	"os"

	"github.com/gin-gonic/gin"
)

// M2MAPIKey overrides the shared key used by clients to request M2M tokens.
var M2MAPIKey string

// defaultM2MAPIKey keeps token creation/listing available for deployments that
// have not yet configured M2M_API_KEY. Deployments should set M2M_API_KEY to
// override this shared fallback.
const defaultM2MAPIKey = "96a4f0d46e6b9ec8604766288a1f16767ef4c53c361c8dc3dfeb418a9cb7637c"

// M2MKey returns the configured shared M2M key, falling back to the shared
// default only when neither the explicit override nor environment is set.
func M2MKey() string {
	if M2MAPIKey != "" {
		return M2MAPIKey
	}
	if key := os.Getenv("M2M_API_KEY"); key != "" {
		return key
	}
	return defaultM2MAPIKey
}

// M2MAPIKeyMiddleware authenticates token issuance without a user JWT.
func M2MAPIKeyMiddleware() gin.HandlerFunc {
	return func(c *gin.Context) {
		c.Header("Cache-Control", "no-store")
		expected := M2MKey()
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
