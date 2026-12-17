package possync

import (
	"context"
	"crypto/sha256"
	"crypto/tls"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net"
	"net/url"
	"os"
	"sort"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/NasTecSol/nembus-core/grpc/syncpb"
	"github.com/NasTecSol/nembus-core/middleware"
	"github.com/NasTecSol/nembus-core/repository"
	"github.com/NasTecSol/nembus-core/telemetry"
	orderautomationschema "github.com/NasTecSol/nembus-core/zatca/schema"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"google.golang.org/grpc"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/connectivity"
	"google.golang.org/grpc/credentials"
	"google.golang.org/grpc/credentials/insecure"
	"google.golang.org/grpc/keepalive"
	"google.golang.org/grpc/metadata"
	"google.golang.org/grpc/status"
	"google.golang.org/protobuf/types/known/timestamppb"
)

const OutboxResilienceDDL = `
ALTER TABLE IF EXISTS sync_queue
	ALTER COLUMN entity_id TYPE TEXT USING entity_id::text;
ALTER TABLE IF EXISTS sync_queue
	ADD COLUMN IF NOT EXISTS priority INTEGER DEFAULT 0,
	ADD COLUMN IF NOT EXISTS error_class VARCHAR(32),
	ADD COLUMN IF NOT EXISTS next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	ADD COLUMN IF NOT EXISTS quarantined_at TIMESTAMPTZ,
	ADD COLUMN IF NOT EXISTS outbox_uuid UUID NOT NULL DEFAULT gen_random_uuid();
CREATE INDEX IF NOT EXISTS idx_sync_queue_pending_v2
	ON sync_queue(status, next_attempt_at ASC, priority DESC, id ASC)
	WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS idx_sync_queue_correlation
	ON sync_queue(correlation_id, id ASC)
	WHERE status = 'pending';
ALTER TABLE IF EXISTS local_device_config
	ADD COLUMN IF NOT EXISTS sync_token TEXT,
	ADD COLUMN IF NOT EXISTS terminal_code TEXT;

CREATE OR REPLACE FUNCTION trg_enqueue_sync_outbox()
RETURNS TRIGGER AS $$
DECLARE
    entity_name VARCHAR(50);
    prio INTEGER := 5;
    corr_id VARCHAR(100);
    existing_id BIGINT;
BEGIN
    -- Prevent echo-loop re-queuing when rows are applied from Cloud StreamPull/StreamChanges
    IF current_setting('nembus.sync_applier', true) = 'true' THEN
        RETURN NEW;
    END IF;

    entity_name := TG_ARGV[0];
    IF entity_name = 'pos_transactions' OR entity_name = 'pos_payments' OR entity_name = 'sales_returns' THEN
        prio := 10;
    END IF;

    corr_id := COALESCE(NULLIF(current_setting('nembus.correlation_id', true), ''), pg_current_xact_id()::text);

    -- Coalesce same-(correlation_id, entity_type, entity_id) pending rows within the same transaction
    SELECT id INTO existing_id
    FROM sync_queue
    WHERE correlation_id = corr_id
      AND entity_type = entity_name
      AND entity_id = NEW.id::text
      AND status = 'pending'
    ORDER BY id DESC
    LIMIT 1;

    IF existing_id IS NOT NULL THEN
        UPDATE sync_queue
        SET payload = row_to_json(NEW)::jsonb
        WHERE id = existing_id;
    ELSE
        INSERT INTO sync_queue (entity_type, entity_id, action, payload, status, priority, correlation_id)
        VALUES (
            entity_name,
            NEW.id::text,
            TG_OP,
            row_to_json(NEW)::jsonb,
            'pending',
            prio,
            corr_id
        );
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_sync_pos_transactions ON pos_transactions;
CREATE TRIGGER trg_sync_pos_transactions
    AFTER INSERT OR UPDATE ON pos_transactions
    FOR EACH ROW
    EXECUTE FUNCTION trg_enqueue_sync_outbox('pos_transactions');

-- Install the complete POS transactional outbox on every runtime schema check.
-- A cloned database can carry migration history that causes Goose to skip the
-- local POS extension migration, while the separate ZATCA outbox still works.
DROP TRIGGER IF EXISTS trg_sync_user_biometric_templates ON user_biometric_templates;
CREATE TRIGGER trg_sync_user_biometric_templates AFTER INSERT OR UPDATE ON user_biometric_templates FOR EACH ROW EXECUTE FUNCTION trg_enqueue_sync_outbox('user_biometric_templates');
DROP TRIGGER IF EXISTS trg_sync_pos_transaction_lines ON pos_transaction_lines;
CREATE TRIGGER trg_sync_pos_transaction_lines AFTER INSERT ON pos_transaction_lines FOR EACH ROW EXECUTE FUNCTION trg_enqueue_sync_outbox('pos_transaction_lines');
DROP TRIGGER IF EXISTS trg_sync_pos_payments ON pos_payments;
CREATE TRIGGER trg_sync_pos_payments AFTER INSERT ON pos_payments FOR EACH ROW EXECUTE FUNCTION trg_enqueue_sync_outbox('pos_payments');
DROP TRIGGER IF EXISTS trg_sync_cashier_sessions ON cashier_sessions;
CREATE TRIGGER trg_sync_cashier_sessions AFTER INSERT OR UPDATE ON cashier_sessions FOR EACH ROW EXECUTE FUNCTION trg_enqueue_sync_outbox('cashier_sessions');
DROP TRIGGER IF EXISTS trg_sync_sales_returns ON sales_returns;
CREATE TRIGGER trg_sync_sales_returns AFTER INSERT OR UPDATE ON sales_returns FOR EACH ROW EXECUTE FUNCTION trg_enqueue_sync_outbox('sales_returns');
DROP TRIGGER IF EXISTS trg_sync_sales_return_lines ON sales_return_lines;
CREATE TRIGGER trg_sync_sales_return_lines AFTER INSERT ON sales_return_lines FOR EACH ROW EXECUTE FUNCTION trg_enqueue_sync_outbox('sales_return_lines');
DROP TRIGGER IF EXISTS trg_sync_stock_movements ON stock_movements;
CREATE TRIGGER trg_sync_stock_movements AFTER INSERT ON stock_movements FOR EACH ROW WHEN (NEW.movement_type IN ('stock_adjustment', 'adjustment', 'waste', 'damage', 'physical_count', 'recipe_deduction', 'recipe_reversal')) EXECUTE FUNCTION trg_enqueue_sync_outbox('stock_movements');
DROP TRIGGER IF EXISTS trg_sync_restaurant_orders ON restaurant_orders;
CREATE TRIGGER trg_sync_restaurant_orders AFTER INSERT OR UPDATE ON restaurant_orders FOR EACH ROW EXECUTE FUNCTION trg_enqueue_sync_outbox('restaurant_orders');
DROP TRIGGER IF EXISTS trg_sync_restaurant_order_items ON restaurant_order_items;
CREATE TRIGGER trg_sync_restaurant_order_items AFTER INSERT OR UPDATE ON restaurant_order_items FOR EACH ROW EXECUTE FUNCTION trg_enqueue_sync_outbox('restaurant_order_items');
DROP TRIGGER IF EXISTS trg_sync_kitchen_stations ON kitchen_stations;
CREATE TRIGGER trg_sync_kitchen_stations AFTER INSERT OR UPDATE ON kitchen_stations FOR EACH ROW EXECUTE FUNCTION trg_enqueue_sync_outbox('kitchen_stations');
DROP TRIGGER IF EXISTS trg_sync_kitchen_station_menu_items ON kitchen_station_menu_items;
CREATE TRIGGER trg_sync_kitchen_station_menu_items AFTER INSERT OR UPDATE ON kitchen_station_menu_items FOR EACH ROW EXECUTE FUNCTION trg_enqueue_sync_outbox('kitchen_station_menu_items');
DROP TRIGGER IF EXISTS trg_sync_kitchen_station_tasks ON kitchen_station_tasks;
CREATE TRIGGER trg_sync_kitchen_station_tasks AFTER INSERT OR UPDATE ON kitchen_station_tasks FOR EACH ROW EXECUTE FUNCTION trg_enqueue_sync_outbox('kitchen_station_tasks');
DROP TRIGGER IF EXISTS trg_sync_kitchen_station_task_events ON kitchen_station_task_events;
CREATE TRIGGER trg_sync_kitchen_station_task_events AFTER INSERT OR UPDATE ON kitchen_station_task_events FOR EACH ROW EXECUTE FUNCTION trg_enqueue_sync_outbox('kitchen_station_task_events');
DROP TRIGGER IF EXISTS trg_sync_kitchen_print_jobs ON kitchen_print_jobs;
CREATE TRIGGER trg_sync_kitchen_print_jobs AFTER INSERT OR UPDATE ON kitchen_print_jobs FOR EACH ROW EXECUTE FUNCTION trg_enqueue_sync_outbox('kitchen_print_jobs');
`

