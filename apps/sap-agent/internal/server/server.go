package server

import (
	"bytes"
	"context"
	"database/sql"
	"embed"
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"os"
	"runtime/debug"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/NasTecSol/nembus-core/middleware"
	legacyconfig "github.com/NasTecSol/nembus-sap-agent/config"
	"github.com/NasTecSol/nembus-sap-agent/internal/config"
	"github.com/NasTecSol/nembus-sap-agent/internal/db"
	"github.com/NasTecSol/nembus-sap-agent/internal/discovery"
	"github.com/NasTecSol/nembus-sap-agent/internal/etl"
	"github.com/NasTecSol/nembus-sap-agent/internal/etl/extractors"
	"github.com/NasTecSol/nembus-sap-agent/internal/nembus"
	"github.com/NasTecSol/nembus-sap-agent/internal/pipeline"
	"github.com/NasTecSol/nembus-sap-agent/internal/reconciliation"
	"github.com/NasTecSol/nembus-sap-agent/internal/sap"
	"github.com/NasTecSol/nembus-sap-agent/internal/transport"
	"github.com/NasTecSol/nembus-sap-agent/internal/tray"
	"github.com/NasTecSol/nembus-sap-agent/internal/updater"
	"github.com/NasTecSol/nembus-sap/contracts"
	"github.com/NasTecSol/nembus-sap/mappings"
	"github.com/NasTecSol/nembus-sap/schema"
	"github.com/kardianos/service"
)

type Server struct {
	cfg                  *config.AgentConfig
	engine               *etl.Engine
	sqlite               *db.SQLiteStore
	mssql                *db.MSSQLClient
	cloudClient          *transport.CloudClient
	upstreamSync         *pipeline.UpstreamSync
	upstreamMu           sync.Mutex
	downstreamMu         sync.Mutex
	autoStateMu          sync.RWMutex
	statusMu             sync.RWMutex
	downstreamAutoActive bool
	upstreamAutoActive   bool
	lastDownstreamStats  *etl.DownstreamStats
	lastDownstreamTime   *time.Time
	lastDownstreamErr    string
	lastReconcileReport  *contracts.ReconciliationReport
	pgPool               *pgxpool.Pool
	router               *gin.Engine
	httpServer           *http.Server
	uiFS                 embed.FS
	stopCtx              context.Context
	stopCancel           context.CancelFunc
}

func (s *Server) isDownstreamAutoActive() bool {
	s.autoStateMu.RLock()
	defer s.autoStateMu.RUnlock()
	return s.downstreamAutoActive
}

func (s *Server) setDownstreamAutoActive(active bool) {
	s.autoStateMu.Lock()
	defer s.autoStateMu.Unlock()
	s.downstreamAutoActive = active
}

func (s *Server) isUpstreamAutoActive() bool {
	s.autoStateMu.RLock()
	defer s.autoStateMu.RUnlock()
	return s.upstreamAutoActive
}

func (s *Server) setUpstreamAutoActive(active bool) {
	s.autoStateMu.Lock()
	defer s.autoStateMu.Unlock()
	s.upstreamAutoActive = active
}

func NewServer(cfg *config.AgentConfig, engine *etl.Engine, sqlite *db.SQLiteStore, mssql *db.MSSQLClient, cloudClient *transport.CloudClient, uiFS embed.FS) *Server {
	gin.SetMode(gin.ReleaseMode)
	r := gin.New()
	r.Use(gin.Recovery())
	r.Use(middleware.OTelGinMiddleware("nembus-sap-agent"))

	stopCtx, stopCancel := context.WithCancel(context.Background())
	s := &Server{
		cfg:                  cfg,
		engine:               engine,
		sqlite:               sqlite,
		mssql:                mssql,
		cloudClient:          cloudClient,
		downstreamAutoActive: cfg != nil && cfg.OnboardingCompleted && cfg.DownstreamAutoActive,
		upstreamAutoActive:   cfg != nil && cfg.OnboardingCompleted && cfg.UpstreamAutoActive,
		router:               r,
		uiFS:                 uiFS,
		stopCtx:              stopCtx,
		stopCancel:           stopCancel,
	}

	s.setupRoutes()
	return s
}

func (s *Server) setupRoutes() {
	// 1. Static embedded UI
	s.router.GET("/", func(c *gin.Context) {
		data, err := s.uiFS.ReadFile("index.html")
		if err != nil {
			c.String(http.StatusInternalServerError, "Failed to load index.html: %v", err)
			return
		}
		c.Data(http.StatusOK, "text/html; charset=utf-8", data)
	})
	s.router.GET("/style.css", func(c *gin.Context) {
		data, _ := s.uiFS.ReadFile("style.css")
		c.Data(http.StatusOK, "text/css; charset=utf-8", data)
	})
	s.router.GET("/app.js", func(c *gin.Context) {
		data, _ := s.uiFS.ReadFile("app.js")
		c.Data(http.StatusOK, "application/javascript; charset=utf-8", data)
	})

	// 2. WebSocket Route
	s.router.GET("/ws", s.handleWebSocket)

	// 3. REST API Routes
	api := s.router.Group("/api/v1")
	{
		// Config
		api.GET("/config", s.handleGetConfig)
		api.POST("/config", s.handleSaveConfig)

		// Onboarding Wizard & Security Layer
		api.GET("/onboarding/status", s.handleGetOnboardingStatus)
		api.POST("/onboarding/tenants", s.handleOnboardingTenants)
		api.POST("/onboarding/sap-entities", s.handleOnboardingSAPEntities)
		api.POST("/onboarding/login", s.handleOnboardingLogin)
		api.POST("/onboarding/complete", s.handleOnboardingComplete)
		api.POST("/onboarding/change-store", s.handleOnboardingChangeStore)
		api.POST("/onboarding/reset/clean", s.handleCleanReset)
		api.POST("/onboarding/reset/hard", s.handleHardReset)
		api.GET("/sap/price-lists", s.handleGetSAPPriceLists)

		// Connection & Schema Discovery
		api.POST("/test-connection/mssql", s.handleTestMSSQL)
		api.POST("/test-connection/cloud", s.handleTestCloud)
		api.POST("/discovery", s.handleDiscovery)
		api.GET("/domains", s.handleGetDomains)

		// Upstream & Downstream Sync Management
		api.GET("/sync/status", s.handleGetSyncStatus)
		api.GET("/operations/dashboard", s.handleOperationsDashboard)
		api.POST("/sync/downstream/run", s.handleRunDownstreamSync)
		api.POST("/sync/upstream/run", s.handleRunUpstreamSync)
		api.GET("/sync/upstream/outbox", s.handleGetUpstreamOutbox)
		api.GET("/sync/upstream/quarantine", s.handleGetUpstreamQuarantine)
		api.POST("/sync/upstream/quarantine/retry", s.handleRetryUpstreamQuarantine)

		// Migration Control (ETL)
		api.POST("/migration/start", s.handleStartMigration)
		api.POST("/migration/cancel", s.handleCancelMigration)
		api.GET("/migration/status", s.handleGetMigrationStatus)

		// Reconciliation & Audit
		api.POST("/reconciliation", s.handleReconciliation)

		// History, Logs & Diagnostics
		api.GET("/history", s.handleGetHistory)
		api.GET("/logs", s.handleGetLogs)
		api.GET("/diagnostics", s.handleGetDiagnostics)
		api.GET("/sap/accounts", s.handleGetSAPAccounts)

		// Application Auto-Update
		api.GET("/updates/check", s.handleCheckUpdates)
		api.POST("/updates/apply", s.handleApplyUpdate)
	}
}

// DownstreamMasterDomains defines the core master catalog domains synchronized from SAP to Nembus.
// Note: Opening Inventory is a foundational setup domain migrated once in Migration Studio
// and does not run on the continuous master data loop.
var DownstreamMasterDomains = []contracts.DomainType{
	contracts.DomainUOM,
	contracts.DomainUOMGroups,
	contracts.DomainCategories,
	contracts.DomainBrands,
	contracts.DomainProducts,
	contracts.DomainBarcodes,
	contracts.DomainPriceLists,
	contracts.DomainInventory,
}

func (s *Server) Start(port int) error {
	go s.startDownstreamScheduler()
	go s.startUpstreamScheduler()
	go s.startReconciliationScheduler()
	addr := fmt.Sprintf("127.0.0.1:%d", port)
	s.httpServer = &http.Server{
		Addr:    addr,
		Handler: s.router,
	}
	err := s.httpServer.ListenAndServe()
	if err == http.ErrServerClosed {
		return nil
	}
	return err
}

// Shutdown gracefully stops schedulers, closes DB/SAP pools, and closes the HTTP listener.
func (s *Server) Shutdown(ctx context.Context) error {
	if s.stopCancel != nil {
		s.stopCancel()
	}
	s.upstreamMu.Lock()
	if s.upstreamSync != nil {
		_ = s.upstreamSync.Close()
		s.upstreamSync = nil
	}
	s.upstreamMu.Unlock()
	if s.pgPool != nil {
		s.pgPool.Close()
		s.pgPool = nil
	}
	if s.httpServer == nil {
		return nil
	}
	shutdownCtx, cancel := context.WithTimeout(ctx, 3*time.Second)
	defer cancel()
	return s.httpServer.Shutdown(shutdownCtx)
}

// nextScheduledRunTime returns the next start-to-start run time (runStart + interval),
// or now if the run itself took longer than interval.
func nextScheduledRunTime(runStart, now time.Time, interval time.Duration) time.Time {
	next := runStart.Add(interval)
	if next.Before(now) {
		return now
	}
	return next
}

func (s *Server) sleepOrStop(d time.Duration) bool {
	if s.stopCtx == nil {
		time.Sleep(d)
		return true
	}
	t := time.NewTimer(d)
	defer t.Stop()
	select {
	case <-s.stopCtx.Done():
		return false
	case <-t.C:
		return true
	}
}

func (s *Server) runPeriodicScheduler(defaultIntervalSec int, getInterval func(*config.AgentConfig) int, isActive func() bool, run func(interval int)) {
	var nextRunAt time.Time
	for {
		if s.stopCtx != nil && s.stopCtx.Err() != nil {
			return
		}
		cfg := config.Get()
		if !cfg.OnboardingCompleted || !isActive() {
			nextRunAt = time.Time{}
			if !s.sleepOrStop(2 * time.Second) {
				return
			}
			continue
		}

		intervalSec := getInterval(cfg)
		if intervalSec <= 0 {
			intervalSec = defaultIntervalSec
		}
		interval := time.Duration(intervalSec) * time.Second
		if nextRunAt.IsZero() {
			nextRunAt = time.Now().Add(interval)
		}

		for time.Now().Before(nextRunAt) {
			remaining := time.Until(nextRunAt)
			if remaining > 2*time.Second {
				remaining = 2 * time.Second
			}
			if !s.sleepOrStop(remaining) {
				return
			}
			if !config.Get().OnboardingCompleted || !isActive() {
				nextRunAt = time.Time{}
				break
			}
		}

		cfg = config.Get()
		if !cfg.OnboardingCompleted || !isActive() || nextRunAt.IsZero() {
			continue
		}

		runStart := time.Now()
		if cfg.MSSQL.Host != "" && cfg.Cloud.BaseURL != "" {
			func() {
				defer func() {
					if r := recover(); r != nil {
						log.Printf("[SAP-AGENT] Recovered panic in periodic scheduler: %v\n%s", r, string(debug.Stack()))
					}
				}()
				run(intervalSec)
			}()
		}

		intervalSec = getInterval(config.Get())
		if intervalSec <= 0 {
			intervalSec = defaultIntervalSec
		}
		nextRunAt = nextScheduledRunTime(runStart, time.Now(), time.Duration(intervalSec)*time.Second)
	}
}

const (
	downstreamCycleTimeout = 5 * time.Minute
	upstreamCycleTimeout   = 3 * time.Minute
)

