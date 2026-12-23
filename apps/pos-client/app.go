package main

import (
	"context"
	"crypto/rand"
	"database/sql"
	"embed"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"log"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	gosync "sync"
	"sync/atomic"
	"time"

	clientbackup "github.com/NasTecSol/nembus-client/client"
	"github.com/NasTecSol/nembus-client/internal/config"
	"github.com/NasTecSol/nembus-client/internal/db"
	"github.com/NasTecSol/nembus-client/internal/payment/geidea"
	"github.com/NasTecSol/nembus-client/internal/printing"
	"github.com/NasTecSol/nembus-client/internal/sync"
	"github.com/NasTecSol/nembus-client/internal/updater"
	localzatca "github.com/NasTecSol/nembus-client/internal/zatca"
	"github.com/NasTecSol/nembus-core/biometrics"
	biometricinstaller "github.com/NasTecSol/nembus-core/biometrics/installer"
	biometricsetup "github.com/NasTecSol/nembus-core/biometrics/setup"
	"github.com/NasTecSol/nembus-core/middleware"
	"github.com/NasTecSol/nembus-core/middleware/manager"
	"github.com/NasTecSol/nembus-core/poshttp"
	"github.com/NasTecSol/nembus-core/repository"
	"github.com/NasTecSol/nembus-core/telemetry"
	"github.com/NasTecSol/nembus-core/usecase"
	corezatca "github.com/NasTecSol/nembus-core/zatca"

	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
	_ "github.com/jackc/pgx/v5/stdlib"
	"github.com/pressly/goose/v3"
	swaggerFiles "github.com/swaggo/files"
	ginSwagger "github.com/swaggo/gin-swagger"
	"github.com/wailsapp/wails/v2/pkg/runtime"
)

//go:embed migrations/*.sql
var migrations embed.FS

// App struct
type App struct {
	ctx             context.Context
	dbManager       *db.DBManager
	masterRepo      *repository.Queries
	masterPool      *pgxpool.Pool
	tenantManager   *manager.Manager
	syncService     *sync.SyncService
	geideaClient    *geidea.Client
	biometricBridge *biometrics.LocalBridgeServer
	cfg             *config.Config
	version         string
	appKey          string
	cloudURL        string
	otelEndpoint    string
	otelToken       string
	otelShutdown    func(context.Context) error
	backendRunning  atomic.Bool
}

// NewApp creates a new App application struct
func NewApp(version, appKey, cloudURL, otelEndpoint, otelToken string) *App {
	cfg := config.LoadConfig("development")
	return &App{
		version:      version,
		appKey:       appKey,
		cloudURL:     cloudURL,
		otelEndpoint: otelEndpoint,
		otelToken:    otelToken,
		cfg:          cfg,
	}
}

// getCloudURL safely resolves the cloud server URL
func (a *App) getCloudURL() string {
	if a.cloudURL != "" {
		return a.cloudURL
	}
	if a.cfg != nil && a.cfg.CloudURL != "" {
		return a.cfg.CloudURL
	}
	return "https://nembus.nashrms.com"
}

// startup is called at application startup
func (a *App) startup(ctx context.Context) {
	a.ctx = ctx

	otelEndpoint := a.otelEndpoint
	if otelEndpoint == "" && a.cfg != nil {
		otelEndpoint = a.cfg.OTelEndpoint
	}
	otelToken := a.otelToken
	if otelToken == "" && a.cfg != nil {
		otelToken = a.cfg.OTelIngestToken
	}
	env := "development"
	if a.cfg != nil && a.cfg.Env != "" {
		env = a.cfg.Env
	}
	if shut, err := telemetry.Init(context.Background(), telemetry.Config{
		ServiceName:    "nembus-pos-client",
		ServiceVersion: a.version,
		Environment:    env,
		OTLPEndpoint:   otelEndpoint,
		IngestToken:    otelToken,
		SpoolDir:       filepath.Join(os.TempDir(), "nembus-otel-pos"),
		MaxSpoolBytes:  50 * 1024 * 1024,
	}); err != nil {
		log.Printf("[Telemetry] Warning: OpenTelemetry init failed: %v", err)
	} else {
		a.otelShutdown = shut
	}

	// Initialize embedded DigitalPersona runtime and start in-process local bridge on 127.0.0.1:5050
	if err := biometrics.InitRuntime(); err != nil {
		log.Printf("[Biometrics] Warning: embedded runtime extraction failed: %v", err)
	} else {
		log.Printf("[Biometrics] Embedded DigitalPersona runtime initialized at %s", biometrics.RuntimeDir())
	}
	biometrics.WinBioElevatedCaptureFunc = biometricinstaller.RunElevatedWinBioCapture
	a.biometricBridge = biometrics.NewLocalBridgeServer("127.0.0.1:5050")
	biometricsetup.AttachHandlers(a.biometricBridge)
	started, err := a.biometricBridge.StartIfPortFree()
	if err != nil {
		log.Printf("[Biometrics] Warning: local bridge server failed to start: %v", err)
	} else if !started {
		log.Printf("[Biometrics] Warning: port 127.0.0.1:5050 already in use; embedded POS bridge not started")
	} else {
		log.Printf("[Biometrics] Setup API available at http://127.0.0.1:5050/api/v1/setup/status")
	}

	// Clean up legacy executable backups from previous update cycles
	updater.CleanupOldExecutables()

	if a.IsAppSetup() {
		// Auto-start DB if setup is already complete
		// Using default credentials as these are local to the machine
		go func() {
			log.Println("Auto-starting local database and backend server...")
			if res := a.StartDatabase("postgres", "password", "nembus", 5433); res != "Success" {
				log.Printf("[ERROR] Failed to start database and backend server: %s", res)
			} else {
				log.Printf("[SUCCESS] Database and backend Gin server started on port %s", a.cfg.Port)
			}
		}()
	} else {
		log.Println("[INFO] App setup is not completed yet. Setup wizard is required before backend API starts.")
	}
}

// GetAppVersion returns current application version
func (a *App) GetAppVersion() string {
	if a.version == "" {
		return "v1.0.0"
	}
	return a.version
}

// GetLocalDisplayBaseURL returns the HTTP origin where the embedded frontend is
// served for customer and station displays outside the Wails WebView.
func (a *App) GetLocalDisplayBaseURL() string {
	port := "8080"
	if a.cfg != nil && strings.TrimSpace(a.cfg.Port) != "" {
		port = strings.TrimSpace(a.cfg.Port)
	}
	return "http://localhost:" + port
}

// GetDisplayLANBaseURL returns this cashier's private LAN address so a paired
// kitchen display can load the packaged frontend from another device.
func (a *App) GetDisplayLANBaseURL() string {
	port := "8080"
	if a.cfg != nil && strings.TrimSpace(a.cfg.Port) != "" {
		port = strings.TrimSpace(a.cfg.Port)
	}
	addrs, err := net.InterfaceAddrs()
	if err == nil {
		for _, addr := range addrs {
			ipNet, ok := addr.(*net.IPNet)
			if !ok {
				continue
			}
			ip := ipNet.IP.To4()
			if ip != nil && !ip.IsLoopback() && ip.IsPrivate() {
				return fmt.Sprintf("http://%s:%s", ip.String(), port)
			}
		}
	}
	// Never return localhost for a QR intended for another device. The caller
	// can ask the user to configure the cashier's LAN address instead.
	return ""
}

// OpenExternalDisplayWindow opens a display page in a dedicated browser app window.
func (a *App) OpenExternalDisplayWindow(url string, left, top, width, height int) error {
	if strings.TrimSpace(url) == "" {
		return fmt.Errorf("display URL is required")
	}
	return openExternalDisplayWindow(url, left, top, width, height)
}