// OrderSubmitter submits a fulfilled sales order to ZATCA (satisfied by *localzatca.Reporter and *corezatca.Service).
type OrderSubmitter interface {
	SubmitSalesOrder(context.Context, uuid.UUID) (*repository.ZatcaDocumentChain, error)
}

type SyncService struct {
	ctx                  context.Context
	cancel               context.CancelFunc
	masterPool           *pgxpool.Pool
	cloudURL             string
	tenantSlug           string
	grpcAddr             string
	grpcInsecure         bool
	zatcaCloudURL        string
	outboxSchemaReady    atomic.Bool
	zatcaSchemaReady     atomic.Bool
	zatcaBackfilled      atomic.Bool
	orderAutomationReady atomic.Bool
	missingStoreLogged   atomic.Bool
	lastAppliedSeq       atomic.Int64
	orderSubmitter       OrderSubmitter
	syncMu               sync.Mutex
	syncPending          atomic.Bool
	connMu               sync.Mutex
	conn                 *grpc.ClientConn
	sessionPullAckCh     chan int64
	dbDownFailures       int
	dbNextRetry          time.Time
}

type QuarantinedOutboxItem struct {
	ID            int64      `json:"id"`
	EntityType    string     `json:"entity_type"`
	EntityID      string     `json:"entity_id"`
	Action        string     `json:"action"`
	LastError     string     `json:"last_error"`
	ErrorClass    string     `json:"error_class"`
	RetryCount    int        `json:"retry_count"`
	CreatedAt     time.Time  `json:"created_at"`
	QuarantinedAt *time.Time `json:"quarantined_at,omitempty"`
}

type SyncQueueStatus struct {
	PendingCount     int64                   `json:"pending_count"`
	QuarantinedCount int64                   `json:"quarantined_count"`
	QuarantinedItems []QuarantinedOutboxItem `json:"quarantined_items"`
}

type OutboxItem struct {
	ID            int64           `json:"id"`
	OutboxUUID    string          `json:"outbox_uuid"`
	EntityType    string          `json:"entity_type"`
	EntityID      string          `json:"entity_id"`
	Action        string          `json:"action"`
	Payload       json.RawMessage `json:"payload"`
	CreatedAt     time.Time       `json:"created_at"`
	CorrelationID *string         `json:"correlation_id"`
}

// CorrelationBatch groups all OutboxItems sharing a correlation_id (plus any synthesized
// parent checkout items) for atomic transaction apply on Cloud.
type CorrelationBatch struct {
	BatchID   string
	Events    []OutboxItem
	OutboxIDs []int64
}

func NewSyncService(ctx context.Context, pool *pgxpool.Pool, cloudURL, slug string) *SyncService {
	grpcTarget := extractGRPCTarget(cloudURL)
	if ctx == nil {
		ctx = context.Background()
	}
	workerCtx, cancel := context.WithCancel(ctx)

	return &SyncService{
		ctx:              workerCtx,
		cancel:           cancel,
		masterPool:       pool,
		cloudURL:         cloudURL,
		tenantSlug:       slug,
		grpcAddr:         grpcTarget,
		grpcInsecure:     isLoopbackOrTestTarget(grpcTarget) || strings.EqualFold(os.Getenv("NEMBUS_GRPC_INSECURE"), "true"),
		sessionPullAckCh: make(chan int64, 8),
	}
}

// enqueuePullAckSeq notifies the active StreamSession (if any) that the POS applied
// change_log events through the given sequence watermark.
func (s *SyncService) enqueuePullAckSeq(seq int64) {
	if s == nil || seq <= 0 || s.sessionPullAckCh == nil {
		return
	}
	select {
	case s.sessionPullAckCh <- seq:
	default:
		select {
		case <-s.sessionPullAckCh:
		default:
		}
		select {
		case s.sessionPullAckCh <- seq:
		default:
		}
	}
}

func extractGRPCTarget(target string) string {
	if target == "" {
		return "localhost:50051"
	}
	if strings.Contains(target, ":") && !strings.Contains(target, "://") {
		return target
	}
	if !strings.Contains(target, "://") {
		target = "http://" + target
	}
	parsed, err := url.Parse(target)
	if err != nil {
		return "localhost:50051"
	}
	host := parsed.Hostname()
	if host == "" {
		host = "localhost"
	}
	port := parsed.Port()
	if port == "" {
		port = "50051"
	}
	return fmt.Sprintf("%s:%s", host, port)
}

func isLoopbackOrTestTarget(target string) bool {
	if strings.HasPrefix(target, "passthrough:///") || strings.HasPrefix(target, "bufnet") {
		return true
	}
	host, _, err := net.SplitHostPort(target)
	if err != nil {
		host = target
	}
	host = strings.Trim(strings.ToLower(strings.TrimSpace(host)), "[]")
	if host == "" || host == "localhost" || host == "127.0.0.1" || host == "::1" {
		return true
	}
	if ip := net.ParseIP(host); ip != nil && ip.IsLoopback() {
		return true
	}
	return false
}

func (s *SyncService) Start() {
	// Immediate sync on startup, persistent StreamSession listener, and 15s fallback ticker
	go s.performSync()
	go s.runSessionLoop()

	ticker := time.NewTicker(15 * time.Second)
	go func() {
		defer ticker.Stop()
		for {
			select {
			case <-s.ctx.Done():
				return
			case <-ticker.C:
				s.performSync()
			}
		}
	}()
	log.Printf("🔄 gRPC Sync Service started for tenant [%s] (target: %s, insecure_transport: %t, interval: 15s)", s.tenantSlug, s.grpcAddr, s.grpcInsecure)
}

func (s *SyncService) ConfigureZatcaSync(cloudURL string) { s.zatcaCloudURL = cloudURL }

func (s *SyncService) ConfigureGRPCInsecure(insecure bool) { s.grpcInsecure = insecure }

func (s *SyncService) ConfigureOrderAutomation(submitter OrderSubmitter) {
	s.orderSubmitter = submitter
}

// Stop cancels in-flight RPCs, closes the shared gRPC connection, and waits for the worker to leave the database.
func (s *SyncService) Stop() {
	s.cancel()
	s.syncMu.Lock()
	s.syncMu.Unlock()
	s.closeConn()
}

// getOrCreateConn returns the shared gRPC ClientConn for s.grpcAddr, creating one
// lazily or replacing it if it has entered Shutdown state.
func (s *SyncService) getOrCreateConn() (*grpc.ClientConn, error) {
	s.connMu.Lock()
	defer s.connMu.Unlock()

	if s.conn != nil {
		if s.conn.GetState() != connectivity.Shutdown {
			return s.conn, nil
		}
		_ = s.conn.Close()
		s.conn = nil
	}

	var creds credentials.TransportCredentials
	if s.grpcInsecure {
		creds = insecure.NewCredentials()
	} else {
		creds = credentials.NewTLS(&tls.Config{
			MinVersion: tls.VersionTLS12,
		})
	}

	conn, err := grpc.NewClient(
		s.grpcAddr,
		grpc.WithTransportCredentials(creds),
		grpc.WithStatsHandler(telemetry.GRPCClientStatsHandler()),
		grpc.WithKeepaliveParams(keepalive.ClientParameters{
			Time:                30 * time.Second,
			Timeout:             10 * time.Second,
			PermitWithoutStream: true,
		}),
	)
	if err != nil {
		return nil, err
	}
	s.conn = conn
	return s.conn, nil
}

