package mobileengine

import (
	"context"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/NasTecSol/nembus-mobile-engine/internal/offline"
	"github.com/gin-gonic/gin"
)

const defaultBackgroundSyncInterval = 30 * time.Second

// SyncStatus represents the live outbox queue counts merged with the background
// gRPC sync worker state for GET /api/mobile/sync/status and POST /api/mobile/sync/now.
type SyncStatus struct {
	Status        string `json:"status"`
	IsSyncing     bool   `json:"is_syncing"`
	Pending       int    `json:"pending"`
	Synced        int    `json:"synced"`
	Failed        int    `json:"failed"`
	PausedForAuth bool   `json:"paused_for_auth"`
	LastSyncAt    string `json:"last_sync_at"`
	LastError     string `json:"last_error"`
}

type syncNowRequest struct {
	TenantSlug string `json:"tenant_slug"`
}

// MobileSyncWorker manages background and on-demand gRPC outbox push + delta pull
// for a single EngineInstance.
type MobileSyncWorker struct {
	engine *EngineInstance

	mu            sync.RWMutex
	isSyncing     bool
	pausedForAuth bool
	lastSyncAt    string
	lastError     string
	authToken     string
	rejectedToken string
	tenantSlug    string

	syncMu    sync.Mutex
	triggerCh chan struct{}
	stopCh    chan struct{}
	stopOnce  sync.Once
	interval  time.Duration
}

var (
	syncWorkersMu sync.Mutex
	syncWorkers   = make(map[*EngineInstance]*MobileSyncWorker)
)

func getOrCreateSyncWorker(e *EngineInstance) *MobileSyncWorker {
	if e == nil || !e.IsRunning() {
		return nil
	}

	syncWorkersMu.Lock()
	defer syncWorkersMu.Unlock()

	if !e.IsRunning() {
		return nil
	}

	if w, ok := syncWorkers[e]; ok {
		return w
	}

	w := &MobileSyncWorker{
		engine:    e,
		triggerCh: make(chan struct{}, 1),
		stopCh:    make(chan struct{}),
		interval:  defaultBackgroundSyncInterval,
	}
	syncWorkers[e] = w

	ctx := e.baseContext()
	if ctx.Err() == nil {
		e.wg.Add(1)
		go w.runLoop(ctx)
	}

	return w
}

// cleanupSyncWorker removes per-instance sync worker state from the registry
// and signals its background loop to exit cleanly.
func cleanupSyncWorker(e *EngineInstance) {
	if e == nil {
		return
	}

	syncWorkersMu.Lock()
	w, ok := syncWorkers[e]
	delete(syncWorkers, e)
	syncWorkersMu.Unlock()

	if ok && w != nil {
		w.stopOnce.Do(func() {
			close(w.stopCh)
		})
	}
}

// registerSyncRoutes mounts the mobile gRPC sync endpoints under /api and starts
// the per-instance background sync worker.
func (e *EngineInstance) registerSyncRoutes(api *gin.RouterGroup) {
	if api == nil {
		return
	}
	_ = getOrCreateSyncWorker(e)

	api.GET("/mobile/sync/status", e.handleSyncStatus)
	api.POST("/mobile/sync/now", e.handleSyncNow)
}

// TriggerSyncAsync schedules a coalesced, non-blocking background sync pass
// without spawning unbounded goroutines.
func (e *EngineInstance) TriggerSyncAsync() {
	if e == nil || !e.IsRunning() || e.baseContext().Err() != nil {
		return
	}
	w := getOrCreateSyncWorker(e)
	if w == nil {
		return
	}
	w.triggerAsync()
}

// SetSyncAuthToken updates the per-instance worker's Cloud Bearer JWT and
// resumes background sync if it was paused for authentication.
func (e *EngineInstance) SetSyncAuthToken(jwt string) {
	if e == nil || !e.IsRunning() {
		return
	}
	w := getOrCreateSyncWorker(e)
	if w == nil {
		return
	}
	w.SetSyncAuthToken(jwt)
}

