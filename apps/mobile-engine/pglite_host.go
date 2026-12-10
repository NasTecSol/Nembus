package mobileengine

import (
	"context"
	"crypto/subtle"
	"database/sql"
	"errors"
	"fmt"
	"io/fs"
	"net"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/NasTecSol/nembus-core/middleware/manager"
	"github.com/NasTecSol/nembus-core/poshttp"
	"github.com/NasTecSol/nembus-core/repository"
	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5/pgxpool"
	_ "github.com/jackc/pgx/v5/stdlib"
	"github.com/pressly/goose/v3"
)

// PGliteHost encapsulates a loopback HTTP engine backed by a single-tenant
// PostgreSQL / PGlite database (MaxConns=1) serving the shared packages/core/poshttp
// router with Capacitor origin checks and X-Local-Engine-Token auth.
type PGliteHost struct {
	mu         sync.RWMutex
	ctx        context.Context
	cancel     context.CancelFunc
	dsn        string
	tenantSlug string
	cloudURL   string
	grpcAddr   string
	localToken string
	port       int
	pool       *pgxpool.Pool
	router     *gin.Engine
	httpServer *http.Server
	listener   net.Listener
	running    bool
	serveDone  chan struct{}
}

// PGliteHostConfig configures StartPGliteEngineInstance.
type PGliteHostConfig struct {
	DSN          string
	TenantSlug   string
	CloudURL     string
	GRPCAddr     string
	LocalToken   string
	MigrationsFS fs.FS
	ZatcaEnv     string
	ZatcaBaseURL string
}

// StartPGliteEngineInstance connects to a running PGlite Postgres wire server
// (e.g. native libpglite CGO bridge on iOS/Android or pglite-socket in dev),
// runs Goose Postgres migrations + manager.PatchDatabase, mounts poshttp.NewEngine
// with a single-tenant manager (bypassing master DB), and binds strictly to 127.0.0.1:0.
func StartPGliteEngineInstance(cfg PGliteHostConfig) (*PGliteHost, error) {
	dsn := strings.TrimSpace(cfg.DSN)
	localToken := strings.TrimSpace(cfg.LocalToken)
	tenantSlug := strings.TrimSpace(cfg.TenantSlug)

	if dsn == "" {
		return nil, errors.New("pglite host: DSN must not be empty")
	}
	if localToken == "" {
		return nil, errors.New("pglite host: localToken must not be empty")
	}

	ctx, cancel := context.WithCancel(context.Background())

	// 1. Run Goose Postgres migrations if a migration FS is supplied.
	// Close the temporary database/sql pool before opening pgxpool so PGlite's
	// single backend connection is immediately available.
	if cfg.MigrationsFS != nil {
		sqlDB, err := sql.Open("pgx", dsn)
		if err != nil {
			cancel()
			return nil, fmt.Errorf("pglite host: open migration sql.DB: %w", err)
		}
		sqlDB.SetMaxOpenConns(1)
		sqlDB.SetMaxIdleConns(1)

		goose.SetBaseFS(cfg.MigrationsFS)
		if err := goose.SetDialect("postgres"); err != nil {
			_ = sqlDB.Close()
			cancel()
			return nil, fmt.Errorf("pglite host: goose set dialect: %w", err)
		}
		if err := goose.Up(sqlDB, ".", goose.WithAllowMissing()); err != nil {
			_ = sqlDB.Close()
			cancel()
			return nil, fmt.Errorf("pglite host: goose up: %w", err)
		}
		_ = sqlDB.Close()
	}

	// 2. Open single-connection pgxpool (MaxConns=1 for PGlite single-user mode)
	poolCfg, err := pgxpool.ParseConfig(dsn)
	if err != nil {
		cancel()
		return nil, fmt.Errorf("pglite host: parse DSN: %w", err)
	}
	poolCfg.MaxConns = 1
	poolCfg.MinConns = 1

	pool, err := pgxpool.NewWithConfig(ctx, poolCfg)
	if err != nil {
		cancel()
		return nil, fmt.Errorf("pglite host: open pgxpool: %w", err)
	}

	if err := manager.PatchDatabase(ctx, pool); err != nil {
		pool.Close()
		cancel()
		return nil, fmt.Errorf("pglite host: patch database: %w", err)
	}

	// 3. Build single-tenant manager (bypassing master DB completely) and shared POS router
	tenantMgr := manager.NewSingleTenantManager(pool, tenantSlug)
	tenantRepo := repository.New(pool)

	r := poshttp.NewEngine(tenantMgr, tenantRepo, poshttp.Config{
		Env:                 "production",
		ServiceName:         "nembus-mobile-engine",
		CloudURL:            strings.TrimSpace(cfg.CloudURL),
		ZatcaEnv:            cfg.ZatcaEnv,
		ZatcaBaseURL:        cfg.ZatcaBaseURL,
		EnableBiometrics:    false,
		EnablePublicTenants: false,
		DisableOTel:         true,
		CORSHandler:         pgliteMobileCORSMiddleware(),
		ExtraMiddleware:     []gin.HandlerFunc{pgliteLocalTokenMiddleware(localToken)},
	})

	host := &PGliteHost{
		ctx:        ctx,
		cancel:     cancel,
		dsn:        dsn,
		tenantSlug: tenantSlug,
		cloudURL:   strings.TrimSpace(cfg.CloudURL),
		grpcAddr:   strings.TrimSpace(cfg.GRPCAddr),
		localToken: localToken,
		pool:       pool,
		router:     r,
		serveDone:  make(chan struct{}),
	}

	// 4. Mount mobile-only Postgres outbox status endpoint
	r.GET("/api/mobile/sync/status", host.handlePostgresSyncStatus)

	// 5. Bind strictly to 127.0.0.1:0 (ephemeral loopback port)
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		pool.Close()
		cancel()
		return nil, fmt.Errorf("pglite host: bind 127.0.0.1:0: %w", err)
	}

	tcpAddr, ok := ln.Addr().(*net.TCPAddr)
	if !ok || tcpAddr.Port <= 0 {
		_ = ln.Close()
		pool.Close()
		cancel()
		return nil, errors.New("pglite host: failed to determine bound TCP port")
	}

	srv := &http.Server{
		Handler:           r,
		ReadHeaderTimeout: 10 * time.Second,
	}

	host.listener = ln
	host.httpServer = srv
	host.port = tcpAddr.Port
	host.running = true

	go func() {
		defer close(host.serveDone)
		_ = srv.Serve(ln)
	}()

	return host, nil
}

