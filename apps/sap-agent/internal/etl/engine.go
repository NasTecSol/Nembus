package etl

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"log"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"

	"github.com/NasTecSol/nembus-sap-agent/internal/config"
	"github.com/NasTecSol/nembus-sap-agent/internal/db"
	"github.com/NasTecSol/nembus-sap-agent/internal/etl/extractors"
	"github.com/NasTecSol/nembus-sap-agent/internal/transport"
	"github.com/NasTecSol/nembus-sap/contracts"
	"github.com/NasTecSol/nembus-sap/mappings"
	"github.com/NasTecSol/nembus-sap/schema"
)

// defaultDomainOrder is the canonical ordering of all migration domains.
// Dependencies flow top-to-bottom (stores before inventory, categories before
// products, payment_terms before partners, sales_returns/transfer_requests
// before stock_movements so movement reference_id can resolve, etc.)
var defaultDomainOrder = []contracts.DomainType{
	contracts.DomainStores,
	contracts.DomainUsers,
	contracts.DomainUOM,
	contracts.DomainUOMGroups,
	contracts.DomainCategories,
	contracts.DomainBrands,
	contracts.DomainProducts,
	contracts.DomainBarcodes,
	contracts.DomainPriceLists,
	contracts.DomainInventory,
	contracts.DomainPaymentTerms, // A23: before partners (payment_terms_id lookup)
	contracts.DomainPartners,
	contracts.DomainBPAddresses,
	contracts.DomainPurchaseOrders,
	contracts.DomainGoodsReceipts,
	contracts.DomainOutgoingPayments, // A31: after POs (amount_paid metadata)
	contracts.DomainSalesOrders,
	contracts.DomainInvoices,
	contracts.DomainSalesReturns, // A21: before stock_movements (reference_id)
	contracts.DomainTransfers,    // A22: before stock_movements (reference_id)
	contracts.DomainStockMovements,
	contracts.DomainIncomingPayments,
}

// ProgressEvent is broadcast to all WebSocket subscribers to report pipeline progress.
type ProgressEvent struct {
	Type           string               `json:"type"` // "run_started", "step_started", "step_progress", "step_completed", "run_completed", "error"
	RunID          string               `json:"run_id"`
	Domain         contracts.DomainType `json:"domain,omitempty"`
	Status         contracts.RunStatus  `json:"status"`
	TotalDomains   int                  `json:"total_domains"`
	CompletedSteps int                  `json:"completed_steps"`
	TotalRecords   int64                `json:"total_records"`
	ProcessedCount int64                `json:"processed_count"`
	FailedCount    int64                `json:"failed_count"`
	Percentage     float64              `json:"percentage"`
	Message        string               `json:"message"`
	Timestamp      time.Time            `json:"timestamp"`
}

// Engine orchestrates the full SAP → Nembus Cloud ETL pipeline.
type Engine struct {
	cfg         *config.AgentConfig
	mssql       *db.MSSQLClient
	sqlite      *db.SQLiteStore
	cloudClient *transport.CloudClient

	listeners   map[chan ProgressEvent]struct{}
	listenersMu sync.RWMutex

	activeRunCancel context.CancelFunc
	activeRunMu     sync.Mutex
	currentRunID    string

	lastDownstreamHashMu sync.Mutex
	lastDownstreamHash   map[contracts.DomainType]string

	manifestMu        sync.RWMutex
	cachedManifest    *contracts.SAPAgentSyncManifest
	cachedManifestAt  time.Time
	manifestTTL       time.Duration
}

func NewEngine(cfg *config.AgentConfig, mssql *db.MSSQLClient, sqlite *db.SQLiteStore, cloudClient *transport.CloudClient) *Engine {
	return &Engine{
		cfg:                cfg,
		mssql:              mssql,
		sqlite:             sqlite,
		cloudClient:        cloudClient,
		listeners:          make(map[chan ProgressEvent]struct{}),
		lastDownstreamHash: make(map[contracts.DomainType]string),
		manifestTTL:        60 * time.Second,
	}
}

// RefreshSyncManifest fetches and caches the cloud control-plane manifest.
// Errors are returned to caller; cache is left unchanged on failure (fallback safety).
func (e *Engine) RefreshSyncManifest(ctx context.Context) (*contracts.SAPAgentSyncManifest, error) {
	client := e.getCloudClient()
	manifest, err := client.FetchSyncManifest(ctx)
	if err != nil {
		return nil, err
	}
	e.manifestMu.Lock()
	e.cachedManifest = manifest
	e.cachedManifestAt = time.Now()
	e.manifestMu.Unlock()
	return manifest, nil
}

// GetCachedSyncManifest returns the cached manifest (may be nil).
func (e *Engine) GetCachedSyncManifest() *contracts.SAPAgentSyncManifest {
	e.manifestMu.RLock()
	defer e.manifestMu.RUnlock()
	return e.cachedManifest
}

// getSyncManifest returns a cached manifest, refreshing when stale.
// On fetch failure it returns the stale cache (if any) or nil; never errors hard.
func (e *Engine) getSyncManifest(ctx context.Context) *contracts.SAPAgentSyncManifest {
	e.manifestMu.RLock()
	cached := e.cachedManifest
	at := e.cachedManifestAt
	ttl := e.manifestTTL
	e.manifestMu.RUnlock()
	if ttl <= 0 {
		ttl = 60 * time.Second
	}
	if cached != nil && time.Since(at) < ttl {
		return cached
	}
	fresh, err := e.RefreshSyncManifest(ctx)
	if err != nil {
		if cached != nil {
			log.Printf("[SAP-AGENT] manifest refresh failed, using stale cache: %v", err)
			return cached
		}
		log.Printf("[SAP-AGENT] manifest unavailable, falling back to local config: %v", err)
		return nil
	}
	return fresh
}

// DomainEnabledByManifest checks control-plane sync scope for a domain+direction.
// Returns (enabled, decided). When not decided, callers should fall back to local behavior.
func (e *Engine) DomainEnabledByManifest(ctx context.Context, domain contracts.DomainType, direction string) (bool, bool) {
	m := e.getSyncManifest(ctx)
	if m == nil {
		return true, false
	}
	return m.IsDomainEnabled(domain, direction)
}

func computePayloadHash(v any) (string, bool) {
	b, err := json.Marshal(v)
	if err != nil {
		return "", false
	}
	sum := sha256.Sum256(b)
	return hex.EncodeToString(sum[:]), true
}

func (e *Engine) isDownstreamPayloadUnchanged(domain contracts.DomainType, hash string) bool {
	if hash == "" {
		return false
	}
	e.lastDownstreamHashMu.Lock()
	defer e.lastDownstreamHashMu.Unlock()
	if e.lastDownstreamHash == nil {
		return false
	}
	return e.lastDownstreamHash[domain] == hash
}

func (e *Engine) setDownstreamPayloadHash(domain contracts.DomainType, hash string) {
	if hash == "" {
		return
	}
	e.lastDownstreamHashMu.Lock()
	defer e.lastDownstreamHashMu.Unlock()
	if e.lastDownstreamHash == nil {
		e.lastDownstreamHash = make(map[contracts.DomainType]string)
	}
	e.lastDownstreamHash[domain] = hash
}

func (e *Engine) clearDownstreamPayloadHashes() {
	e.lastDownstreamHashMu.Lock()
	defer e.lastDownstreamHashMu.Unlock()
	e.lastDownstreamHash = make(map[contracts.DomainType]string)
}

func isBatchFullySucceeded(resp *contracts.MigrationBatchResponse) bool {
	return resp != nil && resp.Success && resp.RecordsFailed == 0
}

func (e *Engine) getMSSQLClient() (*db.MSSQLClient, error) {
	if e.mssql != nil && e.mssql.DB != nil {
		if err := e.mssql.DB.Ping(); err == nil {
			return e.mssql, nil
		}
	}
	cfg := config.Get().MSSQL
	client, err := db.NewMSSQLClient(cfg)
	if err != nil {
		return nil, fmt.Errorf("mssql database is not connected (%s:%d): %w", cfg.Host, cfg.Port, err)
	}
	e.mssql = client
	return client, nil
}

// UpdateCloudConfig updates the cloud configuration on the active engine and client.
func (e *Engine) UpdateCloudConfig(cfg config.CloudConfig) {
	e.activeRunMu.Lock()
	defer e.activeRunMu.Unlock()
	if e.cfg != nil {
		e.cfg.Cloud = cfg
	}
	if e.cloudClient != nil {
		e.cloudClient.UpdateConfig(cfg)
	} else {
		e.cloudClient = transport.NewCloudClient(cfg)
	}
	e.clearDownstreamPayloadHashes()
}

// UpdateMSSQLConfig resets the cached MSSQL client so subsequent operations connect using the new config.
func (e *Engine) UpdateMSSQLConfig(cfg config.MSSQLConfig) {
	e.activeRunMu.Lock()
	defer e.activeRunMu.Unlock()
	if e.cfg != nil {
		e.cfg.MSSQL = cfg
	}
	if e.mssql != nil {
		_ = e.mssql.Close()
		e.mssql = nil
	}
}

// IsRunning reports whether a migration run is currently executing in this process.
func (e *Engine) IsRunning() bool {
	e.activeRunMu.Lock()
	defer e.activeRunMu.Unlock()
	return e.activeRunCancel != nil
}

// getCloudClient returns the engine's shared CloudClient, synchronized with the latest configuration.
// This avoids allocating a new http.Client (with its connection pool) on every domain step.
func (e *Engine) getCloudClient() *transport.CloudClient {
	currentCloud := config.Get().Cloud
	if e.cloudClient == nil {
		e.cloudClient = transport.NewCloudClient(currentCloud)
		return e.cloudClient
	}
	if currentCloud.BaseURL != "" && e.cloudClient.BaseURL() != currentCloud.BaseURL {
		e.cloudClient.UpdateConfig(currentCloud)
	}
	return e.cloudClient
}

func (e *Engine) Subscribe() chan ProgressEvent {
	e.listenersMu.Lock()
	defer e.listenersMu.Unlock()

	ch := make(chan ProgressEvent, 100)
	e.listeners[ch] = struct{}{}
	return ch
}

func (e *Engine) Unsubscribe(ch chan ProgressEvent) {
	e.listenersMu.Lock()
	defer e.listenersMu.Unlock()

	delete(e.listeners, ch)
	close(ch)
}