func (s *Server) startDownstreamScheduler() {
	s.runPeriodicScheduler(
		300,
		func(c *config.AgentConfig) int { return c.DownstreamIntervalSec },
		s.isDownstreamAutoActive,
		func(interval int) {
			baseCtx := s.stopCtx
			if baseCtx == nil {
				baseCtx = context.Background()
			}
			ctx, cancel := context.WithTimeout(baseCtx, downstreamCycleTimeout)
			defer cancel()
			if stats, err := s.runDownstreamSync(ctx, DownstreamMasterDomains); err != nil {
				log.Printf("[SAP-AGENT] Scheduled downstream sync notice: %v", err)
			} else if stats != nil && (stats.UOMs+stats.Products+stats.Barcodes+stats.Prices+stats.Inventory+stats.Categories > 0) {
				log.Printf("[SAP-AGENT] Scheduled downstream sync completed (interval: %ds): %d uoms, %d products, %d barcodes, %d prices, %d stock, %d categories in %v",
					interval, stats.UOMs, stats.Products, stats.Barcodes, stats.Prices, stats.Inventory, stats.Categories, stats.Duration)
			}
		},
	)
}

func (s *Server) startUpstreamScheduler() {
	s.runPeriodicScheduler(
		60,
		func(c *config.AgentConfig) int { return c.UpstreamIntervalSec },
		s.isUpstreamAutoActive,
		func(_ int) {
			baseCtx := s.stopCtx
			if baseCtx == nil {
				baseCtx = context.Background()
			}
			ctx, cancel := context.WithTimeout(baseCtx, upstreamCycleTimeout)
			defer cancel()
			stats, err := s.runUpstreamSync(ctx)
			if err != nil {
				log.Printf("[SAP-AGENT] Scheduled upstream sync notice: %v", err)
			} else if stats != nil && (stats.TransactionsPosted+stats.OrdersPosted+stats.ReturnsPosted+stats.TransactionsHeld+stats.OrdersHeld+stats.Errors > 0) {
				log.Printf("[SAP-AGENT] Scheduled upstream sync completed: %d txns, %d orders, %d returns posted, %d held, %d errors, %d quarantined in %v",
					stats.TransactionsPosted, stats.OrdersPosted, stats.ReturnsPosted, stats.TransactionsHeld+stats.OrdersHeld, stats.Errors, stats.Quarantined, stats.Duration.Round(time.Millisecond))
			}
		},
	)
}

func (s *Server) startReconciliationScheduler() {
	s.runPeriodicScheduler(
		3600,
		func(c *config.AgentConfig) int { return c.ReconciliationIntervalSec },
		func() bool { return config.Get().ReconciliationAutoRun },
		func(_ int) {
			ctx := s.stopCtx
			if ctx == nil {
				ctx = context.Background()
			}
			cfg := config.Get()
			mssql, err := db.NewMSSQLClient(cfg.MSSQL)
			if err != nil {
				log.Printf("[SAP-AGENT] Scheduled reconciliation skipped (MSSQL unavailable): %v", err)
				return
			}
			defer mssql.Close()
			cloudClient := transport.NewCloudClient(cfg.Cloud)
			pgPool := s.getPGPool(ctx)
			auditor := reconciliation.NewAuditEngine(mssql, cloudClient, s.sqlite, pgPool)
			report, err := auditor.Reconcile(ctx, "", cfg.Cloud.OrganizationID)
			if err != nil {
				log.Printf("[SAP-AGENT] Scheduled reconciliation error: %v", err)
				return
			}
			s.statusMu.Lock()
			s.lastReconcileReport = report
			s.statusMu.Unlock()
			log.Printf("[SAP-AGENT] Scheduled reconciliation completed: %s", report.AuditSummary)
		},
	)
}

// Handlers

func (s *Server) handleGetConfig(c *gin.Context) {
	c.JSON(http.StatusOK, config.Get().Sanitized())
}

func isUnmaskedSecret(v string) bool {
	return v != "" && v != config.MaskedSecret
}

// applySAPCompanyDB keeps SAPCompanyDB synced with an explicit value or the configured MSSQL database.
func applySAPCompanyDB(current *config.AgentConfig, sapDB, mssqlDB string) {
	if sapDB != "" {
		current.SAPCompanyDB = sapDB
	} else if mssqlDB != "" {
		current.SAPCompanyDB = mssqlDB
	}
}

func (s *Server) ensureOnboardingOrganization(ctx context.Context, cfg *config.AgentConfig, requestedName string) error {
	orgID := max(cfg.Cloud.OrganizationID, 1)
	orgName := strings.TrimSpace(requestedName)
	if orgName == "" && cfg.MSSQL.Host != "" {
		if mssqlClient, err := db.NewMSSQLClient(cfg.MSSQL); err == nil {
			qCtx, cancel := context.WithTimeout(ctx, 6*time.Second)
			orgs := querySAPOrganizations(qCtx, mssqlClient.DB, "")
			cancel()
			mssqlClient.Close()
			for _, o := range orgs {
				if o.ID == orgID && o.Name != "" {
					orgName = o.Name
					break
				}
			}
			if orgName == "" && len(orgs) > 0 && orgs[0].Name != "" {
				orgName = orgs[0].Name
			}
		}
	}
	if orgName == "" {
		orgName = strings.TrimSpace(cfg.SAPCompanyDB)
	}
	if orgName == "" {
		orgName = strings.TrimSpace(cfg.MSSQL.Database)
	}
	if orgName == "" {
		orgName = "SAP Company"
	}

	client := s.cloudClient
	if client == nil {
		client = transport.NewCloudClient(cfg.Cloud)
	} else {
		client.UpdateConfig(cfg.Cloud)
	}

	payload := &contracts.MigrationBatchPayload{
		BatchID:        fmt.Sprintf("onboard-org-%d", time.Now().UnixNano()),
		RunID:          fmt.Sprintf("onboard-%d", time.Now().Unix()),
		OrganizationID: orgID,
		Domain:         contracts.DomainOrganizations,
		SequenceNumber: 1,
		IsLastBatch:    true,
		Timestamp:      time.Now().UTC(),
		Organizations: []mappings.CanonicalOrganization{
			{
				ID:       orgID,
				Code:     fmt.Sprintf("SAP-%d", orgID),
				Name:     orgName,
				IsActive: true,
			},
		},
	}
	_, err := client.SendBatch(ctx, payload)
	return err
}