type displayHandoffEntry struct {
	Token        string `json:"token"`
	TenantID     string `json:"tenant_id"`
	M2MToken     string `json:"m2m_token"`
	M2MTenantID  string `json:"m2m_tenant_id"`
	StoreID      string `json:"store_id"`
	StoreData    string `json:"store_data"`
	CurrencyCode string `json:"currency_code"`
	ExpiresAt    time.Time
}

var (
	displayHandoffMu gosync.Mutex
	displayHandoffs  = make(map[string]displayHandoffEntry)
)

// CreateDisplayHandoff creates a short-lived, single-use handoff code so an external
// display window on localhost can authenticate without prompting the cashier again.
func (a *App) CreateDisplayHandoff(token, tenantID, storeID, storeData, currencyCode, m2mToken, m2mTenantID string) (string, error) {
	if strings.TrimSpace(token) == "" {
		return "", fmt.Errorf("session token is required")
	}
	buf := make([]byte, 24)
	if _, err := rand.Read(buf); err != nil {
		return "", fmt.Errorf("generate handoff code: %w", err)
	}
	code := hex.EncodeToString(buf)
	now := time.Now()

	displayHandoffMu.Lock()
	defer displayHandoffMu.Unlock()
	for k, v := range displayHandoffs {
		if now.After(v.ExpiresAt) {
			delete(displayHandoffs, k)
		}
	}
	displayHandoffs[code] = displayHandoffEntry{
		Token:        token,
		TenantID:     tenantID,
		M2MToken:     m2mToken,
		M2MTenantID:  m2mTenantID,
		StoreID:      storeID,
		StoreData:    storeData,
		CurrencyCode: currencyCode,
		ExpiresAt:    now.Add(60 * time.Second),
	}
	return code, nil
}

// CheckForUpdates queries GitHub releases to detect newer versions.
// In development mode (wails dev), the version is the hardcoded default "v1.0.0"
// because -ldflags are not injected, which would always trigger a false-positive
// update notification. Skip the check entirely in that case.
func (a *App) CheckForUpdates() (*updater.UpdateInfo, error) {
	if a.version == "" {
		log.Println("[UPDATER] Skipping update check — running in development mode (default version)")
		return &updater.UpdateInfo{
			HasUpdate:      false,
			CurrentVersion: a.GetAppVersion(),
		}, nil
	}

	cloudURL := a.getCloudURL()
	appKey := a.appKey
	if appKey == "" && a.cfg != nil {
		appKey = a.cfg.AppUpdateClientKey
	}
	return updater.CheckForUpdate(a.GetAppVersion(), cloudURL, appKey)
}

// ApplyUpdate downloads release binary, verifies SHA-256, and restarts application
func (a *App) ApplyUpdate(downloadURL string, checksumSha256 string) error {
	a.stopEmbeddedServices()
	appKey := a.appKey
	if appKey == "" && a.cfg != nil {
		appKey = a.cfg.AppUpdateClientKey
	}
	return updater.ApplyUpdate(downloadURL, checksumSha256, appKey)
}

// PrepareForUpdate stops background workers and the embedded database before replacing
// the executable. The frontend should call SaveDeviceConfig (via deviceConfig.save) first.
func (a *App) PrepareForUpdate() string {
	a.stopEmbeddedServices()
	return "OK"
}

// domReady is called after front-end resources have been loaded
func (a *App) domReady(ctx context.Context) {
}

// beforeClose is called when the application is about to quit
func (a *App) beforeClose(ctx context.Context) (prevent bool) {
	a.stopEmbeddedServices()
	return false
}

// shutdown is called at application termination
func (a *App) shutdown(ctx context.Context) {
	if a.biometricBridge != nil {
		_ = a.biometricBridge.Stop(ctx)
	}
	a.stopEmbeddedServices()
	if a.otelShutdown != nil {
		shutCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		_ = a.otelShutdown(shutCtx)
		cancel()
		a.otelShutdown = nil
	}
}

func (a *App) stopEmbeddedServices() {
	if a.syncService != nil {
		a.syncService.Stop()
		a.syncService = nil
	}
	if a.dbManager != nil {
		_ = a.dbManager.Stop()
		a.dbManager = nil
	}
}

// StartDatabase starts the embedded database with the given configuration and then the backend
func (a *App) StartDatabase(username, password, database string, port uint32) string {
	a.cfg = config.LoadConfig("development") // Default or tailored
	a.cfg.MasterDBURL = fmt.Sprintf("postgres://%s:%s@localhost:%d/%s?sslmode=disable",
		username, password, port, database)

	dbCfg := db.Config{
		Username: username,
		Password: password,
		Database: database,
		Port:     port,
	}
	a.dbManager = db.NewDBManager(dbCfg)
	if err := a.dbManager.Start(); err != nil {
		return fmt.Sprintf("Error starting database: %v", err)
	}

	// Initialize master repo
	ctx := context.Background()

	// Run migrations before connecting with pgxpool. Preserve local databases
	// on failure: a storage or migration error must never trigger a data reset.
	if err := a.migrate(a.cfg.MasterDBURL); err != nil {
		return fmt.Sprintf("Error running migrations (local data preserved): %v", db.WithStorageHint(err))
	}

	pool, repo, err := setupDatabase(ctx, a.cfg)
	if err != nil {
		return fmt.Sprintf("Error connecting to DB: %v", err)
	}
	a.masterPool = pool
	a.masterRepo = repo

	// Now start the Gin server in background and confirm the port bound cleanly
	// before reporting success or launching the gRPC sync worker.
	bindErrCh := make(chan error, 1)
	go a.runBackend(pool, bindErrCh)
	if err := <-bindErrCh; err != nil {
		return fmt.Sprintf("Error starting backend server: %v", err)
	}

	// Resume sync if needed
	a.InitializeSync()

	return "Success"
}

func (a *App) migrate(dbURL string) error {
	sqlDB, err := sql.Open("pgx", dbURL)
	if err != nil {
		return fmt.Errorf("failed to open database: %v", err)
	}
	defer sqlDB.Close()

	// Wait for the database to be ready and not in recovery mode (e.g. after a bulk restore or WAL replay)
	deadline := time.Now().Add(30 * time.Second)
	for {
		var inRecovery bool
		err := sqlDB.QueryRow("SELECT pg_is_in_recovery()").Scan(&inRecovery)
		if err == nil && !inRecovery {
			var databaseName string
			if err := sqlDB.QueryRow("SELECT current_database()").Scan(&databaseName); err != nil {
				return fmt.Errorf("failed to identify migration database: %w", err)
			}
			log.Printf("Database [%s] is ready for migrations", databaseName)
			break
		}
		if time.Now().After(deadline) {
			if err != nil {
				return fmt.Errorf("database not ready after 30s: %w", err)
			}
			return fmt.Errorf("database still in recovery mode after 30s")
		}
		log.Printf("Waiting for database to finish recovery / accept connections... (status: %v)", err)
		time.Sleep(500 * time.Millisecond)
	}

	// If the database was restored from a Cloud backup, the base schema tables (e.g. organizations)
	// already exist, but goose_db_version may not be initialized. Mark initial baseline as applied
	// so Goose skips the initial schema and proceeds to apply POS extensions.
	var baseSchemaExists bool
	if err := sqlDB.QueryRow(`
		SELECT EXISTS (
			SELECT FROM information_schema.tables 
			WHERE table_schema = 'public' AND table_name = 'organizations'
		);
	`).Scan(&baseSchemaExists); err != nil {
		return fmt.Errorf("failed to check restored schema: %w", err)
	}

	if baseSchemaExists {
		if _, err := sqlDB.Exec(`
			CREATE TABLE IF NOT EXISTS goose_db_version (
				id serial PRIMARY KEY,
				version_id bigint NOT NULL,
				is_applied boolean NOT NULL,
				tstamp timestamp NULL default now()
			);
			INSERT INTO goose_db_version (version_id, is_applied)
			SELECT 20260918111505, true
			WHERE NOT EXISTS (SELECT 1 FROM goose_db_version WHERE version_id = 20260918111505);

			DELETE FROM goose_db_version WHERE version_id IN (
				20260813124500, 20260821060910, 20260829102802,
				20260829112654, 20260916085642, 20260917120000,
				20260918140000, 20261001153500
			);
		`); err != nil {
			return fmt.Errorf("failed to initialize restored migration baseline: %w", db.WithStorageHint(err))
		}
	}

	goose.SetBaseFS(migrations)

	if err := goose.SetDialect("postgres"); err != nil {
		return fmt.Errorf("failed to set dialect: %v", err)
	}

	// POS extensions use a high version; allow newer timestamped migrations to run
	// even when their versions sort before the already-applied extensions.
	if err := goose.Up(sqlDB, "migrations", goose.WithAllowMissing()); err != nil {
		return fmt.Errorf("failed to run migrations: %w", db.WithStorageHint(err))
	}
	if _, err := sqlDB.Exec(sync.OutboxResilienceDDL); err != nil {
		return fmt.Errorf("install sync outbox resilience columns: %w", err)
	}
	if _, err := sqlDB.Exec(sync.ZatcaOutboxDDL); err != nil {
		return fmt.Errorf("install ZATCA sync outbox: %w", err)
	}
	if _, err := sqlDB.Exec(corezatca.OrderAutomationDDL); err != nil {
		return fmt.Errorf("install automatic ZATCA order jobs: %w", err)
	}

	// Ensure legacy DB triggers that double-count cashier session balances or inventory are dropped
	for _, statement := range []string{
		"DROP TRIGGER IF EXISTS trg_update_cashier_session_balance ON pos_transactions;",
		"DROP TRIGGER IF EXISTS trg_deduct_inventory_on_pos_transaction ON pos_transaction_lines;",
		"DROP FUNCTION IF EXISTS update_cashier_session_balance();",
		"ALTER TABLE IF EXISTS transfer_requests ADD COLUMN IF NOT EXISTS is_stock_reserved BOOLEAN NOT NULL DEFAULT false;",
	} {
		if _, err := sqlDB.Exec(statement); err != nil {
			return fmt.Errorf("failed to finalize POS schema: %w", db.WithStorageHint(err))
		}
	}

	return nil
}