func (e *Engine) broadcast(event ProgressEvent) {
	e.listenersMu.RLock()
	defer e.listenersMu.RUnlock()

	for ch := range e.listeners {
		select {
		case ch <- event:
		default:
		}
	}
}

// BroadcastEvent sends a progress event to all subscribed WebSocket clients.
func (e *Engine) BroadcastEvent(event ProgressEvent) {
	e.broadcast(event)
}

func (e *Engine) StartMigration(parentCtx context.Context, mode contracts.MigrationMode, selectedDomains []contracts.DomainType) (*db.MigrationRun, error) {
	e.activeRunMu.Lock()
	defer e.activeRunMu.Unlock()

	if e.activeRunCancel != nil {
		return nil, fmt.Errorf("a migration run is already currently executing")
	}

	// Always sync with the latest active configuration
	latestCfg := config.Get()
	e.cfg = latestCfg
	if e.cloudClient != nil {
		e.cloudClient.UpdateConfig(latestCfg.Cloud)
	} else {
		e.cloudClient = transport.NewCloudClient(latestCfg.Cloud)
	}

	if len(selectedDomains) == 0 {
		selectedDomains = defaultDomainOrder
	} else {
		// The agent UI posts the checkboxes in visual order, which can drift
		// from the dependency order — without normalization, stock_movements
		// could run before sales_returns/transfer_requests/invoices, breaking
		// the movement reference_id resolution. Reorder into canonical order.
		selectedDomains = normalizeDomainOrder(selectedDomains)
	}

	run, err := e.sqlite.CreateRun(parentCtx, e.cfg.Cloud.OrganizationID, mode, len(selectedDomains))
	if err != nil {
		return nil, fmt.Errorf("failed to create migration run in sqlite: %w", err)
	}

	e.currentRunID = run.ID
	runCtx, cancel := context.WithCancel(context.Background())
	e.activeRunCancel = cancel

	e.sqlite.Log(runCtx, run.ID, "", "INFO", fmt.Sprintf("Started migration run %s in %s mode with %d domains.", run.ID, mode, len(selectedDomains)))

	go e.executePipeline(runCtx, run, selectedDomains)

	return run, nil
}

func (e *Engine) CancelMigration() error {
	e.activeRunMu.Lock()
	defer e.activeRunMu.Unlock()

	if e.activeRunCancel == nil {
		return fmt.Errorf("no migration run is active")
	}

	e.activeRunCancel()
	e.activeRunCancel = nil
	if e.currentRunID != "" {
		// Use StatusCancelled (not StatusFailed) so history shows operator intent
		_ = e.sqlite.UpdateRunStatus(context.Background(), e.currentRunID, contracts.StatusCancelled, "Cancelled by operator")
		e.sqlite.Log(context.Background(), e.currentRunID, "", "WARN", "Migration run cancelled by operator.")
		e.broadcast(ProgressEvent{
			Type:      "run_cancelled",
			RunID:     e.currentRunID,
			Status:    contracts.StatusCancelled,
			Message:   "Migration cancelled by operator",
			Timestamp: time.Now(),
		})
	}
	return nil
}

type DownstreamStats struct {
	Categories int           `json:"categories"`
	UOMs       int           `json:"uoms"`
	Products   int           `json:"products"`
	Barcodes   int           `json:"barcodes"`
	Prices     int           `json:"prices"`
	Inventory  int           `json:"inventory"`
	Duration   time.Duration `json:"duration"`
}

// ExecuteDownstreamSync continuously synchronizes changes from SAP B1 into Nembus Cloud.
// It tracks local watermarks so that only modified/new master data records are transferred.
func (e *Engine) ExecuteDownstreamSync(ctx context.Context, domains []contracts.DomainType) (*DownstreamStats, error) {
	start := time.Now()
	stats := &DownstreamStats{}

	if len(domains) == 0 {
		domains = []contracts.DomainType{
			contracts.DomainUOM,
			contracts.DomainUOMGroups,
			contracts.DomainCategories,
			contracts.DomainBrands,
			contracts.DomainProducts,
			contracts.DomainBarcodes,
			contracts.DomainPriceLists,
			contracts.DomainInventory,
		}
	} else {
		domains = normalizeDomainOrder(domains)
	}

	runID := "downstream"
	if e.sqlite != nil {
		e.sqlite.Log(ctx, runID, "pipeline", "INFO", fmt.Sprintf("Checking SAP for changes across %d domains...", len(domains)))
	}
	e.broadcast(ProgressEvent{
		Type:      "downstream_step",
		Message:   fmt.Sprintf("[Downstream] Checking SAP for changes across %d domain(s)...", len(domains)),
		Timestamp: time.Now(),
	})

	// Anchor downstream watermarks to SAP SQL Server's clock (SYSDATETIMEOFFSET()
	// with GETDATE() fallback) so timezone or clock-skew drift never skips SAP edits.
	syncStartTime, sapLoc := e.resolveSAPServerClock(ctx)
	var domainErrors []string

	for _, domain := range domains {
		if enabled, decided := e.DomainEnabledByManifest(ctx, domain, "sap_to_nembus"); decided && !enabled {
			if e.sqlite != nil {
				e.sqlite.Log(ctx, runID, string(domain), "INFO", fmt.Sprintf("[Downstream] Skipping %s: disabled by cloud sync-scope manifest", domain))
			}
			continue
		}
		since := e.resolveDownstreamSince(ctx, domain, syncStartTime)
		querySince := since
		if !querySince.IsZero() {
			// Apply a 2-minute overlap window so transactions committed across the boundary
			// are never missed (downstream ingestion is idempotent).
			querySince = querySince.Add(-2 * time.Minute).In(sapLoc)
		}

		processed, err := e.executeDownstreamDomainStep(ctx, domain, querySince)
		if err != nil {
			domainErrors = append(domainErrors, fmt.Sprintf("%s: %v", domain, err))
			if e.sqlite != nil {
				e.sqlite.Log(ctx, runID, string(domain), "WARN", fmt.Sprintf("Downstream sync partial failure on %s: %v", domain, err))
			}
			e.broadcast(ProgressEvent{
				Type:      "downstream_step",
				Domain:    domain,
				Message:   fmt.Sprintf("[Downstream] %s notice: %v", domain, err),
				Timestamp: time.Now(),
			})
			continue
		}

		switch domain {
		case contracts.DomainCategories:
			stats.Categories += int(processed)
		case contracts.DomainUOM, contracts.DomainUOMGroups:
			stats.UOMs += int(processed)
		case contracts.DomainProducts:
			stats.Products += int(processed)
		case contracts.DomainBarcodes:
			stats.Barcodes += int(processed)
		case contracts.DomainPriceLists:
			stats.Prices += int(processed)
		case contracts.DomainInventory:
			stats.Inventory += int(processed)
		}

		// Update watermark for successfully synced domain
		if e.sqlite != nil {
			_ = e.sqlite.SetDownstreamWatermark(ctx, string(domain), syncStartTime, int(processed))
		}

		msg := fmt.Sprintf("[Downstream] %s: synced %d records", domain, processed)
		if processed == 0 {
			msg = fmt.Sprintf("[Downstream] %s: up to date (0 changes)", domain)
		}

		if e.sqlite != nil {
			e.sqlite.Log(ctx, runID, string(domain), "INFO", msg)
		}
		e.broadcast(ProgressEvent{
			Type:           "downstream_step",
			Domain:         domain,
			ProcessedCount: processed,
			Message:        msg,
			Timestamp:      time.Now(),
		})
	}

	stats.Duration = time.Since(start)
	completeMsg := fmt.Sprintf("Downstream sync complete in %v: %d uoms, %d products, %d barcodes, %d prices, %d stock items, %d categories",
		stats.Duration.Round(time.Millisecond), stats.UOMs, stats.Products, stats.Barcodes, stats.Prices, stats.Inventory, stats.Categories)

	if e.sqlite != nil {
		e.sqlite.Log(ctx, runID, "pipeline", "INFO", completeMsg)
	}
	e.broadcast(ProgressEvent{
		Type:      "downstream_step",
		Message:   fmt.Sprintf("[Downstream] %s", completeMsg),
		Timestamp: time.Now(),
	})

	if len(domainErrors) > 0 {
		return stats, fmt.Errorf("downstream sync partial failure: %s", strings.Join(domainErrors, "; "))
	}
	return stats, nil
}

func (e *Engine) resolveSAPServerClock(ctx context.Context) (time.Time, *time.Location) {
	mssqlClient, err := e.getMSSQLClient()
	if err == nil && mssqlClient != nil && mssqlClient.DB != nil {
		qCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
		defer cancel()
		var serverNowOffset time.Time
		if scanErr := mssqlClient.DB.QueryRowContext(qCtx, schema.QueryServerNowOffset).Scan(&serverNowOffset); scanErr == nil && !serverNowOffset.IsZero() {
			loc := serverNowOffset.Location()
			if loc == nil {
				loc = time.UTC
			}
			return serverNowOffset, loc
		}
		var serverNow time.Time
		if scanErr := mssqlClient.DB.QueryRowContext(qCtx, schema.QueryServerNow).Scan(&serverNow); scanErr == nil && !serverNow.IsZero() {
			// GETDATE() is timezone-naive SAP wall-clock time; keep it in UTC location
			// so sapDeltaParams never applies an arbitrary agent-host .Local() offset.
			return serverNow.UTC(), time.UTC
		}
	}
	now := time.Now()
	return now, now.Location()
}

// resolveDownstreamSince returns the SAP delta cutoff for a downstream domain.
// A completed full migration newer than the stored downstream watermark advances
// the first-run baseline to that migration's end time; subsequent runs resume
// from the previous sync's start time.
func (e *Engine) resolveDownstreamSince(ctx context.Context, domain contracts.DomainType, now time.Time) time.Time {
	var since time.Time
	if e.sqlite != nil {
		if wm, err := e.sqlite.GetDownstreamWatermark(ctx, string(domain)); err == nil && wm != nil {
			since = *wm
		}
		if migEnd, err := e.sqlite.GetLastCompletedFullMigrationEndTime(ctx, domain); err == nil && migEnd != nil {
			if since.IsZero() || migEnd.Truncate(time.Second).After(since.Truncate(time.Second)) {
				since = *migEnd
			}
		}
	}
	// Self-heal legacy future-shifted watermarks (e.g. saved from naive GETDATE() before SYSDATETIMEOFFSET).
	if !since.IsZero() && !now.IsZero() && since.After(now.Add(1*time.Minute)) {
		healed := now.Add(-5 * time.Minute)
		log.Printf("⚠️ [Downstream] %s watermark %s is ahead of SAP clock %s; clamping to %s",
			domain, since.Format(time.RFC3339), now.Format(time.RFC3339), healed.Format(time.RFC3339))
		since = healed
	}
	if since.IsZero() {
		// Default baseline to start of today in SAP server's timezone so Downstream Sync
		// never dumps the entire historical catalog.
		loc := now.Location()
		if loc == nil {
			loc = time.UTC
		}
		y, m, d := now.In(loc).Date()
		since = time.Date(y, m, d, 0, 0, 0, 0, loc)
		if e.sqlite != nil {
			_ = e.sqlite.SetDownstreamWatermark(ctx, string(domain), since, 0)
		}
	}
	return since
}

