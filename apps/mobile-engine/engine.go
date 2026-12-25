package mobileengine

import (
	"context"
	"crypto/subtle"
	"database/sql"
	"errors"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
	"unicode"

	"github.com/NasTecSol/nembus-core/middleware"
	"github.com/NasTecSol/nembus-core/middleware/manager"
	"github.com/NasTecSol/nembus-core/poshttp"
	"github.com/NasTecSol/nembus-core/repository"
	"github.com/NasTecSol/nembus-core/telemetry"
	"github.com/NasTecSol/nembus-mobile-engine/internal/possync"
	"github.com/NasTecSol/nembus-mobile-engine/migrations"
	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	_ "github.com/jackc/pgx/v5/stdlib"
	"github.com/pressly/goose/v3"
)

const (
	shutdownTimeout      = 5 * time.Second
	defaultCloudURL      = "https://nembus.nashrms.com"
	defaultGRPCAddr      = "nembus.nashrms.com:50051"
	defaultJWTSecret     = "nembus-desktop-jwt-secret-2024"
	defaultBackupAuthTok = "nembus"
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
	Status          string          `json:"status"`
	Engine          string          `json:"engine"`
	DBReady         bool            `json:"db_ready"`
	PGliteConnected bool            `json:"pglite_connected"`
	Port            int             `json:"port"`
	SyncQueue       syncQueueCounts `json:"sync_queue"`
}

// EngineInstance encapsulates the PGlite-backed mobile HTTP engine, its
// WebView Postgres wire bridge, its single-connection pgxpool, and its shared
// poshttp Gin router. All fields are unexported for gomobile bind safety.
type EngineInstance struct {
	mu           sync.RWMutex
	initMu       sync.Mutex
	ctx          context.Context
	cancel       context.CancelFunc
	wg           sync.WaitGroup
	dbPath       string
	cloudURL     string
	grpcAddr     string
	localToken   string
	port         int
	bridge       *pgliteWireBridge
	pool         *pgxpool.Pool
	syncService  *possync.SyncService
	otelShutdown func(context.Context) error
	activeRouter http.Handler
	httpServer   *http.Server
	listener     net.Listener
	running      bool
	dbReady      bool
	serveDone    chan struct{}
}

var (
	engineMu     sync.Mutex
	activeEngine *EngineInstance
)

// StartMobileEngine starts the PGlite wire bridge and loopback HTTP server on
// 127.0.0.1:0, returning the OS-assigned ephemeral loopback port. Once the
// Capacitor WebView connects @electric-sql/pglite to /ws/pglite and calls
// POST /api/mobile/pglite/init, the engine runs embedded PostgreSQL migrations
// and activates the shared packages/core/poshttp router.
func StartMobileEngine(dbPath, cloudURL, grpcAddr, localToken string) (int, error) {
	engineMu.Lock()
	defer engineMu.Unlock()

	if activeEngine != nil {
		if activeEngine.IsRunning() {
			return 0, fmt.Errorf("mobile engine: already running on port %d", activeEngine.Port())
		}
		_ = activeEngine.Stop()
		activeEngine = nil
	}

	inst, err := StartEngineInstance(dbPath, cloudURL, grpcAddr, localToken)
	if err != nil {
		return 0, err
	}

	activeEngine = inst
	return inst.Port(), nil
}

// StopMobileEngine gracefully shuts down the active HTTP server, closes the
// pgxpool and WebView PGlite wire bridge, and resets running state.
func StopMobileEngine() error {
	engineMu.Lock()
	defer engineMu.Unlock()

	inst := activeEngine
	activeEngine = nil
	if inst == nil {
		return nil
	}
	return inst.Stop()
}

// GetEnginePort returns the bound ephemeral port of the active mobile engine,
// or 0 if the engine is not running.
func GetEnginePort() int {
	engineMu.Lock()
	defer engineMu.Unlock()

	if activeEngine == nil || !activeEngine.IsRunning() {
		return 0
	}
	return activeEngine.Port()
}