// FetchCloudTenants searches active cloud tenants by tenant name or slug.
func (a *App) FetchCloudTenants(query string) interface{} {
	url := fmt.Sprintf("%s/api/tenants/active", strings.TrimRight(a.getCloudURL(), "/"))
	log.Printf("Searching cloud tenants at: %s", url)
	req, err := http.NewRequest("GET", url, nil)
	if err != nil {
		return map[string]string{"error": fmt.Sprintf("could not create cloud tenant request: %v", err)}
	}

	req.Header.Set("x-tenant-id", "masterdb")

	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		log.Printf("FetchCloudTenants Error: %v", err)
		return map[string]string{"error": fmt.Sprintf("could not fetch active tenants: %v", err)}
	}
	defer resp.Body.Close()

	log.Printf("Cloud API returned status: %d", resp.StatusCode)

	if resp.StatusCode != http.StatusOK {
		return map[string]string{"error": fmt.Sprintf("cloud API returned status %d", resp.StatusCode)}
	}

	var result repository.Response
	if err := json.NewDecoder(resp.Body).Decode(&result); err != nil {
		return map[string]string{"error": fmt.Sprintf("could not decode active tenant response: %v", err)}
	}

	query = strings.ToLower(strings.TrimSpace(query))
	activeTenants, ok := result.Data.([]interface{})
	if !ok {
		return map[string]string{"error": "cloud API returned an unexpected active tenant response"}
	}

	matches := make([]interface{}, 0)
	for _, item := range activeTenants {
		tenant, ok := item.(map[string]interface{})
		if !ok {
			continue
		}
		name, _ := tenant["tenant_name"].(string)
		slug, _ := tenant["slug"].(string)
		if strings.Contains(strings.ToLower(name), query) || strings.Contains(strings.ToLower(slug), query) {
			matches = append(matches, tenant)
		}
	}

	return matches
}

