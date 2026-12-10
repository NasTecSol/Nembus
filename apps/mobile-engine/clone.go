package mobileengine

import (
	"context"
	"crypto/tls"
	"fmt"
	"io"
	"net/http"
	"os"
	"strings"
	"sync"
	"time"

	"github.com/NasTecSol/nembus-core/grpc/backuppb"
	"github.com/NasTecSol/nembus-core/middleware/manager"
	"github.com/NasTecSol/nembus-core/telemetry"
	"github.com/NasTecSol/nembus-mobile-engine/internal/restore"
	"github.com/gin-gonic/gin"
	"google.golang.org/grpc"
	"google.golang.org/grpc/credentials"
	"google.golang.org/grpc/credentials/insecure"
	"google.golang.org/grpc/metadata"
)

// CloneStatus tracks the lifecycle and progress of a StreamBackup plain-dump
// restore into PGlite.
type CloneStatus struct {
	Status          string `json:"status"`
	TenantSlug      string `json:"tenant_slug"`
	RecordsRestored int    `json:"records_restored"`
	DeltaPulled     int    `json:"delta_pulled"`
	Progress        int    `json:"progress"`
	Error           string `json:"error,omitempty"`
	StartedAt       string `json:"started_at,omitempty"`
	CompletedAt     string `json:"completed_at,omitempty"`
}

type cloneRequest struct {
	TenantSlug string `json:"tenant_slug"`
}

type instanceCloneState struct {
	mu     sync.RWMutex
	status CloneStatus
}

var (
	cloneStatesMu sync.Mutex
	cloneStates   = make(map[*EngineInstance]*instanceCloneState)
)

func getCloneState(e *EngineInstance) *instanceCloneState {
	cloneStatesMu.Lock()
	defer cloneStatesMu.Unlock()

	st, ok := cloneStates[e]
	if !ok {
		st = &instanceCloneState{
			status: CloneStatus{Status: "idle"},
		}
		cloneStates[e] = st
	}
	return st
}

func cleanupCloneState(e *EngineInstance) {
	if e == nil {
		return
	}
	cloneStatesMu.Lock()
	delete(cloneStates, e)
	cloneStatesMu.Unlock()
}

func (e *EngineInstance) registerCloneRoutes(api *gin.RouterGroup) {
	if api == nil {
		return
	}
	api.POST("/mobile/clone", e.handleStartClone)
	api.GET("/mobile/clone/status", e.handleCloneStatus)
}

func (e *EngineInstance) handleStartClone(c *gin.Context) {
	var req cloneRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, apiResponse{
			Code:    http.StatusBadRequest,
			Message: "INVALID_REQUEST_BODY",
			Data:    nil,
		})
		return
	}

	tenantSlug := strings.TrimSpace(req.TenantSlug)
	if tenantSlug == "" {
		c.JSON(http.StatusBadRequest, apiResponse{
			Code:    http.StatusBadRequest,
			Message: "tenant_slug is required",
			Data:    nil,
		})
		return
	}

	pool := e.pgPool()
	if pool == nil {
		c.JSON(http.StatusServiceUnavailable, apiResponse{
			Code:    http.StatusServiceUnavailable,
			Message: "DB_NOT_READY",
			Data:    nil,
		})
		return
	}

	grpcAddr := strings.TrimSpace(e.GRPCAddr())
	if grpcAddr == "" {
		c.JSON(http.StatusBadRequest, apiResponse{
			Code:    http.StatusBadRequest,
			Message: "grpc_address is not configured",
			Data:    nil,
		})
		return
	}

	authHeader := strings.TrimSpace(c.GetHeader("Authorization"))
	state := getCloneState(e)
	state.mu.Lock()
	if state.status.Status == "running" {
		cur := state.status
		state.mu.Unlock()
		c.JSON(http.StatusConflict, apiResponse{
			Code:    http.StatusConflict,
			Message: "CLONE_ALREADY_RUNNING",
			Data:    cur,
		})
		return
	}
	state.status = CloneStatus{
		Status:     "running",
		TenantSlug: tenantSlug,
		Progress:   5,
		StartedAt:  time.Now().UTC().Format(time.RFC3339),
	}
	cur := state.status
	state.mu.Unlock()

	e.wg.Add(1)
	go func() {
		defer e.wg.Done()
		e.runPGliteClone(e.baseContext(), state, tenantSlug, grpcAddr, authHeader)
	}()

	c.JSON(http.StatusAccepted, apiResponse{
		Code:    http.StatusAccepted,
		Message: "CLONE_STARTED",
		Data:    cur,
	})
}

func (e *EngineInstance) handleCloneStatus(c *gin.Context) {
	state := getCloneState(e)
	state.mu.RLock()
	cur := state.status
	state.mu.RUnlock()

	c.JSON(http.StatusOK, apiResponse{
		Code:    http.StatusOK,
		Message: "OK",
		Data:    cur,
	})
}