// PauseSyncForAuth pauses background sync and clears any stale online token
// until a fresh Cloud JWT is supplied (e.g. via POST /api/auth/reauth).
func (e *EngineInstance) PauseSyncForAuth(reason string) {
	if e == nil || !e.IsRunning() {
		return
	}
	w := getOrCreateSyncWorker(e)
	if w == nil {
		return
	}
	w.pauseForAuth(reason)
}

func (w *MobileSyncWorker) pauseForAuth(reason string) {
	if w == nil {
		return
	}
	w.mu.Lock()
	defer w.mu.Unlock()
	w.pausedForAuth = true
	w.authToken = ""
	if trimmed := strings.TrimSpace(reason); trimmed != "" {
		w.lastError = trimmed
	} else if w.lastError == "" {
		w.lastError = "authentication required before cloud sync"
	}
}

// SetSyncAuthToken updates the worker's in-memory Cloud JWT, clears
// paused_for_auth when a fresh non-offline JWT is provided, and triggers an
// async outbox drain.
func (w *MobileSyncWorker) SetSyncAuthToken(jwt string) {
	if w == nil {
		return
	}
	if w.setAuthToken(jwt) {
		w.triggerAsync()
	}
}

func (w *MobileSyncWorker) setAuthToken(raw string) bool {
	clean := extractBearerToken(raw)
	if clean == "" || !isWellFormedJWT(clean) || isOfflineJWT(clean) {
		return false
	}

	w.mu.Lock()
	defer w.mu.Unlock()

	if w.rejectedToken != "" && clean == w.rejectedToken {
		return false
	}
	w.authToken = clean
	if w.pausedForAuth {
		w.pausedForAuth = false
		w.lastError = ""
	}
	return true
}

func (w *MobileSyncWorker) triggerAsync() {
	select {
	case w.triggerCh <- struct{}{}:
	default:
		// Trigger already pending; coalesced.
	}
}

func (w *MobileSyncWorker) isPausedForAuth() bool {
	w.mu.RLock()
	defer w.mu.RUnlock()
	return w.pausedForAuth
}

func (w *MobileSyncWorker) runLoop(ctx context.Context) {
	defer w.engine.wg.Done()

	ticker := time.NewTicker(w.interval)
	defer ticker.Stop()

	for {
		select {
		case <-ctx.Done():
			return
		case <-w.stopCh:
			return
		case <-w.triggerCh:
			if w.isPausedForAuth() {
				continue
			}
			_ = w.syncOnce(ctx, "", "")
		case <-ticker.C:
			if w.isPausedForAuth() {
				continue
			}
			if w.hasPendingWork(ctx) {
				_ = w.syncOnce(ctx, "", "")
			}
		}
	}
}

func (w *MobileSyncWorker) hasPendingWork(ctx context.Context) bool {
	db := w.engine.dbConn()
	if db == nil {
		return false
	}
	if strings.TrimSpace(w.engine.GRPCAddr()) == "" {
		return false
	}
	var count int
	if err := db.QueryRowContext(ctx, `SELECT COUNT(*) FROM sync_queue WHERE status = 'pending'`).Scan(&count); err != nil {
		return false
	}
	return count > 0
}

func (w *MobileSyncWorker) handleSyncStatus(c *gin.Context) {
	status := w.Status(c.Request.Context())
	c.JSON(http.StatusOK, apiResponse{
		Code:    http.StatusOK,
		Message: "OK",
		Data:    status,
	})
}

func (e *EngineInstance) handleSyncStatus(c *gin.Context) {
	w := getOrCreateSyncWorker(e)
	if w == nil {
		c.JSON(http.StatusServiceUnavailable, apiResponse{
			Code:    http.StatusServiceUnavailable,
			Message: "SYNC_WORKER_UNAVAILABLE",
			Data:    nil,
		})
		return
	}
	w.handleSyncStatus(c)
}