func (s *Server) handleSaveConfig(c *gin.Context) {
	var req struct {
		config.AgentConfig
		OnboardingCompleted   *bool    `json:"onboarding_completed"`
		SAPCreditCardCode     *int     `json:"sap_credit_card_code"`
		SAPPaymentMethodCode  *int     `json:"sap_payment_method_code"`
		SAPBPAutoCreate       *bool    `json:"sap_bp_auto_create"`
		SAPBPGroupCode        *int     `json:"sap_bp_group_code"`
		SAPBPSeries           *int     `json:"sap_bp_series"`
		SAPBPCurrency         *string  `json:"sap_bp_currency"`
		SAPBPPaymentTermsCode *int     `json:"sap_bp_payment_terms_code"`
		SAPBPCreditLimit      *float64 `json:"sap_bp_credit_limit"`
		SAPBPTaxGroup         *string  `json:"sap_bp_tax_group"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	current := config.Get()
	if req.MSSQL.Host != "" {
		prevPass := current.MSSQL.Password
		current.MSSQL = req.MSSQL
		if !isUnmaskedSecret(req.MSSQL.Password) {
			current.MSSQL.Password = prevPass
		}
	}
	if req.ServiceLayer.URL != "" || req.ServiceLayer.Username != "" || isUnmaskedSecret(req.ServiceLayer.Password) || req.ServiceLayer.CompanyDB != "" {
		if req.ServiceLayer.URL != "" {
			current.ServiceLayer.URL = req.ServiceLayer.URL
		}
		if req.ServiceLayer.CompanyDB != "" {
			current.ServiceLayer.CompanyDB = req.ServiceLayer.CompanyDB
		}
		if req.ServiceLayer.Username != "" {
			current.ServiceLayer.Username = req.ServiceLayer.Username
			if req.SAPUserMapping == "" {
				current.SAPUserMapping = req.ServiceLayer.Username
			}
		}
		if isUnmaskedSecret(req.ServiceLayer.Password) {
			current.ServiceLayer.Password = req.ServiceLayer.Password
			if !isUnmaskedSecret(req.SAPPassword) {
				current.SAPPassword = req.ServiceLayer.Password
			}
		}
		current.ServiceLayer.InsecureSkipSSL = req.ServiceLayer.InsecureSkipSSL
	}
	applySAPCompanyDB(current, req.SAPCompanyDB, req.MSSQL.Database)
	if req.ServiceLayer.CompanyDB == "" && current.ServiceLayer.CompanyDB == "" && current.SAPCompanyDB != "" {
		current.ServiceLayer.CompanyDB = current.SAPCompanyDB
	}
	if req.Cloud.BaseURL != "" {
		prevAPIKey := current.Cloud.APIKey
		prevUpdateKey := current.Cloud.AppUpdateClientKey
		prevDBURL := current.Cloud.DatabaseURL
		current.Cloud = req.Cloud
		if !isUnmaskedSecret(req.Cloud.APIKey) {
			current.Cloud.APIKey = prevAPIKey
		}
		if !isUnmaskedSecret(req.Cloud.AppUpdateClientKey) {
			current.Cloud.AppUpdateClientKey = prevUpdateKey
		}
		if !isUnmaskedSecret(req.Cloud.DatabaseURL) {
			current.Cloud.DatabaseURL = prevDBURL
		}
	}
	if req.BatchSize > 0 {
		current.BatchSize = req.BatchSize
	}
	if req.TenantSlug != "" {
		current.TenantSlug = req.TenantSlug
	}
	if req.TenantName != "" {
		current.TenantName = req.TenantName
	}
	if req.MigratorUser != "" {
		current.MigratorUser = req.MigratorUser
	}
	if isUnmaskedSecret(req.MigratorPassword) {
		current.MigratorPassword = req.MigratorPassword
	}
	if req.MigratorRole != "" {
		current.MigratorRole = req.MigratorRole
	}
	if isUnmaskedSecret(req.MigratorToken) {
		current.MigratorToken = req.MigratorToken
		current.Cloud.APIKey = req.MigratorToken
	}
	if req.DownstreamIntervalSec > 0 {
		current.DownstreamIntervalSec = req.DownstreamIntervalSec
	}
	if req.UpstreamIntervalSec > 0 {
		current.UpstreamIntervalSec = req.UpstreamIntervalSec
	}
	if req.SAPUserMapping != "" {
		current.SAPUserMapping = req.SAPUserMapping
		if current.ServiceLayer.Username == "" {
			current.ServiceLayer.Username = req.SAPUserMapping
		}
	}
	if isUnmaskedSecret(req.SAPPassword) {
		current.SAPPassword = req.SAPPassword
		if current.ServiceLayer.Password == "" {
			current.ServiceLayer.Password = req.SAPPassword
		}
	}
	if req.SAPBranchID > 0 {
		current.SAPBranchID = req.SAPBranchID
	}
	if req.SAPInvoiceSeries > 0 {
		current.SAPInvoiceSeries = req.SAPInvoiceSeries
	}
	if req.SAPCreditMemoSeries > 0 {
		current.SAPCreditMemoSeries = req.SAPCreditMemoSeries
	}
	if req.SAPPaymentSeries > 0 {
		current.SAPPaymentSeries = req.SAPPaymentSeries
	}
	if strings.TrimSpace(req.SAPCashAccount) != "" {
		current.SAPCashAccount = strings.TrimSpace(req.SAPCashAccount)
	}
	if strings.TrimSpace(req.SAPCardAccount) != "" {
		current.SAPCardAccount = strings.TrimSpace(req.SAPCardAccount)
	}
	if strings.TrimSpace(req.SAPBankTransferAccount) != "" {
		current.SAPBankTransferAccount = strings.TrimSpace(req.SAPBankTransferAccount)
	}
	if req.SAPCreditCardCode != nil && *req.SAPCreditCardCode >= 0 {
		current.SAPCreditCardCode = *req.SAPCreditCardCode
	}
	if req.SAPPaymentMethodCode != nil && *req.SAPPaymentMethodCode >= 0 {
		current.SAPPaymentMethodCode = *req.SAPPaymentMethodCode
	}
	if req.SAPBPAutoCreate != nil {
		current.SAPBPAutoCreate = *req.SAPBPAutoCreate
	}
	if req.SAPBPGroupCode != nil && *req.SAPBPGroupCode >= 0 {
		current.SAPBPGroupCode = *req.SAPBPGroupCode
	}
	if req.SAPBPSeries != nil && *req.SAPBPSeries >= 0 {
		current.SAPBPSeries = *req.SAPBPSeries
	}
	if req.SAPBPCurrency != nil {
		current.SAPBPCurrency = strings.TrimSpace(*req.SAPBPCurrency)
	}
	if req.SAPBPPaymentTermsCode != nil && *req.SAPBPPaymentTermsCode >= 0 {
		current.SAPBPPaymentTermsCode = *req.SAPBPPaymentTermsCode
	}
	if req.SAPBPCreditLimit != nil && *req.SAPBPCreditLimit >= 0 {
		current.SAPBPCreditLimit = *req.SAPBPCreditLimit
	}
	if req.SAPBPTaxGroup != nil {
		current.SAPBPTaxGroup = strings.TrimSpace(*req.SAPBPTaxGroup)
	}
	if len(req.SAPPaymentAccounts) > 0 {
		current.SAPPaymentAccounts = req.SAPPaymentAccounts
	}
	if req.NembusStoreID > 0 {
		current.NembusStoreID = req.NembusStoreID
	}
	if req.DefaultPriceListNum > 0 {
		current.DefaultPriceListNum = req.DefaultPriceListNum
	}
	if req.PriceListMappings != nil {
		replaced := make(map[int64]string, len(req.PriceListMappings))
		for k, v := range req.PriceListMappings {
			if normalized := strings.ToLower(strings.TrimSpace(v)); normalized != "" {
				replaced[k] = normalized
			}
		}
		current.PriceListMappings = replaced
	}
	if err := current.ValidatePriceListConfig(); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	if req.DefaultStoreCode != "" {
		current.DefaultStoreCode = req.DefaultStoreCode
	}
	if strings.TrimSpace(req.DefaultCustomerCode) != "" {
		current.DefaultCustomerCode = strings.TrimSpace(req.DefaultCustomerCode)
	}
	if req.OnboardingCompleted != nil {
		current.OnboardingCompleted = *req.OnboardingCompleted
		if !current.OnboardingCompleted {
			s.setDownstreamAutoActive(false)
			s.setUpstreamAutoActive(false)
			current.DownstreamAutoActive = false
			current.UpstreamAutoActive = false
		}
	}

	if err := config.SaveConfig(current); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}

	s.cfg = current
	if s.engine != nil {
		s.engine.UpdateCloudConfig(current.Cloud)
		s.engine.UpdateMSSQLConfig(current.MSSQL)
	}
	if s.cloudClient != nil {
		s.cloudClient.UpdateConfig(current.Cloud)
	}
	s.upstreamMu.Lock()
	if s.upstreamSync != nil {
		_ = s.upstreamSync.Close()
		s.upstreamSync = nil
	}
	s.upstreamMu.Unlock()

	c.JSON(http.StatusOK, gin.H{"success": true, "config": current.Sanitized()})
}

// Onboarding Endpoints

func (s *Server) handleGetOnboardingStatus(c *gin.Context) {
	cfg := config.Get()

	// Check quick connectivity states
	ctx, cancel := context.WithTimeout(c.Request.Context(), 2*time.Second)
	defer cancel()

	mssqlOK := false
	if mssqlClient, err := db.NewMSSQLClient(cfg.MSSQL); err == nil {
		if err := mssqlClient.Ping(ctx); err == nil {
			mssqlOK = true
		}
		mssqlClient.Close()
	}

	cloudClient := transport.NewCloudClient(cfg.Cloud)
	cloudOK, _, _ := cloudClient.PingCloud(ctx)

	c.JSON(http.StatusOK, gin.H{
		"onboarding_completed": cfg.OnboardingCompleted,
		"tenant_slug":          cfg.TenantSlug,
		"tenant_name":          cfg.TenantName,
		"sap_company_db":       cfg.MSSQL.Database,
		"migrator_user":        cfg.MigratorUser,
		"migrator_role":        cfg.MigratorRole,
		"has_migrator_token":   cfg.MigratorToken != "" || cfg.Cloud.APIKey != "",
		"mssql_connected":      mssqlOK,
		"cloud_connected":      cloudOK,
		"config":               cfg.Sanitized(),
	})
}

func (s *Server) handleOnboardingTenants(c *gin.Context) {
	cfg := config.Get().Cloud
	var req struct {
		BaseURL string `json:"base_url"`
	}
	if err := c.ShouldBindJSON(&req); err == nil && req.BaseURL != "" {
		cfg.BaseURL = req.BaseURL
		current := config.Get()
		current.Cloud.BaseURL = req.BaseURL
		_ = config.SaveConfig(current)
		s.cfg = current
		if s.engine != nil {
			s.engine.UpdateCloudConfig(current.Cloud)
		}
		if s.cloudClient != nil {
			s.cloudClient.UpdateConfig(current.Cloud)
		}
	}

	url := fmt.Sprintf("%s/api/tenants/active", cfg.BaseURL)
	httpClient := &http.Client{Timeout: 5 * time.Second}

	httpReq, err := http.NewRequestWithContext(c.Request.Context(), http.MethodGet, url, nil)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"success": false, "error": fmt.Sprintf("invalid cloud URL: %v", err)})
		return
	}
	resp, err := httpClient.Do(httpReq)
	if err != nil {
		c.JSON(http.StatusBadGateway, gin.H{"success": false, "error": fmt.Sprintf("failed to reach cloud server (%s): %v", url, err)})
		return
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		c.JSON(http.StatusBadGateway, gin.H{"success": false, "error": fmt.Sprintf("cloud server returned HTTP %d from %s", resp.StatusCode, url)})
		return
	}

	var data interface{}
	if err := json.NewDecoder(resp.Body).Decode(&data); err != nil {
		c.JSON(http.StatusBadGateway, gin.H{"success": false, "error": fmt.Sprintf("failed to decode cloud tenant response: %v", err)})
		return
	}
	c.JSON(http.StatusOK, gin.H{"success": true, "tenants": data})
}

type sapOrgOption struct {
	ID   int    `json:"id"`
	Name string `json:"name"`
}

type sapStoreOption struct {
	Code   string `json:"code"`
	Name   string `json:"name"`
	Locked string `json:"locked"`
}

type sapPriceListOption struct {
	ListNum  int64   `json:"list_num"`
	Code     string  `json:"code"`
	Name     string  `json:"name"`
	Currency string  `json:"currency"`
	Factor   float64 `json:"factor"`
	IsActive bool    `json:"is_active"`
}

func (s *Server) handleOnboardingSAPEntities(c *gin.Context) {
	cfg := config.Get().MSSQL
	var req config.MSSQLConfig
	if err := c.ShouldBindJSON(&req); err == nil && req.Host != "" {
		cfg = req
	}
	if cfg.Host == "" {
		c.JSON(http.StatusOK, gin.H{"success": false, "error": "MSSQL host is not configured"})
		return
	}

	client, err := db.NewMSSQLClient(cfg)
	if err != nil {
		c.JSON(http.StatusOK, gin.H{"success": false, "error": err.Error()})
		return
	}
	defer client.Close()

	ctx, cancel := context.WithTimeout(c.Request.Context(), 6*time.Second)
	defer cancel()

	orgs := querySAPOrganizations(ctx, client.DB, cfg.Database)
	stores, err := querySAPStores(ctx, client.DB)
	if err != nil {
		c.JSON(http.StatusOK, gin.H{"success": false, "error": err.Error()})
		return
	}
	priceLists := querySAPPriceLists(ctx, client.DB)
	financeAccounts := querySAPFinanceAccounts(ctx, client.DB)
	creditCards := querySAPCreditCards(ctx, client.DB)

	c.JSON(http.StatusOK, gin.H{
		"success":             true,
		"organizations":       orgs,
		"stores":              stores,
		"price_lists":         priceLists,
		"price_list_mappings": config.Get().PriceListMappings,
		"finance_accounts":    financeAccounts,
		"credit_cards":        creditCards,
	})
}

type sapFinanceAccountOption struct {
	AcctCode string `json:"acct_code"`
	AcctName string `json:"acct_name"`
}

type sapCreditCardOption struct {
	CreditCard        int    `json:"credit_card"`
	CardName          string `json:"card_name"`
	AcctCode          string `json:"acct_code"`
	PaymentMethodCode int    `json:"payment_method_code,omitempty"`
}

func (s *Server) handleGetSAPAccounts(c *gin.Context) {
	cfg := config.Get().MSSQL
	if cfg.Host == "" {
		c.JSON(http.StatusOK, gin.H{"success": false, "error": "MSSQL host is not configured"})
		return
	}
	client, err := db.NewMSSQLClient(cfg)
	if err != nil {
		c.JSON(http.StatusOK, gin.H{"success": false, "error": err.Error()})
		return
	}
	defer client.Close()

	ctx, cancel := context.WithTimeout(c.Request.Context(), 6*time.Second)
	defer cancel()

	c.JSON(http.StatusOK, gin.H{
		"success":          true,
		"finance_accounts": querySAPFinanceAccounts(ctx, client.DB),
		"credit_cards":     querySAPCreditCards(ctx, client.DB),
	})
}

func querySAPFinanceAccounts(ctx context.Context, mssqlDB *sql.DB) []sapFinanceAccountOption {
	var accounts []sapFinanceAccountOption
	rows, err := mssqlDB.QueryContext(ctx, `
		SELECT AcctCode, ISNULL(AcctName, '')
		FROM OACT WITH (NOLOCK)
		WHERE Finanse = 'Y'
		  AND ISNULL(Postable, 'Y') = 'Y'
		  AND ISNULL(FrozenFor, 'N') <> 'Y'
		  AND ISNULL(LocManTran, 'N') <> 'Y'
		ORDER BY AcctCode ASC
	`)
	if err != nil {
		return accounts
	}
	defer rows.Close()
	for rows.Next() {
		var code, name string
		if err := rows.Scan(&code, &name); err == nil && strings.TrimSpace(code) != "" {
			accounts = append(accounts, sapFinanceAccountOption{
				AcctCode: strings.TrimSpace(code),
				AcctName: strings.TrimSpace(name),
			})
		}
	}
	return accounts
}

func querySAPCreditCards(ctx context.Context, mssqlDB *sql.DB) []sapCreditCardOption {
	var cards []sapCreditCardOption
	rows, err := mssqlDB.QueryContext(ctx, `
		SELECT c.CreditCard, ISNULL(c.CardName, ''), ISNULL(c.AcctCode, ''),
		       ISNULL((SELECT TOP 1 p.CrTypeCode FROM OCRP p WITH (NOLOCK) WHERE p.CreditCard = c.CreditCard ORDER BY p.CrTypeCode ASC), 0)
		FROM OCRC c WITH (NOLOCK)
		ORDER BY c.CreditCard ASC
	`)
	if err != nil {
		return cards
	}
	defer rows.Close()
	for rows.Next() {
		var id, pmCode int
		var name, acct string
		if err := rows.Scan(&id, &name, &acct, &pmCode); err == nil && id > 0 {
			cards = append(cards, sapCreditCardOption{
				CreditCard:        id,
				CardName:          strings.TrimSpace(name),
				AcctCode:          strings.TrimSpace(acct),
				PaymentMethodCode: pmCode,
			})
		}
	}
	return cards
}

func querySAPOrganizations(ctx context.Context, mssqlDB *sql.DB, fallbackName string) []sapOrgOption {
	var orgs []sapOrgOption
	if rows, err := mssqlDB.QueryContext(ctx, schema.QueryBranches); err == nil {
		defer rows.Close()
		for rows.Next() {
			var id int
			var name, disabled string
			if err := rows.Scan(&id, &name, &disabled); err == nil && disabled != "Y" {
				if name == "" {
					name = fmt.Sprintf("Branch %d", id)
				}
				orgs = append(orgs, sapOrgOption{ID: id, Name: name})
			}
		}
	}
	if len(orgs) > 0 {
		return orgs
	}

	var compName string
	_ = mssqlDB.QueryRowContext(ctx, schema.QueryCompanyInfo).Scan(&compName)
	if compName == "" {
		compName = fallbackName
	}
	if compName == "" {
		compName = "SAP Company"
	}
	return []sapOrgOption{{ID: 1, Name: compName}}
}

func querySAPStores(ctx context.Context, mssqlDB *sql.DB) ([]sapStoreOption, error) {
	rows, err := mssqlDB.QueryContext(ctx, schema.QueryStores)
	if err != nil {
		return nil, fmt.Errorf("failed to query OWHS: %w", err)
	}
	defer rows.Close()

	var stores []sapStoreOption
	for rows.Next() {
		var code string
		var whsName, locked, street, city, country, zip sql.NullString
		if err := rows.Scan(&code, &whsName, &locked, &street, &city, &country, &zip); err != nil {
			return nil, fmt.Errorf("failed to scan OWHS: %w", err)
		}
		name := whsName.String
		if name == "" {
			name = code
		}
		stores = append(stores, sapStoreOption{
			Code:   code,
			Name:   name,
			Locked: locked.String,
		})
	}
	return stores, nil
}

func querySAPPriceLists(ctx context.Context, mssqlDB *sql.DB) []sapPriceListOption {
	rows, err := mssqlDB.QueryContext(ctx, schema.QueryPriceLists)
	if err != nil {
		var fbErr error
		rows, fbErr = mssqlDB.QueryContext(ctx, schema.QueryPriceListsFallback)
		if fbErr != nil {
			return nil
		}
	}
	defer rows.Close()

	var lists []sapPriceListOption
	for rows.Next() {
		var listNum, basedOn int64
		var factor float64
		var name, currency, validFor sql.NullString
		if err := rows.Scan(&listNum, &name, &currency, &factor, &basedOn, &validFor); err != nil {
			continue
		}
		code := fmt.Sprintf("PL-%d", listNum)
		displayName := strings.TrimSpace(name.String)
		if displayName == "" {
			displayName = code
		}
		lists = append(lists, sapPriceListOption{
			ListNum:  listNum,
			Code:     code,
			Name:     displayName,
			Currency: strings.TrimSpace(currency.String),
			Factor:   factor,
			IsActive: mappings.SAPBool(validFor.String, true),
		})
	}
	return lists
}

func (s *Server) handleOnboardingLogin(c *gin.Context) {
	var req struct {
		BaseURL        string `json:"base_url"`
		TenantSlug     string `json:"tenant_slug"`
		OrganizationID int    `json:"organization_id"`
		UserLogin      string `json:"user_login"`
		Password       string `json:"password"`
	}

	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid login payload: " + err.Error()})
		return
	}

	if req.UserLogin == "" {
		req.UserLogin = "Migrator"
	}
	if req.Password == "" {
		req.Password = "Migrator"
	}
	if req.OrganizationID <= 0 {
		req.OrganizationID = 1
	}

	baseURL := req.BaseURL
	if baseURL == "" {
		baseURL = config.Get().Cloud.BaseURL
	}

	// Attempt cloud server login
	loginURL := fmt.Sprintf("%s/api/auth/login", baseURL)
	loginPayload, _ := json.Marshal(gin.H{
		"user_login": req.UserLogin,
		"password":   req.Password,
	})

	httpReq, err := http.NewRequestWithContext(c.Request.Context(), http.MethodPost, loginURL, bytes.NewBuffer(loginPayload))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"success": false, "error": fmt.Sprintf("invalid cloud login URL: %v", err)})
		return
	}
	httpClient := &http.Client{Timeout: 6 * time.Second}
	httpReq.Header.Set("Content-Type", "application/json")
	tenantID := req.TenantSlug
	if tenantID == "" {
		tenantID = fmt.Sprintf("%d", req.OrganizationID)
	}
	httpReq.Header.Set("x-tenant-id", tenantID)

	resp, err := httpClient.Do(httpReq)
	if err != nil {
		c.JSON(http.StatusBadGateway, gin.H{"success": false, "error": fmt.Sprintf("cloud authentication unreachable (%s): %v", loginURL, err)})
		return
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		c.JSON(http.StatusUnauthorized, gin.H{"success": false, "error": fmt.Sprintf("cloud authentication rejected with HTTP %d", resp.StatusCode)})
		return
	}

	var token string
	var authResp struct {
		Data  json.RawMessage `json:"data"`
		Token string          `json:"token"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&authResp); err == nil {
		if authResp.Token != "" {
			token = authResp.Token
		} else if len(authResp.Data) > 0 {
			var tokStr string
			if err := json.Unmarshal(authResp.Data, &tokStr); err == nil && tokStr != "" {
				token = tokStr
			} else {
				var tokObj struct {
					Token string `json:"token"`
				}
				if err := json.Unmarshal(authResp.Data, &tokObj); err == nil && tokObj.Token != "" {
					token = tokObj.Token
				}
			}
		}
	}

	if token == "" {
		c.JSON(http.StatusUnauthorized, gin.H{"success": false, "error": "cloud authentication succeeded but returned no access token"})
		return
	}

	// Update in-memory and persisted config
	current := config.Get()
	if req.BaseURL != "" {
		current.Cloud.BaseURL = req.BaseURL
	}
	current.MigratorUser = req.UserLogin
	current.MigratorPassword = req.Password
	current.MigratorRole = "auto-user"
	current.MigratorToken = token
	current.Cloud.APIKey = token
	if req.OrganizationID > 0 {
		current.Cloud.OrganizationID = req.OrganizationID
	}
	if req.TenantSlug != "" {
		current.TenantSlug = req.TenantSlug
	}
	_ = config.SaveConfig(current)
	s.cfg = current
	if s.engine != nil {
		s.engine.UpdateCloudConfig(current.Cloud)
	}
	if s.cloudClient != nil {
		s.cloudClient.UpdateConfig(current.Cloud)
	}

	c.JSON(http.StatusOK, gin.H{
		"success": true,
		"token":   token,
		"user": gin.H{
			"username":        req.UserLogin,
			"role_type":       "auto-user",
			"is_system_user":  true,
			"tenant_slug":     req.TenantSlug,
			"organization_id": req.OrganizationID,
		},
		"message": "Migrator system user authenticated with auto-user role security layer",
	})
}

