package middleware

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strconv"
	"strings"

	"github.com/gin-gonic/gin"
)

const (
	// StoreBindingMismatchCode is returned when a local POS write targets a store
	// other than the store bound to this terminal.
	StoreBindingMismatchCode = "STORE_BINDING_MISMATCH"

	maxStoreGuardBodyBytes = 1 << 20 // 1 MiB
)

var storeScopedWritePrefixes = []string{
	"/api/pos/transactions",
	"/api/pos/payments",
	"/api/pos/returns",
	"/api/restaurant/orders",
	"/api/restaurant/carts",
	"/api/cashier-sessions",
	"/api/carts",
	"/api/orders",
}

type readCloser struct {
	io.Reader
	io.Closer
}

// LocalStoreBindingGuard returns a Gin middleware for edge POS engines that
// rejects write requests targeting a store_id different from the terminal's
// bound store before the request can reach handlers or the local sync_queue.
func LocalStoreBindingGuard(resolveBoundStore func(ctx context.Context) (int32, error)) gin.HandlerFunc {
	return func(c *gin.Context) {
		if resolveBoundStore == nil || !isStoreGuardWriteMethod(c.Request.Method) || !isStoreScopedWritePath(c.Request.URL.Path) {
			c.Next()
			return
		}

		boundStoreID, err := resolveBoundStore(c.Request.Context())
		if err != nil || boundStoreID <= 0 {
			c.Next()
			return
		}

		for _, reqStoreID := range extractRequestedStoreIDs(c) {
			if reqStoreID > 0 && reqStoreID != boundStoreID {
				c.AbortWithStatusJSON(http.StatusConflict, gin.H{
					"code": StoreBindingMismatchCode,
					"message": fmt.Sprintf(
						"This terminal is bound to store %d, cannot write records for store %d. Ask an admin to switch store and re-bind this terminal.",
						boundStoreID,
						reqStoreID,
					),
					"data": gin.H{
						"bound_store_id":     boundStoreID,
						"requested_store_id": reqStoreID,
					},
				})
				return
			}
		}

		c.Next()
	}
}

func isStoreGuardWriteMethod(method string) bool {
	switch method {
	case http.MethodPost, http.MethodPut, http.MethodPatch, http.MethodDelete:
		return true
	default:
		return false
	}
}

func isStoreScopedWritePath(path string) bool {
	for _, prefix := range storeScopedWritePrefixes {
		if path == prefix || strings.HasPrefix(path, prefix+"/") {
			return true
		}
	}
	return false
}

func extractRequestedStoreIDs(c *gin.Context) []int32 {
	var ids []int32
	if id := parsePositiveInt32(c.Param("store_id")); id > 0 {
		ids = append(ids, id)
	}
	for _, raw := range c.QueryArray("store_id") {
		if id := parsePositiveInt32(raw); id > 0 {
			ids = append(ids, id)
		}
	}
	if id := extractStoreIDFromJSONBody(c); id > 0 {
		ids = append(ids, id)
	}
	return ids
}

func extractStoreIDFromJSONBody(c *gin.Context) int32 {
	if c.Request == nil || c.Request.Body == nil {
		return 0
	}

	origBody := c.Request.Body
	body, err := io.ReadAll(io.LimitReader(origBody, maxStoreGuardBodyBytes+1))
	if err != nil {
		c.Request.Body = readCloser{
			Reader: io.MultiReader(bytes.NewReader(body), origBody),
			Closer: origBody,
		}
		return 0
	}

	if len(body) > maxStoreGuardBodyBytes {
		// Restore full stream untouched when body exceeds inspection cap.
		c.Request.Body = readCloser{
			Reader: io.MultiReader(bytes.NewReader(body), origBody),
			Closer: origBody,
		}
		return 0
	}

	_ = origBody.Close()
	c.Request.Body = io.NopCloser(bytes.NewReader(body))

	if len(bytes.TrimSpace(body)) == 0 {
		return 0
	}

	var payload struct {
		StoreID json.RawMessage `json:"store_id"`
	}
	if err := json.Unmarshal(body, &payload); err != nil {
		return 0
	}

	return parseJSONStoreID(payload.StoreID)
}

func parseJSONStoreID(raw json.RawMessage) int32 {
	trimmed := bytes.TrimSpace(raw)
	if len(trimmed) == 0 || bytes.Equal(trimmed, []byte("null")) {
		return 0
	}
	if trimmed[0] == '"' {
		var strVal string
		if err := json.Unmarshal(trimmed, &strVal); err != nil {
			return 0
		}
		return parsePositiveInt32(strVal)
	}
	return parsePositiveInt32(string(trimmed))
}

func parsePositiveInt32(raw string) int32 {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return 0
	}
	v, err := strconv.ParseInt(trimmed, 10, 32)
	if err != nil || v <= 0 {
		return 0
	}
	return int32(v)
}