func (e *EngineInstance) handleSyncNow(c *gin.Context) {
	w := getOrCreateSyncWorker(e)
	if w == nil {
		c.JSON(http.StatusServiceUnavailable, apiResponse{
			Code:    http.StatusServiceUnavailable,
			Message: "SYNC_WORKER_UNAVAILABLE",
			Data:    nil,
		})
		return
	}

	if e.dbConn() == nil {
		c.JSON(http.StatusServiceUnavailable, apiResponse{
			Code:    http.StatusServiceUnavailable,
			Message: "DB_NOT_READY",
			Data:    nil,
		})
		return
	}

	var req syncNowRequest
	if c.Request.Body != nil {
		if err := json.NewDecoder(io.LimitReader(c.Request.Body, 1<<20)).Decode(&req); err != nil && !errors.Is(err, io.EOF) {
			c.JSON(http.StatusBadRequest, apiResponse{
				Code:    http.StatusBadRequest,
				Message: "INVALID_REQUEST_BODY",
				Data:    nil,
			})
			return
		}
	}

	tenantSlug := firstNonEmpty(
		req.TenantSlug,
		c.GetHeader("x-tenant-slug"),
		c.GetHeader("x-tenant-id"),
	)

	bearerToken := extractBearerToken(c.GetHeader("Authorization"))
	if bearerToken != "" && isOfflineJWT(bearerToken) {
		w.pauseForAuth("offline JWT cannot authenticate cloud sync; online reauth required")
		status := w.Status(c.Request.Context())
		c.JSON(http.StatusUnauthorized, apiResponse{
			Code:    http.StatusUnauthorized,
			Message: "SYNC_UNAUTHENTICATED",
			Data:    status,
		})
		return
	}
	freshTokenProvided := false
	if bearerToken != "" && isWellFormedJWT(bearerToken) {
		freshTokenProvided = w.setAuthToken(bearerToken)
	}

	// If paused for auth and no fresh Cloud JWT was provided, keep paused and return 401.
	if w.isPausedForAuth() && !freshTokenProvided {
		status := w.Status(c.Request.Context())
		c.JSON(http.StatusUnauthorized, apiResponse{
			Code:    http.StatusUnauthorized,
			Message: "SYNC_UNAUTHENTICATED",
			Data:    status,
		})
		return
	}

	unauthenticated := w.syncOnce(c.Request.Context(), tenantSlug, bearerToken)
	status := w.Status(c.Request.Context())

	if unauthenticated {
		c.JSON(http.StatusUnauthorized, apiResponse{
			Code:    http.StatusUnauthorized,
			Message: "SYNC_UNAUTHENTICATED",
			Data:    status,
		})
		return
	}

	c.JSON(http.StatusOK, apiResponse{
		Code:    http.StatusOK,
		Message: "OK",
		Data:    status,
	})
}

// Status returns live sync_queue counts from SQLite merged with worker state.
func (w *MobileSyncWorker) Status(ctx context.Context) SyncStatus {
	var pending, synced, failed int
	var dbLastSynced sql.NullString

	if db := w.engine.dbConn(); db != nil {
		_ = db.QueryRowContext(ctx, `
			SELECT
				COALESCE(SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END), 0),
				COALESCE(SUM(CASE WHEN status = 'synced' THEN 1 ELSE 0 END), 0),
				COALESCE(SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END), 0)
			FROM sync_queue
		`).Scan(&pending, &synced, &failed)
		_ = db.QueryRowContext(ctx, `SELECT MAX(synced_at) FROM sync_queue WHERE status = 'synced'`).Scan(&dbLastSynced)
	}

	w.mu.RLock()
	isSyncing := w.isSyncing
	pausedForAuth := w.pausedForAuth
	lastSyncAt := w.lastSyncAt
	lastError := w.lastError
	w.mu.RUnlock()

	if lastSyncAt == "" && dbLastSynced.Valid {
		lastSyncAt = strings.TrimSpace(dbLastSynced.String)
	}

	stateLabel := "idle"
	switch {
	case isSyncing:
		stateLabel = "syncing"
	case pausedForAuth:
		stateLabel = "paused_for_auth"
	case lastError != "":
		stateLabel = "error"
	}

	return SyncStatus{
		Status:        stateLabel,
		IsSyncing:     isSyncing,
		Pending:       pending,
		Synced:        synced,
		Failed:        failed,
		PausedForAuth: pausedForAuth,
		LastSyncAt:    lastSyncAt,
		LastError:     lastError,
	}
}

