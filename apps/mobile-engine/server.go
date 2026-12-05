package mobileengine

import (
	"crypto/subtle"
	"net/http"
	"net/url"
	"strings"
	"sync"

	"github.com/gin-gonic/gin"
)

const (
	localEngineTokenHeader = "X-Local-Engine-Token"
	corsAllowedHeaders     = "X-Local-Engine-Token, Authorization, Content-Type, x-tenant-id, x-tenant-slug"
	corsAllowedMethods     = "GET, POST, PUT, PATCH, DELETE, OPTIONS"
)

type apiResponse struct {
	Code    int         `json:"code"`
	Message string      `json:"message"`
	Data    interface{} `json:"data"`
}

type syncQueueCounts struct {
	Pending int `json:"pending"`
	Failed  int `json:"failed"`
}

type healthData struct {
	Status    string          `json:"status"`
	DBReady   bool            `json:"db_ready"`
	Port      int             `json:"port"`
	SyncQueue syncQueueCounts `json:"sync_queue"`
}

var ginModeOnce sync.Once

func newMobileRouter(inst *EngineInstance) *gin.Engine {
	ginModeOnce.Do(func() {
		gin.SetMode(gin.ReleaseMode)
	})
	router := gin.New()
	router.Use(gin.Recovery())
	router.Use(corsMiddleware())
	router.Use(localTokenAuthMiddleware(inst.token()))

	router.GET("/health", inst.handleHealth)

	api := router.Group("/api")
	inst.registerAuthRoutes(api)
	inst.registerTier1Routes(api)
	inst.registerRestaurantRoutes(api)
	inst.registerPrintingRoutes(api)
	inst.registerSyncRoutes(api)
	inst.registerCloneRoutes(api)
	inst.registerProxyRoutes(router, api)

	return router
}

func isAllowedOrigin(origin string) bool {
	trimmed := strings.TrimSpace(origin)
	if trimmed == "" {
		return false
	}
	u, err := url.Parse(trimmed)
	if err != nil {
		return false
	}

	scheme := strings.ToLower(u.Scheme)
	host := strings.ToLower(u.Hostname())

	if scheme == "capacitor" && host == "localhost" {
		return true
	}
	if (scheme == "http" || scheme == "https") && (host == "localhost" || host == "127.0.0.1") {
		return true
	}
	return false
}

func corsMiddleware() gin.HandlerFunc {
	return func(c *gin.Context) {
		origin := c.GetHeader("Origin")
		if isAllowedOrigin(origin) {
			c.Header("Access-Control-Allow-Origin", origin)
			c.Header("Vary", "Origin")
			c.Header("Access-Control-Allow-Credentials", "true")
			c.Header("Access-Control-Allow-Methods", corsAllowedMethods)
			c.Header("Access-Control-Allow-Headers", corsAllowedHeaders)
			c.Header("Access-Control-Max-Age", "86400")
		} else if c.Request.Method == http.MethodOptions {
			c.Header("Access-Control-Allow-Methods", corsAllowedMethods)
			c.Header("Access-Control-Allow-Headers", corsAllowedHeaders)
			c.Header("Access-Control-Max-Age", "86400")
		}

		if c.Request.Method == http.MethodOptions {
			c.AbortWithStatus(http.StatusNoContent)
			return
		}

		c.Next()
	}
}

func localTokenAuthMiddleware(expectedToken string) gin.HandlerFunc {
	expectedBytes := []byte(expectedToken)
	return func(c *gin.Context) {
		if c.Request.Method == http.MethodOptions {
			c.Next()
			return
		}

		provided := c.GetHeader(localEngineTokenHeader)
		if len(expectedBytes) == 0 || subtle.ConstantTimeCompare([]byte(provided), expectedBytes) != 1 {
			c.AbortWithStatusJSON(http.StatusUnauthorized, apiResponse{
				Code:    http.StatusUnauthorized,
				Message: "UNAUTHORIZED_LOCAL_ENGINE",
				Data:    nil,
			})
			return
		}

		c.Next()
	}
}

func (e *EngineInstance) handleHealth(c *gin.Context) {
	db := e.dbConn()
	dbReady := false
	counts := syncQueueCounts{}

	if db != nil {
		if err := db.PingContext(c.Request.Context()); err == nil {
			dbReady = true
			_ = db.QueryRowContext(c.Request.Context(), `
				SELECT
					COALESCE(SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END), 0),
					COALESCE(SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END), 0)
				FROM sync_queue
			`).Scan(&counts.Pending, &counts.Failed)
		}
	}

	status := "ok"
	httpCode := http.StatusOK
	message := "OK"
	if !dbReady {
		status = "degraded"
		httpCode = http.StatusServiceUnavailable
		message = "DB_NOT_READY"
	}

	c.JSON(httpCode, apiResponse{
		Code:    httpCode,
		Message: message,
		Data: healthData{
			Status:    status,
			DBReady:   dbReady,
			Port:      e.Port(),
			SyncQueue: counts,
		},
	})
}
