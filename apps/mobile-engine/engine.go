package mobileengine

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/NasTecSol/nembus-mobile-engine/internal/offline"
	"github.com/NasTecSol/nembus-mobile-engine/migrations"
	"github.com/gin-gonic/gin"
	_ "modernc.org/sqlite"
)

const shutdownTimeout = 5 * time.Second

// EngineInstance encapsulates a running local HTTP engine instance, its SQLite
// database connection, and its Gin router. All fields are unexported so the
// package stays gomobile-bind compatible while allowing tests and internal
// route registrations to inspect config, DB, and router without global leakage.
type EngineInstance struct {
	mu         sync.RWMutex
	ctx        context.Context
	cancel     context.CancelFunc
	wg         sync.WaitGroup
	dbPath     string
	cloudURL   string
	grpcAddr   string
	localToken string
	port       int
	db         *sql.DB
	router     *gin.Engine
	httpServer *http.Server
	listener   net.Listener
	running    bool
	serveDone  chan struct{}
}

var (
	engineMu     sync.Mutex
	activeEngine *EngineInstance
)

// StartMobileEngine initializes SQLite with WAL mode and embedded migrations,
// binds strictly to 127.0.0.1:0, and starts the authenticated local Gin HTTP
// server. Returns the OS-assigned ephemeral loopback port.
func StartMobileEngine(dbPath, cloudURL, grpcAddr, localToken string) (int, error) {
	engineMu.Lock()
	defer engineMu.Unlock()

	if activeEngine != nil {
		if activeEngine.IsRunning() {
			return 0, fmt.Errorf("mobile engine: already running on port %d", activeEngine.Port())
		}
		// Clean up any dead/crashed instance so SQLite handles & WAL locks are never leaked.
		_ = activeEngine.Stop()
		activeEngine = nil
	}

	inst, err := StartEngineInstance(dbPath, cloudURL, grpcAddr, localToken)
	if err != nil {
		return 0, err
	}

	offline.SetGlobalDBPath(inst.DBPath())
	activeEngine = inst
	return inst.Port(), nil
}