func (s *SyncService) closeConn() {
	s.connMu.Lock()
	defer s.connMu.Unlock()
	if s.conn != nil {
		_ = s.conn.Close()
		s.conn = nil
	}
}

func (s *SyncService) withSyncMetadata(ctx context.Context, storeID int32, deviceID, syncToken string) context.Context {
	pairs := []string{
		"x-tenant-id", s.tenantSlug,
		syncpb.SyncStoreIDMetadataKey, strconv.FormatInt(int64(storeID), 10),
	}
	if deviceID != "" {
		pairs = append(pairs, syncpb.SyncDeviceIDMetadataKey, deviceID)
	}
	if syncToken != "" {
		pairs = append(pairs, syncpb.SyncTokenMetadataKey, syncToken)
	}
	return metadata.AppendToOutgoingContext(ctx, pairs...)
}

// runSessionLoop maintains a persistent bidirectional StreamSession (Phase 4)
// to receive instant ChangesAvailableNotification signals from Cloud.
func (s *SyncService) runSessionLoop() {
	attempt := 0
	for {
		if s.ctx.Err() != nil || s.masterPool == nil {
			return
		}
		credCtx, cancelCred := context.WithTimeout(s.ctx, 10*time.Second)
		storeID, deviceID, syncToken, err := ReadLocalDeviceCredentials(credCtx, s.masterPool)
		cancelCred()
		if err != nil || storeID <= 0 {
			select {
			case <-s.ctx.Done():
				return
			case <-time.After(5 * time.Second):
				continue
			}
		}

		conn, err := s.getOrCreateConn()
		if err != nil {
			delay := ComputeBackoffDelay(attempt)
			attempt++
			select {
			case <-s.ctx.Done():
				return
			case <-time.After(delay):
				continue
			}
		}

		client := syncpb.NewSyncServiceClient(conn)
		sessionCtx, cancelSession := context.WithCancel(s.withSyncMetadata(s.ctx, storeID, deviceID, syncToken))
		stream, err := client.StreamSession(sessionCtx)
		if err != nil {
			cancelSession()
			if status.Code(err) == codes.Unimplemented {
				log.Printf("[gRPC SYNC] Cloud server does not implement StreamSession yet; relying on 15s polling")
				return
			}
			delay := ComputeBackoffDelay(attempt)
			attempt++
			select {
			case <-s.ctx.Done():
				return
			case <-time.After(delay):
				continue
			}
		}

		attempt = 0
		go func(sendStream syncpb.SyncService_StreamSessionClient) {
			for {
				select {
				case <-sessionCtx.Done():
					return
				case seq := <-s.sessionPullAckCh:
					_ = sendStream.Send(&syncpb.SessionClientMsg{
						Msg: &syncpb.SessionClientMsg_PullAckSeq{PullAckSeq: seq},
					})
				}
			}
		}(stream)

		for {
			msg, recvErr := stream.Recv()
			if recvErr != nil {
				cancelSession()
				if status.Code(recvErr) == codes.Unimplemented {
					return
				}
				break
			}
			if notif := msg.GetChangesAvailable(); notif != nil {
				if notif.LatestSeq > s.lastAppliedSeq.Load() {
					s.SyncNow()
				}
			}
		}

		delay := ComputeBackoffDelay(attempt)
		attempt++
		select {
		case <-s.ctx.Done():
			return
		case <-time.After(delay):
		}
	}
}

func (s *SyncService) ensureOutboxSchema(ctx context.Context) {
	if s.outboxSchemaReady.Load() || s.masterPool == nil {
		return
	}
	if _, err := s.masterPool.Exec(ctx, OutboxResilienceDDL); err != nil {
		log.Printf("[gRPC SYNC] Outbox resilience schema check warning: %v", err)
		return
	}
	s.outboxSchemaReady.Store(true)
}

func (s *SyncService) TenantSlug() string { return s.tenantSlug }

// SyncNow triggers immediate outbox draining and delta fetch
func (s *SyncService) SyncNow() {
	go s.performSync()
}

func (s *SyncService) performSync() {
	// Startup, the timer and SyncNow can overlap. Only one worker may drain
	// the queue, otherwise the same failure consumes several retries at once.
	if !s.syncMu.TryLock() {
		s.syncPending.Store(true)
		return
	}
	defer func() {
		s.syncMu.Unlock()
		if s.syncPending.Swap(false) && s.ctx != nil && s.ctx.Err() == nil {
			go s.performSync()
		}
	}()
	if s.masterPool == nil || s.ctx.Err() != nil {
		return
	}
	started := time.Now()
	if !s.checkLocalDBHealth(started) {
		return
	}
	if s.orderSubmitter != nil {
		if !s.orderAutomationReady.Load() {
			if _, err := s.masterPool.Exec(s.ctx, orderautomationschema.DDL); err != nil {
				log.Printf("[ZATCA ORDER] Job installation failed: %v", err)
			} else {
				s.orderAutomationReady.Store(true)
			}
		}
		if s.orderAutomationReady.Load() {
			orderCtx, cancel := context.WithTimeout(telemetry.WithTenantSlug(s.ctx, s.tenantSlug), 60*time.Second)
			zatcaStart := time.Now()
			if err := processPOSOrderAutomationBatch(orderCtx, s.masterPool, s.orderSubmitter); err != nil && orderCtx.Err() == nil {
				telemetry.RecordZatcaSubmission(orderCtx, "nembus-mobile-engine", s.tenantSlug, "error", float64(time.Since(zatcaStart).Microseconds())/1000.0)
				log.Printf("[ZATCA ORDER] Automatic submission failed: %v", err)
			}
			cancel()
		}
	}
	if s.zatcaCloudURL != "" {
		if !s.zatcaSchemaReady.Load() {
			if _, err := s.masterPool.Exec(s.ctx, ZatcaOutboxDDL); err != nil {
				log.Printf("[ZATCA SYNC] Outbox installation failed: %v", err)
			} else {
				s.zatcaSchemaReady.Store(true)
			}
		}
		if s.zatcaSchemaReady.Load() && !s.zatcaBackfilled.Load() {
			var configured bool
			if err := s.masterPool.QueryRow(s.ctx, `SELECT EXISTS(SELECT 1 FROM local_device_config WHERE pos_terminal_id>0 AND store_id>0)`).Scan(&configured); err == nil && configured {
				if _, err := s.masterPool.Exec(s.ctx, backfillZatcaOutboxSQL); err != nil {
					log.Printf("[ZATCA SYNC] Initial backup enqueue failed: %v", err)
				} else {
					s.zatcaBackfilled.Store(true)
				}
			}
		}
	}
	// 1. gRPC Push Strategy (Local Outbox -> Cloud)
	pushed, pushErr := s.drainOutboxGRPC()
	s.drainZatcaOutbox()

	// 2. gRPC Pull Strategy (Cloud change_log -> Local Watermarks with StreamPull fallback)
	pulled, pullErr := s.fetchChangesGRPC()

	// 3. Record local outbox queue depth and sync lag gauges
	s.recordOutboxMetrics()

	elapsed := time.Since(started).Round(time.Millisecond)
	if pushed > 0 || pulled > 0 || pushErr || pullErr || elapsed >= 2*time.Second {
		log.Printf("[gRPC SYNC] Cycle finished in %s (tenant=%s pushed=%d pulled=%d)", elapsed, s.tenantSlug, pushed, pulled)
	}
}

// localDBBackoffDuration returns the exponential backoff interval when embedded
// PostgreSQL is temporarily unreachable (15s -> 30s -> 60s -> 120s max).
func localDBBackoffDuration(failures int) time.Duration {
	if failures <= 1 {
		return 15 * time.Second
	}
	shift := failures - 1
	if shift > 3 {
		shift = 3
	}
	d := 15 * time.Second << shift
	if d > 120*time.Second {
		return 120 * time.Second
	}
	return d
}

