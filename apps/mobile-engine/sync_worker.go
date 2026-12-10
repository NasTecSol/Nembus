package mobileengine

import (
	"context"
	"encoding/json"
	"io"
	"log"
	"net/http"
	"os"
	"strings"
	"time"

	"github.com/NasTecSol/nembus-core/telemetry"
	"github.com/NasTecSol/nembus-core/usecase"
	localzatca "github.com/NasTecSol/nembus-core/zatca/client"
	"github.com/NasTecSol/nembus-mobile-engine/internal/possync"
	"github.com/NasTecSol/nembus-mobile-engine/migrations"
	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5/pgxpool"
)

const mobileDeviceConfigFile = "device_config.json"

// SyncStatus represents the live outbox queue counts from the canonical
// PostgreSQL sync_queue table for GET /api/mobile/sync/status and
// POST /api/mobile/sync/now.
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

func (e *EngineInstance) registerSyncRoutes(api *gin.RouterGroup) {
	if api == nil {
		return
	}
	api.GET("/mobile/sync/status", e.handleSyncStatus)
	api.POST("/mobile/sync/now", e.handleSyncNow)
	api.POST("/mobile/device-config", e.handleSaveDeviceConfig)
}

func (e *EngineInstance) applyOutboxDDL(ctx context.Context, pool *pgxpool.Pool) {
	if pool == nil {
		return
	}
	if extSQL := strings.TrimSpace(migrations.PosExtensionsUpSQL()); extSQL != "" {
		if _, err := pool.Exec(ctx, extSQL); err != nil {
			log.Printf("[MobileSync] Warning: PosExtensionsUpSQL failed: %v", err)
		}
	}
	if _, err := pool.Exec(ctx, possync.OutboxResilienceDDL); err != nil {
		log.Printf("[MobileSync] Warning: OutboxResilienceDDL failed: %v", err)
	}
	if _, err := pool.Exec(ctx, possync.ZatcaOutboxDDL); err != nil {
		log.Printf("[MobileSync] Warning: ZatcaOutboxDDL failed: %v", err)
	}
}

func (e *EngineInstance) ensureSyncService(tenantSlug string) *possync.SyncService {
	slug := strings.TrimSpace(tenantSlug)
	if slug == "" {
		slug = e.savedTenantSlug()
	}
	if slug == "" {
		return nil
	}
	telemetry.SetDynamicTenantSlug(slug)

	pool := e.pgPool()
	if pool == nil {
		return nil
	}

	e.mu.Lock()
	if e.syncService != nil && strings.EqualFold(e.syncService.TenantSlug(), slug) {
		svc := e.syncService
		e.mu.Unlock()
		return svc
	}
	old := e.syncService
	e.syncService = nil
	e.mu.Unlock()

	if old != nil {
		old.Stop()
	}

	ddlCtx, cancel := context.WithTimeout(e.baseContext(), 30*time.Second)
	e.applyOutboxDDL(ddlCtx, pool)
	cancel()

	grpcAddr := strings.TrimSpace(e.GRPCAddr())
	if grpcAddr == "" {
		grpcAddr = defaultGRPCAddr
	}
	isInsecure := strings.HasPrefix(strings.ToLower(grpcAddr), "http://") ||
		strings.HasPrefix(grpcAddr, "127.0.0.1:") ||
		strings.HasPrefix(grpcAddr, "localhost:")

	svc := possync.NewSyncService(e.baseContext(), pool, grpcAddr, slug)
	svc.ConfigureZatcaSync(e.CloudURL())
	svc.ConfigureGRPCInsecure(isInsecure)
	svc.ConfigureOrderAutomation(localzatca.NewReporter(&usecase.ZatcaConfig{LocalPOS: true}))
	if count, err := svc.ResetFailedItems(); err == nil && count > 0 {
		log.Printf("[MobileSync] Reset %d failed sync_queue items to pending", count)
	}
	svc.Start()

	e.mu.Lock()
	if e.running {
		e.syncService = svc
		e.mu.Unlock()
		log.Printf("[MobileSync] Started upstream+downstream gRPC sync for tenant=%s grpc=%s", slug, grpcAddr)
		return svc
	}
	e.mu.Unlock()
	svc.Stop()
	return nil
}

func (e *EngineInstance) stopSyncService() {
	e.mu.Lock()
	svc := e.syncService
	e.syncService = nil
	e.mu.Unlock()
	if svc != nil {
		svc.Stop()
	}
}

func (e *EngineInstance) restoreSavedDeviceConfig(ctx context.Context, pool *pgxpool.Pool) {
	rawBytes, err := os.ReadFile(mobileDeviceConfigFile)
	if err != nil || len(rawBytes) == 0 {
		return
	}
	raw := string(rawBytes)
	if identity, err := possync.ParseDeviceIdentity(raw); err == nil {
		if err := possync.SaveDeviceIdentity(ctx, pool, identity); err != nil {
			log.Printf("[MobileSync] Warning: restore device identity failed: %v", err)
		}
	}
	if slug := extractTenantFromConfigJSON(raw); slug != "" {
		e.ensureSyncService(slug)
	}
}

func (e *EngineInstance) savedTenantSlug() string {
	rawBytes, err := os.ReadFile(mobileDeviceConfigFile)
	if err != nil || len(rawBytes) == 0 {
		return ""
	}
	return extractTenantFromConfigJSON(string(rawBytes))
}