// countLocalUnsyncedOutbox returns the number of pending/failed/quarantined rows
// in the local tenant's sync_queue table. Returns (0, nil) when the tenant DB or
// sync_queue table does not exist yet (fresh install), and fails closed (error)
// on unexpected database errors so a destructive restore cannot proceed blindly.
func (a *App) countLocalUnsyncedOutbox(slug string) (int64, error) {
	if a.masterRepo == nil || strings.TrimSpace(slug) == "" {
		return 0, nil
	}
	if a.tenantManager == nil {
		a.tenantManager = manager.NewManager(a.masterRepo)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	// Check masterdb directly first so a fresh install does not poison
	// TenantManager's negative cache before CloneTenant inserts the tenant.
	if _, err := a.masterRepo.GetTenantBySlug(ctx, slug); err != nil {
		return 0, nil
	}
	pool, err := a.tenantManager.GetPool(ctx, slug)
	if err != nil || pool == nil {
		// Tenant not yet cloned locally -> safe to proceed.
		return 0, nil
	}
	var count int64
	if err := pool.QueryRow(ctx, `
		SELECT COUNT(*) FROM sync_queue
		WHERE status IN ('pending', 'failed', 'quarantined')
	`).Scan(&count); err != nil {
		// Table doesn't exist yet on fresh tenant DB (SQLSTATE 42P01) -> 0 pending.
		if strings.Contains(err.Error(), "42P01") || strings.Contains(strings.ToLower(err.Error()), "does not exist") {
			return 0, nil
		}
		return -1, err
	}
	return count, nil
}

// CloneTenant clones a specific tenant and its master data from the cloud.
// It refuses to overwrite a local database that still has un-synced rows in
// sync_queue; call CloneTenantWithOptions(slug, true) to force-overwrite.
func (a *App) CloneTenant(slug string) string {
	return a.CloneTenantWithOptions(slug, false)
}

// CloneTenantWithOptions clones a specific tenant from the cloud. When force is
// false and the local tenant database has pending/failed/quarantined sync_queue
// rows, it aborts with a structured JSON error so the UI can warn the operator.
func (a *App) CloneTenantWithOptions(slug string, force bool) string {
	if a.masterRepo == nil {
		return "Error: Local database not started"
	}

	if !force {
		pendingCount, checkErr := a.countLocalUnsyncedOutbox(slug)
		if checkErr != nil {
			payload, _ := json.Marshal(map[string]interface{}{
				"error":         "unsynced_check_failed",
				"pending_count": -1,
				"message":       fmt.Sprintf("Could not verify local sync_queue for [%s] (%v); retry or confirm force overwrite.", slug, checkErr),
			})
			log.Printf("CloneTenant: blocked destructive restore for [%s] (sync_queue check failed: %v)", slug, checkErr)
			return string(payload)
		}
		if pendingCount > 0 {
			payload, _ := json.Marshal(map[string]interface{}{
				"error":         "unsynced_local_data",
				"pending_count": pendingCount,
				"message":       fmt.Sprintf("Local tenant [%s] has %d un-synced outbox entries; sync or confirm force overwrite before re-cloning.", slug, pendingCount),
			})
			log.Printf("CloneTenant: blocked destructive restore for [%s] (%d un-synced sync_queue entries)", slug, pendingCount)
			return string(payload)
		}
	}

	emitProgress := func(phase string, percent int, bytes int64, speed string, estSecs int, msg string) {
		if a.ctx != nil {
			runtime.EventsEmit(a.ctx, "clone:progress", map[string]interface{}{
				"phase":             phase,
				"percent":           percent,
				"bytes_transferred": bytes,
				"speed":             speed,
				"estimated_seconds": estSecs,
				"message":           msg,
			})
		}
	}

	emitProgress("connecting", 5, 0, "", 30, "Connecting to cloud server...")

	previousSync := a.syncService
	if previousSync != nil {
		log.Printf("CloneTenant: stopping background sync during backup and restore")
		previousSync.Stop()
		defer func() {
			if a.syncService == previousSync {
				a.StartSyncService(previousSync.TenantSlug())
			}
		}()
	}

	// 1. Fetch Tenant details from cloud
	emitProgress("metadata", 12, 0, "", 28, fmt.Sprintf("Fetching tenant details for [%s]...", slug))
	url := fmt.Sprintf("%s/api/tenants/%s", a.getCloudURL(), slug)
	log.Printf("Fetching tenant details for [%s] from: %s", slug, url)
	req, err := http.NewRequest("GET", url, nil)
	if err != nil {
		return fmt.Sprintf("Error creating request: %v", err)
	}

	req.Header.Set("x-tenant-id", "masterdb")

	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		log.Printf("CloneTenant Fetch Error: %v", err)
		return fmt.Sprintf("Error connecting to cloud: %v", err)
	}
	defer resp.Body.Close()

	log.Printf("CloneTenant Cloud API returned status: %d", resp.StatusCode)

	var result repository.Response
	if err := json.NewDecoder(resp.Body).Decode(&result); err != nil {
		return fmt.Sprintf("Error decoding tenant data: %v", err)
	}

	type cloudTenant struct {
		ID         string          `json:"id"`
		TenantName string          `json:"tenant_name"`
		Slug       string          `json:"slug"`
		DbConnStr  string          `json:"db_conn_str"`
		IsActive   bool            `json:"is_active"`
		Settings   json.RawMessage `json:"settings"`
	}

	tenantData, err := json.Marshal(result.Data)
	if err != nil {
		return fmt.Sprintf("Error processing tenant data: %v", err)
	}

	var tenant cloudTenant
	if err := json.Unmarshal(tenantData, &tenant); err != nil {
		log.Printf("CloneTenant: JSON unmarshal error: %v — raw data: %s", err, string(tenantData))
		return fmt.Sprintf("Error parsing tenant data: %v", err)
	}

	// 2. Create the tenant database locally
	emitProgress("creating_db", 20, 0, "", 25, fmt.Sprintf("Preparing database schema for %s...", tenant.TenantName))
	tenantDBName := slug
	_, err = a.masterPool.Exec(a.ctx, fmt.Sprintf(`CREATE DATABASE "%s" WITH ENCODING 'UTF8'`, tenantDBName))
	if err != nil {
		if !strings.Contains(err.Error(), "already exists") {
			return fmt.Sprintf("Error creating tenant database: %v", db.WithStorageHint(err))
		}
		log.Printf("Database %s already exists, proceeding...", tenantDBName)
	}

	// 3. Download tenant backup via gRPC and restore it directly into the NEW tenant DB.
	home, _ := os.UserHomeDir()
	backupDir := filepath.Join(home, ".nembus", "backups", tenant.Slug)
	backupToken := a.cfg.BackupAuthToken

	tenantDBURL := fmt.Sprintf("postgres://%s:%s@localhost:%d/%s?sslmode=disable",
		a.dbManager.GetConfig().Username,
		a.dbManager.GetConfig().Password,
		a.dbManager.GetConfig().Port,
		tenantDBName,
	)
	// Confirm the cloud can durably recover credentials before replacing any
	// local schemas. Pending ZATCA events or a newer local chain stop the clone.
	recoveryCtx, cancelRecovery := context.WithTimeout(context.Background(), 3*time.Minute)
	defer cancelRecovery()
	cloudRecovery, err := sync.NewZatcaCloud(recoveryCtx, a.getCloudURL(), tenant.Slug)
	if err != nil {
		return fmt.Sprintf("Error preparing secure ZATCA recovery (local data preserved): %v", err)
	}
	if err := cloudRecovery.VerifyCapabilities(recoveryCtx); err != nil {
		return fmt.Sprintf("Error verifying cloud ZATCA recovery (local data preserved): %v", err)
	}
	recoveryPool, err := pgxpool.New(recoveryCtx, tenantDBURL)
	if err != nil {
		return fmt.Sprintf("Error opening local recovery database: %v", err)
	}
	defer recoveryPool.Close()
	deviceSerial := sync.SavedZatcaSerial(a.LoadDeviceConfig())
	if err := sync.GuardZatcaClone(recoveryCtx, recoveryPool, a.getCloudURL(), tenant.Slug, deviceSerial); err != nil {
		return fmt.Sprintf("Clone stopped to preserve ZATCA state: %v", err)
	}

	log.Printf("CloneTenant: downloading backup for [%s] via gRPC from %s", tenant.Slug, a.cfg.GRPCAddr)
	backupPath, err := clientbackup.DownloadBackupWithProgressTransport(
		a.cfg.GRPCAddr,
		tenant.Slug,
		backupToken,
		backupDir,
		tenantDBURL,
		a.cfg.GRPCInsecure,
		func(stage string, percent int, bytesTransferred int64, speed string, estimatedSecs int, message string) {
			emitProgress(stage, percent, bytesTransferred, speed, estimatedSecs, message)
		},
	)
	if err != nil {
		log.Printf("CloneTenant Backup Error: %v", err)
		return fmt.Sprintf("Error downloading/restoring tenant backup: %v", db.WithStorageHint(err))
	}
	log.Printf("Tenant backup restored from: %s", backupPath)

	// 4. Run POS extensions migrations directly on the restored tenant database
	emitProgress("migrating", 88, 0, "", 5, "Applying offline tables and local triggers...")
	log.Printf("CloneTenant: applying POS migrations to tenant DB [%s]", tenant.Slug)
	if err := a.migrate(tenantDBURL); err != nil {
		log.Printf("Error applying POS migrations to tenant DB: %v", err)
		return fmt.Sprintf("Error applying POS migrations to tenant database: %v", err)
	}
	log.Printf("POS migrations applied successfully to tenant DB [%s]", tenant.Slug)
	if deviceSerial != "" {
		emitProgress("zatca_recovery", 93, 0, "", 3, "Restoring this device's ZATCA registration and invoice chain...")
		restoreCtx, cancelRestore := context.WithTimeout(context.Background(), 3*time.Minute)
		defer cancelRestore()
		if err := sync.RecoverZatcaDevice(restoreCtx, repository.New(recoveryPool), a.getCloudURL(), tenant.Slug, deviceSerial, 0); err != nil && !errors.Is(err, sync.ErrZatcaBackupMissing) {
			return fmt.Sprintf("Error restoring ZATCA device state; retry recovery before signing: %v", err)
		}
	}

	// 5. Ensure the local tenant record is correct in the master DB.
	emitProgress("finalizing", 96, 0, "", 2, "Finalizing local configuration...")
	upsertSQL := `
		INSERT INTO tenants (id, tenant_name, slug, db_conn_str, is_active, settings, created_at, updated_at)
		VALUES ($1, $2, $3, $4, $5, $6, NOW(), NOW())
		ON CONFLICT (slug) DO UPDATE SET
			tenant_name = EXCLUDED.tenant_name,
			db_conn_str = EXCLUDED.db_conn_str,
			is_active = EXCLUDED.is_active,
			settings = EXCLUDED.settings,
			updated_at = NOW();
	`
	_, err = a.masterPool.Exec(a.ctx, upsertSQL,
		tenant.ID, tenant.TenantName, tenant.Slug, tenantDBURL, true, tenant.Settings)
	if err != nil {
		log.Printf("Error upserting tenant record: %v", err)
		return fmt.Sprintf("Error finalizing local tenant record: %v", err)
	}

	if a.tenantManager != nil {
		a.tenantManager.EvictPool(tenant.Slug)
	}

	emitProgress("complete", 100, 0, "", 0, "Organization cloned successfully!")

	// 6. Validate saved device identity against the restored database before starting sync
	if a.tenantManager != nil {
		a.tenantManager.InvalidateNegativeCache(tenant.Slug)
	}
	deviceCtx, cancelDevice := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancelDevice()
	if a.tenantManager == nil && a.masterRepo != nil {
		a.tenantManager = manager.NewManager(a.masterRepo)
	}
	var restoredPool *pgxpool.Pool
	if a.tenantManager != nil {
		restoredPool, _ = a.tenantManager.GetPool(deviceCtx, tenant.Slug)
	}
	if restoredPool == nil {
		restoredPool = recoveryPool
	}
	if restoredPool != nil {
		boundStoreID, bErr := sync.GetBoundStoreID(deviceCtx, restoredPool)
		if bErr != nil {
			log.Printf("[CloneTenant] Warning: failed to read local device binding after restore: %v", bErr)
		} else {
			saveFailedTransient := false
			confirmedStaleReason := ""
			staleTerminalID := int32(0)
			if boundStoreID == 0 {
				if raw := a.LoadDeviceConfig(); raw != "" {
					if identity, pErr := sync.ParseDeviceIdentity(raw); pErr == nil {
						if sErr := sync.SaveDeviceIdentity(deviceCtx, restoredPool, identity); sErr != nil {
							if isConfirmedStaleDeviceBindingErr(sErr) {
								confirmedStaleReason = sErr.Error()
								if identity.TerminalID != nil {
									staleTerminalID = *identity.TerminalID
								}
							} else {
								saveFailedTransient = true
								log.Printf("[CloneTenant] Warning: transient error restoring saved device identity (preserving device_config.json): %v", sErr)
							}
						}
					}
				}
			}
			if confirmedStaleReason != "" {
				log.Printf("[CloneTenant] Saved device identity invalid after restore (%s) — clearing stale binding; re-bind required", confirmedStaleReason)
				a.clearStaleBindingAndQuarantine(deviceCtx, restoredPool, confirmedStaleReason, staleTerminalID)
			} else if !saveFailedTransient {
				valid, reason, vErr := sync.ValidateStoredDeviceIdentity(deviceCtx, restoredPool)
				if vErr != nil {
					log.Printf("[CloneTenant] Warning: failed to validate stored device identity: %v", vErr)
				} else if !valid {
					log.Printf("[CloneTenant] Saved device identity invalid after restore (%s) — clearing stale binding; re-bind required", reason)
					a.clearStaleBindingAndQuarantine(deviceCtx, restoredPool, reason, 0)
				}
			}
		}
	}

	// 7. Start sync service for this tenant
	a.StartSyncService(tenant.Slug)

	return "Success"
}