func (e *Engine) executeDownstreamDomainStep(ctx context.Context, domain contracts.DomainType, since time.Time) (int64, error) {
	domain = contracts.NormalizeDomain(domain)
	mssqlClient, err := e.getMSSQLClient()
	if err != nil {
		return 0, err
	}
	cloudClient := e.getCloudClient()
	cloudCfg := config.Get().Cloud
	batchSize := migrationIngestChunkSize(domain, e.cfg.BatchSize)
	runID := "downstream"

	switch domain {
	case contracts.DomainUOM:
		ext := extractors.NewUOMExtractor(mssqlClient)
		uoms, err := ext.ExtractUOMs(ctx)
		if err != nil {
			return 0, err
		}
		if len(uoms) == 0 {
			return 0, nil
		}
		payloadHash, _ := computePayloadHash(uoms)
		if e.isDownstreamPayloadUnchanged(domain, payloadHash) {
			return 0, nil
		}
		payload := &contracts.MigrationBatchPayload{
			BatchID:        uuid.New().String(),
			RunID:          runID,
			OrganizationID: cloudCfg.OrganizationID,
			Domain:         domain,
			UOMs:           uoms,
			IsLastBatch:    true,
			Timestamp:      time.Now(),
		}
		resp, err := cloudClient.SendBatchWithRetry(ctx, payload)
		if err != nil {
			return 0, err
		}
		if isBatchFullySucceeded(resp) {
			e.setDownstreamPayloadHash(domain, payloadHash)
		}
		return int64(resp.RecordsStaged), nil

	case contracts.DomainUOMGroups:
		ext := extractors.NewUOMExtractor(mssqlClient)
		groups, err := ext.ExtractUOMGroups(ctx)
		if err != nil {
			return 0, err
		}
		if len(groups) == 0 {
			return 0, nil
		}
		payloadHash, _ := computePayloadHash(groups)
		if e.isDownstreamPayloadUnchanged(domain, payloadHash) {
			return 0, nil
		}
		var totalStaged int64
		allSucceeded := true
		for i := 0; i < len(groups); i += batchSize {
			end := i + batchSize
			if end > len(groups) {
				end = len(groups)
			}
			chunk := groups[i:end]
			payload := &contracts.MigrationBatchPayload{
				BatchID:        uuid.New().String(),
				RunID:          runID,
				OrganizationID: cloudCfg.OrganizationID,
				Domain:         domain,
				SequenceNumber: i / batchSize,
				UOMGroups:      chunk,
				IsLastBatch:    end == len(groups),
				Timestamp:      time.Now(),
			}
			resp, err := cloudClient.SendBatchWithRetry(ctx, payload)
			if err != nil {
				return totalStaged, err
			}
			if !isBatchFullySucceeded(resp) {
				allSucceeded = false
			}
			totalStaged += int64(resp.RecordsStaged)
		}
		if allSucceeded {
			e.setDownstreamPayloadHash(domain, payloadHash)
		}
		return totalStaged, nil

	case contracts.DomainCategories:
		ext := extractors.NewCatalogExtractor(mssqlClient)
		cats, err := ext.ExtractCategories(ctx)
		if err != nil {
			return 0, err
		}
		if len(cats) == 0 {
			return 0, nil
		}
		payloadHash, _ := computePayloadHash(cats)
		if e.isDownstreamPayloadUnchanged(domain, payloadHash) {
			return 0, nil
		}
		payload := &contracts.MigrationBatchPayload{
			BatchID:        uuid.New().String(),
			RunID:          runID,
			OrganizationID: cloudCfg.OrganizationID,
			Domain:         domain,
			Categories:     cats,
			IsLastBatch:    true,
			Timestamp:      time.Now(),
		}
		resp, err := cloudClient.SendBatchWithRetry(ctx, payload)
		if err != nil {
			return 0, err
		}
		if isBatchFullySucceeded(resp) {
			e.setDownstreamPayloadHash(domain, payloadHash)
		}
		return int64(resp.RecordsStaged), nil

	case contracts.DomainBrands:
		ext := extractors.NewCatalogExtractor(mssqlClient)
		brands, err := ext.ExtractBrands(ctx)
		if err != nil {
			return 0, err
		}
		if len(brands) == 0 {
			return 0, nil
		}
		payloadHash, _ := computePayloadHash(brands)
		if e.isDownstreamPayloadUnchanged(domain, payloadHash) {
			return 0, nil
		}
		payload := &contracts.MigrationBatchPayload{
			BatchID:        uuid.New().String(),
			RunID:          runID,
			OrganizationID: cloudCfg.OrganizationID,
			Domain:         domain,
			Brands:         brands,
			IsLastBatch:    true,
			Timestamp:      time.Now(),
		}
		resp, err := cloudClient.SendBatchWithRetry(ctx, payload)
		if err != nil {
			return 0, err
		}
		if isBatchFullySucceeded(resp) {
			e.setDownstreamPayloadHash(domain, payloadHash)
		}
		return int64(resp.RecordsStaged), nil

	case contracts.DomainProducts:
		ext := extractors.NewCatalogExtractor(mssqlClient)
		products, err := ext.ExtractProductsDelta(ctx, since)
		if err != nil {
			return 0, err
		}
		if len(products) == 0 {
			return 0, nil
		}
		uomGroups, ugpErr := extractors.NewUOMExtractor(mssqlClient).ExtractUOMGroups(ctx)
		if ugpErr != nil {
			return 0, fmt.Errorf("failed to extract UoM groups for product delta conversion expansion: %w", ugpErr)
		}
		if len(uomGroups) > 0 {
			mappings.ExpandProductUOMGroupConversions(products, uomGroups)
		}
		var totalStaged int64
		for i := 0; i < len(products); i += batchSize {
			end := i + batchSize
			if end > len(products) {
				end = len(products)
			}
			chunk := products[i:end]
			payload := &contracts.MigrationBatchPayload{
				BatchID:        uuid.New().String(),
				RunID:          runID,
				OrganizationID: cloudCfg.OrganizationID,
				Domain:         domain,
				SequenceNumber: i / batchSize,
				Products:       chunk,
				IsLastBatch:    end == len(products),
				Timestamp:      time.Now(),
			}
			resp, err := cloudClient.SendBatchWithRetry(ctx, payload)
			if err != nil {
				return totalStaged, err
			}
			totalStaged += int64(resp.RecordsStaged)
		}
		return totalStaged, nil

	case contracts.DomainBarcodes:
		ext := extractors.NewCatalogExtractor(mssqlClient)
		barcodes, err := ext.ExtractBarcodesDelta(ctx, since)
		if err != nil {
			return 0, err
		}
		if len(barcodes) == 0 {
			return 0, nil
		}
		var totalStaged int64
		for i := 0; i < len(barcodes); i += batchSize {
			end := i + batchSize
			if end > len(barcodes) {
				end = len(barcodes)
			}
			chunk := barcodes[i:end]
			payload := &contracts.MigrationBatchPayload{
				BatchID:        uuid.New().String(),
				RunID:          runID,
				OrganizationID: cloudCfg.OrganizationID,
				Domain:         domain,
				SequenceNumber: i / batchSize,
				Barcodes:       chunk,
				IsLastBatch:    end == len(barcodes),
				Timestamp:      time.Now(),
			}
			resp, err := cloudClient.SendBatchWithRetry(ctx, payload)
			if err != nil {
				return totalStaged, err
			}
			totalStaged += int64(resp.RecordsStaged)
		}
		return totalStaged, nil

	case contracts.DomainPriceLists:
		ext := extractors.NewCatalogExtractor(mssqlClient)
		var totalStaged int64

		// Sync OPLN price list headers (and operator-configured price_list_type / default)
		// whenever they change so onboarding or config edits take effect on the next downstream tick.
		agentCfg := config.Get()
		priceLists, plErr := ext.ExtractPriceListsWithMappings(ctx, agentCfg.DefaultPriceListNum, agentCfg.PriceListMappings)
		if plErr != nil {
			return 0, plErr
		}
		const priceListHeadersDomain contracts.DomainType = "price_lists_headers"
		if len(priceLists) > 0 {
			if hash, ok := computePayloadHash(priceLists); !ok || !e.isDownstreamPayloadUnchanged(priceListHeadersDomain, hash) {
				headerPayload := &contracts.MigrationBatchPayload{
					BatchID:        uuid.New().String(),
					RunID:          runID,
					OrganizationID: cloudCfg.OrganizationID,
					Domain:         domain,
					SequenceNumber: 0,
					PriceLists:     priceLists,
					IsLastBatch:    false,
					Timestamp:      time.Now(),
				}
				resp, sendErr := cloudClient.SendBatchWithRetry(ctx, headerPayload)
				if sendErr != nil {
					return totalStaged, sendErr
				}
				totalStaged += int64(resp.RecordsStaged)
				if ok && isBatchFullySucceeded(resp) {
					e.setDownstreamPayloadHash(priceListHeadersDomain, hash)
				}
			}
		}

		// Rule 4: Reconcile ITM1 & ITM9 directly on selling price lists (retail, wholesale, promotional)
		// so edits made via SAP Inventory -> Price Lists (without bumping OITM.UpdateDate) are always detected.
		// Base and purchase lists are excluded from this reconcile.
		var priceItems []mappings.CanonicalPriceListItem
		var sellingHash string
		var hasSellingHash bool
		const sellingPriceItemsDomain contracts.DomainType = "price_lists_selling_items"
		sellingNums := agentCfg.SellingPriceListNums()
		if len(sellingNums) > 0 {
			var err error
			priceItems, err = ext.ExtractSellingPriceListItems(ctx, sellingNums)
			if err != nil {
				return totalStaged, err
			}
			sellingHash, hasSellingHash = computePayloadHash(priceItems)
			if hasSellingHash && e.isDownstreamPayloadUnchanged(sellingPriceItemsDomain, sellingHash) {
				return totalStaged, nil
			}
		} else {
			var err error
			priceItems, err = ext.ExtractPriceListItemsDelta(ctx, since)
			if err != nil {
				return totalStaged, err
			}
		}
		if len(priceItems) == 0 {
			if hasSellingHash {
				e.setDownstreamPayloadHash(sellingPriceItemsDomain, sellingHash)
			}
			return totalStaged, nil
		}

		directItems, heldNotices := cloudClient.FilterDownstreamPriceItems(ctx, priceItems)
		for _, notice := range heldNotices {
			msg := fmt.Sprintf("[Downstream] price_lists: %s", notice)
			if e.sqlite != nil {
				e.sqlite.Log(ctx, runID, string(domain), "INFO", msg)
			}
			e.broadcast(ProgressEvent{
				Type:      "downstream_step",
				Domain:    domain,
				Message:   msg,
				Timestamp: time.Now(),
			})
		}

		if len(directItems) == 0 {
			if hasSellingHash {
				e.setDownstreamPayloadHash(sellingPriceItemsDomain, sellingHash)
			}
			return totalStaged, nil
		}

		allBatchesSucceeded := true
		for i := 0; i < len(directItems); i += batchSize {
			end := i + batchSize
			if end > len(directItems) {
				end = len(directItems)
			}
			chunk := directItems[i:end]
			payload := &contracts.MigrationBatchPayload{
				BatchID:        uuid.New().String(),
				RunID:          runID,
				OrganizationID: cloudCfg.OrganizationID,
				Domain:         domain,
				SequenceNumber: (i / batchSize) + 1,
				PriceItems:     chunk,
				IsLastBatch:    end == len(directItems),
				Timestamp:      time.Now(),
			}
			resp, err := cloudClient.SendBatchWithRetry(ctx, payload)
			if err != nil {
				return totalStaged, err
			}
			totalStaged += int64(resp.RecordsStaged)
			if !isBatchFullySucceeded(resp) {
				allBatchesSucceeded = false
			}
		}
		if hasSellingHash && allBatchesSucceeded {
			e.setDownstreamPayloadHash(sellingPriceItemsDomain, sellingHash)
		}
		return totalStaged, nil

	case contracts.DomainInventory:
		ext := extractors.NewInventoryExtractor(mssqlClient)
		inv, err := ext.ExtractInventoryDelta(ctx, since)
		if err != nil {
			return 0, err
		}
		if len(inv) == 0 {
			return 0, nil
		}
		var totalStaged int64
		for i := 0; i < len(inv); i += batchSize {
			end := i + batchSize
			if end > len(inv) {
				end = len(inv)
			}
			chunk := inv[i:end]
			payload := &contracts.MigrationBatchPayload{
				BatchID:        uuid.New().String(),
				RunID:          runID,
				OrganizationID: cloudCfg.OrganizationID,
				Domain:         domain,
				SequenceNumber: i / batchSize,
				Inventory:      chunk,
				IsLastBatch:    end == len(inv),
				Timestamp:      time.Now(),
			}
			resp, err := cloudClient.SendBatchWithRetry(ctx, payload)
			if err != nil {
				return totalStaged, err
			}
			totalStaged += int64(resp.RecordsStaged)
		}
		return totalStaged, nil

	default:
		return 0, fmt.Errorf("domain %s is not supported in incremental downstream sync", domain)
	}
}