// checkLocalDBHealth verifies embedded PostgreSQL is reachable before running
// ZATCA and gRPC sync workers. On failure it backs off exponentially and logs
// once per backoff window instead of flooding 3 worker errors every 15s.
func (s *SyncService) checkLocalDBHealth(now time.Time) bool {
	if s.dbDownFailures > 0 && now.Before(s.dbNextRetry) {
		return false
	}
	pingCtx, cancel := context.WithTimeout(s.ctx, 2*time.Second)
	defer cancel()
	if err := s.masterPool.Ping(pingCtx); err != nil {
		if s.ctx.Err() != nil {
			return false
		}
		s.dbDownFailures++
		backoff := localDBBackoffDuration(s.dbDownFailures)
		s.dbNextRetry = now.Add(backoff)
		if s.dbDownFailures <= 3 || s.dbDownFailures%10 == 0 {
			log.Printf("⚠️ [POS DB] Local PostgreSQL unreachable for tenant %s (attempt %d, retrying in %v): %v", s.tenantSlug, s.dbDownFailures, backoff, err)
		}
		return false
	}
	if s.dbDownFailures > 0 {
		log.Printf("✅ [POS DB] Local PostgreSQL recovered for tenant %s after %d failed health checks", s.tenantSlug, s.dbDownFailures)
		s.dbDownFailures = 0
		s.dbNextRetry = time.Time{}
	}
	return true
}

func (s *SyncService) recordOutboxMetrics() {
	if s.masterPool == nil || s.ctx.Err() != nil {
		return
	}
	metricsCtx, cancel := context.WithTimeout(telemetry.WithTenantSlug(s.ctx, s.tenantSlug), 5*time.Second)
	defer cancel()

	qStatus, err := s.GetQueueStatus(metricsCtx)
	if err != nil {
		return
	}
	var lagSeconds float64
	_ = s.masterPool.QueryRow(metricsCtx, `
		SELECT COALESCE(EXTRACT(EPOCH FROM (NOW() - MIN(created_at))), 0)::double precision
		FROM sync_queue
		WHERE status = 'pending'
		  AND entity_type NOT IN ('zatca_device_configs', 'zatca_document_chain')
	`).Scan(&lagSeconds)
	if lagSeconds < 0 {
		lagSeconds = 0
	}
	telemetry.RecordPOSOutboxGauge(metricsCtx, s.tenantSlug, int64(qStatus.PendingCount), int64(qStatus.QuarantinedCount), lagSeconds)
}

// drainOutboxGRPC streams pending sync_queue items to Cloud via gRPC StreamPush with SHA-256 checksums.
// Note: items sharing the same correlation_id are allowed through together and ordered by PushEntityRank
// inside their CorrelationBatch, while cross-transaction children remain blocked if an earlier parent
// transaction is still pending, failed, or quarantined.
const pendingOutboxSQL = `
	SELECT q.id, COALESCE(q.outbox_uuid::text, ''), q.entity_type, q.entity_id::text, q.action, q.payload, q.created_at, q.correlation_id
	FROM sync_queue q
	WHERE q.status = 'pending'
	  AND COALESCE(q.next_attempt_at, q.created_at, NOW()) <= NOW()
	  AND q.entity_type NOT IN ('zatca_device_configs','zatca_document_chain')
	  AND NOT EXISTS (
		SELECT 1 FROM sync_queue parent
		WHERE (
			(q.entity_type IN ('pos_transaction_lines', 'pos_payments')
			AND parent.entity_type = 'pos_transactions'
			AND parent.entity_id = (q.payload->>'transaction_id'))
			OR
			(q.entity_type IN ('pos_transactions', 'sales_returns')
			AND parent.entity_type = 'customers'
			AND parent.entity_id = (q.payload->>'customer_id'))
			OR
			(q.entity_type = 'sales_return_lines'
			AND parent.entity_type = 'sales_returns'
			AND parent.entity_id = (q.payload->>'return_id'))
			OR
			(q.entity_type = 'restaurant_orders'
			AND parent.entity_type = 'customers'
			AND parent.entity_id = (q.payload->>'customer_id'))
			OR
			(q.entity_type = 'restaurant_orders'
			AND parent.entity_type = 'cashier_sessions'
			AND parent.entity_id = (q.payload->>'cashier_session_id'))
			OR
			(q.entity_type = 'restaurant_orders'
			AND parent.entity_type = 'pos_transactions'
			AND parent.entity_id = (q.payload->>'pos_transaction_id'))
			OR
			(q.entity_type = 'restaurant_order_items'
			AND parent.entity_type = 'restaurant_orders'
			AND parent.entity_id = (q.payload->>'order_id'))
		)
		AND parent.status IN ('pending', 'failed', 'quarantined')
		AND (
			parent.status IN ('failed', 'quarantined')
			OR COALESCE(NULLIF(parent.correlation_id, ''), '__parent_none__') <> COALESCE(NULLIF(q.correlation_id, ''), '__child_none__')
		)
	  )
	ORDER BY q.id ASC
	LIMIT 100;
`

func (s *SyncService) drainOutboxGRPC() (int, bool) {
	ctx, cancel := context.WithTimeout(s.ctx, 60*time.Second)
	defer cancel()
	s.ensureOutboxSchema(ctx)

	rows, err := s.masterPool.Query(ctx, pendingOutboxSQL)
	if err != nil {
		log.Printf("[gRPC SYNC] Failed to query local sync_queue: %v", err)
		return 0, true
	}
	defer rows.Close()

	var items []OutboxItem
	for rows.Next() {
		var item OutboxItem
		if err := rows.Scan(&item.ID, &item.OutboxUUID, &item.EntityType, &item.EntityID, &item.Action, &item.Payload, &item.CreatedAt, &item.CorrelationID); err != nil {
			continue
		}
		if item.OutboxUUID == "" {
			item.OutboxUUID = uuid.NewSHA1(uuid.NameSpaceOID, []byte(fmt.Sprintf("outbox-%d", item.ID))).String()
		}
		items = append(items, item)
	}
	if err := rows.Err(); err != nil {
		log.Printf("[gRPC SYNC] Failed to read local sync_queue: %v", err)
		return 0, true
	}
	rows.Close()

	if len(items) == 0 {
		return 0, false
	}

	batches, skippedItems := s.groupOutboxItemsIntoBatches(ctx, items)
	for _, skipped := range skippedItems {
		s.recordOutboxFailureErr([]OutboxItem{skipped.item}, skipped.err)
	}
	if len(batches) == 0 {
		return 0, len(skippedItems) > 0
	}

	pushStart := time.Now()
	readyItems := 0
	for _, b := range batches {
		readyItems += len(b.Events)
	}
	heldItems := len(items) - readyItems
	if heldItems > 0 {
		log.Printf("[gRPC SYNC] Pushing %d ready outbox entries (%d held) across %d correlation batch(es)", readyItems, heldItems, len(batches))
	} else {
		log.Printf("[gRPC SYNC] Pushing %d pending outbox entries across %d correlation batch(es)", readyItems, len(batches))
	}

	storeID, deviceID, syncToken, _ := ReadLocalDeviceCredentials(ctx, s.masterPool)

	conn, err := s.getOrCreateConn()
	if err != nil {
		telemetry.RecordSyncBatch(telemetry.WithTenantSlug(ctx, s.tenantSlug), "push", s.tenantSlug, "outbox_batch", "error", 0, float64(time.Since(pushStart).Microseconds())/1000.0)
		log.Printf("[gRPC SYNC] Connection failed to %s: %v", s.grpcAddr, err)
		s.recordOutboxFailureErr(items, err)
		return 0, true
	}

	client := syncpb.NewSyncServiceClient(conn)
	pushCtx := telemetry.WithTenantSlug(s.withSyncMetadata(ctx, storeID, deviceID, syncToken), s.tenantSlug)
	stream, err := client.StreamPush(pushCtx)
	if err != nil {
		telemetry.RecordSyncBatch(pushCtx, "push", s.tenantSlug, "outbox_batch", "error", 0, float64(time.Since(pushStart).Microseconds())/1000.0)
		log.Printf("[gRPC SYNC] StreamPush initialization error: %v", err)
		s.recordOutboxFailureErr(items, err)
		return 0, true
	}

	syncedCount := s.pushCorrelationBatchesWindowed(pushCtx, stream, batches, storeID, deviceID)
	_ = stream.CloseSend()

	pushDurMs := float64(time.Since(pushStart).Microseconds()) / 1000.0
	pushStatus := "ok"
	if syncedCount == 0 {
		pushStatus = "error"
	}
	telemetry.RecordSyncBatch(pushCtx, "push", s.tenantSlug, "outbox_batch", pushStatus, int64(syncedCount), pushDurMs)

	if syncedCount > 0 {
		log.Printf("[gRPC SYNC] Pushed %d outbox items upstream to Cloud via gRPC stream", syncedCount)
	}
	return syncedCount, syncedCount == 0
}