func (a *App) clearStaleBindingAndQuarantine(ctx context.Context, pool *pgxpool.Pool, reason string, terminalID int32) {
	keepStoreID := sync.LookupTerminalHomeStoreID(ctx, pool, terminalID)
	if keepStoreID <= 0 {
		keepStoreID = sync.LookupConfiguredTerminalStoreID(ctx, pool)
	}
	_, _ = pool.Exec(ctx, `DELETE FROM local_device_config`)
	if qCount, qErr := sync.QuarantineStaleRestoreOutbox(ctx, pool, reason, keepStoreID); qErr != nil {
		log.Printf("[CloneTenant] Warning: failed to quarantine stale restored outbox rows: %v", qErr)
	} else if qCount > 0 {
		log.Printf("[CloneTenant] Quarantined %d stale outbox item(s) for stores other than %d after restore", qCount, keepStoreID)
	}
	a.clearStaleDeviceBindingFile()
}

func isConfirmedStaleDeviceBindingErr(err error) bool {
	if err == nil {
		return false
	}
	msg := strings.ToLower(err.Error())
	return strings.Contains(msg, "does not belong to store") ||
		strings.Contains(msg, "does not exist")
}

// clearStaleDeviceBindingFile removes store/terminal binding fields from
// ~/.nembus/device_config.json while preserving non-binding settings such as
// app_language or printer preferences.
func (a *App) clearStaleDeviceBindingFile() {
	home, err := os.UserHomeDir()
	if err != nil {
		return
	}
	path := filepath.Join(home, ".nembus", "device_config.json")
	data, err := os.ReadFile(path)
	if err != nil || len(data) == 0 {
		return
	}
	var fields map[string]json.RawMessage
	if err := json.Unmarshal(data, &fields); err != nil {
		return
	}
	changed := false
	for _, key := range []string{"store_id", "terminal_id", "pos_terminal_id", "terminal_code", "store_data", "terminal_name"} {
		if _, exists := fields[key]; exists {
			delete(fields, key)
			changed = true
		}
	}
	if !changed {
		return
	}
	cleaned, err := json.Marshal(fields)
	if err != nil {
		return
	}
	if err := os.WriteFile(path, cleaned, 0644); err != nil {
		log.Printf("[CloneTenant] Warning: failed to write cleaned device_config.json: %v", err)
	}
}

// StartSyncService starts the background synchronization worker
func (a *App) StartSyncService(slug string) {
	telemetry.SetDynamicTenantSlug(slug)
	if a.syncService != nil {
		a.syncService.Stop()
	}
	if a.masterPool == nil {
		log.Println("Warning: Cannot start sync service without master pool")
		return
	}

	bgCtx := context.Background()
	if a.tenantManager == nil && a.masterRepo != nil {
		a.tenantManager = manager.NewManager(a.masterRepo)
	}
	if a.tenantManager == nil {
		log.Printf("[SyncService] Cannot resolve tenant database for [%s]", slug)
		return
	}
	a.tenantManager.InvalidateNegativeCache(slug)
	tenantPool, err := a.tenantManager.GetPool(bgCtx, slug)
	if err != nil || tenantPool == nil {
		log.Printf("[SyncService] Cannot resolve tenant database for [%s]: %v", slug, err)
		return
	}
	var configured bool
	deviceCtx, cancelDevice := context.WithTimeout(bgCtx, 15*time.Second)
	defer cancelDevice()
	if err := tenantPool.QueryRow(deviceCtx, `SELECT COALESCE((SELECT store_id FROM local_device_config ORDER BY id LIMIT 1),0) > 0`).Scan(&configured); err != nil {
		log.Printf("[SyncService] Cannot check device configuration: %v", err)
	} else if !configured {
		if raw := a.LoadDeviceConfig(); raw != "" {
			identity, err := sync.ParseDeviceIdentity(raw)
			if err == nil {
				err = sync.SaveDeviceIdentity(deviceCtx, tenantPool, identity)
			}
			if err != nil {
				log.Printf("[SyncService] Cannot restore saved device configuration: %v", err)
			} else {
				log.Printf("[SyncService] Restored local device configuration for store %d", identity.StoreID)
			}
		}
	}

	grpcAddr := ""
	if a.cfg != nil {
		grpcAddr = a.cfg.GRPCAddr
		if grpcAddr == "" {
			grpcAddr = a.cfg.CloudURL
		}
	}
	a.syncService = sync.NewSyncService(bgCtx, tenantPool, grpcAddr, slug)
	a.syncService.ConfigureZatcaSync(a.getCloudURL())
	a.syncService.ConfigureGRPCInsecure(a.cfg.GRPCInsecure)
	a.syncService.ConfigureOrderAutomation(localzatca.NewReporter(&usecase.ZatcaConfig{LocalPOS: true}))

	// Reset any sync_queue items that previously hit max_retries (e.g. due to
	// transient cloud errors or FK constraint issues that have since been fixed)
	// so they are retried on the next sync cycle.
	if count, err := a.syncService.ResetFailedItems(); err != nil {
		log.Printf("[SyncService] Warning: could not reset failed sync_queue items: %v", err)
	} else if count > 0 {
		log.Printf("[SyncService] Reset %d previously-failed sync_queue items to pending — will retry shortly", count)
	}
	a.syncService.Start()
}