func (e *Engine) executePipeline(ctx context.Context, run *db.MigrationRun, domains []contracts.DomainType) {
	defer func() {
		e.activeRunMu.Lock()
		e.activeRunCancel = nil
		e.activeRunMu.Unlock()
	}()

	e.broadcast(ProgressEvent{
		Type:           "run_started",
		RunID:          run.ID,
		Status:         contracts.StatusRunning,
		TotalDomains:   len(domains),
		CompletedSteps: 0,
		Message:        "Migration started",
		Timestamp:      time.Now(),
	})

	var totalProcessed int64 = 0
	var totalFailed int64 = 0
	completedSteps := 0
	failedDomains := 0

	for _, domain := range domains {
		select {
		case <-ctx.Done():
			_ = e.sqlite.UpdateRunStatus(context.Background(), run.ID, contracts.StatusCancelled, "Operation cancelled")
			return
		default:
		}

		// Control-plane manifest gate (downstream). Fallback-safe when manifest unavailable.
		if enabled, decided := e.DomainEnabledByManifest(ctx, domain, "sap_to_nembus"); decided && !enabled {
			e.sqlite.Log(ctx, run.ID, string(domain), "INFO", fmt.Sprintf("Skipping domain %s: disabled by cloud sync-scope manifest (sap_to_nembus)", domain))
			now := time.Now()
			_ = e.sqlite.CreateOrUpdateStep(ctx, &db.MigrationStep{RunID: run.ID, Domain: domain, Status: contracts.StatusCompleted, StartedAt: now, FinishedAt: &now})
			completedSteps++
			e.broadcast(ProgressEvent{
				Type:           "step_completed",
				RunID:          run.ID,
				Domain:         domain,
				Status:         contracts.StatusCompleted,
				TotalDomains:   len(domains),
				CompletedSteps: completedSteps,
				ProcessedCount: totalProcessed,
				FailedCount:    totalFailed,
				Message:        fmt.Sprintf("Skipped %s (disabled by control-plane manifest)", domain),
				Timestamp:      time.Now(),
			})
			continue
		}

		step := &db.MigrationStep{
			RunID:     run.ID,
			Domain:    domain,
			Status:    contracts.StatusRunning,
			StartedAt: time.Now(),
		}
		_ = e.sqlite.CreateOrUpdateStep(ctx, step)
		e.sqlite.Log(ctx, run.ID, string(domain), "INFO", fmt.Sprintf("Beginning extraction for domain: %s", domain))

		e.broadcast(ProgressEvent{
			Type:           "step_started",
			RunID:          run.ID,
			Domain:         domain,
			Status:         contracts.StatusRunning,
			TotalDomains:   len(domains),
			CompletedSteps: completedSteps,
			ProcessedCount: totalProcessed,
			Message:        fmt.Sprintf("Extracting %s...", domain),
			Timestamp:      time.Now(),
		})

		processed, failed, watermark, err := e.executeDomainStep(ctx, run.ID, domain)
		now := time.Now()
		step.FinishedAt = &now
		step.ProcessedCount = processed
		step.FailedCount = failed
		step.LastWatermark = watermark

		if err != nil {
			step.Status = contracts.StatusFailed
			step.ErrorMessage = err.Error()
			_ = e.sqlite.CreateOrUpdateStep(ctx, step)
			e.sqlite.Log(ctx, run.ID, string(domain), "ERROR", fmt.Sprintf("Failed step %s: %v", domain, err))

			failedDomains++
			totalProcessed += processed
			totalFailed += failed
			e.broadcast(ProgressEvent{
				Type:           "error",
				RunID:          run.ID,
				Domain:         domain,
				Status:         contracts.StatusFailed,
				TotalDomains:   len(domains),
				CompletedSteps: completedSteps,
				ProcessedCount: totalProcessed,
				FailedCount:    totalFailed,
				Message:        fmt.Sprintf("Error in %s: %v — continuing to next domain", domain, err),
				Timestamp:      time.Now(),
			})
			// Continue-on-error: do NOT return; proceed to next domain
			continue
		}

		// Persist watermark for delta/incremental resumability
		step.LastWatermark = watermark
		step.Status = contracts.StatusCompleted
		_ = e.sqlite.CreateOrUpdateStep(ctx, step)
		completedSteps++
		totalProcessed += processed
		totalFailed += failed

		e.sqlite.Log(ctx, run.ID, string(domain), "INFO", fmt.Sprintf("Completed domain %s: %d records ingested.", domain, processed))
		e.broadcast(ProgressEvent{
			Type:           "step_completed",
			RunID:          run.ID,
			Domain:         domain,
			Status:         contracts.StatusCompleted,
			TotalDomains:   len(domains),
			CompletedSteps: completedSteps,
			ProcessedCount: totalProcessed,
			Percentage:     float64(completedSteps) / float64(len(domains)) * 100,
			Message:        fmt.Sprintf("Completed %s (%d records)", domain, processed),
			Timestamp:      time.Now(),
		})
	}

	// Determine final run status
	finalStatus := contracts.StatusCompleted
	if failedDomains > 0 && completedSteps == 0 {
		finalStatus = contracts.StatusFailed
	} else if failedDomains > 0 {
		finalStatus = contracts.StatusPartialSuccess
	}

	_ = e.sqlite.UpdateRunStatus(ctx, run.ID, finalStatus, "")
	e.sqlite.Log(ctx, run.ID, "", "INFO", fmt.Sprintf(
		"Migration %s finished with status %s. Processed: %d records across %d domains (%d domain(s) failed).",
		run.ID, finalStatus, totalProcessed, completedSteps, failedDomains,
	))

	e.broadcast(ProgressEvent{
		Type:           "run_completed",
		RunID:          run.ID,
		Status:         finalStatus,
		TotalDomains:   len(domains),
		CompletedSteps: completedSteps,
		ProcessedCount: totalProcessed,
		FailedCount:    totalFailed,
		Percentage:     float64(completedSteps) / float64(len(domains)) * 100,
		Message:        fmt.Sprintf("Migration finished (%s). %d/%d domains successful.", finalStatus, completedSteps, len(domains)),
		Timestamp:      time.Now(),
	})
}

// migrationIngestChunkSize caps cloud batch payloads so nginx/upstream ingest
// finishes before typical reverse-proxy read timeouts (504). Configured batch_size
// is still honored when it is below the per-domain cap.
func migrationIngestChunkSize(domain contracts.DomainType, configured int) int {
	if configured <= 0 {
		configured = 500
	}
	cap := configured
	switch domain {
	case contracts.DomainUOMGroups:
		if cap > 5 {
			cap = 5
		}
	case contracts.DomainProducts:
		if cap > 25 {
			cap = 25
		}
	case contracts.DomainBarcodes:
		if cap > 100 {
			cap = 100
		}
	case contracts.DomainInventory, contracts.DomainPartners, contracts.DomainBPAddresses:
		if cap > 50 {
			cap = 50
		}
	case contracts.DomainPriceLists:
		if cap > 100 {
			cap = 100
		}
	}
	return cap
}