func (s *Server) handleOnboardingChangeStore(c *gin.Context) {
	var req struct {
		TenantSlug          string `json:"tenant_slug"`
		SAPStoreCode        string `json:"sap_store_code"`
		NembusStoreID       int    `json:"nembus_store_id"`
		DefaultCustomerCode string `json:"default_customer_code"`
		PriceListNum        int64  `json:"default_price_list_num"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"success": false, "error": "Invalid change-store payload: " + err.Error()})
		return
	}
	req.SAPStoreCode = strings.TrimSpace(req.SAPStoreCode)
	req.TenantSlug = strings.TrimSpace(req.TenantSlug)
	if req.SAPStoreCode == "" || req.NembusStoreID <= 0 {
		c.JSON(http.StatusBadRequest, gin.H{"success": false, "error": "sap_store_code and nembus_store_id are required"})
		return
	}

	current := config.Get()
	previous := *current
	if req.TenantSlug != "" {
		current.TenantSlug = req.TenantSlug
	}
	current.DefaultStoreCode = req.SAPStoreCode
	current.NembusStoreID = req.NembusStoreID
	if req.DefaultCustomerCode != "" {
		current.DefaultCustomerCode = strings.TrimSpace(req.DefaultCustomerCode)
	}
	if req.PriceListNum > 0 {
		current.DefaultPriceListNum = req.PriceListNum
	}
	if err := config.SaveConfig(current); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"success": false, "error": "Failed to save store mapping: " + err.Error()})
		return
	}
	s.cfg = current
	if s.engine != nil {
		s.engine.UpdateCloudConfig(current.Cloud)
		s.engine.UpdateMSSQLConfig(current.MSSQL)
	}
	if s.cloudClient != nil {
		s.cloudClient.UpdateConfig(current.Cloud)
	}

	c.JSON(http.StatusOK, gin.H{
		"success": true,
		"message": "Store mapping updated",
		"previous": gin.H{
			"default_store_code": previous.DefaultStoreCode,
			"nembus_store_id":    previous.NembusStoreID,
		},
		"config": current.Sanitized(),
	})
}

func (s *Server) resetLocalOnboardingState(c *gin.Context, hard bool) {
	s.setDownstreamAutoActive(false)
	s.setUpstreamAutoActive(false)

	s.upstreamMu.Lock()
	if s.upstreamSync != nil {
		_ = s.upstreamSync.Close()
		s.upstreamSync = nil
	}
	s.upstreamMu.Unlock()

	if s.sqlite == nil {
		c.JSON(http.StatusInternalServerError, gin.H{"success": false, "error": "Local state store is unavailable"})
		return
	}
	if err := s.sqlite.ClearRuntimeState(c.Request.Context()); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"success": false, "error": "Failed to clear local runtime state: " + err.Error()})
		return
	}

	reset, err := config.ResetToDefaults(true)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"success": false, "error": "Failed to reset local configuration: " + err.Error()})
		return
	}
	s.cfg = reset
	if s.engine != nil {
		s.engine.UpdateCloudConfig(reset.Cloud)
		s.engine.UpdateMSSQLConfig(reset.MSSQL)
	}
	if s.cloudClient != nil {
		s.cloudClient.UpdateConfig(reset.Cloud)
	}

	c.JSON(http.StatusOK, gin.H{
		"success": true,
		"mode":    map[bool]string{true: "hard", false: "clean"}[hard],
		"message": "Local SAP Agent state cleared. Start the onboarding wizard again.",
		"preserved": gin.H{
			"cloud_base_url": reset.Cloud.BaseURL,
		},
		"config": reset.Sanitized(),
	})
}

func (s *Server) handleCleanReset(c *gin.Context) {
	s.resetLocalOnboardingState(c, false)
}

func (s *Server) handleHardReset(c *gin.Context) {
	var req struct {
		Confirmation string `json:"confirmation"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"success": false, "error": "Invalid hard-reset payload"})
		return
	}
	if strings.TrimSpace(req.Confirmation) != "HARD RESET" {
		c.JSON(http.StatusBadRequest, gin.H{"success": false, "error": "confirmation must equal HARD RESET"})
		return
	}
	s.resetLocalOnboardingState(c, true)
}