type skippedOutboxItem struct {
	item OutboxItem
	err  error
}

// groupOutboxItemsIntoBatches groups pending OutboxItems by correlation_id, synthesizes
// any missing checkout parents (for legacy/direct-insert pos_transactions rows), and sorts
// each batch in deterministic parent-before-child dependency order (PushEntityRank).
func (s *SyncService) groupOutboxItemsIntoBatches(ctx context.Context, items []OutboxItem) ([]CorrelationBatch, []skippedOutboxItem) {
	batchMap := make(map[string]*CorrelationBatch)
	var batchOrder []string
	var skipped []skippedOutboxItem

	for _, item := range items {
		batchKey := ""
		if item.CorrelationID != nil && strings.TrimSpace(*item.CorrelationID) != "" {
			batchKey = strings.TrimSpace(*item.CorrelationID)
		} else {
			batchKey = fmt.Sprintf("single-%d", item.ID)
		}

		b, exists := batchMap[batchKey]
		if !exists {
			b = &CorrelationBatch{
				BatchID: batchKey,
			}
			batchMap[batchKey] = b
			batchOrder = append(batchOrder, batchKey)
		}
		b.Events = append(b.Events, item)
		b.OutboxIDs = append(b.OutboxIDs, item.ID)
	}

	var result []CorrelationBatch
	for _, key := range batchOrder {
		b := batchMap[key]

		// Check if batch already has an explicitly enqueued sales_orders_v2 (POS_CHECKOUT)
		// item. If it does, verify that the order is already fulfilled before allowing it
		// to be pushed to Cloud. If it is not yet fulfilled (e.g. the cashier suspended or
		// is still editing the order), hold the batch locally for this cycle (Solution B).
		batchNotReady := false
		hasCheckoutOrder := false
		for i := range b.Events {
			ev := &b.Events[i]
			if ev.EntityType == "sales_orders_v2" && ev.Action == "POS_CHECKOUT" {
				// Parse order ID and fulfillment_status from the enqueued payload.
				var checkoutPayload struct {
					Order struct {
						ID                string `json:"id"`
						FulfillmentStatus string `json:"fulfillment_status"`
					} `json:"order"`
				}
				if ev.Payload != nil {
					_ = json.Unmarshal(ev.Payload, &checkoutPayload)
				}

				// If we have access to the master pool, check the LIVE state of the order
				// in sales_orders_v2. When the outbox item was originally enqueued (at cart conversion),
				// the order might have been unfulfilled; when the cashier finishes checkout/payment,
				// sales_orders_v2 is updated to 'fulfilled'. We must inspect the live state and refresh
				// the payload so cloud receives the fulfilled order.
				if s.masterPool != nil && checkoutPayload.Order.ID != "" {
					var livePayload []byte
					var liveStatus string
					err := s.masterPool.QueryRow(ctx, `
						SELECT json_build_object(
							'order', row_to_json(o),
							'lines', COALESCE((SELECT json_agg(l ORDER BY l.line_number)
								FROM sales_order_lines_v2 l WHERE l.sales_order_id = o.id), '[]'::json)
						)::text,
						COALESCE(o.fulfillment_status::text, '')
						FROM sales_orders_v2 o
						WHERE o.id = $1::uuid
					`, checkoutPayload.Order.ID).Scan(&livePayload, &liveStatus)
					if err == nil {
						if liveStatus != "fulfilled" {
							batchNotReady = true
							break
						}
						// Live order is fulfilled locally! Refresh the payload so cloud receives it.
						ev.Payload = livePayload
						if ev.ID > 0 {
							_, _ = s.masterPool.Exec(ctx, `UPDATE sync_queue SET payload = $1::jsonb WHERE id = $2`, string(livePayload), ev.ID)
						}
						hasCheckoutOrder = true
						break
					}
				}

				if checkoutPayload.Order.FulfillmentStatus != "fulfilled" {
					// Order not yet finalised locally — hold this batch.
					batchNotReady = true
					break
				}
				hasCheckoutOrder = true
				break
			}
		}

		if batchNotReady {
			continue
		}

		if !hasCheckoutOrder {
			var synthesized []OutboxItem
			var parentErr error
			var offendingItem OutboxItem

			for _, ev := range b.Events {
				if ev.EntityType != "pos_transactions" {
					continue
				}
				parents, err := s.transactionParentsContext(ctx, ev)
				if err != nil {
					if errors.Is(err, errCheckoutNotReady) {
						batchNotReady = true
						break
					}
					parentErr = err
					offendingItem = ev
					break
				}
				for idx, p := range parents {
					p.OutboxUUID = uuid.NewSHA1(uuid.NameSpaceOID, []byte(fmt.Sprintf("%s-parent-%d-%s-%s", ev.OutboxUUID, idx, p.EntityType, p.Action))).String()
					synthesized = append(synthesized, p)
				}
			}

			if batchNotReady {
				continue
			}
			if parentErr != nil {
				skipped = append(skipped, skippedOutboxItem{item: offendingItem, err: parentErr})
				continue
			}
			if len(synthesized) > 0 {
				b.Events = append(synthesized, b.Events...)
			}
		}

		OrderBatchEvents(b.Events)
		result = append(result, *b)
	}

	return result, skipped
}

// OrderBatchEvents sorts a slice of OutboxItems in parent-before-child dependency order
// using syncpb.PushEntityRank, preserving original ID order for ties.
func OrderBatchEvents(events []OutboxItem) {
	sort.SliceStable(events, func(i, j int) bool {
		rankI := syncpb.PushEntityRank(events[i].EntityType, events[i].Action)
		rankJ := syncpb.PushEntityRank(events[j].EntityType, events[j].Action)
		if rankI != rankJ {
			return rankI < rankJ
		}
		return events[i].ID < events[j].ID
	})
}