// executeDomainStep runs the extract-transform-load pipeline for a single domain.
// Returns (processed, failed, watermark, error).
// watermark is a string cursor (e.g. last DocDate, last ItemCode) enabling delta runs.
func (e *Engine) executeDomainStep(ctx context.Context, runID string, domain contracts.DomainType) (int64, int64, string, error) {
	domain = contracts.NormalizeDomain(domain)
	mssqlClient, err := e.getMSSQLClient()
	if err != nil {
		return 0, 0, "", err
	}
	cloudClient := e.getCloudClient()
	cloudCfg := config.Get().Cloud

	batchSize := migrationIngestChunkSize(domain, e.cfg.BatchSize)

	// defaultStoreCode is used to associate cashiers with a primary store.
	// Configurable via agent_config.json; falls back to "01".
	defaultStoreCode := e.cfg.DefaultStoreCode
	if defaultStoreCode == "" {
		defaultStoreCode = "01"
	}

	switch domain {
	case contracts.DomainStores:
		ext := extractors.NewStoresExtractor(mssqlClient)
		stores, locs, err := ext.ExtractStores(ctx)
		if err != nil {
			return 0, 0, "", err
		}
		payload := &contracts.MigrationBatchPayload{
			BatchID:        uuid.New().String(),
			RunID:          runID,
			OrganizationID: cloudCfg.OrganizationID,
			Domain:         domain,
			Stores:         stores,
			Locations:      locs,
			IsLastBatch:    true,
			Timestamp:      time.Now(),
		}
		resp, err := cloudClient.SendBatchWithRetry(ctx, payload)
		if err != nil {
			return 0, 0, "", err
		}
		return int64(resp.RecordsStaged), int64(resp.RecordsFailed), "", nil

	case contracts.DomainUsers:
		ext := extractors.NewUsersExtractor(mssqlClient)
		cashierDefaults := mappings.CashierDefaults{
			DefaultStoreCode: defaultStoreCode,
			DrawerLimit:      e.cfg.CashierDrawerLimit,
			DiscountLimit:    e.cfg.CashierDiscountLimit,
		}
		users, cashiers, err := ext.ExtractUsers(ctx, cashierDefaults)
		if err != nil {
			return 0, 0, "", err
		}
		payload := &contracts.MigrationBatchPayload{
			BatchID:        uuid.New().String(),
			RunID:          runID,
			OrganizationID: cloudCfg.OrganizationID,
			Domain:         domain,
			Users:          users,
			Cashiers:       cashiers,
			IsLastBatch:    true,
			Timestamp:      time.Now(),
		}
		resp, err := cloudClient.SendBatchWithRetry(ctx, payload)
		if err != nil {
			return 0, 0, "", err
		}
		return int64(resp.RecordsStaged), int64(resp.RecordsFailed), "", nil

	case contracts.DomainUOM:
		ext := extractors.NewUOMExtractor(mssqlClient)
		uoms, err := ext.ExtractUOMs(ctx)
		if err != nil {
			return 0, 0, "", err
		}
		if len(uoms) == 0 {
			return 0, 0, "", nil
		}
		payload := &contracts.MigrationBatchPayload{
			BatchID:        uuid.New().String(),
			RunID:          runID,
			OrganizationID: cloudCfg.OrganizationID,
			Domain:         domain,
			UOMs:           uoms,
			IsLastBatch:    true,
			Timestamp:      time.Now(),
		}
		resp, err := cloudClient.SendBatchWithRetry(ctx, payload)
		if err != nil {
			return 0, 0, "", err
		}
		return int64(resp.RecordsStaged), int64(resp.RecordsFailed), "", nil

	case contracts.DomainUOMGroups:
		ext := extractors.NewUOMExtractor(mssqlClient)
		groups, err := ext.ExtractUOMGroups(ctx)
		if err != nil {
			return 0, 0, "", err
		}
		if len(groups) == 0 {
			return 0, 0, "", nil
		}
		var totalStaged, totalFailed int64
		for i := 0; i < len(groups); i += batchSize {
			end := i + batchSize
			if end > len(groups) {
				end = len(groups)
			}
			chunk := groups[i:end]
			payload := &contracts.MigrationBatchPayload{
				BatchID:        uuid.New().String(),
				RunID:          runID,
				OrganizationID: cloudCfg.OrganizationID,
				Domain:         domain,
				SequenceNumber: i / batchSize,
				UOMGroups:      chunk,
				IsLastBatch:    end == len(groups),
				Timestamp:      time.Now(),
			}
			resp, err := cloudClient.SendBatchWithRetry(ctx, payload)
			if err != nil {
				return totalStaged, totalFailed, "", err
			}
			totalStaged += int64(resp.RecordsStaged)
			totalFailed += int64(resp.RecordsFailed)
			e.broadcastProgress(runID, domain, totalStaged, int64(len(groups)))
		}
		return totalStaged, totalFailed, "", nil

	case contracts.DomainCategories:
		ext := extractors.NewCatalogExtractor(mssqlClient)
		cats, err := ext.ExtractCategories(ctx)
		if err != nil {
			return 0, 0, "", err
		}
		payload := &contracts.MigrationBatchPayload{
			BatchID:        uuid.New().String(),
			RunID:          runID,
			OrganizationID: cloudCfg.OrganizationID,
			Domain:         domain,
			Categories:     cats,
			IsLastBatch:    true,
			Timestamp:      time.Now(),
		}
		resp, err := cloudClient.SendBatchWithRetry(ctx, payload)
		if err != nil {
			return 0, 0, "", err
		}
		return int64(resp.RecordsStaged), int64(resp.RecordsFailed), "", nil

	case contracts.DomainBrands:
		ext := extractors.NewCatalogExtractor(mssqlClient)
		brands, err := ext.ExtractBrands(ctx)
		if err != nil {
			return 0, 0, "", err
		}
		payload := &contracts.MigrationBatchPayload{
			BatchID:        uuid.New().String(),
			RunID:          runID,
			OrganizationID: cloudCfg.OrganizationID,
			Domain:         domain,
			Brands:         brands,
			IsLastBatch:    true,
			Timestamp:      time.Now(),
		}
		resp, err := cloudClient.SendBatchWithRetry(ctx, payload)
		if err != nil {
			return 0, 0, "", err
		}
		return int64(resp.RecordsStaged), int64(resp.RecordsFailed), "", nil

	case contracts.DomainProducts:
		ext := extractors.NewCatalogExtractor(mssqlClient)
		products, err := ext.ExtractProducts(ctx)
		if err != nil {
			return 0, 0, "", err
		}
		uomGroups, ugpErr := extractors.NewUOMExtractor(mssqlClient).ExtractUOMGroups(ctx)
		if ugpErr != nil {
			return 0, 0, "", fmt.Errorf("failed to extract UoM groups for product conversion expansion: %w", ugpErr)
		}
		if len(uomGroups) > 0 {
			mappings.ExpandProductUOMGroupConversions(products, uomGroups)
		}

		var totalStaged int64
		var lastWatermark string
		for i := 0; i < len(products); i += batchSize {
			end := i + batchSize
			if end > len(products) {
				end = len(products)
			}
			chunk := products[i:end]
			isLast := end == len(products)
			payload := &contracts.MigrationBatchPayload{
				BatchID:        uuid.New().String(),
				RunID:          runID,
				OrganizationID: cloudCfg.OrganizationID,
				Domain:         domain,
				SequenceNumber: i / batchSize,
				Products:       chunk,
				IsLastBatch:    isLast,
				Timestamp:      time.Now(),
			}
			resp, err := cloudClient.SendBatchWithRetry(ctx, payload)
			if err != nil {
				return totalStaged, 0, lastWatermark, err
			}
			totalStaged += int64(resp.RecordsStaged)
			if isLast && len(chunk) > 0 {
				lastWatermark = chunk[len(chunk)-1].SKU
			}
			e.broadcastProgress(runID, domain, totalStaged, int64(len(products)))
		}
		return totalStaged, 0, lastWatermark, nil

	case contracts.DomainBarcodes:
		ext := extractors.NewCatalogExtractor(mssqlClient)
		barcodes, err := ext.ExtractBarcodes(ctx)
		if err != nil {
			return 0, 0, "", err
		}
		if len(barcodes) == 0 {
			return 0, 0, "", nil
		}
		var totalStaged, totalFailed int64
		for i := 0; i < len(barcodes); i += batchSize {
			end := i + batchSize
			if end > len(barcodes) {
				end = len(barcodes)
			}
			chunk := barcodes[i:end]
			payload := &contracts.MigrationBatchPayload{
				BatchID:        uuid.New().String(),
				RunID:          runID,
				OrganizationID: cloudCfg.OrganizationID,
				Domain:         domain,
				SequenceNumber: i / batchSize,
				Barcodes:       chunk,
				IsLastBatch:    end == len(barcodes),
				Timestamp:      time.Now(),
			}
			resp, err := cloudClient.SendBatchWithRetry(ctx, payload)
			if err != nil {
				return totalStaged, totalFailed, "", err
			}
			totalStaged += int64(resp.RecordsStaged)
			totalFailed += int64(resp.RecordsFailed)
			e.broadcastProgress(runID, domain, totalStaged, int64(len(barcodes)))
		}
		return totalStaged, totalFailed, "", nil

	case contracts.DomainInventory:
		ext := extractors.NewInventoryExtractor(mssqlClient)
		inv, err := ext.ExtractInventory(ctx)
		if err != nil {
			return 0, 0, "", err
		}
		var totalStaged int64
		var lastWatermark string
		for i := 0; i < len(inv); i += batchSize {
			end := i + batchSize
			if end > len(inv) {
				end = len(inv)
			}
			chunk := inv[i:end]
			isLast := end == len(inv)
			payload := &contracts.MigrationBatchPayload{
				BatchID:        uuid.New().String(),
				RunID:          runID,
				OrganizationID: cloudCfg.OrganizationID,
				Domain:         domain,
				SequenceNumber: i / batchSize,
				Inventory:      chunk,
				IsLastBatch:    isLast,
				Timestamp:      time.Now(),
			}
			resp, err := cloudClient.SendBatchWithRetry(ctx, payload)
			if err != nil {
				return totalStaged, 0, lastWatermark, err
			}
			totalStaged += int64(resp.RecordsStaged)
			if isLast && len(chunk) > 0 {
				last := chunk[len(chunk)-1]
				lastWatermark = fmt.Sprintf("%s:%s", last.ProductSKU, last.StoreCode)
			}
			e.broadcastProgress(runID, domain, totalStaged, int64(len(inv)))
		}
		return totalStaged, 0, lastWatermark, nil

	case contracts.DomainPartners:
		ext := extractors.NewPartnersExtractor(mssqlClient)
		partners, err := ext.ExtractPartners(ctx)
		if err != nil {
			return 0, 0, "", err
		}
		payload := &contracts.MigrationBatchPayload{
			BatchID:        uuid.New().String(),
			RunID:          runID,
			OrganizationID: cloudCfg.OrganizationID,
			Domain:         domain,
			Partners:       partners,
			IsLastBatch:    true,
			Timestamp:      time.Now(),
		}
		resp, err := cloudClient.SendBatchWithRetry(ctx, payload)
		if err != nil {
			return 0, 0, "", err
		}
		return int64(resp.RecordsStaged), int64(resp.RecordsFailed), "", nil

	case contracts.DomainPaymentTerms:
		// A23: OCTG master — small, single batch. Must precede partners so
		// business_partners.payment_terms_id resolves.
		ext := extractors.NewPartnersExtractor(mssqlClient)
		terms, err := ext.ExtractPaymentTerms(ctx)
		if err != nil {
			return 0, 0, "", err
		}
		if len(terms) == 0 {
			return 0, 0, "", nil
		}
		payload := &contracts.MigrationBatchPayload{
			BatchID:        uuid.New().String(),
			RunID:          runID,
			OrganizationID: cloudCfg.OrganizationID,
			Domain:         domain,
			PaymentTerms:   terms,
			IsLastBatch:    true,
			Timestamp:      time.Now(),
		}
		resp, err := cloudClient.SendBatchWithRetry(ctx, payload)
		if err != nil {
			return 0, 0, "", err
		}
		return int64(resp.RecordsStaged), int64(resp.RecordsFailed), "", nil

	case contracts.DomainPurchaseOrders:
		ext := extractors.NewPurchasingExtractor(mssqlClient)
		var totalStaged, totalFailed int64
		var lastWatermark string
		var seqNum int
		start := time.Date(2024, 1, 1, 0, 0, 0, 0, time.UTC)
		for _, win := range dateWindows(start, time.Now().AddDate(0, 3, 0), 3) {
			select {
			case <-ctx.Done():
				return totalStaged, totalFailed, lastWatermark, ctx.Err()
			default:
			}
			var orders []mappings.CanonicalPurchaseOrder
			err := e.retryMSSQLExtract(ctx, runID, domain, fmt.Sprintf("purchase_orders window %s–%s", win[0].Format("2006-01"), win[1].Format("2006-01")), totalStaged, func(c *db.MSSQLClient) error {
				ext = extractors.NewPurchasingExtractor(c)
				var eErr error
				orders, eErr = ext.ExtractPurchaseOrders(ctx, win[0], win[1])
				return eErr
			})
			if err != nil {
				return totalStaged, totalFailed, lastWatermark, fmt.Errorf("purchase_orders window %s–%s: %w", win[0].Format("2006-01"), win[1].Format("2006-01"), err)
			}
			if len(orders) == 0 {
				continue
			}
			for i := 0; i < len(orders); i += batchSize {
				end := i + batchSize
				if end > len(orders) {
					end = len(orders)
				}
				chunk := orders[i:end]
				payload := &contracts.MigrationBatchPayload{
					BatchID:        uuid.New().String(),
					RunID:          runID,
					OrganizationID: cloudCfg.OrganizationID,
					Domain:         domain,
					SequenceNumber: seqNum,
					PurchaseOrders: chunk,
					IsLastBatch:    false,
					Timestamp:      time.Now(),
				}
				seqNum++
				resp, err := cloudClient.SendBatchWithRetry(ctx, payload)
				if err != nil {
					return totalStaged, totalFailed, lastWatermark, err
				}
				totalStaged += int64(resp.RecordsStaged)
				totalFailed += int64(resp.RecordsFailed)
				lastWatermark = chunk[len(chunk)-1].PODate.Format(time.RFC3339)
				e.broadcastProgress(runID, domain, totalStaged, -1)
			}
		}
		return totalStaged, totalFailed, lastWatermark, nil

	case contracts.DomainGoodsReceipts, "goods_receipts":
		ext := extractors.NewPurchasingExtractor(mssqlClient)
		var totalStaged, totalFailed int64
		var lastWatermark string
		var seqNum int
		start := time.Date(2024, 1, 1, 0, 0, 0, 0, time.UTC)
		for _, win := range dateWindows(start, time.Now(), 3) {
			select {
			case <-ctx.Done():
				return totalStaged, totalFailed, lastWatermark, ctx.Err()
			default:
			}
			var receipts []mappings.CanonicalGoodsReceiptNote
			err := e.retryMSSQLExtract(ctx, runID, domain, fmt.Sprintf("goods_receipt_notes window %s–%s", win[0].Format("2006-01"), win[1].Format("2006-01")), totalStaged, func(c *db.MSSQLClient) error {
				ext = extractors.NewPurchasingExtractor(c)
				var eErr error
				receipts, eErr = ext.ExtractGoodsReceipts(ctx, win[0], win[1])
				return eErr
			})
			if err != nil {
				return totalStaged, totalFailed, lastWatermark, fmt.Errorf("goods_receipt_notes window %s–%s: %w", win[0].Format("2006-01"), win[1].Format("2006-01"), err)
			}
			if len(receipts) == 0 {
				continue
			}
			for i := 0; i < len(receipts); i += batchSize {
				end := i + batchSize
				if end > len(receipts) {
					end = len(receipts)
				}
				chunk := receipts[i:end]
				payload := &contracts.MigrationBatchPayload{
					BatchID:        uuid.New().String(),
					RunID:          runID,
					OrganizationID: cloudCfg.OrganizationID,
					Domain:         contracts.DomainGoodsReceipts,
					SequenceNumber: seqNum,
					GoodsReceipts:  chunk,
					IsLastBatch:    false,
					Timestamp:      time.Now(),
				}
				seqNum++
				resp, err := cloudClient.SendBatchWithRetry(ctx, payload)
				if err != nil {
					return totalStaged, totalFailed, lastWatermark, err
				}
				totalStaged += int64(resp.RecordsStaged)
				totalFailed += int64(resp.RecordsFailed)
				lastWatermark = chunk[len(chunk)-1].ReceiptDate.Format(time.RFC3339)
				e.broadcastProgress(runID, domain, totalStaged, -1)
			}
		}
		return totalStaged, totalFailed, lastWatermark, nil

	case contracts.DomainStockMovements:
		ext := extractors.NewStockMovementExtractor(mssqlClient)
		var totalStaged, totalFailed int64
		var lastWatermark string
		var seqNum int
		start := time.Date(2024, 1, 1, 0, 0, 0, 0, time.UTC)
		if e.cfg != nil && e.cfg.StockMovementStartDate != "" {
			if parsed, pErr := time.Parse("2006-01-02", e.cfg.StockMovementStartDate); pErr == nil {
				start = parsed
				log.Printf("[ETL] Resuming stock_movements from configured start date: %s", start.Format("2006-01-02"))
			}
		}
		for _, win := range dateWindows(start, time.Now(), 1) {
			select {
			case <-ctx.Done():
				return totalStaged, totalFailed, lastWatermark, ctx.Err()
			default:
			}
			var moves []mappings.CanonicalStockMovement
			err := e.retryMSSQLExtract(ctx, runID, domain, fmt.Sprintf("stock_movements window %s–%s", win[0].Format("2006-01"), win[1].Format("2006-01")), totalStaged, func(c *db.MSSQLClient) error {
				ext = extractors.NewStockMovementExtractor(c)
				var eErr error
				moves, eErr = ext.ExtractStockMovements(ctx, win[0], win[1])
				return eErr
			})
			if err != nil {
				return totalStaged, totalFailed, lastWatermark, fmt.Errorf("stock_movements window %s–%s: %w", win[0].Format("2006-01"), win[1].Format("2006-01"), err)
			}
			if len(moves) == 0 {
				continue
			}
			for i := 0; i < len(moves); i += batchSize {
				end := i + batchSize
				if end > len(moves) {
					end = len(moves)
				}
				chunk := moves[i:end]
				payload := &contracts.MigrationBatchPayload{
					BatchID:        uuid.New().String(),
					RunID:          runID,
					OrganizationID: cloudCfg.OrganizationID,
					Domain:         domain,
					SequenceNumber: seqNum,
					StockMovements: chunk,
					IsLastBatch:    false,
					Timestamp:      time.Now(),
				}
				seqNum++
				resp, err := cloudClient.SendBatchWithRetry(ctx, payload)
				if err != nil {
					return totalStaged, totalFailed, lastWatermark, err
				}
				totalStaged += int64(resp.RecordsStaged)
				totalFailed += int64(resp.RecordsFailed)
				lastWatermark = chunk[len(chunk)-1].MovementDate.Format(time.RFC3339)
				e.broadcastProgress(runID, domain, totalStaged, -1)
			}
		}
		return totalStaged, totalFailed, lastWatermark, nil

	case contracts.DomainSalesOrders:
		ext := extractors.NewSalesExtractor(mssqlClient)
		var totalStaged, totalFailed int64
		var lastWatermark string
		var seqNum int
		// Stream in 3-month windows to avoid loading the entire history into memory.
		for _, win := range dateWindows(time.Date(2000, 1, 1, 0, 0, 0, 0, time.UTC), time.Now(), 3) {
			select {
			case <-ctx.Done():
				return totalStaged, totalFailed, lastWatermark, ctx.Err()
			default:
			}
			var orders []mappings.CanonicalSalesOrder
			err := e.retryMSSQLExtract(ctx, runID, domain, fmt.Sprintf("sales_orders window %s–%s", win[0].Format("2006-01"), win[1].Format("2006-01")), totalStaged, func(c *db.MSSQLClient) error {
				ext = extractors.NewSalesExtractor(c)
				var eErr error
				orders, eErr = ext.ExtractSalesOrders(ctx, win[0], win[1])
				return eErr
			})
			if err != nil {
				return totalStaged, totalFailed, lastWatermark, fmt.Errorf("sales_orders window %s–%s: %w", win[0].Format("2006-01"), win[1].Format("2006-01"), err)
			}
			if len(orders) == 0 {
				continue
			}
			for i := 0; i < len(orders); i += batchSize {
				end := i + batchSize
				if end > len(orders) {
					end = len(orders)
				}
				chunk := orders[i:end]
				payload := &contracts.MigrationBatchPayload{
					BatchID:        uuid.New().String(),
					RunID:          runID,
					OrganizationID: cloudCfg.OrganizationID,
					Domain:         domain,
					SequenceNumber: seqNum,
					SalesOrders:    chunk,
					IsLastBatch:    false, // windows may continue
					Timestamp:      time.Now(),
				}
				seqNum++
				resp, err := cloudClient.SendBatchWithRetry(ctx, payload)
				if err != nil {
					return totalStaged, totalFailed, lastWatermark, err
				}
				totalStaged += int64(resp.RecordsStaged)
				totalFailed += int64(resp.RecordsFailed)
				lastWatermark = chunk[len(chunk)-1].OrderDate.Format(time.RFC3339)
				e.broadcastProgress(runID, domain, totalStaged, -1)
			}
		}
		return totalStaged, totalFailed, lastWatermark, nil

	case contracts.DomainInvoices:
		ext := extractors.NewSalesExtractor(mssqlClient)
		var totalStaged, totalFailed int64
		var lastWatermark string
		var seqNum int
		start := time.Date(2000, 1, 1, 0, 0, 0, 0, time.UTC)
		if e.cfg != nil && e.cfg.InvoiceStartDate != "" {
			if parsed, pErr := time.Parse("2006-01-02", e.cfg.InvoiceStartDate); pErr == nil {
				start = parsed
				log.Printf("[ETL] Resuming invoices from configured start date: %s", start.Format("2006-01-02"))
			}
		}
		// Stream in 1-month windows to bound memory usage and avoid MSSQL timeouts on OINV.
		// Each window extracts headers+lines for that period only, sends batches,
		// then releases memory before the next window starts.
		for _, win := range dateWindows(start, time.Now(), 1) {
			select {
			case <-ctx.Done():
				return totalStaged, totalFailed, lastWatermark, ctx.Err()
			default:
			}
			var invoices []mappings.CanonicalInvoice
			extErr := e.retryMSSQLExtract(ctx, runID, domain, fmt.Sprintf("invoices window %s–%s", win[0].Format("2006-01"), win[1].Format("2006-01")), totalStaged, func(c *db.MSSQLClient) error {
				ext = extractors.NewSalesExtractor(c)
				var eErr error
				invoices, eErr = ext.ExtractInvoices(ctx, win[0], win[1])
				return eErr
			})
			if extErr != nil {
				return totalStaged, totalFailed, lastWatermark, fmt.Errorf("invoices window %s–%s: %w", win[0].Format("2006-01"), win[1].Format("2006-01"), extErr)
			}
			if len(invoices) == 0 {
				continue
			}
			for i := 0; i < len(invoices); i += batchSize {
				end := i + batchSize
				if end > len(invoices) {
					end = len(invoices)
				}
				chunk := invoices[i:end]
				payload := &contracts.MigrationBatchPayload{
					BatchID:        uuid.New().String(),
					RunID:          runID,
					OrganizationID: cloudCfg.OrganizationID,
					Domain:         domain,
					SequenceNumber: seqNum,
					Invoices:       chunk,
					IsLastBatch:    false, // windows may continue
					Timestamp:      time.Now(),
				}
				seqNum++
				resp, err := cloudClient.SendBatchWithRetry(ctx, payload)
				if err != nil {
					return totalStaged, totalFailed, lastWatermark, err
				}
				totalStaged += int64(resp.RecordsStaged)
				totalFailed += int64(resp.RecordsFailed)
				lastWatermark = chunk[len(chunk)-1].InvoiceDate.Format(time.RFC3339)
				e.broadcastProgress(runID, domain, totalStaged, -1)
			}
		}
		return totalStaged, totalFailed, lastWatermark, nil

	case contracts.DomainIncomingPayments:
		ext := extractors.NewPaymentExtractor(mssqlClient)
		var totalStaged, totalFailed int64
		var lastWatermark string
		var seqNum int
		start := time.Date(2024, 1, 1, 0, 0, 0, 0, time.UTC)
		for _, win := range dateWindows(start, time.Now(), 3) {
			select {
			case <-ctx.Done():
				return totalStaged, totalFailed, lastWatermark, ctx.Err()
			default:
			}
			var payments []mappings.CanonicalIncomingPayment
			err := e.retryMSSQLExtract(ctx, runID, domain, fmt.Sprintf("incoming_payments window %s–%s", win[0].Format("2006-01"), win[1].Format("2006-01")), totalStaged, func(c *db.MSSQLClient) error {
				ext = extractors.NewPaymentExtractor(c)
				var eErr error
				payments, eErr = ext.ExtractIncomingPayments(ctx, win[0], win[1])
				return eErr
			})
			if err != nil {
				return totalStaged, totalFailed, lastWatermark, fmt.Errorf("incoming_payments window %s–%s: %w", win[0].Format("2006-01"), win[1].Format("2006-01"), err)
			}
			if len(payments) == 0 {
				continue
			}
			for i := 0; i < len(payments); i += batchSize {
				end := i + batchSize
				if end > len(payments) {
					end = len(payments)
				}
				chunk := payments[i:end]
				payload := &contracts.MigrationBatchPayload{
					BatchID:          uuid.New().String(),
					RunID:            runID,
					OrganizationID:   cloudCfg.OrganizationID,
					Domain:           domain,
					SequenceNumber:   seqNum,
					IncomingPayments: chunk,
					IsLastBatch:      false,
					Timestamp:        time.Now(),
				}
				seqNum++
				resp, err := cloudClient.SendBatchWithRetry(ctx, payload)
				if err != nil {
					return totalStaged, totalFailed, lastWatermark, err
				}
				totalStaged += int64(resp.RecordsStaged)
				totalFailed += int64(resp.RecordsFailed)
				lastWatermark = chunk[len(chunk)-1].PaymentDate.Format(time.RFC3339)
				e.broadcastProgress(runID, domain, totalStaged, -1)
			}
		}
		return totalStaged, totalFailed, lastWatermark, nil

	case contracts.DomainOutgoingPayments:
		// A31: supplier payments (OVPM/VPM2) → vendor_payments + PO amount_paid.
		ext := extractors.NewPaymentExtractor(mssqlClient)
		var totalStaged, totalFailed int64
		var lastWatermark string
		var seqNum int
		start := time.Date(2024, 1, 1, 0, 0, 0, 0, time.UTC)
		for _, win := range dateWindows(start, time.Now(), 3) {
			select {
			case <-ctx.Done():
				return totalStaged, totalFailed, lastWatermark, ctx.Err()
			default:
			}
			var payments []mappings.CanonicalOutgoingPayment
			err := e.retryMSSQLExtract(ctx, runID, domain, fmt.Sprintf("outgoing_payments window %s–%s", win[0].Format("2006-01"), win[1].Format("2006-01")), totalStaged, func(c *db.MSSQLClient) error {
				ext = extractors.NewPaymentExtractor(c)
				var eErr error
				payments, eErr = ext.ExtractOutgoingPayments(ctx, win[0], win[1])
				return eErr
			})
			if err != nil {
				return totalStaged, totalFailed, lastWatermark, fmt.Errorf("outgoing_payments window %s–%s: %w", win[0].Format("2006-01"), win[1].Format("2006-01"), err)
			}
			if len(payments) == 0 {
				continue
			}
			for i := 0; i < len(payments); i += batchSize {
				end := i + batchSize
				if end > len(payments) {
					end = len(payments)
				}
				chunk := payments[i:end]
				payload := &contracts.MigrationBatchPayload{
					BatchID:          uuid.New().String(),
					RunID:            runID,
					OrganizationID:   cloudCfg.OrganizationID,
					Domain:           domain,
					SequenceNumber:   seqNum,
					OutgoingPayments: chunk,
					IsLastBatch:      false,
					Timestamp:        time.Now(),
				}
				seqNum++
				resp, err := cloudClient.SendBatchWithRetry(ctx, payload)
				if err != nil {
					return totalStaged, totalFailed, lastWatermark, err
				}
				totalStaged += int64(resp.RecordsStaged)
				totalFailed += int64(resp.RecordsFailed)
				lastWatermark = chunk[len(chunk)-1].PaymentDate.Format(time.RFC3339)
				e.broadcastProgress(runID, domain, totalStaged, -1)
			}
		}
		return totalStaged, totalFailed, lastWatermark, nil

	case contracts.DomainSalesReturns:
		// A21: A/R Credit Memos (ORIN) + A/R Returns (ORDN) → sales_returns.
		// Start from 2024-01-01 (do not couple to InvoiceStartDate, which may be
		// advanced manually to resume mid-migration invoice windows).
		ext := extractors.NewSalesExtractor(mssqlClient)
		var totalStaged, totalFailed int64
		var lastWatermark string
		var seqNum int
		start := time.Date(2024, 1, 1, 0, 0, 0, 0, time.UTC)
		for _, win := range dateWindows(start, time.Now(), 3) {
			select {
			case <-ctx.Done():
				return totalStaged, totalFailed, lastWatermark, ctx.Err()
			default:
			}
			var creditMemos, returnOrders []mappings.CanonicalSalesReturn
			err := e.retryMSSQLExtract(ctx, runID, domain, fmt.Sprintf("sales_returns window %s–%s", win[0].Format("2006-01"), win[1].Format("2006-01")), totalStaged, func(c *db.MSSQLClient) error {
				ext = extractors.NewSalesExtractor(c)
				var eErr error
				creditMemos, eErr = ext.ExtractSalesReturns(ctx, win[0], win[1], "credit_memo")
				if eErr != nil {
					return eErr
				}
				returnOrders, eErr = ext.ExtractSalesReturns(ctx, win[0], win[1], "return")
				return eErr
			})
			if err != nil {
				return totalStaged, totalFailed, lastWatermark, fmt.Errorf("sales_returns window %s–%s: %w", win[0].Format("2006-01"), win[1].Format("2006-01"), err)
			}
			returns := append(creditMemos, returnOrders...)
			if len(returns) == 0 {
				continue
			}
			for i := 0; i < len(returns); i += batchSize {
				end := i + batchSize
				if end > len(returns) {
					end = len(returns)
				}
				chunk := returns[i:end]
				payload := &contracts.MigrationBatchPayload{
					BatchID:        uuid.New().String(),
					RunID:          runID,
					OrganizationID: cloudCfg.OrganizationID,
					Domain:         domain,
					SequenceNumber: seqNum,
					SalesReturns:   chunk,
					IsLastBatch:    false,
					Timestamp:      time.Now(),
				}
				seqNum++
				resp, err := cloudClient.SendBatchWithRetry(ctx, payload)
				if err != nil {
					return totalStaged, totalFailed, lastWatermark, err
				}
				totalStaged += int64(resp.RecordsStaged)
				totalFailed += int64(resp.RecordsFailed)
				lastWatermark = chunk[len(chunk)-1].ReturnDate.Format(time.RFC3339)
				e.broadcastProgress(runID, domain, totalStaged, -1)
			}
		}
		return totalStaged, totalFailed, lastWatermark, nil

	case contracts.DomainTransfers, "transfers":
		// A22: inventory transfers (OWTR/WTR1) → transfer_requests. Must
		// precede stock_movements so TransType 67 movements resolve reference_id.
		ext := extractors.NewPurchasingExtractor(mssqlClient)
		var totalStaged, totalFailed int64
		var lastWatermark string
		var seqNum int
		start := time.Date(2024, 1, 1, 0, 0, 0, 0, time.UTC)
		for _, win := range dateWindows(start, time.Now(), 3) {
			select {
			case <-ctx.Done():
				return totalStaged, totalFailed, lastWatermark, ctx.Err()
			default:
			}
			var transfers []mappings.CanonicalTransfer
			err := e.retryMSSQLExtract(ctx, runID, domain, fmt.Sprintf("transfer_requests window %s–%s", win[0].Format("2006-01"), win[1].Format("2006-01")), totalStaged, func(c *db.MSSQLClient) error {
				ext = extractors.NewPurchasingExtractor(c)
				var eErr error
				transfers, eErr = ext.ExtractTransfers(ctx, win[0], win[1])
				return eErr
			})
			if err != nil {
				return totalStaged, totalFailed, lastWatermark, fmt.Errorf("transfer_requests window %s–%s: %w", win[0].Format("2006-01"), win[1].Format("2006-01"), err)
			}
			if len(transfers) == 0 {
				continue
			}
			for i := 0; i < len(transfers); i += batchSize {
				end := i + batchSize
				if end > len(transfers) {
					end = len(transfers)
				}
				chunk := transfers[i:end]
				payload := &contracts.MigrationBatchPayload{
					BatchID:        uuid.New().String(),
					RunID:          runID,
					OrganizationID: cloudCfg.OrganizationID,
					Domain:         contracts.DomainTransfers,
					SequenceNumber: seqNum,
					Transfers:      chunk,
					IsLastBatch:    false,
					Timestamp:      time.Now(),
				}
				seqNum++
				resp, err := cloudClient.SendBatchWithRetry(ctx, payload)
				if err != nil {
					return totalStaged, totalFailed, lastWatermark, err
				}
				totalStaged += int64(resp.RecordsStaged)
				totalFailed += int64(resp.RecordsFailed)
				lastWatermark = chunk[len(chunk)-1].TransferDate.Format(time.RFC3339)
				e.broadcastProgress(runID, domain, totalStaged, -1)
			}
		}
		return totalStaged, totalFailed, lastWatermark, nil

	case contracts.DomainPriceLists:
		ext := extractors.NewCatalogExtractor(mssqlClient)
		agentCfg := config.Get()
		priceLists, err := ext.ExtractPriceListsWithMappings(ctx, agentCfg.DefaultPriceListNum, agentCfg.PriceListMappings)
		if err != nil {
			return 0, 0, "", err
		}
		priceItems, err := ext.ExtractPriceListItems(ctx)
		if err != nil {
			return 0, 0, "", err
		}
		var totalStaged int64
		// Send price list headers first (usually small, single batch)
		if len(priceLists) > 0 {
			headerPayload := &contracts.MigrationBatchPayload{
				BatchID:        uuid.New().String(),
				RunID:          runID,
				OrganizationID: cloudCfg.OrganizationID,
				Domain:         domain,
				SequenceNumber: 0,
				PriceLists:     priceLists,
				IsLastBatch:    len(priceItems) == 0,
				Timestamp:      time.Now(),
			}
			resp, err := cloudClient.SendBatchWithRetry(ctx, headerPayload)
			if err != nil {
				return 0, 0, "", err
			}
			totalStaged += int64(resp.RecordsStaged)
		}
		// Send price items in chunks
		for i := 0; i < len(priceItems); i += batchSize {
			end := i + batchSize
			if end > len(priceItems) {
				end = len(priceItems)
			}
			chunk := priceItems[i:end]
			payload := &contracts.MigrationBatchPayload{
				BatchID:        uuid.New().String(),
				RunID:          runID,
				OrganizationID: cloudCfg.OrganizationID,
				Domain:         domain,
				SequenceNumber: (i / batchSize) + 1,
				PriceItems:     chunk,
				IsLastBatch:    end == len(priceItems),
				Timestamp:      time.Now(),
			}
			resp, err := cloudClient.SendBatchWithRetry(ctx, payload)
			if err != nil {
				return totalStaged, 0, "", err
			}
			totalStaged += int64(resp.RecordsStaged)
			e.broadcastProgress(runID, domain, totalStaged, int64(len(priceItems)))
		}
		return totalStaged, 0, "", nil

	case contracts.DomainBPAddresses:
		ext := extractors.NewPartnersExtractor(mssqlClient)
		addresses, err := ext.ExtractBPAddresses(ctx)
		if err != nil {
			return 0, 0, "", err
		}
		var totalStaged int64
		for i := 0; i < len(addresses); i += batchSize {
			end := i + batchSize
			if end > len(addresses) {
				end = len(addresses)
			}
			chunk := addresses[i:end]
			payload := &contracts.MigrationBatchPayload{
				BatchID:        uuid.New().String(),
				RunID:          runID,
				OrganizationID: cloudCfg.OrganizationID,
				Domain:         domain,
				SequenceNumber: i / batchSize,
				BPAddresses:    chunk,
				IsLastBatch:    end == len(addresses),
				Timestamp:      time.Now(),
			}
			resp, err := cloudClient.SendBatchWithRetry(ctx, payload)
			if err != nil {
				return totalStaged, 0, "", err
			}
			totalStaged += int64(resp.RecordsStaged)
			e.broadcastProgress(runID, domain, totalStaged, int64(len(addresses)))
		}
		return totalStaged, 0, "", nil
	}

	return 0, 0, "", fmt.Errorf("unsupported migration domain: %s", domain)
}