// InitializeSync resumes synchronization if a tenant is already setup
func (a *App) InitializeSync() {
	if !a.IsAppSetup() {
		return
	}

	// Fetch the first active tenant to resume sync
	// Since it's a desktop app, we usually have only one tenant

	// Actually, let's just query the local master DB for the tenant slug
	if a.masterRepo != nil {
		ctx := context.Background()
		t, err := a.masterRepo.ListActiveTenants(ctx)
		if err == nil && len(t) > 0 {
			a.StartSyncService(t[0].Slug)
		}
	}
}

func buildDesktopRouter(tenantManager *manager.Manager, masterRepo *repository.Queries, cfg *config.Config, extraMiddleware ...gin.HandlerFunc) *gin.Engine {
	r := poshttp.NewEngine(tenantManager, masterRepo, poshttp.Config{
		Env:           cfg.Env,
		ServiceName:   "nembus-pos-client",
		CloudURL:      cfg.CloudURL,
		ZatcaEnv:      cfg.ZatcaEnv,
		ZatcaBaseURL:  cfg.ZatcaBaseURL,
		ZatcaOrgVATID: cfg.ZatcaOrgVATID,
		ZatcaRecoverFunc: func(ctx context.Context, repo *repository.Queries, cloudURL, tenant, serial string, orgID int32) error {
			err := sync.RecoverZatcaDevice(ctx, repo, cloudURL, tenant, serial, orgID)
			if errors.Is(err, sync.ErrZatcaBackupMissing) {
				return nil
			}
			return err
		},
		EnableBiometrics:    true,
		EnablePublicTenants: true,
		ExtraMiddleware:     extraMiddleware,
	})
	r.GET("/swagger/*any", ginSwagger.WrapHandler(swaggerFiles.Handler))
	r.GET("/api/display/handoff", func(c *gin.Context) {
		code := strings.TrimSpace(c.Query("code"))
		if code == "" {
			c.JSON(http.StatusBadRequest, gin.H{"error": "code is required"})
			return
		}
		now := time.Now()
		displayHandoffMu.Lock()
		entry, ok := displayHandoffs[code]
		if ok {
			delete(displayHandoffs, code)
		}
		displayHandoffMu.Unlock()

		if !ok || now.After(entry.ExpiresAt) {
			c.JSON(http.StatusUnauthorized, gin.H{"error": "invalid or expired handoff code"})
			return
		}
		c.JSON(http.StatusOK, gin.H{
			"token":         entry.Token,
			"tenant_id":     entry.TenantID,
			"m2m_token":     entry.M2MToken,
			"m2m_tenant_id": entry.M2MTenantID,
			"store_id":      entry.StoreID,
			"store_data":    entry.StoreData,
			"currency_code": entry.CurrencyCode,
		})
	})
	frontendAssets, err := fs.Sub(assets, "frontend/dist")
	if err == nil {
		files := http.FS(frontendAssets)
		fileServer := http.FileServer(files)
		r.NoRoute(func(c *gin.Context) {
			path := strings.TrimPrefix(c.Request.URL.Path, "/")
			if strings.HasPrefix(path, "api/") || strings.HasPrefix(path, "swagger/") {
				c.JSON(http.StatusNotFound, gin.H{"error": "not found"})
				return
			}
			if path == "" || path == "index.html" {
				indexBytes, readErr := fs.ReadFile(frontendAssets, "index.html")
				if readErr != nil {
					c.Status(http.StatusNotFound)
					return
				}
				c.Data(http.StatusOK, "text/html; charset=utf-8", indexBytes)
				return
			}
			if _, statErr := fs.Stat(frontendAssets, path); statErr != nil {
				if filepath.Ext(path) != "" {
					c.Status(http.StatusNotFound)
					return
				}
				indexBytes, readErr := fs.ReadFile(frontendAssets, "index.html")
				if readErr != nil {
					c.Status(http.StatusNotFound)
					return
				}
				c.Data(http.StatusOK, "text/html; charset=utf-8", indexBytes)
				return
			}
			c.Request.URL.Path = "/" + path
			fileServer.ServeHTTP(c.Writer, c.Request)
		})
	}
	return r
}

func (a *App) runBackend(masterPool *pgxpool.Pool, bindErrCh chan<- error) {
	if !a.backendRunning.CompareAndSwap(false, true) {
		log.Printf("Gin HTTP server already running on port %s, skipping duplicate start", a.cfg.Port)
		if bindErrCh != nil {
			bindErrCh <- nil
		}
		return
	}
	defer a.backendRunning.Store(false)

	// reuse the pool
	a.tenantManager = manager.NewManager(a.masterRepo)
	storeGuard := middleware.LocalStoreBindingGuard(func(ctx context.Context) (int32, error) {
		pool := a.activeTenantPool(ctx)
		if pool == nil {
			return 0, nil
		}
		return sync.GetBoundStoreID(ctx, pool)
	})
	r := buildDesktopRouter(a.tenantManager, a.masterRepo, a.cfg, storeGuard)
	r.Static("/images", "./images")

	ln, err := net.Listen("tcp", ":"+a.cfg.Port)
	if err != nil {
		log.Printf("failed to bind server on port %s: %v", a.cfg.Port, err)
		if bindErrCh != nil {
			bindErrCh <- err
		}
		return
	}
	if bindErrCh != nil {
		bindErrCh <- nil
	}

	log.Printf("Starting Gin HTTP server on port %s (Swagger: http://localhost:%s/swagger/index.html)", a.cfg.Port, a.cfg.Port)
	if err := r.RunListener(ln); err != nil && !errors.Is(err, http.ErrServerClosed) {
		log.Printf("failed to run server: %v", err)
	}
}

// CreateInitialTenant creates the first tenant in the master database
func (a *App) CreateInitialTenant(name, slug string) string {
	if a.masterRepo == nil {
		return "Error: Database not started"
	}

	uc := usecase.NewTenantUseCase()
	uc.SetRepository(a.masterRepo)

	params := repository.CreateTenantParams{
		TenantName: name,
		Slug:       slug,
		DbConnStr:  a.cfg.MasterDBURL, // Use the same DB for the initial tenant
		IsActive:   pgtype.Bool{Bool: true, Valid: true},
		Settings:   []byte("{}"),
	}

	resp := uc.CreateTenant(a.ctx, params)
	if resp.StatusCode != 201 {
		return fmt.Sprintf("Error: %s", resp.Message)
	}

	return "Success"
}

// CreateInitialOrganization creates the first organization for the tenant
func (a *App) CreateInitialOrganization(name, code string) string {
	if a.masterRepo == nil {
		return "Error: Database not started"
	}

	uc := usecase.NewOrganizationUseCase()
	uc.SetRepository(a.masterRepo)

	resp := uc.CreateOrganization(a.ctx, name, code, nil, nil, nil, nil, true, nil)
	if resp.StatusCode != 201 {
		return fmt.Sprintf("Error: %s", resp.Message)
	}

	return "Success"
}

// CreateInitialAdmin creates the first administrator user
func (a *App) CreateInitialAdmin(firstName, lastName, username, email, password string) string {
	if a.masterRepo == nil {
		return "Error: Database not started"
	}

	uc := usecase.NewUserUseCase()
	uc.SetRepository(a.masterRepo)

	resp := uc.CreateUser(a.ctx, firstName, lastName, username, email, true, &password, nil, nil)
	if resp.StatusCode != 201 {
		return fmt.Sprintf("Error: %s", resp.Message)
	}

	// Write marker file to indicate setup is complete
	home, _ := os.UserHomeDir()
	markerPath := filepath.Join(home, ".nembus", ".setup_done")
	_ = os.MkdirAll(filepath.Dir(markerPath), 0755)
	_ = os.WriteFile(markerPath, []byte("done"), 0644)

	return "Success"
}

// IsAppSetup checks if the application's database has already been initialized
func (a *App) IsAppSetup() bool {
	home, err := os.UserHomeDir()
	if err != nil {
		return false
	}
	markerPath := filepath.Join(home, ".nembus", ".setup_done")
	_, err = os.Stat(markerPath)
	return err == nil
}