// pushCorrelationBatchesWindowed streams CorrelationBatches over StreamPush with a sliding
// window of up to syncpb.MaxInFlightBatches (10) unacknowledged batches in flight.
func (s *SyncService) pushCorrelationBatchesWindowed(
	ctx context.Context,
	stream syncpb.SyncService_StreamPushClient,
	batches []CorrelationBatch,
	storeID int32,
	deviceID string,
) int {
	if len(batches) == 0 {
		return 0
	}

	windowSlots := make(chan struct{}, syncpb.MaxInFlightBatches)
	inFlightCh := make(chan CorrelationBatch, len(batches))
	sendDone := make(chan error, 1)

	go func() {
		defer close(inFlightCh)
		for _, batch := range batches {
			select {
			case <-ctx.Done():
				sendDone <- ctx.Err()
				return
			case windowSlots <- struct{}{}:
			}

			batchSize := int32(len(batch.Events))
			var sendErr error
			for idx, item := range batch.Events {
				hash := sha256.Sum256(item.Payload)
				checksum := hex.EncodeToString(hash[:])
				event := &syncpb.SyncEvent{
					Id:          item.ID,
					OutboxUuid:  item.OutboxUUID,
					DeviceId:    deviceID,
					BatchId:     batch.BatchID,
					BatchSize:   batchSize,
					SeqInBatch:  int32(idx + 1),
					EntityType:  item.EntityType,
					EntityKey:   strings.TrimSpace(item.EntityID),
					Action:      item.Action,
					PayloadJson: item.Payload,
					StoreId:     storeID,
					TenantSlug:  s.tenantSlug,
					EventTime:   timestamppb.New(item.CreatedAt),
					Sha256:      checksum,
					IsLastChunk: true,
				}
				if numID, ok := syncpb.ParseNumericEntityID(item.EntityID); ok {
					event.EntityId = numID
				}
				if item.CorrelationID != nil {
					event.CorrelationId = *item.CorrelationID
				}
				if err := stream.Send(event); err != nil {
					sendErr = fmt.Errorf("send error: %w", err)
					break
				}
			}
			if sendErr != nil {
				<-windowSlots
				s.recordOutboxIDsFailureErr(batch.OutboxIDs, sendErr)
				sendDone <- sendErr
				return
			}
			inFlightCh <- batch
		}
		sendDone <- nil
	}()

	var syncedCount int
	for batch := range inFlightCh {
		ack, err := stream.Recv()
		<-windowSlots
		if err != nil {
			s.recordOutboxIDsFailureErr(batch.OutboxIDs, fmt.Errorf("receive error: %w", err))
			for remaining := range inFlightCh {
				<-windowSlots
				s.recordOutboxIDsFailureErr(remaining.OutboxIDs, fmt.Errorf("stream closed before ack: %w", err))
			}
			break
		}

		// Backward compatibility: if talking to an older server that sends per-event acks (ack.BatchId == "")
		if ack.BatchId == "" && len(batch.Events) > 1 {
			batchFailed := !ack.Success
			failErr := s.buildBatchAckError(ack)
			for i := 1; i < len(batch.Events); i++ {
				extraAck, recvErr := stream.Recv()
				if recvErr != nil {
					batchFailed = true
					failErr = fmt.Errorf("receive error: %w", recvErr)
					break
				}
				if !extraAck.Success && !batchFailed {
					batchFailed = true
					failErr = s.buildBatchAckError(extraAck)
				}
			}
			if batchFailed {
				s.recordOutboxIDsFailureErr(batch.OutboxIDs, failErr)
				continue
			}
			if err := s.markOutboxBatchSynced(batch.OutboxIDs); err != nil {
				log.Printf("[gRPC SYNC] Could not save batch acknowledgment for %s: %v", batch.BatchID, err)
				break
			}
			syncedCount += len(batch.OutboxIDs)
			continue
		}

		if !ack.Success {
			failErr := s.buildBatchAckError(ack)
			log.Printf("[gRPC SYNC] Batch %s rejected (failed_seq=%d, sql_state=%s): %v",
				batch.BatchID, ack.FailedSeq, ack.SqlState, failErr)
			s.recordOutboxIDsFailureErr(batch.OutboxIDs, failErr)
			continue
		}

		if err := s.markOutboxBatchSynced(batch.OutboxIDs); err != nil {
			log.Printf("[gRPC SYNC] Could not save push acknowledgment for batch %s: %v", batch.BatchID, err)
			break
		}
		syncedCount += len(batch.OutboxIDs)
	}

	<-sendDone
	return syncedCount
}

func (s *SyncService) buildBatchAckError(ack *syncpb.SyncAck) error {
	if ack == nil {
		return errors.New("nil SyncAck from server")
	}
	if ack.SqlState != "" {
		return fmt.Errorf("server rejected (SQLSTATE %s, seq %d): %s", ack.SqlState, ack.FailedSeq, ack.ErrorMessage)
	}
	return fmt.Errorf("server rejected: %s", ack.ErrorMessage)
}

func (s *SyncService) markOutboxItemSynced(id int64) error {
	return s.markOutboxBatchSynced([]int64{id})
}

func (s *SyncService) markOutboxBatchSynced(ids []int64) error {
	if len(ids) == 0 {
		return nil
	}
	saveCtx, cancelSave := context.WithTimeout(s.ctx, 15*time.Second)
	defer cancelSave()
	_, err := s.masterPool.Exec(saveCtx, `
		UPDATE sync_queue
		SET status = 'synced',
		    synced_at = NOW(),
		    last_error = NULL,
		    error_class = NULL,
		    quarantined_at = NULL
		WHERE id = ANY($1);
	`, ids)
	return err
}

var errCheckoutNotReady = errors.New("checkout is not fulfilled locally yet")

// transactionParents returns checkout prerequisites for a POS transaction.
// Cart and order reference each other (converted_to_order_id / source_cart_id), so
// cloud sync sends: cart without conversion link, POS_CHECKOUT order, then cart UPDATE.
func (s *SyncService) transactionParents(item OutboxItem) ([]OutboxItem, error) {
	ctx, cancel := context.WithTimeout(s.ctx, 15*time.Second)
	defer cancel()
	return s.transactionParentsContext(ctx, item)
}