// Port returns the ephemeral loopback port bound by this PGliteHost.
func (h *PGliteHost) Port() int {
	h.mu.RLock()
	defer h.mu.RUnlock()
	return h.port
}

// Pool returns the underlying single-connection pgxpool.
func (h *PGliteHost) Pool() *pgxpool.Pool {
	h.mu.RLock()
	defer h.mu.RUnlock()
	return h.pool
}

// Stop gracefully shuts down the HTTP server and closes the pgxpool.
func (h *PGliteHost) Stop() error {
	h.mu.Lock()
	if !h.running {
		h.mu.Unlock()
		return nil
	}
	h.running = false
	srv := h.httpServer
	pool := h.pool
	cancel := h.cancel
	serveDone := h.serveDone
	h.mu.Unlock()

	cancel()
	shutdownCtx, shutdownCancel := context.WithTimeout(context.Background(), shutdownTimeout)
	defer shutdownCancel()

	var shutdownErr error
	if srv != nil {
		if err := srv.Shutdown(shutdownCtx); err != nil && !errors.Is(err, http.ErrServerClosed) {
			shutdownErr = err
		}
	}
	<-serveDone
	if pool != nil {
		pool.Close()
	}
	return shutdownErr
}

// handlePostgresSyncStatus returns live outbox counts directly from the canonical
// Postgres sync_queue table written by packages/core/usecase/tx_helper.go.
func (h *PGliteHost) handlePostgresSyncStatus(c *gin.Context) {
	pool := h.Pool()
	if pool == nil {
		c.JSON(http.StatusServiceUnavailable, gin.H{"code": 503, "message": "DB_NOT_READY", "data": nil})
		return
	}

	var pending, synced, failed int
	err := pool.QueryRow(c.Request.Context(), `
		SELECT
			COALESCE(SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END), 0),
			COALESCE(SUM(CASE WHEN status = 'synced'  THEN 1 ELSE 0 END), 0),
			COALESCE(SUM(CASE WHEN status IN ('failed', 'quarantined') THEN 1 ELSE 0 END), 0)
		FROM sync_queue
	`).Scan(&pending, &synced, &failed)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"code": 500, "message": err.Error(), "data": nil})
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"code":    200,
		"message": "OK",
		"data": SyncStatus{
			Status:  "idle",
			Pending: pending,
			Synced:  synced,
			Failed:  failed,
		},
	})
}

func pgliteMobileCORSMiddleware() gin.HandlerFunc {
	return func(c *gin.Context) {
		origin := strings.TrimSpace(c.GetHeader("Origin"))
		if origin != "" && isAllowedCapacitorOrigin(origin) {
			c.Writer.Header().Set("Access-Control-Allow-Origin", origin)
			c.Writer.Header().Set("Vary", "Origin")
		}
		c.Writer.Header().Set("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS")
		c.Writer.Header().Set("Access-Control-Allow-Headers", "Origin, Content-Type, Authorization, X-Local-Engine-Token, x-tenant-id, x-m2m-key, x-authorization-token, Accept, X-Requested-With")
		c.Writer.Header().Set("Access-Control-Allow-Credentials", "true")

		if c.Request.Method == http.MethodOptions {
			c.AbortWithStatus(http.StatusNoContent)
			return
		}
		c.Next()
	}
}

func isAllowedCapacitorOrigin(origin string) bool {
	lower := strings.ToLower(origin)
	return lower == "capacitor://localhost" ||
		lower == "ionic://localhost" ||
		lower == "http://localhost" ||
		lower == "https://localhost" ||
		strings.HasPrefix(lower, "http://localhost:") ||
		strings.HasPrefix(lower, "http://127.0.0.1:")
}

func pgliteLocalTokenMiddleware(expectedToken string) gin.HandlerFunc {
	expected := []byte(expectedToken)
	return func(c *gin.Context) {
		if c.Request.Method == http.MethodOptions || c.Request.URL.Path == "/health" {
			c.Next()
			return
		}
		provided := []byte(strings.TrimSpace(c.GetHeader("X-Local-Engine-Token")))
		if subtle.ConstantTimeCompare(provided, expected) != 1 {
			c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{
				"code":    http.StatusUnauthorized,
				"message": "UNAUTHORIZED_LOCAL_ENGINE_TOKEN",
				"data":    nil,
			})
			return
		}
		c.Next()
	}
}