func (a *App) GetDBStatus() string {
	if a.dbManager == nil {
		return "Not Started"
	}
	return a.dbManager.GetConnectionString()
}

// IsBackendReady returns true once the embedded database and the Gin HTTP
// server have both finished initialising.  The frontend calls this on startup
// so it can wait before making any API requests.
func (a *App) IsBackendReady() bool {
	return a.masterPool != nil
}

// LoadDeviceConfig reads the persisted device configuration from disk.
// Returns an empty string if no config has been saved yet (first run).
func (a *App) LoadDeviceConfig() string {
	home, err := os.UserHomeDir()
	if err != nil {
		log.Printf("LoadDeviceConfig: cannot get home dir: %v", err)
		return ""
	}
	path := filepath.Join(home, ".nembus", "device_config.json")
	data, err := os.ReadFile(path)
	if err != nil {
		// No config yet — normal on first launch
		return ""
	}
	raw := string(data)
	if a.masterRepo != nil {
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		if pool := a.activeTenantPool(ctx); pool != nil {
			raw = sync.EnrichDeviceConfigJSON(ctx, pool, raw)
		}
	}
	return raw
}

func (a *App) activeTenantPool(ctx context.Context) *pgxpool.Pool {
	if a.masterRepo == nil {
		return nil
	}
	if a.tenantManager == nil {
		a.tenantManager = manager.NewManager(a.masterRepo)
	}
	var slug string
	if a.syncService != nil {
		slug = a.syncService.TenantSlug()
	} else {
		tenants, err := a.masterRepo.ListActiveTenants(ctx)
		if err != nil || len(tenants) != 1 {
			return nil
		}
		slug = tenants[0].Slug
	}
	pool, err := a.tenantManager.GetPool(ctx, slug)
	if err != nil {
		return nil
	}
	return pool
}

// SaveDeviceConfig writes the device configuration to disk so it persists
// across Wails restarts and clean builds, and updates local_device_config in the tenant DB.
func (a *App) SaveDeviceConfig(configJSON string) string {
	identity, identityErr := sync.ParseDeviceIdentity(configJSON)
	if identityErr != nil && !errors.Is(identityErr, sync.ErrDeviceConfigIncomplete) {
		return fmt.Sprintf("Error: %v", identityErr)
	}
	var resolvedSlug string
	if identityErr == nil {
		if a.masterRepo == nil {
			return "Error: local database is not ready to save device configuration"
		}
		if a.tenantManager == nil {
			a.tenantManager = manager.NewManager(a.masterRepo)
		}
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		var slug string
		if a.syncService != nil {
			slug = a.syncService.TenantSlug()
		} else {
			tenants, err := a.masterRepo.ListActiveTenants(ctx)
			if err != nil {
				return fmt.Sprintf("Error: cannot resolve configured tenant: %v", err)
			}
			if len(tenants) != 1 {
				return "Error: device configuration requires one active local tenant"
			}
			slug = tenants[0].Slug
		}
		resolvedSlug = slug
		a.tenantManager.InvalidateNegativeCache(slug)
		pool, err := a.tenantManager.GetPool(ctx, slug)
		if err != nil {
			return fmt.Sprintf("Error: cannot open tenant database: %v", err)
		}
		if err := sync.SaveDeviceIdentity(ctx, pool, identity); err != nil {
			log.Printf("SaveDeviceConfig: database save failed: %v", err)
			return fmt.Sprintf("Error: %v", err)
		}
		configJSON = sync.EnrichDeviceConfigJSON(ctx, pool, configJSON)
		log.Printf("SaveDeviceConfig: saved local_device_config for tenant %s, store %d", slug, identity.StoreID)
	}
	home, err := os.UserHomeDir()
	if err != nil {
		return fmt.Sprintf("Error: cannot get home dir: %v", err)
	}
	dir := filepath.Join(home, ".nembus")
	if err := os.MkdirAll(dir, 0755); err != nil {
		return fmt.Sprintf("Error: cannot create dir: %v", err)
	}
	path := filepath.Join(dir, "device_config.json")
	if existing, readErr := os.ReadFile(path); readErr == nil && string(existing) == configJSON {
		// Unchanged on disk: skip redundant write and log noise.
	} else {
		if err := os.WriteFile(path, []byte(configJSON), 0644); err != nil {
			return fmt.Sprintf("Error: cannot write config: %v", err)
		}
		log.Printf("SaveDeviceConfig: config saved to %s", path)
	}

	if identityErr == nil {
		markerPath := filepath.Join(dir, ".setup_done")
		if err := os.WriteFile(markerPath, []byte("done"), 0644); err != nil {
			return fmt.Sprintf("Error: cannot save setup marker: %v", err)
		}
		if a.syncService != nil {
			a.syncService.SyncNow()
		} else if resolvedSlug != "" {
			a.StartSyncService(resolvedSlug)
		}
	}

	return "OK"
}

// SwitchDeviceStore safely re-binds the local POS terminal to a new store and
// terminal after confirming no unsynced or quarantined outbox items remain.
func (a *App) SwitchDeviceStore(configJSON string) string {
	identity, err := sync.ParseDeviceIdentity(configJSON)
	if err != nil {
		return fmt.Sprintf("Error: %v", err)
	}
	if a.masterRepo == nil {
		return "Error: local database is not ready to switch store"
	}

	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()

	pool := a.activeTenantPool(ctx)
	if pool == nil {
		return "Error: cannot resolve active tenant database"
	}

	opts := sync.ParseSwitchStoreOptions(configJSON)
	if err := sync.SwitchDeviceStoreWithOptions(ctx, pool, identity, opts); err != nil {
		log.Printf("SwitchDeviceStore: failed: %v", err)
		return fmt.Sprintf("Error: %v", err)
	}

	configJSON = sync.EnrichDeviceConfigJSON(ctx, pool, configJSON)

	home, err := os.UserHomeDir()
	if err != nil {
		return fmt.Sprintf("Error: cannot get home dir: %v", err)
	}
	dir := filepath.Join(home, ".nembus")
	if err := os.MkdirAll(dir, 0755); err != nil {
		return fmt.Sprintf("Error: cannot create dir: %v", err)
	}
	path := filepath.Join(dir, "device_config.json")
	if err := os.WriteFile(path, []byte(configJSON), 0644); err != nil {
		return fmt.Sprintf("Error: cannot write config: %v", err)
	}
	log.Printf("SwitchDeviceStore: switched device binding to store %d", identity.StoreID)

	if a.syncService != nil {
		a.syncService.SyncNow()
	}

	return "Success"
}

// GetSyncQueueStatus returns the current pending and quarantined counts plus
// details of quarantined outbox entries for the POS header badge.
func (a *App) GetSyncQueueStatus() (*sync.SyncQueueStatus, error) {
	if a.syncService == nil {
		return &sync.SyncQueueStatus{QuarantinedItems: []sync.QuarantinedOutboxItem{}}, nil
	}
	return a.syncService.GetQueueStatus(a.ctx)
}

// RetryQuarantinedSyncItems resets the specified quarantined sync_queue IDs (or all
// when ids is empty) back to pending and triggers an immediate sync cycle.
func (a *App) RetryQuarantinedSyncItems(ids []int64) (int64, error) {
	if a.syncService == nil {
		return 0, fmt.Errorf("sync service is not running")
	}
	return a.syncService.RetryQuarantinedItems(a.ctx, ids)
}

// DiscardQuarantinedSyncItems marks the specified quarantined/failed sync_queue
// IDs (or all when ids is empty) as 'discarded' so unrecoverable items stop
// blocking store switches while remaining auditable in sync_queue.
func (a *App) DiscardQuarantinedSyncItems(ids []int64) (int64, error) {
	if a.syncService == nil {
		return 0, fmt.Errorf("sync service is not running")
	}
	return a.syncService.DiscardQuarantinedItems(a.ctx, ids)
}