func (s *SyncService) transactionParentsContext(ctx context.Context, item OutboxItem) ([]OutboxItem, error) {
	if item.EntityType != "pos_transactions" {
		return nil, nil
	}
	var refs struct {
		ID           json.RawMessage `json:"id"`
		SalesOrderID *string         `json:"sales_order_id"`
		SourceCartID *string         `json:"source_cart_id"`
	}
	if err := json.Unmarshal(item.Payload, &refs); err != nil {
		return nil, fmt.Errorf("invalid transaction payload: %w", err)
	}
	txID := strings.Trim(strings.TrimSpace(string(refs.ID)), `"`)
	if txID == "null" || txID == "0" {
		txID = ""
	}
	if refs.SalesOrderID == nil && refs.SourceCartID == nil && txID == "" {
		return nil, nil
	}
	rows, err := s.masterPool.Query(ctx, `
		WITH pt AS (
			SELECT sales_order_id, source_cart_id
			FROM pos_transactions
			WHERE id::text = NULLIF($3, '')
		),
		ctx AS (
			SELECT
				COALESCE($1::uuid, (SELECT sales_order_id FROM pt)) AS order_id,
				COALESCE(
					$2::uuid,
					(SELECT source_cart_id FROM pt),
					(SELECT o.source_cart_id FROM sales_orders_v2 o WHERE o.id = COALESCE($1::uuid, (SELECT sales_order_id FROM pt)))
				) AS cart_id
		)
		SELECT entity_type, payload FROM (
			SELECT 1 AS seq, 'sales_orders_v2' AS entity_type, json_build_object(
				'order', row_to_json(o),
				'lines', COALESCE((SELECT json_agg(l ORDER BY l.line_number)
					FROM sales_order_lines_v2 l WHERE l.sales_order_id = o.id), '[]'::json)
			)::text AS payload
			FROM sales_orders_v2 o, ctx
			WHERE ctx.order_id IS NOT NULL AND o.id = ctx.order_id
			UNION ALL
			SELECT 2 AS seq, 'carts' AS entity_type, row_to_json(c)::text AS payload
			FROM carts c, ctx
			WHERE ctx.cart_id IS NOT NULL AND c.id = ctx.cart_id
		) parents ORDER BY seq;
	`, refs.SalesOrderID, refs.SourceCartID, txID)
	if err != nil {
		return nil, fmt.Errorf("read transaction parents: %w", err)
	}
	defer rows.Close()

	base := OutboxItem{ID: item.ID, CreatedAt: item.CreatedAt, CorrelationID: item.CorrelationID}
	var orderPayload, cartPayload json.RawMessage
	for rows.Next() {
		var entityType, payload string
		if err := rows.Scan(&entityType, &payload); err != nil {
			return nil, fmt.Errorf("read transaction parent: %w", err)
		}
		switch entityType {
		case "sales_orders_v2":
			var checkout struct {
				Order struct {
					FulfillmentStatus string `json:"fulfillment_status"`
					OrderStatus       string `json:"order_status"`
				} `json:"order"`
			}
			if err := json.Unmarshal([]byte(payload), &checkout); err != nil {
				return nil, err
			}
			if checkout.Order.FulfillmentStatus != "fulfilled" || checkout.Order.OrderStatus != "fulfilled" {
				return nil, errCheckoutNotReady
			}
			orderPayload = json.RawMessage(payload)
		case "carts":
			cartPayload = json.RawMessage(payload)
		}
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	if orderPayload == nil && cartPayload == nil {
		return nil, nil
	}

	var parents []OutboxItem
	if cartPayload != nil {
		stripped, err := stripCartConvertedOrderLink(cartPayload)
		if err != nil {
			return nil, fmt.Errorf("strip cart order link: %w", err)
		}
		parents = append(parents, OutboxItem{
			ID: item.ID, EntityType: "carts", Action: "INSERT",
			Payload: stripped, CreatedAt: base.CreatedAt, CorrelationID: base.CorrelationID,
		})
	}
	if orderPayload != nil {
		parents = append(parents, OutboxItem{
			ID: item.ID, EntityType: "sales_orders_v2", Action: "POS_CHECKOUT",
			Payload: orderPayload, CreatedAt: base.CreatedAt, CorrelationID: base.CorrelationID,
		})
	}
	if cartPayload != nil {
		parents = append(parents, OutboxItem{
			ID: item.ID, EntityType: "carts", Action: "UPDATE",
			Payload: cartPayload, CreatedAt: base.CreatedAt, CorrelationID: base.CorrelationID,
		})
	}
	return parents, nil
}

// stripCartConvertedOrderLink clears converted_to_order_id so cloud can insert the
// cart before the sales order exists. The link is restored in a follow-up UPDATE.
func stripCartConvertedOrderLink(cartPayload json.RawMessage) (json.RawMessage, error) {
	var cart map[string]json.RawMessage
	if err := json.Unmarshal(cartPayload, &cart); err != nil {
		return nil, err
	}
	cart["converted_to_order_id"] = json.RawMessage("null")
	cart["converted_at"] = json.RawMessage("null")
	return json.Marshal(cart)
}

func pushOutboxItem(stream syncpb.SyncService_StreamPushClient, item OutboxItem, storeID int32, tenantSlug string) error {
	hash := sha256.Sum256(item.Payload)
	checksum := hex.EncodeToString(hash[:])
	event := &syncpb.SyncEvent{
		Id: item.ID, OutboxUuid: item.OutboxUUID, EntityType: item.EntityType, EntityKey: strings.TrimSpace(item.EntityID),
		Action: item.Action, PayloadJson: item.Payload, StoreId: storeID,
		TenantSlug: tenantSlug, EventTime: timestamppb.New(item.CreatedAt),
		Sha256: checksum, IsLastChunk: true,
	}
	if numID, ok := syncpb.ParseNumericEntityID(item.EntityID); ok {
		event.EntityId = numID
	}
	if item.CorrelationID != nil {
		event.CorrelationId = *item.CorrelationID
	}
	if err := stream.Send(event); err != nil {
		return fmt.Errorf("send error: %w", err)
	}
	ack, err := stream.Recv()
	if err != nil {
		return fmt.Errorf("receive error: %w", err)
	}
	if ack.Id != item.ID || ack.EntityType != item.EntityType || ack.Sha256 != checksum {
		return fmt.Errorf("acknowledgment does not match %s", item.EntityType)
	}
	if !ack.Success {
		return fmt.Errorf("server rejected: %s", ack.ErrorMessage)
	}
	return nil
}

func (s *SyncService) recordOutboxFailure(items []OutboxItem, errMsg string) {
	s.recordOutboxFailureErr(items, errors.New(errMsg))
}

func (s *SyncService) recordOutboxFailureErr(items []OutboxItem, syncErr error) {
	if len(items) == 0 || syncErr == nil {
		return
	}
	ids := make([]int64, len(items))
	for i, item := range items {
		ids[i] = item.ID
	}
	s.recordOutboxIDsFailureErr(ids, syncErr)
}

func (s *SyncService) recordOutboxIDsFailureErr(ids []int64, syncErr error) {
	if len(ids) == 0 || syncErr == nil {
		return
	}
	ctx, cancel := context.WithTimeout(s.ctx, 15*time.Second)
	defer cancel()
	s.ensureOutboxSchema(ctx)

	errClass := ClassifySyncError(syncErr)
	errMsg := syncErr.Error()

	if errClass == ErrorClassPermanent {
		_, err := s.masterPool.Exec(ctx, `
			UPDATE sync_queue
			SET retry_count    = COALESCE(retry_count, 0) + 1,
			    last_error     = $1,
			    error_class    = 'permanent',
			    status         = 'quarantined',
			    quarantined_at = COALESCE(quarantined_at, NOW())
			WHERE id = ANY($2);
		`, errMsg, ids)
		if err != nil {
			log.Printf("[gRPC SYNC] Could not quarantine outbox item(s): %v", err)
		}
		return
	}

	// Transient failure: infinite retry with exponential backoff + jitter; never burn into 'failed'.
	for _, id := range ids {
		var currentRetries int
		_ = s.masterPool.QueryRow(ctx, `SELECT COALESCE(retry_count, 0) FROM sync_queue WHERE id = $1`, id).Scan(&currentRetries)
		delay := ComputeBackoffDelay(currentRetries)
		nextAttempt := time.Now().UTC().Add(delay)
		_, err := s.masterPool.Exec(ctx, `
			UPDATE sync_queue
			SET retry_count     = COALESCE(retry_count, 0) + 1,
			    last_error      = $1,
			    error_class     = 'transient',
			    status          = 'pending',
			    next_attempt_at = $2
			WHERE id = $3;
		`, errMsg, nextAttempt, id)
		if err != nil {
			log.Printf("[gRPC SYNC] Could not record transient outbox backoff for item %d: %v", id, err)
		}
	}
}

// GetQueueStatus returns counts of pending and quarantined sync_queue entries
// along with details of quarantined items for the POS UI badge.
func (s *SyncService) GetQueueStatus(ctx context.Context) (*SyncQueueStatus, error) {
	if s.masterPool == nil {
		return &SyncQueueStatus{QuarantinedItems: []QuarantinedOutboxItem{}}, nil
	}
	if ctx == nil {
		ctx = s.ctx
	}
	queryCtx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	s.ensureOutboxSchema(queryCtx)

	qStatus := &SyncQueueStatus{
		QuarantinedItems: make([]QuarantinedOutboxItem, 0),
	}

	err := s.masterPool.QueryRow(queryCtx, `
		SELECT
			COUNT(*) FILTER (WHERE status = 'pending'),
			COUNT(*) FILTER (WHERE status IN ('quarantined', 'failed'))
		FROM sync_queue
		WHERE entity_type NOT IN ('zatca_device_configs', 'zatca_document_chain');
	`).Scan(&qStatus.PendingCount, &qStatus.QuarantinedCount)
	if err != nil {
		return nil, fmt.Errorf("read sync_queue counts: %w", err)
	}

	rows, err := s.masterPool.Query(queryCtx, `
		SELECT id, entity_type, entity_id::text, action, COALESCE(last_error, ''),
		       COALESCE(error_class, 'permanent'), COALESCE(retry_count, 0),
		       COALESCE(created_at, NOW()), quarantined_at
		FROM sync_queue
		WHERE status IN ('quarantined', 'failed')
		  AND entity_type NOT IN ('zatca_device_configs', 'zatca_document_chain')
		ORDER BY COALESCE(quarantined_at, created_at) DESC, id DESC
		LIMIT 50;
	`)
	if err != nil {
		return nil, fmt.Errorf("read quarantined sync_queue items: %w", err)
	}
	defer rows.Close()

	for rows.Next() {
		var item QuarantinedOutboxItem
		if err := rows.Scan(
			&item.ID,
			&item.EntityType,
			&item.EntityID,
			&item.Action,
			&item.LastError,
			&item.ErrorClass,
			&item.RetryCount,
			&item.CreatedAt,
			&item.QuarantinedAt,
		); err != nil {
			continue
		}
		qStatus.QuarantinedItems = append(qStatus.QuarantinedItems, item)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return qStatus, nil
}

// RetryQuarantinedItems resets specific (or all, when ids is empty) quarantined/failed
// sync_queue items back to 'pending' with immediate eligibility.
func (s *SyncService) RetryQuarantinedItems(ctx context.Context, ids []int64) (int64, error) {
	if s.masterPool == nil {
		return 0, fmt.Errorf("sync database pool is not initialized")
	}
	if ctx == nil {
		ctx = s.ctx
	}
	execCtx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	s.ensureOutboxSchema(execCtx)

	var rowsAffected int64
	if len(ids) > 0 {
		tag, err := s.masterPool.Exec(execCtx, `
			UPDATE sync_queue
			SET status          = 'pending',
			    retry_count     = 0,
			    last_error      = NULL,
			    error_class     = NULL,
			    quarantined_at  = NULL,
			    next_attempt_at = NOW()
			WHERE id = ANY($1) AND status IN ('quarantined', 'failed');
		`, ids)
		if err != nil {
			return 0, fmt.Errorf("failed to retry quarantined sync_queue items: %w", err)
		}
		rowsAffected = tag.RowsAffected()
	} else {
		tag, err := s.masterPool.Exec(execCtx, `
			UPDATE sync_queue
			SET status          = 'pending',
			    retry_count     = 0,
			    last_error      = NULL,
			    error_class     = NULL,
			    quarantined_at  = NULL,
			    next_attempt_at = NOW()
			WHERE status IN ('quarantined', 'failed');
		`)
		if err != nil {
			return 0, fmt.Errorf("failed to retry all quarantined sync_queue items: %w", err)
		}
		rowsAffected = tag.RowsAffected()
	}

	if rowsAffected > 0 {
		log.Printf("[gRPC SYNC] Reset %d quarantined/failed sync_queue items to pending for immediate retry", rowsAffected)
		s.SyncNow()
	}
	return rowsAffected, nil
}

// DiscardQuarantinedItems marks specific (or all, when ids is empty) quarantined
// or failed sync_queue items as 'discarded' so unrecoverable rows stop blocking
// store re-binds while remaining auditable in sync_queue.
func (s *SyncService) DiscardQuarantinedItems(ctx context.Context, ids []int64) (int64, error) {
	if s.masterPool == nil {
		return 0, fmt.Errorf("sync database pool is not initialized")
	}
	if ctx == nil {
		ctx = s.ctx
	}
	execCtx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	s.ensureOutboxSchema(execCtx)

	var rowsAffected int64
	if len(ids) > 0 {
		tag, err := s.masterPool.Exec(execCtx, `
			UPDATE sync_queue
			SET status     = 'discarded',
			    last_error = CASE WHEN COALESCE(last_error, '') = '' THEN 'discarded by operator' ELSE last_error || ' [discarded by operator]' END
			WHERE id = ANY($1) AND status IN ('quarantined', 'failed');
		`, ids)
		if err != nil {
			return 0, fmt.Errorf("failed to discard quarantined sync_queue items: %w", err)
		}
		rowsAffected = tag.RowsAffected()
	} else {
		tag, err := s.masterPool.Exec(execCtx, `
			UPDATE sync_queue
			SET status     = 'discarded',
			    last_error = CASE WHEN COALESCE(last_error, '') = '' THEN 'discarded by operator' ELSE last_error || ' [discarded by operator]' END
			WHERE status IN ('quarantined', 'failed');
		`)
		if err != nil {
			return 0, fmt.Errorf("failed to discard all quarantined sync_queue items: %w", err)
		}
		rowsAffected = tag.RowsAffected()
	}

	if rowsAffected > 0 {
		log.Printf("[gRPC SYNC] Discarded %d quarantined/failed sync_queue items", rowsAffected)
	}
	return rowsAffected, nil
}

// ResetFailedItems resets legacy 'failed' sync_queue entries back to 'pending' so they are
// retried on the next sync cycle. Quarantined items remain quarantined until operator retry.
func (s *SyncService) ResetFailedItems() (int64, error) {
	s.ensureOutboxSchema(s.ctx)
	tag, err := s.masterPool.Exec(s.ctx, `
		UPDATE sync_queue
		SET status          = 'pending',
		    retry_count     = 0,
		    last_error      = NULL,
		    error_class     = NULL,
		    next_attempt_at = NOW()
		WHERE status = 'failed';
	`)
	if err != nil {
		return 0, fmt.Errorf("failed to reset failed sync_queue items: %w", err)
	}
	count := tag.RowsAffected()
	if count > 0 {
		log.Printf("[gRPC SYNC] Reset %d failed sync_queue items to pending for retry", count)
	}
	return count, nil
}

func processPOSOrderAutomationBatch(ctx context.Context, pool *pgxpool.Pool, submitter OrderSubmitter) error {
	if pool == nil || submitter == nil {
		return nil
	}
	conn, err := pool.Acquire(ctx)
	if err != nil {
		return err
	}
	defer conn.Release()
	var locked bool
	if err := conn.QueryRow(ctx, `SELECT pg_try_advisory_lock(hashtext('nembus.zatca.order_jobs'))`).Scan(&locked); err != nil || !locked {
		return err
	}
	defer func() {
		_, _ = conn.Exec(context.Background(), `SELECT pg_advisory_unlock(hashtext('nembus.zatca.order_jobs'))`)
	}()
	rows, err := conn.Query(ctx, `SELECT order_id,revision FROM zatca_order_jobs WHERE status='pending' AND next_attempt_at<=now() ORDER BY next_attempt_at,order_id LIMIT 10`)
	if err != nil {
		return err
	}
	type job struct {
		id       uuid.UUID
		revision int64
	}
	jobs := make([]job, 0, 10)
	for rows.Next() {
		var current job
		if err := rows.Scan(&current.id, &current.revision); err != nil {
			rows.Close()
			return err
		}
		jobs = append(jobs, current)
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		return err
	}
	for _, current := range jobs {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		var fulfilled bool
		if err := conn.QueryRow(ctx, `SELECT fulfillment_status='fulfilled' FROM sales_orders_v2 WHERE id=$1`, current.id).Scan(&fulfilled); err != nil {
			return err
		}
		if !fulfilled {
			if _, err := conn.Exec(ctx, `UPDATE zatca_order_jobs SET status='not_fulfilled',last_error=NULL,updated_at=now() WHERE order_id=$1 AND revision=$2`, current.id, current.revision); err != nil {
				return err
			}
			continue
		}
		var savedStatus string
		statusErr := conn.QueryRow(ctx, `SELECT zatca_status::text FROM zatca_document_chain WHERE entity_type='sales_order_v2' AND entity_id=$1::text ORDER BY id DESC LIMIT 1`, current.id).Scan(&savedStatus)
		if statusErr != nil && !errors.Is(statusErr, pgx.ErrNoRows) {
			return statusErr
		}
		if savedStatus == "reported" || savedStatus == "cleared" || savedStatus == "rejected" {
			if _, err := conn.Exec(ctx, `UPDATE zatca_order_jobs SET status=$3,last_error=NULL,updated_at=now() WHERE order_id=$1 AND revision=$2`, current.id, current.revision, savedStatus); err != nil {
				return err
			}
			continue
		}
		orderCtx, cancel := context.WithTimeout(ctx, 45*time.Second)
		// Reuse the acquired conn so MaxConns=1 pools (e.g. PGlite) never
		// self-deadlock while holding the session advisory lock.
		orderCtx = context.WithValue(orderCtx, middleware.RepoKey, repository.New(conn))
		entry, submitErr := submitter.SubmitSalesOrder(orderCtx, current.id)
		cancel()
		jobStatus, delay, message := "done", time.Duration(0), ""
		if submitErr != nil && strings.Contains(strings.ToLower(submitErr.Error()), "zatca e-invoicing is not enabled") {
			jobStatus = "disabled"
		} else if entry != nil && entry.ZatcaStatus.Valid && entry.ZatcaStatus.ZatcaDocStatus == repository.ZatcaDocStatusRejected {
			jobStatus = "rejected"
			message = "ZATCA rejected the saved document; inspect zatca_document_chain.zatca_response"
		} else if submitErr != nil {
			jobStatus, delay, message = "pending", time.Minute, submitErr.Error()
			if strings.Contains(message, "owned by its POS") {
				jobStatus = "delegated"
			}
		}
		if len(message) > 500 {
			message = message[:500]
		}
		_, err := conn.Exec(ctx, `UPDATE zatca_order_jobs SET status=$3,attempts=attempts+1,next_attempt_at=now()+$4::interval,last_error=NULLIF($5,''),updated_at=now() WHERE order_id=$1 AND revision=$2`, current.id, current.revision, jobStatus, fmt.Sprintf("%d seconds", int(delay.Seconds())), message)
		if err != nil {
			return err
		}
	}
	return nil
}

// Ensure io import is used
var _ = io.EOF