func (e *EngineInstance) runPGliteClone(ctx context.Context, state *instanceCloneState, tenantSlug, grpcAddr, authHeader string) {
	cloneStart := time.Now()
	telemetry.SetDynamicTenantSlug(tenantSlug)
	ctx = telemetry.WithTenantSlug(ctx, tenantSlug)
	ctx, span := telemetry.Tracer("nembus/mobile-clone").Start(ctx, "mobile.pglite.clone")
	defer span.End()

	fail := func(err error) {
		durMs := float64(time.Since(cloneStart).Microseconds()) / 1000.0
		telemetry.RecordMobileClone(ctx, tenantSlug, "error", durMs)
		telemetry.LogError(ctx, "mobile_clone_failed", err)
		state.mu.Lock()
		state.status.Status = "failed"
		state.status.Error = err.Error()
		state.status.CompletedAt = time.Now().UTC().Format(time.RFC3339)
		state.mu.Unlock()
	}

	pool := e.pgPool()
	if pool == nil {
		fail(fmt.Errorf("pglite pool is not ready"))
		return
	}

	rawAddr := strings.TrimSpace(grpcAddr)
	isInsecure := strings.HasPrefix(strings.ToLower(rawAddr), "http://")
	cleanAddr := strings.TrimPrefix(strings.TrimPrefix(rawAddr, "https://"), "http://")
	if strings.HasPrefix(cleanAddr, "127.0.0.1:") || strings.HasPrefix(cleanAddr, "localhost:") {
		isInsecure = true
	}

	var dialOpt grpc.DialOption
	if isInsecure {
		dialOpt = grpc.WithTransportCredentials(insecure.NewCredentials())
	} else {
		dialOpt = grpc.WithTransportCredentials(credentials.NewTLS(&tls.Config{MinVersion: tls.VersionTLS12}))
	}

	conn, err := grpc.NewClient(cleanAddr, dialOpt, grpc.WithStatsHandler(telemetry.GRPCClientStatsHandler()))
	if err != nil {
		fail(fmt.Errorf("dial cloud gRPC (%s): %w", cleanAddr, err))
		return
	}
	defer conn.Close()

	callCtx := ctx
	if authHeader != "" {
		callCtx = metadata.AppendToOutgoingContext(callCtx, "authorization", authHeader)
	}
	callCtx = metadata.AppendToOutgoingContext(callCtx, "x-tenant-id", tenantSlug)

	backupToken := strings.TrimSpace(os.Getenv("BACKUP_AUTH_TOKEN"))
	if backupToken == "" {
		backupToken = defaultBackupAuthTok
	}

	client := backuppb.NewBackupServiceClient(conn)
	stream, err := client.StreamBackup(callCtx, &backuppb.BackupRequest{
		TenantSlug: tenantSlug,
		AuthToken:  backupToken,
		Compressed: false, // Plain SQL pg_dump for restore.ReplayPlainDump
	})
	if err != nil {
		fail(fmt.Errorf("start StreamBackup: %w", err))
		return
	}

	pr, pw := io.Pipe()
	go func() {
		defer pw.Close()
		for {
			chunk, recvErr := stream.Recv()
			if recvErr == io.EOF {
				return
			}
			if recvErr != nil {
				_ = pw.CloseWithError(recvErr)
				return
			}
			if len(chunk.Data) > 0 {
				if _, wErr := pw.Write(chunk.Data); wErr != nil {
					return
				}
			}
		}
	}()

	state.mu.Lock()
	state.status.Progress = 25
	state.mu.Unlock()

	resetSQL := `
DO $$
DECLARE
	r RECORD;
BEGIN
	FOR r IN (
		SELECT nspname
		FROM pg_namespace
		WHERE nspname NOT LIKE 'pg_%'
		  AND nspname <> 'information_schema'
	) LOOP
		EXECUTE format('DROP SCHEMA IF EXISTS %I CASCADE', r.nspname);
	END LOOP;
END $$;
CREATE SCHEMA public;
SET search_path TO public;
`
	if _, err := pool.Exec(ctx, resetSQL); err != nil {
		_ = pr.Close()
		fail(fmt.Errorf("reset schemas before clone: %w", err))
		return
	}

	stats, err := restore.ReplayPlainDump(ctx, pool, pr)
	_ = pr.Close()
	if err != nil {
		fail(fmt.Errorf("replay plain dump into PGlite: %w", err))
		return
	}

	if _, err := pool.Exec(ctx, `SET search_path TO public;`); err != nil {
		fail(fmt.Errorf("restore search_path after clone: %w", err))
		return
	}

	if err := manager.PatchDatabase(ctx, pool); err != nil {
		fail(fmt.Errorf("patch restored PGlite database: %w", err))
		return
	}

	e.applyOutboxDDL(ctx, pool)
	e.validateOrClearDeviceBindingAfterRestore(ctx, pool)
	e.ensureSyncService(tenantSlug)

	durMs := float64(time.Since(cloneStart).Microseconds()) / 1000.0
	telemetry.RecordMobileClone(ctx, tenantSlug, "ok", durMs)

	state.mu.Lock()
	state.status.Status = "completed"
	state.status.RecordsRestored = int(stats.RowsCopied)
	state.status.Progress = 100
	state.status.CompletedAt = time.Now().UTC().Format(time.RFC3339)
	state.mu.Unlock()
}