func (s *Server) handleOnboardingComplete(c *gin.Context) {
	var req struct {
		MSSQL                     config.MSSQLConfig        `json:"mssql"`
		ServiceLayer              config.ServiceLayerConfig `json:"service_layer"`
		Cloud                     config.CloudConfig        `json:"cloud"`
		TenantSlug                string                    `json:"tenant_slug"`
		TenantName                string                    `json:"tenant_name"`
		OrganizationName          string                    `json:"organization_name"`
		SAPCompanyDB              string                    `json:"sap_company_db"`
		MigratorUser              string                    `json:"migrator_user"`
		MigratorPassword          string                    `json:"migrator_password"`
		MigratorRole              string                    `json:"migrator_role"`
		MigratorToken             string                    `json:"migrator_token"`
		SAPUserMapping            string                    `json:"sap_user_mapping"`
		SAPPassword               string                    `json:"sap_password"`
		DownstreamIntervalSec     int                       `json:"downstream_interval_sec"`
		UpstreamIntervalSec       int                       `json:"upstream_interval_sec"`
		ReconciliationIntervalSec int                       `json:"reconciliation_interval_sec"`
		ReconciliationAutoRun     bool                      `json:"reconciliation_auto_run"`
		NembusStoreID             int                       `json:"nembus_store_id"`
		DefaultPriceListNum       int64                     `json:"default_price_list_num"`
		PriceListMappings         map[int64]string          `json:"price_list_mappings"`
		DefaultStoreCode          string                    `json:"default_store_code"`
		DefaultCustomerCode       string                    `json:"default_customer_code"`
		SAPCashAccount            string                    `json:"sap_cash_account"`
		SAPCardAccount            string                    `json:"sap_card_account"`
		SAPBankTransferAccount    string                    `json:"sap_bank_transfer_account"`
		SAPCreditCardCode         int                       `json:"sap_credit_card_code"`
		SAPPaymentMethodCode      int                       `json:"sap_payment_method_code"`
		SAPPaymentAccounts        map[string]string         `json:"sap_payment_accounts"`
		SAPBPAutoCreate           *bool                     `json:"sap_bp_auto_create"`
		SAPBPGroupCode            int                       `json:"sap_bp_group_code"`
		SAPBPSeries               int                       `json:"sap_bp_series"`
		SAPBPCurrency             string                    `json:"sap_bp_currency"`
		SAPBPPaymentTermsCode     int                       `json:"sap_bp_payment_terms_code"`
		SAPBPCreditLimit          float64                   `json:"sap_bp_credit_limit"`
		SAPBPTaxGroup             string                    `json:"sap_bp_tax_group"`
		BatchSize                 int                       `json:"batch_size"`
	}

	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid onboarding completion payload: " + err.Error()})
		return
	}

	current := config.Get()
	if req.MSSQL.Host != "" {
		prevPass := current.MSSQL.Password
		current.MSSQL = req.MSSQL
		if !isUnmaskedSecret(req.MSSQL.Password) {
			current.MSSQL.Password = prevPass
		}
	}
	if req.ServiceLayer.URL != "" || req.ServiceLayer.Username != "" || req.ServiceLayer.Password != "" || req.ServiceLayer.CompanyDB != "" {
		if req.ServiceLayer.URL != "" {
			current.ServiceLayer.URL = req.ServiceLayer.URL
		}
		if req.ServiceLayer.CompanyDB != "" {
			current.ServiceLayer.CompanyDB = req.ServiceLayer.CompanyDB
		}
		if req.ServiceLayer.Username != "" {
			current.ServiceLayer.Username = req.ServiceLayer.Username
			if req.SAPUserMapping == "" {
				current.SAPUserMapping = req.ServiceLayer.Username
			}
		}
		if req.ServiceLayer.Password != "" {
			current.ServiceLayer.Password = req.ServiceLayer.Password
			if req.SAPPassword == "" {
				current.SAPPassword = req.ServiceLayer.Password
			}
		}
		current.ServiceLayer.InsecureSkipSSL = req.ServiceLayer.InsecureSkipSSL
	}
	applySAPCompanyDB(current, req.SAPCompanyDB, req.MSSQL.Database)
	if req.ServiceLayer.CompanyDB == "" && current.ServiceLayer.CompanyDB == "" && current.SAPCompanyDB != "" {
		current.ServiceLayer.CompanyDB = current.SAPCompanyDB
	}
	if req.Cloud.BaseURL != "" {
		prevAPIKey := current.Cloud.APIKey
		prevUpdateKey := current.Cloud.AppUpdateClientKey
		prevDBURL := current.Cloud.DatabaseURL
		current.Cloud = req.Cloud
		if !isUnmaskedSecret(req.Cloud.APIKey) {
			current.Cloud.APIKey = prevAPIKey
		}
		if !isUnmaskedSecret(req.Cloud.AppUpdateClientKey) {
			current.Cloud.AppUpdateClientKey = prevUpdateKey
		}
		if !isUnmaskedSecret(req.Cloud.DatabaseURL) {
			current.Cloud.DatabaseURL = prevDBURL
		}
	}
	if req.TenantSlug != "" {
		current.TenantSlug = req.TenantSlug
	}
	if req.TenantName != "" {
		current.TenantName = req.TenantName
	}
	if req.MigratorUser != "" {
		current.MigratorUser = req.MigratorUser
	}
	if req.MigratorPassword != "" {
		current.MigratorPassword = req.MigratorPassword
	}
	if req.MigratorRole != "" {
		current.MigratorRole = req.MigratorRole
	}
	if req.MigratorToken != "" {
		current.MigratorToken = req.MigratorToken
		current.Cloud.APIKey = req.MigratorToken
	}
	if req.SAPUserMapping != "" {
		current.SAPUserMapping = req.SAPUserMapping
		if current.ServiceLayer.Username == "" {
			current.ServiceLayer.Username = req.SAPUserMapping
		}
	}
	if req.SAPPassword != "" {
		current.SAPPassword = req.SAPPassword
		if current.ServiceLayer.Password == "" {
			current.ServiceLayer.Password = req.SAPPassword
		}
	}
	if req.DownstreamIntervalSec > 0 {
		current.DownstreamIntervalSec = req.DownstreamIntervalSec
	}
	if req.UpstreamIntervalSec > 0 {
		current.UpstreamIntervalSec = req.UpstreamIntervalSec
	}
	if req.ReconciliationIntervalSec > 0 {
		current.ReconciliationIntervalSec = req.ReconciliationIntervalSec
	}
	current.ReconciliationAutoRun = req.ReconciliationAutoRun
	if req.NembusStoreID > 0 {
		current.NembusStoreID = req.NembusStoreID
	}
	if req.DefaultPriceListNum > 0 {
		current.DefaultPriceListNum = req.DefaultPriceListNum
	}
	if req.PriceListMappings != nil {
		replaced := make(map[int64]string, len(req.PriceListMappings))
		for k, v := range req.PriceListMappings {
			if normalized := strings.ToLower(strings.TrimSpace(v)); normalized != "" {
				replaced[k] = normalized
			}
		}
		current.PriceListMappings = replaced
	}
	if err := current.ValidatePriceListConfig(); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	if req.DefaultStoreCode != "" {
		current.DefaultStoreCode = req.DefaultStoreCode
	}
	if strings.TrimSpace(req.DefaultCustomerCode) != "" {
		current.DefaultCustomerCode = strings.TrimSpace(req.DefaultCustomerCode)
	}
	if strings.TrimSpace(req.SAPCashAccount) != "" {
		current.SAPCashAccount = strings.TrimSpace(req.SAPCashAccount)
	}
	if strings.TrimSpace(req.SAPCardAccount) != "" {
		current.SAPCardAccount = strings.TrimSpace(req.SAPCardAccount)
	}
	if strings.TrimSpace(req.SAPBankTransferAccount) != "" {
		current.SAPBankTransferAccount = strings.TrimSpace(req.SAPBankTransferAccount)
	}
	if req.SAPCreditCardCode > 0 {
		current.SAPCreditCardCode = req.SAPCreditCardCode
	}
	if req.SAPPaymentMethodCode > 0 {
		current.SAPPaymentMethodCode = req.SAPPaymentMethodCode
	}
	if len(req.SAPPaymentAccounts) > 0 {
		current.SAPPaymentAccounts = req.SAPPaymentAccounts
	}
	if req.SAPBPAutoCreate != nil {
		current.SAPBPAutoCreate = *req.SAPBPAutoCreate
	}
	if req.SAPBPGroupCode > 0 {
		current.SAPBPGroupCode = req.SAPBPGroupCode
	}
	if req.SAPBPSeries > 0 {
		current.SAPBPSeries = req.SAPBPSeries
	}
	if strings.TrimSpace(req.SAPBPCurrency) != "" {
		current.SAPBPCurrency = strings.TrimSpace(req.SAPBPCurrency)
	}
	if req.SAPBPPaymentTermsCode > 0 {
		current.SAPBPPaymentTermsCode = req.SAPBPPaymentTermsCode
	}
	if req.SAPBPCreditLimit > 0 {
		current.SAPBPCreditLimit = req.SAPBPCreditLimit
	}
	if strings.TrimSpace(req.SAPBPTaxGroup) != "" {
		current.SAPBPTaxGroup = strings.TrimSpace(req.SAPBPTaxGroup)
	}
	if req.BatchSize > 0 {
		current.BatchSize = req.BatchSize
	}

	current.OnboardingCompleted = true

	if err := config.SaveConfig(current); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to save configuration: " + err.Error()})
		return
	}

	s.cfg = current
	if s.engine != nil {
		s.engine.UpdateCloudConfig(current.Cloud)
		s.engine.UpdateMSSQLConfig(current.MSSQL)
	}
	if s.cloudClient != nil {
		s.cloudClient.UpdateConfig(current.Cloud)
	}
	s.upstreamMu.Lock()
	if s.upstreamSync != nil {
		_ = s.upstreamSync.Close()
		s.upstreamSync = nil
	}
	s.upstreamMu.Unlock()

	// Auto-start Downstream and Upstream schedulers immediately upon setup completion.
	s.setDownstreamAutoActive(true)
	s.setUpstreamAutoActive(true)
	current.DownstreamAutoActive = true
	current.UpstreamAutoActive = true
	_ = config.SaveConfig(current)

	if err := s.ensureOnboardingOrganization(c.Request.Context(), current, req.OrganizationName); err != nil {
		log.Printf("[SAP-AGENT] Warning: failed to migrate organization via /api/v1/migration/batch: %v", err)
	}

	// Kick off an immediate non-blocking sync cycle so data starts flowing right away.
	go func() {
		bgCtx := s.stopCtx
		if bgCtx == nil {
			bgCtx = context.Background()
		}
		if _, err := s.runDownstreamSync(bgCtx, DownstreamMasterDomains); err != nil {
			log.Printf("[SAP-AGENT] Initial post-onboarding downstream sync notice: %v", err)
		}
		if _, err := s.runUpstreamSync(bgCtx); err != nil {
			log.Printf("[SAP-AGENT] Initial post-onboarding upstream sync notice: %v", err)
		}
	}()

	log.Printf("[SAP-AGENT] Onboarding completed for tenant '%s'. Downstream and Upstream auto-sync activated.", current.TenantSlug)

	c.JSON(http.StatusOK, gin.H{
		"success": true,
		"message": "Onboarding finalized successfully! Downstream and Upstream synchronization have started automatically.",
		"config":  current.Sanitized(),
	})
}

// Sync & Domain Endpoints

func (s *Server) handleGetDomains(c *gin.Context) {
	domains := []gin.H{
		{"code": "stores", "name": "Stores & Branches", "category": "Master Data", "order": 1, "description": "Branch locations, POS counter definitions, and warehouse associations"},
		{"code": "users", "name": "Users & Cashiers", "category": "Master Data", "order": 2, "description": "System operators, cashier profiles, drawer limits, and security roles"},
		{"code": "uom", "name": "Units of Measure (UoM)", "category": "Master Data", "order": 3, "description": "Base and secondary measurement units (PCS, KG, BOX, PACK)"},
		{"code": "uom_groups", "name": "UoM Groups & Conversions", "category": "Master Data", "order": 4, "description": "Multi-tier conversion hierarchies and packaging templates"},
		{"code": "categories", "name": "Item Groups & Categories", "category": "Master Data", "order": 5, "description": "Hierarchical product classification and tax groups"},
		{"code": "brands", "name": "Product Brands", "category": "Master Data", "order": 6, "description": "Manufacturer brands and vendor brand associations"},
		{"code": "products", "name": "Item Catalog / Products", "category": "Master Data", "order": 7, "description": "Master SKU catalog, valuation methods, dimensions, and descriptions"},
		{"code": "barcodes", "name": "Product Barcodes", "category": "Master Data", "order": 8, "description": "Primary EAN/UPC barcodes, packaging barcodes, and weighted scale prefixes"},
		{"code": "price_lists", "name": "Price Lists & Base Pricing", "category": "Pricing & Inventory", "order": 9, "description": "Wholesale, Retail, Promotion, and Branch-specific price tiers"},
		{"code": "inventory", "name": "Opening Inventory Balances", "category": "Pricing & Inventory", "order": 10, "description": "Stock levels per warehouse, bin locations, and inventory valuation"},
		{"code": "payment_terms", "name": "Payment Terms", "category": "Master Data", "order": 11, "description": "Credit terms, cash discount days, and installment schedules"},
		{"code": "partners", "name": "Business Partners (Customers/Vendors)", "category": "Master Data", "order": 12, "description": "Customer profiles, VAT registration, credit limits, and contact persons"},
		{"code": "bp_addresses", "name": "Partner Addresses & Shipto", "category": "Master Data", "order": 13, "description": "Bill-to, Ship-to, and delivery coordinates"},
		{"code": "purchase_orders", "name": "Purchase Orders (PO)", "category": "Documents & Transactions", "order": 14, "description": "Open & historical purchase orders and line items"},
		{"code": "goods_receipt_notes", "name": "Goods Receipt PO (GRPO)", "category": "Documents & Transactions", "order": 15, "description": "Inventory intake receipts and landed cost allocations"},
		{"code": "outgoing_payments", "name": "Outgoing Payments (Vendor)", "category": "Documents & Transactions", "order": 16, "description": "Vendor settlements, cash disbursements, and bank transfers"},
		{"code": "sales_orders", "name": "Sales Orders", "category": "Documents & Transactions", "order": 17, "description": "Customer quotes, sales orders, and fulfillment statuses"},
		{"code": "invoices", "name": "A/R Sales Invoices", "category": "Documents & Transactions", "order": 18, "description": "Historical sales invoices with line-item tax and discounts"},
		{"code": "sales_returns", "name": "Sales Credit Memos / Returns", "category": "Documents & Transactions", "order": 19, "description": "POS returns, RMA records, and credit notes"},
		{"code": "transfer_requests", "name": "Inventory Transfer Requests", "category": "Pricing & Inventory", "order": 20, "description": "Inter-branch transfer requests and transit tracking"},
		{"code": "stock_movements", "name": "Stock Movement Ledger", "category": "Pricing & Inventory", "order": 21, "description": "Item transaction ledger, goods issues, and adjustment entries"},
		{"code": "incoming_payments", "name": "Incoming Payments (POS/AR)", "category": "Documents & Transactions", "order": 22, "description": "Customer payments, cash, card, and credit settlements"},
	}

	c.JSON(http.StatusOK, gin.H{"domains": domains, "total": len(domains)})
}