// normalizeDomainOrder reorders and de-duplicates caller-selected domains into
// the canonical dependency order (defaultDomainOrder). Unknown domains are
// kept at the end.
func normalizeDomainOrder(selected []contracts.DomainType) []contracts.DomainType {
	position := make(map[contracts.DomainType]int, len(defaultDomainOrder))
	for i, d := range defaultDomainOrder {
		position[d] = i
	}

	seen := make(map[contracts.DomainType]bool, len(selected))
	ordered := make([]contracts.DomainType, 0, len(selected))
	var unknown []contracts.DomainType
	for _, d := range selected {
		d = contracts.NormalizeDomain(d)
		if seen[d] {
			continue
		}
		seen[d] = true
		if _, known := position[d]; known {
			ordered = append(ordered, d)
		} else {
			unknown = append(unknown, d)
		}
	}
	sort.Slice(ordered, func(i, j int) bool {
		return position[ordered[i]] < position[ordered[j]]
	})
	return append(ordered, unknown...)
}

// retryMSSQLExtract executes an MSSQL extraction function with up to 5 attempts,
// refreshing the MSSQL client connection between retries to recover from transient
// network resets (wsarecv) or query timeouts.
func (e *Engine) retryMSSQLExtract(ctx context.Context, runID string, domain contracts.DomainType, label string, processedSoFar int64, fn func(*db.MSSQLClient) error) error {
	client, err := e.getMSSQLClient()
	if err != nil {
		return err
	}
	var lastErr error
	for attempt := 1; attempt <= 5; attempt++ {
		lastErr = fn(client)
		if lastErr == nil {
			return nil
		}
		warnMsg := fmt.Sprintf("%s attempt %d/5 failed: %v. Retrying in %ds...", label, attempt, lastErr, attempt*10)
		log.Printf("[ETL] Warning: %s", warnMsg)
		e.sqlite.Log(ctx, runID, string(domain), "WARN", warnMsg)
		e.broadcast(ProgressEvent{
			Type:           "step_progress",
			RunID:          runID,
			Domain:         domain,
			Status:         contracts.StatusRunning,
			ProcessedCount: processedSoFar,
			TotalRecords:   -1,
			Message:        "WARN: " + warnMsg,
			Timestamp:      time.Now(),
		})
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-time.After(time.Duration(attempt*10) * time.Second):
		}
		if refreshed, rErr := e.getMSSQLClient(); rErr == nil {
			client = refreshed
		}
	}
	return lastErr
}