// StopMobileEngine gracefully shuts down the active HTTP server with a 5-second
// timeout, closes the SQLite database, and resets running state.
func StopMobileEngine() error {
	engineMu.Lock()
	defer engineMu.Unlock()

	inst := activeEngine
	activeEngine = nil
	offline.SetGlobalDBPath("")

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

// StartEngineInstance creates and starts an isolated EngineInstance without
// mutating global singleton state. Exported with gomobile-safe parameter/return
// types so tests and route packages can manage independent instances cleanly.
func StartEngineInstance(dbPath, cloudURL, grpcAddr, localToken string) (*EngineInstance, error) {
	cleanDBPath := strings.TrimSpace(dbPath)
	cleanCloudURL := strings.TrimSpace(cloudURL)
	cleanGRPCAddr := strings.TrimSpace(grpcAddr)
	cleanToken := strings.TrimSpace(localToken)

	if cleanDBPath == "" {
		return nil, errors.New("mobile engine: dbPath must not be empty")
	}
	if cleanToken == "" {
		return nil, errors.New("mobile engine: localToken must not be empty")
	}

	if cleanDBPath != ":memory:" && !strings.HasPrefix(cleanDBPath, "file:") {
		dir := filepath.Dir(cleanDBPath)
		if dir != "" && dir != "." {
			if err := os.MkdirAll(dir, 0o750); err != nil {
				return nil, fmt.Errorf("mobile engine: create db directory: %w", err)
			}
		}
	}

	db, err := sql.Open("sqlite", cleanDBPath)
	if err != nil {
		return nil, fmt.Errorf("mobile engine: open sqlite: %w", err)
	}
	// Keep a single pooled connection so per-connection SQLite PRAGMAs
	// (busy_timeout, foreign_keys) apply deterministically to every query.
	db.SetMaxOpenConns(1)

	if err := db.Ping(); err != nil {
		_ = db.Close()
		return nil, fmt.Errorf("mobile engine: ping sqlite: %w", err)
	}

	pragmas := []string{
		"PRAGMA journal_mode=WAL;",
		"PRAGMA busy_timeout=5000;",
		"PRAGMA foreign_keys=ON;",
	}
	for _, pragma := range pragmas {
		if _, err := db.Exec(pragma); err != nil {
			_ = db.Close()
			return nil, fmt.Errorf("mobile engine: exec %q: %w", pragma, err)
		}
	}

	if err := migrations.ApplyMigrations(db); err != nil {
		_ = db.Close()
		return nil, fmt.Errorf("mobile engine: apply migrations: %w", err)
	}

	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		_ = db.Close()
		return nil, fmt.Errorf("mobile engine: listen on 127.0.0.1:0: %w", err)
	}

	tcpAddr, ok := ln.Addr().(*net.TCPAddr)
	if !ok || tcpAddr.Port <= 0 {
		_ = ln.Close()
		_ = db.Close()
		return nil, errors.New("mobile engine: failed to resolve bound ephemeral port")
	}

	ctx, cancel := context.WithCancel(context.Background())

	inst := &EngineInstance{
		ctx:        ctx,
		cancel:     cancel,
		dbPath:     cleanDBPath,
		cloudURL:   cleanCloudURL,
		grpcAddr:   cleanGRPCAddr,
		localToken: cleanToken,
		port:       tcpAddr.Port,
		db:         db,
		listener:   ln,
		running:    true,
		serveDone:  make(chan struct{}),
	}

	inst.router = newMobileRouter(inst)
	srv := &http.Server{
		Handler:           inst.router,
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

// Stop gracefully shuts down this EngineInstance's HTTP server (5s timeout) and
// closes its SQLite database connection.
func (e *EngineInstance) Stop() error {
	if e == nil {
		return nil
	}

	e.mu.Lock()
	srv := e.httpServer
	ln := e.listener
	db := e.db
	done := e.serveDone
	cancel := e.cancel
	e.running = false
	e.port = 0
	e.httpServer = nil
	e.listener = nil
	e.db = nil
	e.cancel = nil
	e.mu.Unlock()

	if cancel != nil {
		cancel()
	}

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

	cleanupSyncWorker(e)
	e.wg.Wait()

	if db != nil {
		if err := db.Close(); err != nil {
			errs = append(errs, fmt.Errorf("mobile engine: close sqlite: %w", err))
		}
	}

	cleanupCloneState(e)

	return errors.Join(errs...)
}

// Port returns the bound loopback port for this instance, or 0 if stopped.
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

// IsRunning reports whether this engine instance is actively serving.
func (e *EngineInstance) IsRunning() bool {
	if e == nil {
		return false
	}
	e.mu.RLock()
	defer e.mu.RUnlock()
	return e.running
}

// DBPath returns the SQLite database file path configured for this instance.
func (e *EngineInstance) DBPath() string {
	if e == nil {
		return ""
	}
	e.mu.RLock()
	defer e.mu.RUnlock()
	return e.dbPath
}

// CloudURL returns the upstream Cloud HTTP base URL configured for this instance.
func (e *EngineInstance) CloudURL() string {
	if e == nil {
		return ""
	}
	e.mu.RLock()
	defer e.mu.RUnlock()
	return e.cloudURL
}

// GRPCAddr returns the upstream Cloud gRPC address configured for this instance.
func (e *EngineInstance) GRPCAddr() string {
	if e == nil {
		return ""
	}
	e.mu.RLock()
	defer e.mu.RUnlock()
	return e.grpcAddr
}

func (e *EngineInstance) dbConn() *sql.DB {
	if e == nil {
		return nil
	}
	e.mu.RLock()
	defer e.mu.RUnlock()
	return e.db
}

func (e *EngineInstance) ginRouter() *gin.Engine {
	if e == nil {
		return nil
	}
	e.mu.RLock()
	defer e.mu.RUnlock()
	return e.router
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

func (e *EngineInstance) token() string {
	if e == nil {
		return ""
	}
	e.mu.RLock()
	defer e.mu.RUnlock()
	return e.localToken
}