func (s *Server) handleGetSyncStatus(c *gin.Context) {
	c.JSON(http.StatusOK, s.buildSyncStatusSnapshot(c))
}

func (s *Server) buildSyncStatusSnapshot(c *gin.Context) gin.H {
	cfg := config.Get()

	posted, held, errors, lastFlush, _ := s.sqlite.GetUpstreamStats(c.Request.Context())
	var lastFlushStr *string
	if lastFlush != nil {
		formatted := lastFlush.Format(time.RFC3339)
		lastFlushStr = &formatted
	}

	s.statusMu.RLock()
	lastDownstreamErr := s.lastDownstreamErr
	lastDownstreamTime := s.lastDownstreamTime
	lastDownstreamStats := s.lastDownstreamStats
	lastReconcileReport := s.lastReconcileReport
	s.statusMu.RUnlock()

	downstreamStatus := "standby"
	downstreamErrors := 0
	if s.isDownstreamAutoActive() {
		downstreamStatus = "active"
		if lastDownstreamErr != "" {
			downstreamStatus = "warning"
			downstreamErrors = 1
		}
	}

	upstreamStatus := "standby"
	if s.isUpstreamAutoActive() {
		upstreamStatus = "active"
	}

	var lastDownstreamTimeStr *string
	if lastDownstreamTime != nil {
		formatted := lastDownstreamTime.Format(time.RFC3339)
		lastDownstreamTimeStr = &formatted
	}

	syncedProducts := 0
	syncedPrices := 0
	syncedBarcodes := 0
	syncedCategories := 0
	syncedUOMs := 0
	syncedInventory := 0
	if lastDownstreamStats != nil {
		syncedProducts = lastDownstreamStats.Products
		syncedPrices = lastDownstreamStats.Prices
		syncedBarcodes = lastDownstreamStats.Barcodes
		syncedCategories = lastDownstreamStats.Categories
		syncedUOMs = lastDownstreamStats.UOMs
		syncedInventory = lastDownstreamStats.Inventory
	}

	reconcileStatus := "not_run"
	var reconcileScore *string
	var reconcileTime *string
	if lastReconcileReport != nil {
		if lastReconcileReport.FailedDomains == 0 {
			reconcileStatus = "matched"
		} else {
			reconcileStatus = "mismatch"
		}
		if lastReconcileReport.TotalDomains > 0 {
			pct := fmt.Sprintf("%.1f%%", float64(lastReconcileReport.PassedDomains)*100.0/float64(lastReconcileReport.TotalDomains))
			reconcileScore = &pct
		}
		ts := lastReconcileReport.GeneratedAt.Format(time.RFC3339)
		reconcileTime = &ts
	}

	// Compute sync state
	return gin.H{
		"downstream": gin.H{
			"status":            downstreamStatus,
			"interval_seconds":  cfg.DownstreamIntervalSec,
			"last_sync_time":    lastDownstreamTimeStr,
			"synced_products":   syncedProducts,
			"synced_prices":     syncedPrices,
			"synced_barcodes":   syncedBarcodes,
			"synced_categories": syncedCategories,
			"synced_uoms":       syncedUOMs,
			"synced_inventory":  syncedInventory,
			"errors_count":      downstreamErrors,
			"next_sync_seconds": cfg.DownstreamIntervalSec,
		},
		"upstream": gin.H{
			"status":            upstreamStatus,
			"interval_seconds":  cfg.UpstreamIntervalSec,
			"last_sync_time":    lastFlushStr,
			"posted_invoices":   posted,
			"posted_payments":   posted,
			"pending_outbox":    held,
			"errors_count":      errors,
			"next_sync_seconds": cfg.UpstreamIntervalSec,
		},
		"reconciliation": gin.H{
			"auto_run":          cfg.ReconciliationAutoRun,
			"interval_seconds":  cfg.ReconciliationIntervalSec,
			"last_audit_score":  reconcileScore,
			"last_audit_status": reconcileStatus,
			"last_audit_time":   reconcileTime,
		},
	}
}

func (s *Server) handleOperationsDashboard(c *gin.Context) {
	cfg := config.Get()

	mssqlHealth := "unconfigured"
	if cfg.MSSQL.Host != "" {
		mssqlHealth = "unreachable"
		ctx, cancel := context.WithTimeout(c.Request.Context(), 3*time.Second)
		client, err := db.NewMSSQLClient(cfg.MSSQL)
		if err == nil {
			if err := client.Ping(ctx); err == nil {
				mssqlHealth = "connected"
			}
			client.Close()
		}
		cancel()
	}

	cloudHealth := "unconfigured"
	if cfg.Cloud.BaseURL != "" {
		cloudHealth = "unreachable"
		ctx, cancel := context.WithTimeout(c.Request.Context(), 3*time.Second)
		ok, _, err := transport.NewCloudClient(cfg.Cloud).PingCloud(ctx)
		if err == nil && ok {
			cloudHealth = "connected"
		}
		cancel()
	}

	s.statusMu.RLock()
	reconciliationReport := s.lastReconcileReport
	s.statusMu.RUnlock()

	var reconciliationDomains interface{} = []interface{}{}
	if reconciliationReport != nil {
		reconciliationDomains = reconciliationReport.Domains
	}

	c.JSON(http.StatusOK, gin.H{
		"generated_at": time.Now().UTC(),
		"tenant": gin.H{
			"slug":         cfg.TenantSlug,
			"name":         cfg.TenantName,
			"sap_company":  cfg.SAPCompanyDB,
			"nembus_store": cfg.NembusStoreID,
			"onboarding":   cfg.OnboardingCompleted,
		},
		"health": gin.H{
			"mssql":        cfg.MSSQL.Host != "",
			"cloud":        cfg.Cloud.BaseURL != "",
			"mssql_status": mssqlHealth,
			"cloud_status": cloudHealth,
			"agent":        "online",
		},
		"sync": s.buildSyncStatusSnapshot(c),
		"reconciliation": gin.H{
			"report":  reconciliationReport,
			"domains": reconciliationDomains,
		},
	})
}

func (s *Server) handleRunDownstreamSync(c *gin.Context) {
	log.Println("[SAP-AGENT] Manual Downstream Master Data Sync triggered")

	var req struct {
		Domains []contracts.DomainType `json:"domains"`
	}
	_ = c.ShouldBindJSON(&req)

	domains := req.Domains
	if len(domains) == 0 {
		domains = DownstreamMasterDomains
	}

	if cfg := config.Get(); cfg.OnboardingCompleted && !s.isDownstreamAutoActive() {
		s.setDownstreamAutoActive(true)
		cfg.DownstreamAutoActive = true
		_ = config.SaveConfig(cfg)
		log.Println("[SAP-AGENT] Downstream automatic scheduler enabled after manual trigger.")
	}

	stats, err := s.runDownstreamSync(c.Request.Context(), domains)
	if err != nil {
		log.Printf("[SAP-AGENT] Manual downstream sync notice: %v", err)
		c.JSON(http.StatusOK, gin.H{
			"success": false,
			"message": fmt.Sprintf("Downstream sync notice: %v", err),
			"stats":   stats,
		})
		return
	}

	summaryMsg := fmt.Sprintf("Downstream sync completed: %d uoms, %d products, %d barcodes, %d prices, %d stock items, %d categories in %v",
		stats.UOMs, stats.Products, stats.Barcodes, stats.Prices, stats.Inventory, stats.Categories, stats.Duration.Round(time.Millisecond))
	if len(domains) == 1 {
		summaryMsg = fmt.Sprintf("Downstream sync for %s completed in %v", domains[0], stats.Duration.Round(time.Millisecond))
	}
	log.Printf("[SAP-AGENT] Manual %s", summaryMsg)

	c.JSON(http.StatusOK, gin.H{
		"success":   true,
		"message":   summaryMsg,
		"stats":     stats,
		"timestamp": time.Now().Format(time.RFC3339),
	})
}

func (s *Server) handleGetUpstreamOutbox(c *gin.Context) {
	if s.sqlite == nil {
		c.JSON(http.StatusOK, gin.H{"success": true, "dispatches": []interface{}{}})
		return
	}
	dispatches, err := s.sqlite.GetUpstreamDispatches(c.Request.Context(), 50)
	if err != nil {
		c.JSON(http.StatusOK, gin.H{"success": false, "error": err.Error(), "dispatches": []interface{}{}})
		return
	}
	c.JSON(http.StatusOK, gin.H{"success": true, "dispatches": dispatches})
}

func (s *Server) handleGetUpstreamQuarantine(c *gin.Context) {
	if s.sqlite == nil {
		c.JSON(http.StatusOK, gin.H{"success": true, "items": []interface{}{}})
		return
	}
	quarantinedOnly := c.DefaultQuery("all", "false") != "true"
	items, err := s.sqlite.ListUpstreamRetries(c.Request.Context(), quarantinedOnly)
	if err != nil {
		c.JSON(http.StatusOK, gin.H{"success": false, "error": err.Error(), "items": []interface{}{}})
		return
	}
	c.JSON(http.StatusOK, gin.H{"success": true, "items": items})
}

func (s *Server) handleRetryUpstreamQuarantine(c *gin.Context) {
	var req struct {
		RetryKey string `json:"retry_key"`
	}
	if err := c.ShouldBindJSON(&req); err != nil || strings.TrimSpace(req.RetryKey) == "" {
		c.JSON(http.StatusBadRequest, gin.H{"success": false, "error": "retry_key is required (use '*' to clear all)"})
		return
	}
	key := strings.TrimSpace(req.RetryKey)
	if key == "*" {
		if s.sqlite != nil {
			items, _ := s.sqlite.ListUpstreamRetries(c.Request.Context(), false)
			for _, it := range items {
				_ = s.sqlite.DeleteUpstreamRetry(c.Request.Context(), it.RetryKey)
				s.upstreamMu.Lock()
				if s.upstreamSync != nil {
					s.upstreamSync.ClearRetryKey(it.RetryKey)
				}
				s.upstreamMu.Unlock()
			}
		}
		c.JSON(http.StatusOK, gin.H{"success": true, "message": "All quarantined upstream items cleared for immediate retry"})
		return
	}
	s.upstreamMu.Lock()
	if s.upstreamSync != nil {
		s.upstreamSync.ClearRetryKey(key)
	}
	s.upstreamMu.Unlock()
	if s.sqlite != nil {
		_ = s.sqlite.DeleteUpstreamRetry(c.Request.Context(), key)
	}
	c.JSON(http.StatusOK, gin.H{"success": true, "message": fmt.Sprintf("Cleared quarantine for %s", key)})
}

func (s *Server) handleRunUpstreamSync(c *gin.Context) {
	log.Println("[SAP-AGENT] Manual Upstream Outbox Sync triggered")
	if cfg := config.Get(); cfg.OnboardingCompleted && !s.isUpstreamAutoActive() {
		s.setUpstreamAutoActive(true)
		cfg.UpstreamAutoActive = true
		_ = config.SaveConfig(cfg)
		log.Println("[SAP-AGENT] Upstream automatic scheduler enabled after manual trigger.")
	}
	stats, err := s.runUpstreamSync(c.Request.Context())
	if err != nil {
		log.Printf("[SAP-AGENT] Manual upstream sync notice: %v", err)
		c.JSON(http.StatusOK, gin.H{
			"success": false,
			"message": fmt.Sprintf("Upstream sync notice: %v", err),
			"stats":   stats,
		})
		return
	}
	summaryMsg := fmt.Sprintf("Upstream sync completed: %d transactions posted, %d orders posted, %d returns posted, %d held, %d errors",
		stats.TransactionsPosted, stats.OrdersPosted, stats.ReturnsPosted, stats.TransactionsHeld+stats.OrdersHeld, stats.Errors)
	log.Printf("[SAP-AGENT] Manual %s", summaryMsg)
	c.JSON(http.StatusOK, gin.H{
		"success":   true,
		"message":   summaryMsg,
		"stats":     stats,
		"timestamp": time.Now().Format(time.RFC3339),
	})
}