// IsEngineRunning reports whether the mobile engine is currently running.
func IsEngineRunning() bool {
	engineMu.Lock()
	defer engineMu.Unlock()

	return activeEngine != nil && activeEngine.IsRunning()
}

// StartEngineInstance creates and starts an isolated PGlite-backed
// EngineInstance without mutating global singleton state.
func StartEngineInstance(dbPath, cloudURL, grpcAddr, localToken string) (*EngineInstance, error) {
	cleanToken := strings.TrimSpace(localToken)
	if cleanToken == "" {
		return nil, errors.New("mobile engine: localToken must not be empty")
	}

	if strings.TrimSpace(os.Getenv("JWT_SECRET")) == "" {
		_ = os.Setenv("JWT_SECRET", defaultJWTSecret)
	}

	// Ensure relative runtime config paths (e.g. config/m2m_clients.json) write
	// inside the writable mobile app sandbox instead of iOS's read-only "/".
	var dataDir string
	if cleanDB := strings.TrimSpace(dbPath); cleanDB != "" && cleanDB != ":memory:" {
		resolved := filepath.Dir(cleanDB)
		if resolved != "" && resolved != "." && resolved != "/" {
			if err := os.MkdirAll(resolved, 0o750); err == nil {
				_ = os.Chdir(resolved)
				dataDir = resolved
			}
		}
	}

	otelShutdown := initMobileTelemetry(dataDir)

	cleanCloudURL := strings.TrimSpace(cloudURL)
	if cleanCloudURL == "" {
		cleanCloudURL = defaultCloudURL
	}
	cleanGRPCAddr := strings.TrimSpace(grpcAddr)
	if cleanGRPCAddr == "" {
		cleanGRPCAddr = defaultGRPCAddr
	}

	bridge, err := newPGliteWireBridge(cleanToken)
	if err != nil {
		return nil, err
	}

	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		bridge.Close()
		return nil, fmt.Errorf("mobile engine: listen on 127.0.0.1:0: %w", err)
	}

	tcpAddr, ok := ln.Addr().(*net.TCPAddr)
	if !ok || tcpAddr.Port <= 0 {
		_ = ln.Close()
		bridge.Close()
		return nil, errors.New("mobile engine: failed to resolve bound ephemeral port")
	}

	ctx, cancel := context.WithCancel(context.Background())

	inst := &EngineInstance{
		ctx:          ctx,
		cancel:       cancel,
		dbPath:       strings.TrimSpace(dbPath),
		cloudURL:     cleanCloudURL,
		grpcAddr:     cleanGRPCAddr,
		localToken:   cleanToken,
		port:         tcpAddr.Port,
		bridge:       bridge,
		otelShutdown: otelShutdown,
		listener:     ln,
		running:      true,
		serveDone:    make(chan struct{}),
	}

	inst.activeRouter = inst.buildBootstrapRouter()

	srv := &http.Server{
		Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			inst.mu.RLock()
			h := inst.activeRouter
			inst.mu.RUnlock()
			h.ServeHTTP(w, r)
		}),
		ReadHeaderTimeout: 10 * time.Second,
	}
	inst.httpServer = srv

	go func() {
		defer close(inst.serveDone)
		if serveErr := srv.Serve(ln); serveErr != nil && !errors.Is(serveErr, http.ErrServerClosed) {
			inst.mu.Lock()
			inst.running = false
			inst.mu.Unlock()
		}
	}()

	return inst, nil
}