// broadcastProgress sends a step_progress event during chunked batch processing.
// Pass total = -1 when the total is unknown (streaming window mode).
func (e *Engine) broadcastProgress(runID string, domain contracts.DomainType, processed, total int64) {
	if strings.HasPrefix(runID, "downstream") {
		return
	}
	pct := 0.0
	if total > 0 {
		pct = float64(processed) / float64(total) * 100
	}
	msg := fmt.Sprintf("Processing %s: %d records ingested", domain, processed)
	if total > 0 {
		msg = fmt.Sprintf("Processing %s: %d/%d records", domain, processed, total)
	}
	e.broadcast(ProgressEvent{
		Type:           "step_progress",
		RunID:          runID,
		Domain:         domain,
		Status:         contracts.StatusRunning,
		ProcessedCount: processed,
		TotalRecords:   total,
		Percentage:     pct,
		Message:        msg,
		Timestamp:      time.Now(),
	})
}

// dateWindows splits [start, end] into consecutive N-month windows.
// Returns a slice of [windowStart, windowEnd] pairs covering the full range.
func dateWindows(start, end time.Time, monthsPerWindow int) [][2]time.Time {
	var windows [][2]time.Time
	win := start
	for win.Before(end) {
		next := win.AddDate(0, monthsPerWindow, 0)
		if next.After(end) {
			next = end
		}
		windows = append(windows, [2]time.Time{win, next})
		win = next
	}
	return windows
}