func (s *Server) buildPipeConfig() *legacyconfig.Config {
	cfg := config.Get()
	slURL := cfg.ServiceLayer.URL
	if slURL == "" && cfg.MSSQL.Host != "" {
		slURL = fmt.Sprintf("https://%s:50000/b1s/v1", cfg.MSSQL.Host)
	}
	if envSL := os.Getenv("SAP_SL_URL"); envSL != "" {
		slURL = envSL
	}

	whCode := cfg.DefaultStoreCode
	if whCode == "" {
		if envWH := os.Getenv("NEMBUS_DEFAULT_WAREHOUSE_CODE"); envWH != "" {
			whCode = envWH
		} else {
			whCode = "01"
		}
	}

	companyDB := cfg.ServiceLayer.CompanyDB
	if companyDB == "" {
		companyDB = cfg.SAPCompanyDB
	}
	if companyDB == "" {
		companyDB = cfg.MSSQL.Database
	}
	if envDB := os.Getenv("SAP_COMPANY_DB"); envDB != "" {
		companyDB = envDB
	}

	username := cfg.ServiceLayer.Username
	if username == "" {
		username = cfg.SAPUserMapping
	}
	if envUser := os.Getenv("SAP_USERNAME"); envUser != "" {
		username = envUser
	}

	password := cfg.ServiceLayer.Password
	if password == "" {
		password = cfg.SAPPassword
	}
	if password == "" {
		password = cfg.MSSQL.Password
	}
	if envPass := os.Getenv("SAP_PASSWORD"); envPass != "" {
		password = envPass
	}

	insecureSSL := cfg.ServiceLayer.InsecureSkipSSL
	if cfg.ServiceLayer.URL == "" {
		insecureSSL = true
	}

	batchSize := cfg.BatchSize
	if batchSize <= 0 {
		batchSize = 100
	}

	priceListID := int32(1)
	if cfg.DefaultPriceListNum > 0 {
		priceListID = int32(cfg.DefaultPriceListNum)
	} else if envPL := os.Getenv("NEMBUS_PRICE_LIST_ID"); envPL != "" {
		if pl, err := strconv.Atoi(envPL); err == nil && pl > 0 {
			priceListID = int32(pl)
		}
	}

	taxCatID := int32(1)
	if envTC := os.Getenv("NEMBUS_TAX_CATEGORY_ID"); envTC != "" {
		if tc, err := strconv.Atoi(envTC); err == nil && tc > 0 {
			taxCatID = int32(tc)
		}
	}

	storeID := int32(cfg.NembusStoreID)
	if storeID <= 0 {
		if envStore := os.Getenv("NEMBUS_STORE_ID"); envStore != "" {
			if id, err := strconv.Atoi(envStore); err == nil && id > 0 {
				storeID = int32(id)
			}
		}
	}
	if storeID <= 0 {
		storeID = 1
	}

	defaultCustomer := strings.TrimSpace(cfg.DefaultCustomerCode)
	if defaultCustomer == "" {
		defaultCustomer = strings.TrimSpace(os.Getenv("NEMBUS_DEFAULT_CUSTOMER_CODE"))
	}

	return &legacyconfig.Config{
		SAPServiceLayerURL:     slURL,
		SAPCompanyDB:           companyDB,
		SAPUsername:            username,
		SAPPassword:            password,
		SAPInsecureSkipSSL:     insecureSSL,
		SAPBranchID:            cfg.SAPBranchID,
		SAPInvoiceSeries:       cfg.SAPInvoiceSeries,
		SAPCreditMemoSeries:    cfg.SAPCreditMemoSeries,
		SAPPaymentSeries:       cfg.SAPPaymentSeries,
		SAPCashAccount:         cfg.SAPCashAccount,
		SAPCardAccount:         cfg.SAPCardAccount,
		SAPBankTransferAccount: cfg.SAPBankTransferAccount,
		SAPCreditCardCode:      cfg.SAPCreditCardCode,
		SAPPaymentMethodCode:   cfg.SAPPaymentMethodCode,
		SAPBPAutoCreate:        cfg.SAPBPAutoCreate,
		SAPBPGroupCode:         cfg.SAPBPGroupCode,
		SAPBPSeries:            cfg.SAPBPSeries,
		SAPBPCurrency:          cfg.SAPBPCurrency,
		SAPBPPaymentTermsCode:  cfg.SAPBPPaymentTermsCode,
		SAPBPCreditLimit:       cfg.SAPBPCreditLimit,
		SAPBPTaxGroup:          cfg.SAPBPTaxGroup,
		SAPPaymentAccounts:     cfg.SAPPaymentAccounts,
		SAPMSSQLEnabled:        true,
		SAPMSSQLHost:           cfg.MSSQL.Host,
		SAPMSSQLPort:           cfg.MSSQL.Port,
		SAPMSSQLDatabase:       cfg.MSSQL.Database,
		SAPMSSQLUser:           cfg.MSSQL.User,
		SAPMSSQLPassword:       cfg.MSSQL.Password,
		NembusOrganizationID:   int32(cfg.Cloud.OrganizationID),
		NembusStoreID:          storeID,
		NembusPriceListID:      priceListID,
		NembusTaxCategoryID:    taxCatID,
		NembusDefaultCustomer:  defaultCustomer,
		NembusDefaultWarehouse: whCode,
		BatchSize:              batchSize,
	}
}

func (s *Server) getPgPool(ctx context.Context) (*pgxpool.Pool, error) {
	if s.pgPool != nil {
		return s.pgPool, nil
	}
	cfg := config.Get()
	dbURL := cfg.Cloud.DatabaseURL
	if dbURL == "" {
		dbURL = os.Getenv("NEMBUS_DB_URL")
	}
	if dbURL == "" {
		return nil, fmt.Errorf("nembus database connection string not configured (cloud.database_url or NEMBUS_DB_URL)")
	}
	pool, err := pgxpool.New(ctx, dbURL)
	if err != nil {
		return nil, fmt.Errorf("failed to connect to nembus postgres database: %w", err)
	}
	s.pgPool = pool
	return s.pgPool, nil
}

func (s *Server) runDownstreamSync(ctx context.Context, domains []contracts.DomainType) (*etl.DownstreamStats, error) {
	cfg := config.Get()
	if !cfg.OnboardingCompleted {
		return nil, fmt.Errorf("onboarding is not completed yet; complete onboarding to start downstream sync")
	}

	if !s.downstreamMu.TryLock() {
		return nil, fmt.Errorf("a downstream sync is currently in progress")
	}
	defer s.downstreamMu.Unlock()

	if cfg.Cloud.BaseURL == "" {
		err := fmt.Errorf("cloud.base_url is not configured")
		s.statusMu.Lock()
		s.lastDownstreamErr = err.Error()
		s.statusMu.Unlock()
		return nil, err
	}

	if s.engine == nil {
		err := fmt.Errorf("ETL engine is not initialized")
		s.statusMu.Lock()
		s.lastDownstreamErr = err.Error()
		s.statusMu.Unlock()
		return nil, err
	}

	stats, err := s.engine.ExecuteDownstreamSync(ctx, domains)
	now := time.Now()
	s.statusMu.Lock()
	s.lastDownstreamTime = &now
	if err != nil {
		s.lastDownstreamErr = err.Error()
		s.statusMu.Unlock()
		return stats, err
	}

	s.lastDownstreamStats = stats
	s.lastDownstreamErr = ""
	s.statusMu.Unlock()
	return stats, nil
}

// RunUpstreamOnce executes a single upstream outbox cycle (used by the unified CLI runner).
func (s *Server) RunUpstreamOnce(ctx context.Context) (*pipeline.UpstreamStats, error) {
	return s.runUpstreamSync(ctx)
}

func (s *Server) runUpstreamSync(ctx context.Context) (*pipeline.UpstreamStats, error) {
	if !config.Get().OnboardingCompleted {
		return nil, fmt.Errorf("onboarding is not completed yet; complete onboarding to start upstream sync")
	}

	s.upstreamMu.Lock()
	defer s.upstreamMu.Unlock()

	if s.upstreamSync == nil {
		pipeCfg := s.buildPipeConfig()
		sapClient, err := sap.NewClient(pipeCfg)
		if err != nil {
			return nil, fmt.Errorf("failed to initialize SAP client for upstream: %w", err)
		}

		var nembusClient pipeline.NembusClient
		if pool, err := s.getPgPool(ctx); err == nil && pool != nil {
			nembusClient = nembus.NewClientWithPool(pipeCfg, pool)
		} else {
			// Use Nembus Cloud REST API + local SQLite outbox (just like Downstream Sync)
			nembusClient = nembus.NewHTTPClient(pipeCfg, s.sqlite)
		}

		syncEngine := pipeline.NewUpstreamSync(pipeCfg, sapClient, nembusClient, s.sqlite)
		syncEngine.SetLogger(func(domain, level, msg string) {
			if s.sqlite != nil {
				s.sqlite.Log(context.Background(), "upstream", domain, level, msg)
			}
			if s.engine != nil {
				s.engine.BroadcastEvent(etl.ProgressEvent{
					Type:      "upstream_step",
					Domain:    contracts.DomainType(domain),
					Message:   msg,
					Timestamp: time.Now(),
				})
			}
		})
		s.upstreamSync = syncEngine
	}

	return s.upstreamSync.ProcessOutbox(ctx)
}

func (s *Server) handleTestMSSQL(c *gin.Context) {
	cfg := config.Get().MSSQL
	var req config.MSSQLConfig
	if err := c.ShouldBindJSON(&req); err == nil && req.Host != "" {
		cfg = req
	}

	client, err := db.NewMSSQLClient(cfg)
	if err != nil {
		c.JSON(http.StatusOK, gin.H{"success": false, "message": err.Error()})
		return
	}
	defer client.Close()

	ctx, cancel := context.WithTimeout(c.Request.Context(), 6*time.Second)
	defer cancel()

	if err := client.Ping(ctx); err != nil {
		c.JSON(http.StatusOK, gin.H{"success": false, "message": err.Error()})
		return
	}

	c.JSON(http.StatusOK, gin.H{"success": true, "message": "SQL Server connection verified."})
}

func (s *Server) handleTestCloud(c *gin.Context) {
	cfg := config.Get().Cloud
	var req config.CloudConfig
	if err := c.ShouldBindJSON(&req); err == nil && req.BaseURL != "" {
		cfg = req
		current := config.Get()
		current.Cloud.BaseURL = req.BaseURL
		if req.DatabaseURL != "" {
			current.Cloud.DatabaseURL = req.DatabaseURL
		}
		if req.TimeoutSeconds > 0 {
			current.Cloud.TimeoutSeconds = req.TimeoutSeconds
		}
		_ = config.SaveConfig(current)
		s.cfg = current
		if s.engine != nil {
			s.engine.UpdateCloudConfig(current.Cloud)
		}
		if s.cloudClient != nil {
			s.cloudClient.UpdateConfig(current.Cloud)
		}
	}

	client := transport.NewCloudClient(cfg)

	ctx, cancel := context.WithTimeout(c.Request.Context(), 5*time.Second)
	defer cancel()

	ok, msg, err := client.PingCloud(ctx)
	if err != nil {
		c.JSON(http.StatusOK, gin.H{"success": false, "message": err.Error()})
		return
	}

	c.JSON(http.StatusOK, gin.H{"success": ok, "message": msg})
}

func (s *Server) handleDiscovery(c *gin.Context) {
	cfg := config.Get().MSSQL
	client, err := db.NewMSSQLClient(cfg)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to connect to MSSQL: " + err.Error()})
		return
	}
	defer client.Close()

	disc := discovery.NewDiscoveryEngine(client)
	ctx, cancel := context.WithTimeout(c.Request.Context(), 30*time.Second)
	defer cancel()

	res, err := disc.Discover(ctx)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}

	c.JSON(http.StatusOK, res)
}