// GetDevToken generates a valid development JWT token for local testing and Postman/Wails calls.
func (a *App) GetDevToken() string {
	token, err := middleware.GenerateJWTToken("1", "admin")
	if err != nil {
		log.Printf("GetDevToken error: %v", err)
		return ""
	}
	return token
}

// GeideaConfigure configures or updates the terminal parameters (TCP or Serial COM).
func (a *App) GeideaConfigure(cfg geidea.TerminalConfig) string {
	if cfg.Enabled != nil && !*cfg.Enabled {
		a.geideaClient = nil
		log.Printf("[GEIDEA] Terminal integration disabled on this device")
		return "OK"
	}
	if a.geideaClient == nil {
		a.geideaClient = geidea.NewClient(cfg)
	} else {
		a.geideaClient.UpdateConfig(cfg)
	}
	log.Printf("[GEIDEA] Terminal configured: mode=%s, ip=%s:%s, com=%s, baud=%d",
		cfg.Mode, cfg.IP, cfg.Port, cfg.SerialPort, cfg.BaudRate)
	return "OK"
}

// GeideaCheckStatus tests connectivity and returns terminal identity when available.
func (a *App) GeideaCheckStatus() (*geidea.ConnectionCheckResult, error) {
	if a.geideaClient == nil {
		log.Printf("[GEIDEA] CheckStatus failed: terminal is not configured")
		return nil, fmt.Errorf("geidea terminal is not configured")
	}
	cfg := a.geideaClient.Config()
	if cfg != nil && cfg.Enabled != nil && !*cfg.Enabled {
		log.Printf("[GEIDEA] CheckStatus skipped: payments disabled on this device")
		return nil, fmt.Errorf("geidea payments are disabled on this device")
	}
	started := time.Now()
	res, err := a.geideaClient.ProbeConnection(a.ctx)
	if err != nil {
		if cfg != nil {
			log.Printf("[GEIDEA] CheckStatus failed in %v (mode=%s, ip=%s:%s, com=%s, baud=%d): %v",
				time.Since(started).Round(time.Millisecond), cfg.Mode, cfg.IP, cfg.Port, cfg.SerialPort, cfg.BaudRate, err)
		} else {
			log.Printf("[GEIDEA] CheckStatus failed in %v: %v", time.Since(started).Round(time.Millisecond), err)
		}
		return nil, err
	}
	log.Printf("[GEIDEA] CheckStatus OK in %v: msg=%q tid=%q mid=%q",
		time.Since(started).Round(time.Millisecond), res.Message, res.TerminalID, res.MerchantID)
	return res, nil
}

// GeideaListSerialPorts returns active host COM/USB serial ports (USB-CDC ports listed first).
func (a *App) GeideaListSerialPorts() ([]geidea.SerialPortInfo, error) {
	ports, err := geidea.ListSerialPorts()
	if err != nil {
		log.Printf("[GEIDEA] ListSerialPorts failed: %v", err)
		return nil, err
	}
	log.Printf("[GEIDEA] ListSerialPorts found %d port(s)", len(ports))
	return ports, nil
}

// GeideaAutoDetect scans active USB/Serial COM ports and baud rates to automatically find
// and configure a connected Geidea terminal.
func (a *App) GeideaAutoDetect() (*geidea.AutoDetectResult, error) {
	started := time.Now()
	ctx := a.ctx
	if ctx == nil {
		ctx = context.Background()
	}
	res := geidea.AutoDetectSerial(ctx)
	if res.Found {
		enabled := true
		cfg := geidea.TerminalConfig{
			Enabled:        &enabled,
			Mode:           "serial",
			SerialPort:     res.SerialPort,
			BaudRate:       res.BaudRate,
			TimeoutSeconds: 120,
		}
		if a.geideaClient == nil {
			a.geideaClient = geidea.NewClient(cfg)
		} else {
			a.geideaClient.UpdateConfig(cfg)
		}
		log.Printf("[GEIDEA] AutoDetect succeeded in %v: com=%s, baud=%d, tid=%q, mid=%q",
			time.Since(started).Round(time.Millisecond), res.SerialPort, res.BaudRate, res.TerminalID, res.MerchantID)
	} else {
		log.Printf("[GEIDEA] AutoDetect found no terminal in %v: %s (ports=%d, attempts=%d)",
			time.Since(started).Round(time.Millisecond), res.Message, len(res.PortsScanned), len(res.Attempts))
		for _, att := range res.Attempts {
			log.Printf("[GEIDEA] AutoDetect attempt com=%s baud=%d -> %s", att.Port, att.BaudRate, att.Error)
		}
	}
	return res, nil
}

// GeideaPurchase initiates a card purchase with live status event streaming to the frontend.
func (a *App) GeideaPurchase(req geidea.PurchaseRequest) (*geidea.TransactionResult, error) {
	if a.geideaClient == nil {
		return nil, fmt.Errorf("geidea terminal is not configured")
	}
	return a.geideaClient.Purchase(a.ctx, req, func(event geidea.TerminalStatusEvent) {
		if a.ctx != nil {
			runtime.EventsEmit(a.ctx, "geidea:status", event)
		}
	})
}

// GeideaRefund initiates a refund using original transaction RRN.
func (a *App) GeideaRefund(req geidea.RefundRequest) (*geidea.TransactionResult, error) {
	if a.geideaClient == nil {
		return nil, fmt.Errorf("geidea terminal is not configured")
	}
	return a.geideaClient.Refund(a.ctx, req, func(event geidea.TerminalStatusEvent) {
		if a.ctx != nil {
			runtime.EventsEmit(a.ctx, "geidea:status", event)
		}
	})
}

// GeideaReconcile triggers End of Day settlement and reconciliation with SAMA.
func (a *App) GeideaReconcile() (*geidea.ReconciliationResult, error) {
	if a.geideaClient == nil {
		return nil, fmt.Errorf("geidea terminal is not configured")
	}
	return a.geideaClient.Reconcile(a.ctx, func(event geidea.TerminalStatusEvent) {
		if a.ctx != nil {
			runtime.EventsEmit(a.ctx, "geidea:status", event)
		}
	})
}

// GeideaCancel sends the abort signal to cancel an in-flight transaction.
func (a *App) GeideaCancel() error {
	if a.geideaClient == nil {
		return fmt.Errorf("geidea terminal is not configured")
	}
	return a.geideaClient.Cancel(a.ctx)
}

// GeideaRepeatLast queries the terminal for the last transaction result.
func (a *App) GeideaRepeatLast() (*geidea.TransactionResult, error) {
	if a.geideaClient == nil {
		return nil, fmt.Errorf("geidea terminal is not configured")
	}
	return a.geideaClient.RepeatLast(a.ctx)
}

// StartGeideaPayment initiates the payment through Wails runtime with status streaming (backward-compatible).
func (a *App) StartGeideaPayment(terminalID int, amount float64, ecrRef string) (string, error) {
	if a.geideaClient == nil {
		a.geideaClient = geidea.NewClient(geidea.TerminalConfig{
			Mode: "network",
			IP:   "127.0.0.1",
			Port: "80",
		})
	}
	res, err := a.GeideaPurchase(geidea.PurchaseRequest{
		Amount:        amount,
		InvoiceNumber: ecrRef,
	})
	if err != nil {
		return "", err
	}
	resJSON, err := json.Marshal(res)
	if err != nil {
		return "", err
	}
	return string(resJSON), nil
}

// PrintMadaReceipt builds an ESC/POS formatted mada transaction receipt and sends it to the printer.
func (a *App) PrintMadaReceipt(data printing.MadaReceiptData, cfg printing.PrinterConfig) error {
	rawBytes := printing.BuildMadaReceipt(data)
	return printing.Print(cfg, rawBytes)
}