// syncOnce executes a single serialized outbox push (StreamPush) and delta pull
// (StreamPull). Returns true if upstream gRPC rejected the call with 401/Unauthenticated.
func (w *MobileSyncWorker) syncOnce(ctx context.Context, tenantSlugOverride, tokenOverride string) bool {
	w.syncMu.Lock()
	defer w.syncMu.Unlock()

	db := w.engine.dbConn()
	if db == nil {
		w.mu.Lock()
		w.lastError = "local SQLite database is not initialized"
		w.mu.Unlock()
		return false
	}

	grpcAddr := strings.TrimSpace(w.engine.GRPCAddr())
	if grpcAddr == "" {
		w.mu.Lock()
		w.lastError = "gRPC sync address is not configured"
		w.mu.Unlock()
		return false
	}

	w.mu.Lock()
	if trimmedSlug := strings.TrimSpace(tenantSlugOverride); trimmedSlug != "" {
		w.tenantSlug = trimmedSlug
	}
	tenantSlug := w.tenantSlug
	authToken := w.authToken
	if cleanTok := extractBearerToken(tokenOverride); cleanTok != "" && isWellFormedJWT(cleanTok) && !isOfflineJWT(cleanTok) {
		if w.rejectedToken == "" || cleanTok != w.rejectedToken {
			authToken = cleanTok
			w.authToken = cleanTok
		}
	}
	w.isSyncing = true
	w.mu.Unlock()

	defer func() {
		w.mu.Lock()
		w.isSyncing = false
		w.mu.Unlock()
	}()

	if tenantSlug == "" {
		tenantSlug = resolveTenantSlugFromDB(ctx, db)
		if tenantSlug != "" {
			w.mu.Lock()
			w.tenantSlug = tenantSlug
			w.mu.Unlock()
		}
	}

	syncCtx := ctx
	if syncCtx == nil {
		syncCtx = w.engine.baseContext()
	}

	syncSvc := offline.NewSyncService(syncCtx, db, grpcAddr, tenantSlug, 1)
	syncSvc.SetHTTPConfig(w.engine.CloudURL(), authToken)

	// Step 1: Drain local outbox via gRPC StreamPush
	pushResult := syncSvc.DrainOutboxGRPC()
	if isResultUnauthenticated(pushResult) {
		errMsg := firstResultError(pushResult, "upstream gRPC authentication failed")
		w.mu.Lock()
		w.pausedForAuth = true
		if authToken != "" {
			w.rejectedToken = authToken
		}
		w.lastError = errMsg
		w.mu.Unlock()
		return true
	}

	// Step 2: Pull delta updates via gRPC StreamPull (gracefully ignores Unimplemented)
	pullResult := syncSvc.FetchDeltaGRPC()
	if isResultUnauthenticated(pullResult) {
		errMsg := firstResultError(pullResult, "upstream gRPC authentication failed")
		w.mu.Lock()
		w.pausedForAuth = true
		if authToken != "" {
			w.rejectedToken = authToken
		}
		w.lastError = errMsg
		w.mu.Unlock()
		return true
	}

	var combinedErrors []string
	combinedErrors = append(combinedErrors, extractResultErrors(pushResult)...)
	if unimpl, _ := pullResult["unimplemented"].(bool); !unimpl {
		combinedErrors = append(combinedErrors, extractResultErrors(pullResult)...)
	}

	now := time.Now().UTC().Format(time.RFC3339)
	w.mu.Lock()
	if len(combinedErrors) > 0 {
		w.lastError = strings.Join(combinedErrors, "; ")
	} else {
		w.pausedForAuth = false
		w.rejectedToken = ""
		w.lastError = ""
		w.lastSyncAt = now
	}
	w.mu.Unlock()

	return false
}