func extractTenantFromConfigJSON(raw string) string {
	var m map[string]any
	if err := json.Unmarshal([]byte(raw), &m); err != nil {
		return ""
	}
	for _, k := range []string{"last_cloned_tenant", "tenantId", "tenant_slug", "pos_m2m_tenant_id"} {
		if v, ok := m[k].(string); ok && strings.TrimSpace(v) != "" {
			return strings.TrimSpace(v)
		}
	}
	return ""
}

// handleSaveDeviceConfig persists mobile device identity (store_id, terminal_id,
// terminal_code, sync_token/pos_m2m_token, tenant slug) into PGlite's
// local_device_config table and starts/triggers the upstream+downstream gRPC
// SyncService — mirroring pos-client's SaveDeviceConfig flow.
func (e *EngineInstance) handleSaveDeviceConfig(c *gin.Context) {
	body, err := io.ReadAll(io.LimitReader(c.Request.Body, 1<<20))
	if err != nil || len(body) == 0 {
		c.JSON(http.StatusBadRequest, apiResponse{Code: http.StatusBadRequest, Message: "INVALID_DEVICE_CONFIG", Data: nil})
		return
	}

	raw := string(body)
	_ = os.WriteFile(mobileDeviceConfigFile, body, 0o600)

	pool := e.pgPool()
	if pool != nil {
		// Clear any previously mis-stored JWT (pos_m2m_token) from sync_token.
		_, _ = pool.Exec(c.Request.Context(), `UPDATE local_device_config SET sync_token = NULL WHERE sync_token LIKE 'eyJ%'`)

		if identity, pErr := possync.ParseDeviceIdentity(raw); pErr == nil {
			if sErr := possync.SaveDeviceIdentity(c.Request.Context(), pool, identity); sErr != nil {
				log.Printf("[MobileSync] SaveDeviceIdentity failed: %v", sErr)
			}
		}
	}

	tenantSlug := extractTenantFromConfigJSON(raw)
	if tenantSlug == "" {
		tenantSlug = strings.TrimSpace(c.GetHeader("x-tenant-id"))
	}
	if svc := e.ensureSyncService(tenantSlug); svc != nil {
		svc.SyncNow()
	}

	c.JSON(http.StatusOK, apiResponse{
		Code:    http.StatusOK,
		Message: "OK",
		Data: gin.H{
			"tenant_slug": tenantSlug,
			"sync_active": e.hasSyncService(),
		},
	})
}

func (e *EngineInstance) hasSyncService() bool {
	e.mu.RLock()
	defer e.mu.RUnlock()
	return e.syncService != nil
}

func (e *EngineInstance) querySyncStatus(c *gin.Context) (SyncStatus, error) {
	pool := e.pgPool()
	if pool == nil {
		return SyncStatus{Status: "waiting_for_pglite"}, nil
	}

	var pending, synced, failed int
	var lastErr string
	err := pool.QueryRow(c.Request.Context(), `
		SELECT
			COALESCE(SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END), 0),
			COALESCE(SUM(CASE WHEN status = 'synced'  THEN 1 ELSE 0 END), 0),
			COALESCE(SUM(CASE WHEN status IN ('failed', 'quarantined') THEN 1 ELSE 0 END), 0),
			COALESCE((
				SELECT last_error
				FROM sync_queue
				WHERE status IN ('failed', 'quarantined', 'pending')
				  AND NULLIF(TRIM(last_error), '') IS NOT NULL
				ORDER BY COALESCE(quarantined_at, created_at) DESC, id DESC
				LIMIT 1
			), '')
		FROM sync_queue
	`).Scan(&pending, &synced, &failed, &lastErr)
	if err != nil {
		return SyncStatus{Status: "error", LastError: err.Error()}, err
	}

	status := "idle"
	if e.hasSyncService() {
		status = "active"
	}

	return SyncStatus{
		Status:     status,
		Pending:    pending,
		Synced:     synced,
		Failed:     failed,
		LastSyncAt: time.Now().UTC().Format(time.RFC3339),
		LastError:  lastErr,
	}, nil
}

func (e *EngineInstance) handleSyncStatus(c *gin.Context) {
	if slug := strings.TrimSpace(c.GetHeader("x-tenant-id")); slug != "" {
		e.ensureSyncService(slug)
	}
	st, err := e.querySyncStatus(c)
	if err != nil {
		c.JSON(http.StatusInternalServerError, apiResponse{
			Code:    http.StatusInternalServerError,
			Message: err.Error(),
			Data:    st,
		})
		return
	}
	c.JSON(http.StatusOK, apiResponse{
		Code:    http.StatusOK,
		Message: "OK",
		Data:    st,
	})
}

func (e *EngineInstance) handleSyncNow(c *gin.Context) {
	var req struct {
		TenantSlug string `json:"tenant_slug"`
	}
	_ = c.ShouldBindJSON(&req)
	slug := strings.TrimSpace(req.TenantSlug)
	if slug == "" {
		slug = strings.TrimSpace(c.GetHeader("x-tenant-id"))
	}
	if svc := e.ensureSyncService(slug); svc != nil {
		if retried, err := svc.RetryQuarantinedItems(c.Request.Context(), nil); err != nil || retried == 0 {
			_, _ = svc.ResetFailedItems()
			svc.SyncNow()
		}
	}

	st, err := e.querySyncStatus(c)
	if err != nil {
		c.JSON(http.StatusInternalServerError, apiResponse{
			Code:    http.StatusInternalServerError,
			Message: err.Error(),
			Data:    st,
		})
		return
	}
	c.JSON(http.StatusOK, apiResponse{
		Code:    http.StatusOK,
		Message: "OK",
		Data:    st,
	})
}