func (s *Server) handleStartMigration(c *gin.Context) {
	if !config.Get().OnboardingCompleted {
		c.JSON(http.StatusBadRequest, gin.H{"success": false, "message": "Please complete the Onboarding Wizard before starting a migration."})
		return
	}

	var req struct {
		Mode     contracts.MigrationMode `json:"mode"`
		Domains  []contracts.DomainType  `json:"domains"`
		BaseURL  string                  `json:"base_url"`
		CloudURL string                  `json:"cloud_url"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	targetURL := req.BaseURL
	if targetURL == "" {
		targetURL = req.CloudURL
	}
	if targetURL != "" {
		current := config.Get()
		current.Cloud.BaseURL = targetURL
		_ = config.SaveConfig(current)
		s.cfg = current
		if s.engine != nil {
			s.engine.UpdateCloudConfig(current.Cloud)
		}
		if s.cloudClient != nil {
			s.cloudClient.UpdateConfig(current.Cloud)
		}
	}

	run, err := s.engine.StartMigration(c.Request.Context(), req.Mode, req.Domains)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"success": false, "message": err.Error()})
		return
	}

	c.JSON(http.StatusOK, gin.H{"success": true, "run_id": run.ID})
}

func (s *Server) handleCancelMigration(c *gin.Context) {
	if err := s.engine.CancelMigration(); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"success": true})
}

func (s *Server) handleGetMigrationStatus(c *gin.Context) {
	run, err := s.sqlite.GetLatestRun(c.Request.Context())
	if err != nil {
		c.JSON(http.StatusOK, gin.H{"active": false})
		return
	}

	isRunning := s.engine != nil && s.engine.IsRunning()
	if run.Status == contracts.StatusRunning && !isRunning {
		// Clean up stale 'running' state left over from a previous agent session
		_ = s.sqlite.UpdateRunStatus(c.Request.Context(), run.ID, contracts.StatusCancelled, "Interrupted by agent restart")
		run.Status = contracts.StatusCancelled
	}

	steps, _ := s.sqlite.GetSteps(c.Request.Context(), run.ID)
	c.JSON(http.StatusOK, gin.H{
		"active": isRunning && run.Status == contracts.StatusRunning,
		"run":    run,
		"steps":  steps,
	})
}

func (s *Server) handleReconciliation(c *gin.Context) {
	cfg := config.Get()
	mssql, err := db.NewMSSQLClient(cfg.MSSQL)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to connect to SAP MSSQL: " + err.Error()})
		return
	}
	defer mssql.Close()

	// Accept explicit run_id; fall back to latest run (handled inside Reconcile)
	runID := c.Query("run_id")

	cloudClient := transport.NewCloudClient(cfg.Cloud)
	pgPool := s.getPGPool(c.Request.Context())
	auditor := reconciliation.NewAuditEngine(mssql, cloudClient, s.sqlite, pgPool)

	report, err := auditor.Reconcile(c.Request.Context(), runID, cfg.Cloud.OrganizationID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	s.statusMu.Lock()
	s.lastReconcileReport = report
	s.statusMu.Unlock()

	c.JSON(http.StatusOK, report)
}

func (s *Server) getPGPool(ctx context.Context) *pgxpool.Pool {
	if s.pgPool != nil {
		return s.pgPool
	}

	dbURL := s.cfg.Cloud.DatabaseURL
	if dbURL == "" {
		dbURL = os.Getenv("DATABASE_URL")
	}
	if dbURL == "" {
		dbURL = os.Getenv("STG_DATABASE_URL")
	}
	if dbURL == "" {
		dbURL = os.Getenv("TARGET_DB_URL")
	}
	if dbURL == "" {
		dbURL = os.Getenv("MASTER_DB_URL")
	}
	if dbURL == "" {
		dbURL = os.Getenv("NEMBUS_DB_URL")
	}
	if dbURL == "" {
		return nil
	}

	pool, err := pgxpool.New(ctx, dbURL)
	if err != nil {
		log.Printf("[SAP-AGENT] Warning: could not connect to PostgreSQL for audit: %v", err)
		return nil
	}
	s.pgPool = pool
	return pool
}

func (s *Server) handleGetHistory(c *gin.Context) {
	runs, err := s.sqlite.GetRuns(c.Request.Context(), 50, 0)
	if err != nil || len(runs) == 0 {
		c.JSON(http.StatusOK, gin.H{"runs": []interface{}{}})
		return
	}
	c.JSON(http.StatusOK, gin.H{"runs": runs})
}

func (s *Server) handleGetLogs(c *gin.Context) {
	runID := c.Query("run_id")
	logs, err := s.sqlite.GetRecentLogs(c.Request.Context(), runID, 100)
	if err != nil {
		c.JSON(http.StatusOK, gin.H{"logs": []interface{}{}})
		return
	}

	c.JSON(http.StatusOK, gin.H{"logs": logs})
}

// TrayStatus returns a concise live health snapshot for the Windows System Tray status bar.
func (s *Server) TrayStatus() tray.StatusSnapshot {
	cfg := config.Get()
	ver := cfg.Version
	if ver == "" {
		ver = "v1.0.0"
	}
	if !cfg.OnboardingCompleted {
		return tray.StatusSnapshot{
			Kind:    tray.StatusStandby,
			Label:   fmt.Sprintf("Status: Setup Required (%s)", ver),
			Tooltip: fmt.Sprintf("Nembus SAP Agent %s — Click Control Panel to complete setup", ver),
		}
	}

	s.statusMu.RLock()
	dsErr := s.lastDownstreamErr
	s.statusMu.RUnlock()

	dsOn := s.isDownstreamAutoActive()
	usOn := s.isUpstreamAutoActive()
	tenant := cfg.TenantSlug
	if tenant == "" {
		tenant = "default"
	}

	if dsErr != "" {
		return tray.StatusSnapshot{
			Kind:    tray.StatusWarning,
			Label:   fmt.Sprintf("Status: Warning (%s) | Tenant: %s", ver, tenant),
			Tooltip: fmt.Sprintf("Nembus SAP Agent %s (%s) — Sync notice: %s", ver, tenant, dsErr),
		}
	}
	if dsOn || usOn {
		return tray.StatusSnapshot{
			Kind:    tray.StatusActive,
			Label:   fmt.Sprintf("Status: Syncing (%s) | Tenant: %s", ver, tenant),
			Tooltip: fmt.Sprintf("Nembus SAP Agent %s (%s) — Downstream=%v Upstream=%v", ver, tenant, dsOn, usOn),
		}
	}
	return tray.StatusSnapshot{
		Kind:    tray.StatusStandby,
		Label:   fmt.Sprintf("Status: Standby (%s) | Tenant: %s", ver, tenant),
		Tooltip: fmt.Sprintf("Nembus SAP Agent %s (%s) — Standby", ver, tenant),
	}
}

func (s *Server) handleGetDiagnostics(c *gin.Context) {
	cfg := config.Get()
	s.statusMu.RLock()
	lastDSErr := s.lastDownstreamErr
	lastDSTime := s.lastDownstreamTime
	lastDSStats := s.lastDownstreamStats
	s.statusMu.RUnlock()

	var logs interface{} = []interface{}{}
	var quarantine interface{} = []interface{}{}
	if s.sqlite != nil {
		if l, err := s.sqlite.GetRecentLogs(c.Request.Context(), "", 100); err == nil {
			logs = l
		}
		if q, err := s.sqlite.ListUpstreamRetries(c.Request.Context(), false); err == nil {
			quarantine = q
		}
	}

	c.JSON(http.StatusOK, gin.H{
		"version":                cfg.Version,
		"config_path":            config.ConfigPath(),
		"sqlite_path":            cfg.SQLitePath,
		"log_path":               config.DefaultLogPath(!service.Interactive()),
		"tenant_slug":            cfg.TenantSlug,
		"onboarding_completed":   cfg.OnboardingCompleted,
		"downstream_auto_active": s.isDownstreamAutoActive(),
		"upstream_auto_active":   s.isUpstreamAutoActive(),
		"last_downstream_time":   lastDSTime,
		"last_downstream_error":  lastDSErr,
		"last_downstream_stats":  lastDSStats,
		"quarantine":             quarantine,
		"recent_logs":            logs,
	})
}

func (s *Server) handleCheckUpdates(c *gin.Context) {
	cfg := config.Get()
	currVer := cfg.Version
	if currVer == "" {
		currVer = "v1.0.0"
	}
	info, err := updater.CheckForUpdate(currVer, cfg.Cloud.BaseURL, cfg.Cloud.AppUpdateClientKey)
	if err != nil {
		c.JSON(http.StatusOK, gin.H{
			"hasUpdate":      false,
			"currentVersion": currVer,
			"error":          err.Error(),
		})
		return
	}
	c.JSON(http.StatusOK, info)
}

func (s *Server) handleApplyUpdate(c *gin.Context) {
	if s.engine != nil && s.engine.IsRunning() {
		c.JSON(http.StatusConflict, gin.H{"error": "cannot apply update while a migration run is in progress"})
		return
	}

	var req struct {
		DownloadURL    string `json:"downloadUrl"`
		ChecksumSHA256 string `json:"checksumSha256"`
	}
	if err := c.ShouldBindJSON(&req); err != nil || req.DownloadURL == "" || req.ChecksumSHA256 == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "downloadUrl and checksumSha256 required"})
		return
	}

	cfg := config.Get()
	currVer := cfg.Version
	if currVer == "" {
		currVer = "v1.0.0"
	}
	info, err := updater.CheckForUpdate(currVer, cfg.Cloud.BaseURL, cfg.Cloud.AppUpdateClientKey)
	if err != nil {
		c.JSON(http.StatusBadGateway, gin.H{"error": fmt.Sprintf("failed to verify update metadata with cloud server: %v", err)})
		return
	}
	if info == nil || !info.HasUpdate || info.DownloadURL != req.DownloadURL || info.ChecksumSHA256 == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "requested update does not match an active verified release"})
		return
	}

	// Trigger async update sequence so HTTP response is returned to client before process restart
	go func() {
		time.Sleep(500 * time.Millisecond)
		err := updater.ApplyUpdateWithHook(
			info.DownloadURL,
			info.ChecksumSHA256,
			cfg.Cloud.AppUpdateClientKey,
			!service.Interactive(),
			"NembusSAPMigrationAgent",
			func() {
				_ = s.Shutdown(context.Background())
				if s.sqlite != nil {
					_ = s.sqlite.Close()
				}
				if s.mssql != nil {
					_ = s.mssql.Close()
				}
			},
		)
		if err != nil {
			log.Printf("[SAP-UPDATER] Failed to apply update: %v", err)
		}
	}()

	c.JSON(http.StatusOK, gin.H{
		"status":  "updating",
		"message": "Update initiated. SAP Agent is downloading binary, verifying checksum, and restarting.",
	})
}

// handleGetSAPPriceLists fetches live SAP OPLN price lists along with the agent's current
// price_list_mappings and default_price_list_num so onboarding can classify each list once.
func (s *Server) handleGetSAPPriceLists(c *gin.Context) {
	cfg := config.Get()
	mssqlClient := s.mssql
	if mssqlClient == nil || mssqlClient.DB == nil {
		if cfg.MSSQL.Host == "" {
			c.JSON(http.StatusBadRequest, gin.H{"error": "SAP MSSQL connection is not configured"})
			return
		}
		var err error
		mssqlClient, err = db.NewMSSQLClient(cfg.MSSQL)
		if err != nil {
			c.JSON(http.StatusBadGateway, gin.H{"error": fmt.Sprintf("failed to connect to SAP MSSQL: %v", err)})
			return
		}
		defer mssqlClient.Close()
	}

	ext := extractors.NewCatalogExtractor(mssqlClient)
	lists, err := ext.ExtractPriceListsWithMappings(c.Request.Context(), cfg.DefaultPriceListNum, cfg.PriceListMappings)
	if err != nil {
		c.JSON(http.StatusBadGateway, gin.H{"error": fmt.Sprintf("failed to read SAP OPLN price lists: %v", err)})
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"price_lists":            lists,
		"price_list_mappings":    cfg.PriceListMappings,
		"default_price_list_num": cfg.DefaultPriceListNum,
	})
}