func resolveTenantSlugFromDB(ctx context.Context, db *sql.DB) string {
	if db == nil {
		return ""
	}
	var slug sql.NullString
	if err := db.QueryRowContext(ctx, `SELECT slug FROM tenants WHERE is_active = 1 AND TRIM(COALESCE(slug, '')) != '' LIMIT 1`).Scan(&slug); err == nil && strings.TrimSpace(slug.String) != "" {
		return strings.TrimSpace(slug.String)
	}
	if err := db.QueryRowContext(ctx, `SELECT tenant_id FROM users WHERE TRIM(COALESCE(tenant_id, '')) != '' ORDER BY last_online_login_at DESC LIMIT 1`).Scan(&slug); err == nil && strings.TrimSpace(slug.String) != "" {
		return strings.TrimSpace(slug.String)
	}
	return ""
}

// isWellFormedJWT returns true when token has 3 non-empty dot-separated JWT segments.
func isWellFormedJWT(token string) bool {
	parts := strings.Split(strings.TrimSpace(token), ".")
	return len(parts) == 3 && parts[0] != "" && parts[1] != "" && parts[2] != ""
}

// isOfflineJWT returns true when token is a 3-segment JWT whose payload claims
// explicitly contain "offline": true (issued by local offline bcrypt login).
func isOfflineJWT(token string) bool {
	parts := strings.Split(strings.TrimSpace(token), ".")
	if len(parts) != 3 {
		return false
	}
	payloadBytes, err := base64.RawURLEncoding.DecodeString(parts[1])
	if err != nil {
		payloadBytes, err = base64.URLEncoding.DecodeString(parts[1])
		if err != nil {
			return false
		}
	}
	var claims map[string]interface{}
	if err := json.Unmarshal(payloadBytes, &claims); err != nil {
		return false
	}
	offlineFlag, ok := claims["offline"].(bool)
	return ok && offlineFlag
}

func isResultUnauthenticated(res map[string]interface{}) bool {
	if res == nil {
		return false
	}
	if unauth, ok := res["unauthenticated"].(bool); ok && unauth {
		return true
	}
	for _, msg := range extractResultErrors(res) {
		lower := strings.ToLower(msg)
		if strings.Contains(lower, "unauthenticated") ||
			strings.Contains(lower, "http 401") ||
			strings.Contains(lower, "status 401") ||
			strings.Contains(lower, "code = unauthenticated") {
			return true
		}
	}
	return false
}

func extractResultErrors(res map[string]interface{}) []string {
	if res == nil {
		return nil
	}
	switch v := res["errors"].(type) {
	case []string:
		out := make([]string, 0, len(v))
		for _, s := range v {
			if trimmed := strings.TrimSpace(s); trimmed != "" {
				out = append(out, trimmed)
			}
		}
		return out
	case []interface{}:
		out := make([]string, 0, len(v))
		for _, item := range v {
			if s, ok := item.(string); ok && strings.TrimSpace(s) != "" {
				out = append(out, strings.TrimSpace(s))
			}
		}
		return out
	default:
		return nil
	}
}

func firstResultError(res map[string]interface{}, fallback string) string {
	errs := extractResultErrors(res)
	if len(errs) > 0 {
		return errs[0]
	}
	return fallback
}