func (e *EngineInstance) buildBootstrapRouter() *gin.Engine {
	gin.SetMode(gin.ReleaseMode)
	r := gin.New()
	r.Use(gin.Recovery())
	r.Use(pgliteMobileCORSMiddleware())
	r.Use(e.mobileTokenMiddleware())

	r.GET("/ws/pglite", e.bridge.HandleWebSocket)
	r.GET("/health", e.handleHealth)

	api := r.Group("/api")
	api.POST("/mobile/pglite/init", e.handleInitPGlite)
	e.registerCloudTenantProxy(api)
	e.registerPrintingRoutes(api)
	e.registerSyncRoutes(api)
	e.registerCloneRoutes(api)
	e.registerTelemetryRoutes(api)

	return r
}

func (e *EngineInstance) mobileTokenMiddleware() gin.HandlerFunc {
	expected := []byte(e.localToken)
	return func(c *gin.Context) {
		if c.Request.Method == http.MethodOptions || c.Request.URL.Path == "/ws/pglite" {
			c.Next()
			return
		}
		provided := strings.TrimSpace(c.GetHeader("X-Local-Engine-Token"))
		if subtle.ConstantTimeCompare([]byte(provided), expected) != 1 {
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

func mobileRequestTimingMiddleware() gin.HandlerFunc {
	return func(c *gin.Context) {
		start := time.Now()
		c.Next()
		elapsed := time.Since(start)
		status := c.Writer.Status()
		if elapsed >= 250*time.Millisecond || status >= 500 {
			log.Printf("[MobileHTTP] %s %s -> %d (%s)", c.Request.Method, c.Request.URL.Path, status, elapsed.Round(time.Millisecond))
		}
	}
}

// handleInitPGlite runs the embedded PostgreSQL Goose migrations +
// manager.PatchDatabase over the connected WebView PGlite wire bridge, opens
// the single-connection pgxpool, and switches the active router to the shared
// packages/core/poshttp.NewEngine.
func (e *EngineInstance) handleInitPGlite(c *gin.Context) {
	e.initMu.Lock()
	defer e.initMu.Unlock()
	initStart := time.Now()
	initStatus := "error"
	defer func() {
		if initStatus != "skipped" {
			durMs := float64(time.Since(initStart).Microseconds()) / 1000.0
			telemetry.RecordMobilePGliteInit(c.Request.Context(), telemetry.DynamicTenantSlug(), initStatus, durMs)
		}
	}()

	if e.isDBReady() {
		initStatus = "skipped"
		c.JSON(http.StatusOK, apiResponse{
			Code:    http.StatusOK,
			Message: "OK",
			Data: gin.H{
				"engine":   "pglite",
				"db_ready": true,
				"port":     e.Port(),
			},
		})
		return
	}

	if e.bridge == nil || !e.bridge.IsConnected() {
		c.JSON(http.StatusServiceUnavailable, apiResponse{
			Code:    http.StatusServiceUnavailable,
			Message: "PGLITE_WEBSOCKET_NOT_CONNECTED",
			Data:    nil,
		})
		return
	}

	dsn := e.bridge.DSN()

	// 1. Run embedded PostgreSQL Goose migrations only if core schema is not yet
	// present (fresh install). A cloud-cloned database already carries the full
	// tenant schema (managed by Atlas) without a goose_db_version table.
	sqlDB, err := sql.Open("pgx", dsn)
	if err != nil {
		c.JSON(http.StatusInternalServerError, apiResponse{
			Code:    http.StatusInternalServerError,
			Message: fmt.Sprintf("open migration sql.DB: %v", err),
			Data:    nil,
		})
		return
	}
	sqlDB.SetMaxOpenConns(1)
	sqlDB.SetMaxIdleConns(1)

	var schemaExists bool
	if err := sqlDB.QueryRowContext(c.Request.Context(), `SELECT to_regclass('public.organizations') IS NOT NULL`).Scan(&schemaExists); err != nil {
		_ = sqlDB.Close()
		c.JSON(http.StatusInternalServerError, apiResponse{
			Code:    http.StatusInternalServerError,
			Message: fmt.Sprintf("check existing schema: %v", err),
			Data:    nil,
		})
		return
	}

	if !schemaExists {
		goose.SetBaseFS(migrations.PostgresFS)
		if err := goose.SetDialect("postgres"); err != nil {
			_ = sqlDB.Close()
			c.JSON(http.StatusInternalServerError, apiResponse{
				Code:    http.StatusInternalServerError,
				Message: fmt.Sprintf("goose set dialect: %v", err),
				Data:    nil,
			})
			return
		}
		if err := goose.Up(sqlDB, ".", goose.WithAllowMissing()); err != nil {
			_ = sqlDB.Close()
			c.JSON(http.StatusInternalServerError, apiResponse{
				Code:    http.StatusInternalServerError,
				Message: fmt.Sprintf("goose up: %v", err),
				Data:    nil,
			})
			return
		}
	}
	_ = sqlDB.Close()

	// 2. Open single-connection pgxpool (MaxConns=1 for PGlite single-user mode)
	poolCfg, err := pgxpool.ParseConfig(dsn)
	if err != nil {
		c.JSON(http.StatusInternalServerError, apiResponse{
			Code:    http.StatusInternalServerError,
			Message: fmt.Sprintf("parse DSN: %v", err),
			Data:    nil,
		})
		return
	}
	poolCfg.MaxConns = 1
	poolCfg.MinConns = 1
	// PGlite uses one persistent backend session; CacheDescribe uses unnamed
	// statements (zero SQLSTATE 42P05 prepared-statement collisions across
	// reconnects/clones) while caching parameter OIDs so pgx encodes types like
	// pgtype.Numeric -> int4 (e.g. COALESCE($5, 1)) identically to Postgres.
	poolCfg.ConnConfig.DefaultQueryExecMode = pgx.QueryExecModeCacheDescribe
	telemetry.AttachPoolTracer(poolCfg, "mobile-pglite")

	pool, err := pgxpool.NewWithConfig(e.baseContext(), poolCfg)
	if err != nil {
		c.JSON(http.StatusInternalServerError, apiResponse{
			Code:    http.StatusInternalServerError,
			Message: fmt.Sprintf("open pgxpool: %v", err),
			Data:    nil,
		})
		return
	}
	telemetry.RegisterPoolMetrics(pool, "mobile-pglite")

	if err := manager.PatchDatabase(c.Request.Context(), pool); err != nil {
		pool.Close()
		c.JSON(http.StatusInternalServerError, apiResponse{
			Code:    http.StatusInternalServerError,
			Message: fmt.Sprintf("patch database: %v", err),
			Data:    nil,
		})
		return
	}

	// 3. Mount shared packages/core/poshttp.NewEngine + mobile-specific routes
	tenantMgr := manager.NewSingleTenantManager(pool, "")
	tenantRepo := repository.New(pool)

	storeGuard := middleware.LocalStoreBindingGuard(func(ctx context.Context) (int32, error) {
		return possync.GetBoundStoreID(ctx, e.pgPool())
	})

	r := poshttp.NewEngine(tenantMgr, tenantRepo, poshttp.Config{
		Env:                 "production",
		ServiceName:         mobileServiceName,
		CloudURL:            e.CloudURL(),
		EnableBiometrics:    false,
		EnablePublicTenants: false,
		DisableOTel:         false,
		CORSHandler:         pgliteMobileCORSMiddleware(),
		ExtraMiddleware:     []gin.HandlerFunc{e.mobileTokenMiddleware(), mobileRequestTimingMiddleware(), storeGuard},
	})

	r.GET("/ws/pglite", e.bridge.HandleWebSocket)
	api := r.Group("/api")
	api.POST("/mobile/pglite/init", e.handleInitPGlite)
	e.registerCloudTenantProxy(api)
	e.registerPrintingRoutes(api)
	e.registerSyncRoutes(api)
	e.registerCloneRoutes(api)
	e.registerTelemetryRoutes(api)

	e.mu.Lock()
	if e.pool != nil {
		e.pool.Close()
	}
	e.pool = pool
	e.activeRouter = r
	e.dbReady = true
	e.mu.Unlock()

	e.applyOutboxDDL(c.Request.Context(), pool)
	e.restoreSavedDeviceConfig(c.Request.Context(), pool)
	initStatus = "ok"

	c.JSON(http.StatusOK, apiResponse{
		Code:    http.StatusOK,
		Message: "OK",
		Data: gin.H{
			"engine":   "pglite",
			"db_ready": true,
			"port":     e.Port(),
		},
	})
}

func (e *EngineInstance) registerCloudTenantProxy(api *gin.RouterGroup) {
	if api == nil {
		return
	}
	api.GET("/tenants/active", func(c *gin.Context) {
		e.proxyCloudTenantGET(c, "/api/tenants/active")
	})
	api.GET("/mobile/cloud/tenants/active", func(c *gin.Context) {
		e.proxyCloudTenantGET(c, "/api/tenants/active")
	})
	api.GET("/mobile/cloud/tenants/:slug", func(c *gin.Context) {
		slug := sanitizeTenantSlug(c.Param("slug"))
		if slug == "" {
			c.JSON(http.StatusBadRequest, apiResponse{Code: http.StatusBadRequest, Message: "slug is required", Data: nil})
			return
		}
		e.proxyCloudTenantGET(c, "/api/tenants/"+url.PathEscape(slug))
	})
}

func sanitizeTenantSlug(raw string) string {
	cleaned := strings.Map(func(r rune) rune {
		if unicode.Is(unicode.Cf, r) || unicode.Is(unicode.Cc, r) {
			return -1
		}
		return r
	}, raw)
	return strings.TrimSpace(cleaned)
}

func (e *EngineInstance) proxyCloudTenantGET(c *gin.Context, path string) {
	cloudBase := strings.TrimRight(strings.TrimSpace(e.CloudURL()), "/")
	if cloudBase == "" {
		cloudBase = defaultCloudURL
	}
	targetURL := cloudBase + path
	req, err := http.NewRequestWithContext(c.Request.Context(), http.MethodGet, targetURL, nil)
	if err != nil {
		c.JSON(http.StatusInternalServerError, apiResponse{Code: http.StatusInternalServerError, Message: err.Error(), Data: nil})
		return
	}
	// Match pos-client FetchCloudTenants: always send x-tenant-id: masterdb.
	req.Header.Set("x-tenant-id", "masterdb")
	req.Header.Set("Accept", "application/json")

	httpClient := telemetry.WrapHTTPClient(&http.Client{Timeout: 15 * time.Second})
	resp, err := httpClient.Do(req)
	if err != nil {
		c.JSON(http.StatusBadGateway, apiResponse{Code: http.StatusBadGateway, Message: fmt.Sprintf("cloud tenant lookup failed: %v", err), Data: nil})
		return
	}
	defer resp.Body.Close()

	body, err := io.ReadAll(resp.Body)
	if err != nil {
		c.JSON(http.StatusBadGateway, apiResponse{Code: http.StatusBadGateway, Message: err.Error(), Data: nil})
		return
	}
	contentType := resp.Header.Get("Content-Type")
	if contentType == "" {
		contentType = "application/json; charset=utf-8"
	}
	c.Data(resp.StatusCode, contentType, body)
}

func (e *EngineInstance) handleHealth(c *gin.Context) {
	pool := e.pgPool()
	dbReady := e.isDBReady() && pool != nil
	counts := syncQueueCounts{}

	if dbReady {
		if err := pool.QueryRow(c.Request.Context(), `
			SELECT
				COALESCE(SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END), 0),
				COALESCE(SUM(CASE WHEN status = 'failed'  THEN 1 ELSE 0 END), 0)
			FROM sync_queue
		`).Scan(&counts.Pending, &counts.Failed); err != nil {
			dbReady = false
		}
	}

	status := "ok"
	if !dbReady {
		status = "waiting_for_pglite"
	}

	c.JSON(http.StatusOK, apiResponse{
		Code:    http.StatusOK,
		Message: "OK",
		Data: healthData{
			Status:          status,
			Engine:          "pglite",
			DBReady:         dbReady,
			PGliteConnected: e.bridge != nil && e.bridge.IsConnected(),
			Port:            e.Port(),
			SyncQueue:       counts,
		},
	})
}

// Stop gracefully shuts down this EngineInstance's HTTP server, closes its
// pgxpool, and tears down the WebView PGlite wire bridge.
func (e *EngineInstance) Stop() error {
	if e == nil {
		return nil
	}

	e.mu.Lock()
	srv := e.httpServer
	ln := e.listener
	pool := e.pool
	bridge := e.bridge
	done := e.serveDone
	cancel := e.cancel
	otelShutdown := e.otelShutdown
	e.running = false
	e.dbReady = false
	e.port = 0
	e.httpServer = nil
	e.listener = nil
	e.pool = nil
	e.bridge = nil
	e.cancel = nil
	e.otelShutdown = nil
	e.mu.Unlock()

	if cancel != nil {
		cancel()
	}

	e.stopSyncService()

	var errs []error
	if srv != nil {
		ctx, shutdownCancel := context.WithTimeout(context.Background(), shutdownTimeout)
		defer shutdownCancel()
		if err := srv.Shutdown(ctx); err != nil {
			errs = append(errs, fmt.Errorf("mobile engine: http shutdown: %w", err))
			_ = srv.Close()
		}
	} else if ln != nil {
		_ = ln.Close()
	}

	if done != nil {
		select {
		case <-done:
		case <-time.After(shutdownTimeout):
			errs = append(errs, errors.New("mobile engine: timed out waiting for server goroutine"))
		}
	}

	e.wg.Wait()

	if pool != nil {
		pool.Close()
	}
	if bridge != nil {
		bridge.Close()
	}

	cleanupCloneState(e)
	if otelShutdown != nil {
		otelCtx, otelCancel := context.WithTimeout(context.Background(), shutdownTimeout)
		_ = otelShutdown(otelCtx)
		otelCancel()
	}
	return errors.Join(errs...)
}

func (e *EngineInstance) Port() int {
	if e == nil {
		return 0
	}
	e.mu.RLock()
	defer e.mu.RUnlock()
	if !e.running {
		return 0
	}
	return e.port
}

func (e *EngineInstance) IsRunning() bool {
	if e == nil {
		return false
	}
	e.mu.RLock()
	defer e.mu.RUnlock()
	return e.running
}

func (e *EngineInstance) DBPath() string {
	if e == nil {
		return ""
	}
	e.mu.RLock()
	defer e.mu.RUnlock()
	return e.dbPath
}

func (e *EngineInstance) CloudURL() string {
	if e == nil {
		return ""
	}
	e.mu.RLock()
	defer e.mu.RUnlock()
	return e.cloudURL
}

func (e *EngineInstance) GRPCAddr() string {
	if e == nil {
		return ""
	}
	e.mu.RLock()
	defer e.mu.RUnlock()
	return e.grpcAddr
}

func (e *EngineInstance) pgPool() *pgxpool.Pool {
	if e == nil {
		return nil
	}
	e.mu.RLock()
	defer e.mu.RUnlock()
	return e.pool
}

func (e *EngineInstance) isDBReady() bool {
	if e == nil {
		return false
	}
	e.mu.RLock()
	defer e.mu.RUnlock()
	return e.dbReady
}

func (e *EngineInstance) baseContext() context.Context {
	if e == nil {
		return context.Background()
	}
	e.mu.RLock()
	ctx := e.ctx
	e.mu.RUnlock()
	if ctx == nil {
		return context.Background()
	}
	return ctx
}
