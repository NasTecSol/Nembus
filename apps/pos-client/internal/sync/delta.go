package sync

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/NasTecSol/nembus-core/grpc/syncpb"
	"github.com/NasTecSol/nembus-core/telemetry"
	"github.com/jackc/pgx/v5"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/metadata"
	"google.golang.org/grpc/status"
	"google.golang.org/protobuf/types/known/timestamppb"
)

const (
	maxDeltaPagesPerEntity = 5
	maxChangePagesPerCycle = 20
	ChangeLogWatermarkKey  = "__change_log__"
)

// productPricesReconcileNaturalKeySQL removes any stale local product_prices row
// sharing the same natural key (uq_product_prices_natural_key) under a different id
// before inserting the canonical Cloud row. This prevents SQLSTATE 23505 deadlocks
// when Cloud deletes and re-creates a price row with a new id.
const productPricesReconcileNaturalKeySQL = `
	DELETE FROM product_prices p
	USING json_populate_record(NULL::product_prices, $1::json) inc
	WHERE p.id <> inc.id
	  AND p.product_id = inc.product_id
	  AND p.price_list_id = inc.price_list_id
	  AND p.product_variant_id IS NOT DISTINCT FROM inc.product_variant_id
	  AND p.uom_id IS NOT DISTINCT FROM inc.uom_id
	  AND p.min_quantity IS NOT DISTINCT FROM inc.min_quantity
`

// cashiersReconcileNaturalKeySQL renames and deactivates any stale local cashier row
// holding the same (store_id, cashier_code) natural key under a different id before
// inserting the canonical Cloud row. Updating instead of deleting preserves local
// historical FK references (cashier_sessions, pos_transactions, sales_orders_v2)
// while preventing SQLSTATE 23505 deadlocks on cashiers_store_id_cashier_code_key.
const cashiersReconcileNaturalKeySQL = `
	UPDATE cashiers c
	SET cashier_code = LEFT(c.cashier_code, GREATEST(1, 50 - LENGTH('_r' || c.id::text))) || '_r' || c.id::text,
	    is_active    = false,
	    updated_at   = CURRENT_TIMESTAMP
	FROM json_populate_record(NULL::cashiers, $1::json) inc
	WHERE c.id <> inc.id
	  AND c.store_id = inc.store_id
	  AND c.cashier_code = inc.cashier_code
`

// productBarcodesReconcileNaturalKeySQL removes any stale local product_barcodes row
// holding the same unique barcode under a different id before upserting the canonical Cloud row.
const productBarcodesReconcileNaturalKeySQL = `
	DELETE FROM product_barcodes b
	USING json_populate_record(NULL::product_barcodes, $1::json) inc
	WHERE b.id <> inc.id
	  AND b.barcode = inc.barcode
`

// productUOMConversionsReconcileNaturalKeySQL removes any stale local product_uom_conversions row
// sharing the same (product_id, from_uom_id, to_uom_id) natural key under a different id.
const productUOMConversionsReconcileNaturalKeySQL = `
	DELETE FROM product_uom_conversions c
	USING json_populate_record(NULL::product_uom_conversions, $1::json) inc
	WHERE c.id <> inc.id
	  AND c.product_id = inc.product_id
	  AND c.from_uom_id = inc.from_uom_id
	  AND c.to_uom_id = inc.to_uom_id
`

// inventoryStockReconcileNaturalKeySQL removes any stale local inventory_stock row
// sharing the same (product_id, COALESCE(product_variant_id, -1), store_id) natural key
// under a different id before upserting the canonical Cloud row.
const inventoryStockReconcileNaturalKeySQL = `
	DELETE FROM inventory_stock s
	USING json_populate_record(NULL::inventory_stock, $1::json) inc
	WHERE s.id <> inc.id
	  AND s.product_id = inc.product_id
	  AND s.store_id = inc.store_id
	  AND s.product_variant_id IS NOT DISTINCT FROM inc.product_variant_id
`

var errStreamChangesUnimplemented = errors.New("StreamChanges RPC is not implemented by cloud server")

func classifyGRPCSyncError(err error) string {
	if err == nil {
		return "none"
	}
	message := strings.ToLower(err.Error())
	switch {
	case strings.Contains(message, "name resolver") || strings.Contains(message, "dns"):
		return "dns_resolver"
	case strings.Contains(message, "authentication handshake") || strings.Contains(message, "tls") || strings.Contains(message, "x509"):
		return "tls_or_authentication"
	case strings.Contains(message, "connection refused") || strings.Contains(message, "actively refused"):
		return "connection_refused"
	case strings.Contains(message, "forcibly closed") || strings.Contains(message, "reset by peer") || strings.Contains(message, "broken pipe"):
		return "connection_dropped"
	case strings.Contains(message, "timeout") || strings.Contains(message, "timed out") || strings.Contains(message, "deadline exceeded"):
		return "timeout"
	case status.Code(err) == codes.PermissionDenied:
		return "permission_denied"
	case status.Code(err) == codes.Unauthenticated:
		return "unauthenticated"
	case status.Code(err) == codes.Unavailable:
		return "server_unavailable"
	default:
		return "other"
	}
}

// fetchChangesGRPC pulls monotonic change_log events via StreamChanges (Phase 3),
// falling back to legacy fetchDeltaGRPC only if the cloud server returns codes.Unimplemented.
// Returns the number of applied events and whether an error occurred.
func (s *SyncService) fetchChangesGRPC() (int, bool) {
	pullStart := time.Now()
	telemetryCtx := telemetry.WithTenantSlug(s.ctx, s.tenantSlug)

	configCtx, cancelConfig := context.WithTimeout(s.ctx, 15*time.Second)
	storeID, deviceID, syncToken, err := ReadLocalDeviceCredentials(configCtx, s.masterPool)
	cancelConfig()
	if err != nil || storeID <= 0 {
		if s.missingStoreLogged.CompareAndSwap(false, true) {
			log.Printf("[gRPC SYNC] Change-log pull paused until a local store is configured: %v", err)
		}
		return 0, false
	}
	s.missingStoreLogged.Store(false)

	conn, err := s.getOrCreateConn()
	if err != nil {
		telemetry.RecordSyncBatch(telemetryCtx, "pull", s.tenantSlug, "change_log", "error", 0, float64(time.Since(pullStart).Microseconds())/1000.0)
		log.Printf("[gRPC SYNC] Change-log connection error: %v", err)
		return 0, true
	}

	client := syncpb.NewSyncServiceClient(conn)
	applied, err := s.pullChangeLog(client, storeID, deviceID, syncToken)
	if err != nil {
		if errors.Is(err, errStreamChangesUnimplemented) {
			log.Printf("[gRPC SYNC] Cloud server does not implement StreamChanges yet; falling back to StreamPull")
			s.fetchDeltaGRPC()
			telemetry.RecordSyncBatch(telemetryCtx, "pull", s.tenantSlug, "legacy_delta", "ok", 1, float64(time.Since(pullStart).Microseconds())/1000.0)
			return 0, false
		}
		if s.ctx.Err() != nil {
			return 0, false
		}
		telemetry.RecordSyncBatch(telemetryCtx, "pull", s.tenantSlug, "change_log", "error", 0, float64(time.Since(pullStart).Microseconds())/1000.0)
		log.Printf("[gRPC SYNC] Change-log pull failed: class=%s error=%v", classifyGRPCSyncError(err), err)
		metaBytes, _ := json.Marshal(map[string]any{
			"direction":       "pull",
			"status":          "error",
			"last_error":      err.Error(),
			"last_attempt_at": time.Now().UTC(),
		})
		recordCtx, cancelRecord := context.WithTimeout(s.ctx, 15*time.Second)
		_, _ = s.masterPool.Exec(recordCtx, `
			INSERT INTO sync_watermarks(entity_type, store_id, metadata)
			VALUES ($1, $2, $3::jsonb)
			ON CONFLICT (entity_type, store_id) DO UPDATE
			SET metadata = COALESCE(sync_watermarks.metadata, '{}'::jsonb) || EXCLUDED.metadata
		`, ChangeLogWatermarkKey, storeID, string(metaBytes))
		cancelRecord()
		return 0, true
	}
	telemetry.RecordSyncBatch(telemetryCtx, "pull", s.tenantSlug, "change_log", "ok", int64(applied), float64(time.Since(pullStart).Microseconds())/1000.0)
	return applied, false
}

func (s *SyncService) pullChangeLog(client syncpb.SyncServiceClient, storeID int32, deviceID, syncToken string) (int, error) {
	readCtx, cancelRead := context.WithTimeout(s.ctx, 15*time.Second)
	var fromSeq int64
	err := s.masterPool.QueryRow(readCtx, `
		SELECT COALESCE((metadata->>'last_seq')::bigint, 0)
		FROM sync_watermarks
		WHERE entity_type = $1 AND store_id = $2
	`, ChangeLogWatermarkKey, storeID).Scan(&fromSeq)
	cancelRead()
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return 0, fmt.Errorf("read change_log watermark: %w", err)
	}
	s.lastAppliedSeq.Store(fromSeq)

	totalApplied := 0
	expiredRetried := false

	for page := 0; page < maxChangePagesPerCycle; page++ {
		if s.ctx.Err() != nil {
			return totalApplied, s.ctx.Err()
		}
		ctx, cancel := context.WithTimeout(s.ctx, 60*time.Second)
		ctx = s.withSyncMetadata(ctx, storeID, deviceID, syncToken)

		stream, err := client.StreamChanges(ctx, &syncpb.StreamChangesRequest{
			TenantSlug: s.tenantSlug,
			StoreId:    storeID,
			FromSeq:    fromSeq,
			Limit:      syncpb.PullPageLimit,
			DeviceId:   deviceID,
		})
		if err != nil {
			cancel()
			if status.Code(err) == codes.Unimplemented {
				return totalApplied, errStreamChangesUnimplemented
			}
			if (status.Code(err) == codes.OutOfRange || strings.Contains(err.Error(), "CURSOR_EXPIRED")) && !expiredRetried {
				expiredRetried = true
				log.Printf("[gRPC SYNC] Change-log cursor %d expired on Cloud; resetting cursor to 0 for snapshot catchup", fromSeq)
				if resetErr := s.resetChangeLogWatermark(storeID); resetErr != nil {
					return totalApplied, resetErr
				}
				fromSeq = 0
				continue
			}
			return totalApplied, err
		}

		var (
			events         []*syncpb.ChangeEvent
			nextSeq        = fromSeq
			isSnapshotMode bool
			snapshotMaxSeq int64
		)

		for {
			ev, recvErr := stream.Recv()
			if recvErr == io.EOF {
				break
			}
			if recvErr != nil {
				cancel()
				if status.Code(recvErr) == codes.Unimplemented {
					return totalApplied, errStreamChangesUnimplemented
				}
				if (status.Code(recvErr) == codes.OutOfRange || strings.Contains(recvErr.Error(), "CURSOR_EXPIRED")) && !expiredRetried {
					expiredRetried = true
					log.Printf("[gRPC SYNC] Change-log cursor %d expired mid-stream; resetting cursor to 0 for snapshot catchup", fromSeq)
					if resetErr := s.resetChangeLogWatermark(storeID); resetErr != nil {
						return totalApplied, resetErr
					}
					fromSeq = 0
					events = nil
					break
				}
				return totalApplied, recvErr
			}

			if !syncpb.IsPullEntity(ev.EntityType) {
				cancel()
				return totalApplied, fmt.Errorf("unsupported change_log entity: %s", ev.EntityType)
			}
			if ev.Op != "DELETE" {
				hash := sha256.Sum256(ev.PayloadJson)
				if ev.Sha256 != "" && ev.Sha256 != hex.EncodeToString(hash[:]) {
					cancel()
					return totalApplied, fmt.Errorf("change_log SHA-256 mismatch for %s ID %s (seq %d)", ev.EntityType, syncpb.ResolveEntityKey(ev.EntityKey, ev.EntityId), ev.Seq)
				}
			}
			if ev.IsSnapshotMode {
				isSnapshotMode = true
				if ev.SnapshotMaxSeq > snapshotMaxSeq {
					snapshotMaxSeq = ev.SnapshotMaxSeq
				}
				if ev.Seq > nextSeq {
					nextSeq = ev.Seq
				}
			} else {
				if ev.Seq <= nextSeq {
					cancel()
					return totalApplied, fmt.Errorf("non-monotonic change_log seq %d (previous %d)", ev.Seq, nextSeq)
				}
				nextSeq = ev.Seq
			}
			events = append(events, ev)
		}
		cancel()

		if expiredRetried && len(events) == 0 && fromSeq == 0 {
			continue
		}

		if isSnapshotMode && snapshotMaxSeq > nextSeq {
			nextSeq = snapshotMaxSeq
		}

		// Skip redundant local watermark writes and PullAckSeq frames when no new events
		// were pulled and the sequence cursor did not advance.
		if len(events) == 0 && nextSeq == fromSeq && !isSnapshotMode {
			return totalApplied, nil
		}

		if err := s.saveChangePage(storeID, nextSeq, events, totalApplied); err != nil {
			return totalApplied, err
		}
		s.lastAppliedSeq.Store(nextSeq)
		s.enqueuePullAckSeq(nextSeq)
		totalApplied += len(events)

		if len(events) == 0 || isSnapshotMode || len(events) < syncpb.PullPageLimit {
			if totalApplied > 0 {
				log.Printf("[gRPC SYNC] Change-log pull applied %d events; seq watermark = %d", totalApplied, nextSeq)
			}
			return totalApplied, nil
		}
		fromSeq = nextSeq
	}

	log.Printf("[gRPC SYNC] Change-log pull applied %d events; remaining pages resume next cycle (seq=%d)", totalApplied, fromSeq)
	return totalApplied, nil
}

func (s *SyncService) resetChangeLogWatermark(storeID int32) error {
	ctx, cancel := context.WithTimeout(s.ctx, 15*time.Second)
	defer cancel()
	metaBytes, _ := json.Marshal(map[string]any{
		"direction":       "pull",
		"status":          "cursor_expired_reset",
		"last_seq":        0,
		"last_attempt_at": time.Now().UTC(),
	})
	_, err := s.masterPool.Exec(ctx, `
		INSERT INTO sync_watermarks(entity_type, store_id, last_sync_at, metadata)
		VALUES ($1, $2, NOW(), $3::jsonb)
		ON CONFLICT (entity_type, store_id) DO UPDATE SET
			last_sync_at = NOW(),
			metadata = COALESCE(sync_watermarks.metadata, '{}'::jsonb) || EXCLUDED.metadata
	`, ChangeLogWatermarkKey, storeID, string(metaBytes))
	return err
}

func (s *SyncService) saveChangePage(storeID int32, nextSeq int64, events []*syncpb.ChangeEvent, previousCount int) error {
	ctx, cancel := context.WithTimeout(s.ctx, 60*time.Second)
	defer cancel()
	return s.saveChangePageContext(ctx, storeID, nextSeq, events, previousCount)
}

func (s *SyncService) saveChangePageContext(ctx context.Context, storeID int32, nextSeq int64, events []*syncpb.ChangeEvent, previousCount int) error {
	tx, err := s.masterPool.Begin(ctx)
	if err != nil {
		return err
	}
	defer func() {
		rollbackCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_ = tx.Rollback(rollbackCtx)
	}()

	if len(events) > 0 {
		if _, err := tx.Exec(ctx, "SET LOCAL nembus.sync_applier = 'true'"); err != nil {
			return err
		}
		upsertQueryCache := make(map[string]string)

		orderedEvents := orderChangePageEvents(events)
		for _, ev := range orderedEvents {
			entityKey := syncpb.ResolveEntityKey(ev.EntityKey, ev.EntityId)
			if strings.EqualFold(ev.Op, "DELETE") {
				if err := applyLeafDeleteTombstone(ctx, tx, ev.EntityType, entityKey); err != nil {
					return err
				}
				continue
			}

			query, ok := upsertQueryCache[ev.EntityType]
			if !ok {
				var qErr error
				query, qErr = deltaUpsertSQL(ctx, tx, ev.EntityType)
				if qErr != nil {
					return qErr
				}
				upsertQueryCache[ev.EntityType] = query
			}
			switch ev.EntityType {
			case "product_prices":
				if _, err := tx.Exec(ctx, productPricesReconcileNaturalKeySQL, string(ev.PayloadJson)); err != nil {
					return fmt.Errorf("reconcile change_log product_prices ID %s (seq %d): %w", entityKey, ev.Seq, err)
				}
			case "cashiers":
				if _, err := tx.Exec(ctx, cashiersReconcileNaturalKeySQL, string(ev.PayloadJson)); err != nil {
					return fmt.Errorf("reconcile change_log cashiers ID %s (seq %d): %w", entityKey, ev.Seq, err)
				}
			case "product_barcodes":
				if _, err := tx.Exec(ctx, productBarcodesReconcileNaturalKeySQL, string(ev.PayloadJson)); err != nil {
					return fmt.Errorf("reconcile change_log product_barcodes ID %s (seq %d): %w", entityKey, ev.Seq, err)
				}
			case "product_uom_conversions":
				if _, err := tx.Exec(ctx, productUOMConversionsReconcileNaturalKeySQL, string(ev.PayloadJson)); err != nil {
					return fmt.Errorf("reconcile change_log product_uom_conversions ID %s (seq %d): %w", entityKey, ev.Seq, err)
				}
			case "inventory_stock":
				if _, err := tx.Exec(ctx, inventoryStockReconcileNaturalKeySQL, string(ev.PayloadJson)); err != nil {
					return fmt.Errorf("reconcile change_log inventory_stock ID %s (seq %d): %w", entityKey, ev.Seq, err)
				}
			}
			if _, err := tx.Exec(ctx, query, string(ev.PayloadJson)); err != nil {
				return fmt.Errorf("apply change_log %s ID %s (seq %d): %w", ev.EntityType, entityKey, ev.Seq, err)
			}
		}
	}

	meta := map[string]any{
		"direction":       "pull",
		"status":          "syncing",
		"last_error":      nil,
		"last_seq":        nextSeq,
		"last_attempt_at": time.Now().UTC(),
		"records_applied": previousCount + len(events),
	}
	if len(events) == 0 || len(events) < syncpb.PullPageLimit {
		meta["status"] = "synced"
		meta["last_success_at"] = time.Now().UTC()
	}
	metaJSON, _ := json.Marshal(meta)

	_, err = tx.Exec(ctx, `
		INSERT INTO sync_watermarks(entity_type, store_id, last_sync_at, metadata)
		VALUES ($1, $2, NOW(), $3::jsonb)
		ON CONFLICT (entity_type, store_id) DO UPDATE SET
			last_sync_at = NOW(),
			metadata = COALESCE(sync_watermarks.metadata, '{}'::jsonb) || EXCLUDED.metadata
	`, ChangeLogWatermarkKey, storeID, string(metaJSON))
	if err != nil {
		return err
	}
	return tx.Commit(ctx)
}

func orderChangePageEvents(events []*syncpb.ChangeEvent) []*syncpb.ChangeEvent {
	if len(events) <= 1 {
		return events
	}
	ordered := make([]*syncpb.ChangeEvent, len(events))
	copy(ordered, events)
	sort.SliceStable(ordered, func(i, j int) bool {
		delI := strings.EqualFold(ordered[i].Op, "DELETE")
		delJ := strings.EqualFold(ordered[j].Op, "DELETE")
		if delI != delJ {
			return !delI
		}
		rankI := syncpb.PullEntityRank(ordered[i].EntityType)
		rankJ := syncpb.PullEntityRank(ordered[j].EntityType)
		if delI {
			return rankI > rankJ
		}
		return rankI < rankJ
	})
	return ordered
}

func applyLeafDeleteTombstone(ctx context.Context, tx pgx.Tx, entityType string, entityKey string) error {
	if !syncpb.IsLeafDeleteEntity(entityType) {
		log.Printf("[gRPC SYNC] Ignoring hard DELETE tombstone for non-leaf table %s (id=%s)", entityType, entityKey)
		return nil
	}
	entityKey = strings.TrimSpace(entityKey)
	if entityKey == "" {
		return nil
	}
	if _, err := tx.Exec(ctx, "SAVEPOINT sp_change_delete"); err != nil {
		return err
	}
	table := pgx.Identifier{entityType}.Sanitize()
	var err error
	if syncpb.IsUUIDEntity(entityType) {
		_, err = tx.Exec(ctx, fmt.Sprintf("DELETE FROM %s WHERE id = $1::uuid", table), entityKey)
	} else {
		_, err = tx.Exec(ctx, fmt.Sprintf("DELETE FROM %s WHERE id = $1::bigint", table), entityKey)
	}
	if err != nil {
		_, _ = tx.Exec(ctx, "ROLLBACK TO SAVEPOINT sp_change_delete")
		_, _ = tx.Exec(ctx, "RELEASE SAVEPOINT sp_change_delete")
		log.Printf("[gRPC SYNC] Skipped DELETE tombstone for %s ID %s due to local reference: %v", entityType, entityKey, err)
		return nil
	}
	_, _ = tx.Exec(ctx, "RELEASE SAVEPOINT sp_change_delete")
	return nil
}

// Every entity has its own source timestamp; the legacy ZATCA timestamp is
// deliberately not imported because older fetches advanced it on failed writes.
func (s *SyncService) fetchDeltaGRPC() {
	var storeID int32
	configCtx, cancelConfig := context.WithTimeout(s.ctx, 15*time.Second)
	defer cancelConfig()
	if err := s.masterPool.QueryRow(configCtx, `SELECT store_id FROM local_device_config ORDER BY id LIMIT 1`).Scan(&storeID); err != nil || storeID <= 0 {
		log.Printf("[gRPC SYNC] Delta fetch requires a valid local store: %v", err)
		return
	}
	conn, err := s.getOrCreateConn()
	if err != nil {
		log.Printf("[gRPC SYNC] Delta connection error: %v", err)
		return
	}
	client := syncpb.NewSyncServiceClient(conn)
	for _, entity := range syncpb.PullEntityTypes() {
		if s.ctx.Err() != nil {
			return
		}
		if err := s.pullEntity(client, storeID, entity); err != nil {
			if s.ctx.Err() != nil {
				return
			}
			log.Printf("[gRPC SYNC] Delta fetch failed for %s: %v", entity, err)
			metadata, _ := json.Marshal(map[string]any{"direction": "pull", "status": "error", "last_error": err.Error(), "last_attempt_at": time.Now().UTC()})
			recordCtx, cancelRecord := context.WithTimeout(s.ctx, 15*time.Second)
			_, recordErr := s.masterPool.Exec(recordCtx, `INSERT INTO sync_watermarks(entity_type,store_id,metadata)
				VALUES($1,$2,$3::jsonb) ON CONFLICT(entity_type,store_id) DO UPDATE
				SET metadata=COALESCE(sync_watermarks.metadata,'{}'::jsonb)||EXCLUDED.metadata`, entity, storeID, string(metadata))
			cancelRecord()
			if recordErr != nil {
				log.Printf("[gRPC SYNC] Could not record %s failure: %v", entity, recordErr)
			}
		}
	}
}

func (s *SyncService) pullEntity(client syncpb.SyncServiceClient, storeID int32, entity string) error {
	log.Printf("[gRPC SYNC] Checking %s for tenant %s, store %d", entity, s.tenantSlug, storeID)
	readCtx, cancelRead := context.WithTimeout(s.ctx, 15*time.Second)
	defer cancelRead()
	since := time.Unix(0, 0).UTC()
	var afterKey string
	err := s.masterPool.QueryRow(readCtx, `SELECT last_sync_at, COALESCE(NULLIF(metadata->>'cursor_key', ''), NULLIF(metadata->>'cursor_id', ''), '')
		FROM sync_watermarks WHERE entity_type=$1 AND store_id=$2`, entity, storeID).Scan(&since, &afterKey)
	if err != nil && err != pgx.ErrNoRows {
		return fmt.Errorf("read watermark: %w", err)
	}
	total := 0
	for page := 0; page < maxDeltaPagesPerEntity; page++ {
		ctx, cancel := context.WithTimeout(s.ctx, 60*time.Second)
		legacyCursorID := "0"
		if numID, ok := syncpb.ParseNumericEntityID(afterKey); ok {
			legacyCursorID = strconv.FormatInt(numID, 10)
		}
		ctx = metadata.AppendToOutgoingContext(ctx,
			syncpb.PullCursorKey, legacyCursorID,
			syncpb.PullCursorAfterKey, afterKey,
		)
		stream, err := client.StreamPull(ctx, &syncpb.PullRequest{
			TenantSlug:  s.tenantSlug,
			StoreId:     storeID,
			Since:       timestamppb.New(since),
			EntityTypes: []string{entity},
			Limit:       syncpb.PullPageLimit,
			AfterKey:    afterKey,
		})
		if err != nil {
			cancel()
			return err
		}
		headers, err := stream.Header()
		if err != nil {
			cancel()
			return err
		}
		if versions := headers.Get(syncpb.PullCursorVersionKey); len(versions) != 1 || versions[0] != "1" {
			cancel()
			return fmt.Errorf("cloud server must be updated to support bounded delta pagination")
		}
		var events []*syncpb.SyncEvent
		next := since
		nextKey := afterKey
		for {
			event, recvErr := stream.Recv()
			if recvErr == io.EOF {
				break
			}
			if recvErr != nil {
				cancel()
				return recvErr
			}
			hash := sha256.Sum256(event.PayloadJson)
			eventKey := syncpb.ResolveEntityKey(event.EntityKey, event.EntityId)
			if len(events) >= syncpb.PullPageLimit || event.EntityType != entity || event.Sha256 != hex.EncodeToString(hash[:]) || event.EventTime == nil || event.EventTime.CheckValid() != nil || !cursorAfterKey(entity, event.EventTime.AsTime(), eventKey, next, nextKey) {
				cancel()
				return fmt.Errorf("invalid delta payload, checksum or timestamp for %s", entity)
			}
			next = event.EventTime.AsTime()
			nextKey = eventKey
			events = append(events, event)
		}
		cancel()
		log.Printf("[gRPC SYNC] Applying %s page %d (%d rows)", entity, page+1, len(events))
		if err := s.saveDeltaPage(storeID, entity, next, events, total); err != nil {
			return err
		}
		total += len(events)
		if len(events) == 0 {
			log.Printf("[gRPC SYNC] %s: applied %d updates; watermark %s", entity, total, next.Format(time.RFC3339Nano))
			return nil
		}
		since = next
		afterKey = nextKey
	}
	log.Printf("[gRPC SYNC] %s: applied %d updates; remaining pages resume next cycle", entity, total)
	return nil
}

func cursorAfter(timestamp time.Time, id int64, since time.Time, afterID int64) bool {
	return timestamp.After(since) || (timestamp.Equal(since) && id > afterID)
}

func cursorAfterKey(entity string, timestamp time.Time, key string, since time.Time, afterKey string) bool {
	if timestamp.After(since) {
		return true
	}
	if !timestamp.Equal(since) {
		return false
	}
	if !syncpb.IsUUIDEntity(entity) {
		id, ok := syncpb.ParseNumericEntityID(key)
		afterID, _ := syncpb.ParseNumericEntityID(afterKey)
		if ok {
			return id > afterID
		}
	}
	return strings.ToLower(strings.TrimSpace(key)) > strings.ToLower(strings.TrimSpace(afterKey))
}

// Data and its checkpoint commit together. Failed pages remain retryable.
func (s *SyncService) saveDeltaPage(storeID int32, entity string, since time.Time, events []*syncpb.SyncEvent, previousCount int) error {
	ctx, cancel := context.WithTimeout(s.ctx, 60*time.Second)
	defer cancel()
	return s.saveDeltaPageContext(ctx, storeID, entity, since, events, previousCount)
}

func (s *SyncService) saveDeltaPageContext(ctx context.Context, storeID int32, entity string, since time.Time, events []*syncpb.SyncEvent, previousCount int) error {
	tx, err := s.masterPool.Begin(ctx)
	if err != nil {
		return err
	}
	defer func() {
		rollbackCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_ = tx.Rollback(rollbackCtx)
	}()
	if len(events) > 0 {
		if _, err := tx.Exec(ctx, "SET LOCAL nembus.sync_applier = 'true'"); err != nil {
			return err
		}
		query, err := deltaUpsertSQL(ctx, tx, entity)
		if err != nil {
			return err
		}
		for _, event := range events {
			eventKey := syncpb.ResolveEntityKey(event.EntityKey, event.EntityId)
			switch entity {
			case "product_prices":
				if _, err := tx.Exec(ctx, productPricesReconcileNaturalKeySQL, string(event.PayloadJson)); err != nil {
					return fmt.Errorf("reconcile %s ID %s: %w", entity, eventKey, err)
				}
			case "cashiers":
				if _, err := tx.Exec(ctx, cashiersReconcileNaturalKeySQL, string(event.PayloadJson)); err != nil {
					return fmt.Errorf("reconcile %s ID %s: %w", entity, eventKey, err)
				}
			case "product_barcodes":
				if _, err := tx.Exec(ctx, productBarcodesReconcileNaturalKeySQL, string(event.PayloadJson)); err != nil {
					return fmt.Errorf("reconcile %s ID %s: %w", entity, eventKey, err)
				}
			case "product_uom_conversions":
				if _, err := tx.Exec(ctx, productUOMConversionsReconcileNaturalKeySQL, string(event.PayloadJson)); err != nil {
					return fmt.Errorf("reconcile %s ID %s: %w", entity, eventKey, err)
				}
			case "inventory_stock":
				if _, err := tx.Exec(ctx, inventoryStockReconcileNaturalKeySQL, string(event.PayloadJson)); err != nil {
					return fmt.Errorf("reconcile %s ID %s: %w", entity, eventKey, err)
				}
			}
			if _, err := tx.Exec(ctx, query, string(event.PayloadJson)); err != nil {
				return fmt.Errorf("apply %s ID %s: %w", entity, eventKey, err)
			}
		}
	}
	metadata := map[string]any{"direction": "pull", "status": "syncing", "last_error": nil,
		"last_attempt_at": time.Now().UTC(), "records_applied": previousCount + len(events)}
	if len(events) == 0 {
		metadata["status"] = "synced"
		metadata["last_success_at"] = time.Now().UTC()
	} else {
		lastEvent := events[len(events)-1]
		lastKey := syncpb.ResolveEntityKey(lastEvent.EntityKey, lastEvent.EntityId)
		metadata["last_entity_key"] = lastKey
		metadata["cursor_key"] = lastKey
		if numID, ok := syncpb.ParseNumericEntityID(lastKey); ok {
			metadata["last_entity_id"] = numID
			metadata["cursor_id"] = numID
		} else {
			metadata["last_entity_id"] = lastKey
			metadata["cursor_id"] = lastKey
		}
	}
	data, _ := json.Marshal(metadata)
	_, err = tx.Exec(ctx, `INSERT INTO sync_watermarks(entity_type,store_id,last_sync_at,metadata)
		VALUES($1,$2,$3,$4::jsonb) ON CONFLICT(entity_type,store_id) DO UPDATE SET
		last_sync_at=EXCLUDED.last_sync_at,
		metadata=COALESCE(sync_watermarks.metadata,'{}'::jsonb)||EXCLUDED.metadata`, entity, storeID, since, string(data))
	if err != nil {
		return err
	}
	return tx.Commit(ctx)
}

// skippedDeltaColumns lists local columns that must not be populated from cloud
// pull payloads because they reference master tables not replicated to POS/Mobile
// (e.g. chart_of_accounts). Leaving them NULL avoids local FK violations.
func skippedDeltaColumns(entity string) map[string]bool {
	switch entity {
	case "tax_categories", "tax_category_components":
		return map[string]bool{"gl_account_id": true}
	case "tenant_payment_methods":
		return map[string]bool{"clearing_account_id": true}
	default:
		return nil
	}
}

func deltaUpsertSQL(ctx context.Context, tx pgx.Tx, entity string) (string, error) {
	if !syncpb.IsPullEntity(entity) {
		return "", fmt.Errorf("unsupported pull entity: %s", entity)
	}
	rows, err := tx.Query(ctx, `SELECT column_name FROM information_schema.columns
		WHERE table_schema=current_schema() AND table_name=$1 AND is_generated='NEVER'
		ORDER BY ordinal_position`, entity)
	if err != nil {
		return "", err
	}
	defer rows.Close()
	var columns, updates []string
	for rows.Next() {
		var column string
		if err := rows.Scan(&column); err != nil {
			return "", err
		}
		quoted := pgx.Identifier{column}.Sanitize()
		if entity == "user_biometric_templates" && column == "id" {
			continue
		}
		if skip := skippedDeltaColumns(entity); skip != nil && skip[column] {
			continue
		}
		columns = append(columns, quoted)
		if column != "id" && column != "created_at" {
			updates = append(updates, quoted+"=EXCLUDED."+quoted)
		}
	}
	if err := rows.Err(); err != nil {
		return "", err
	}
	if len(columns) == 0 || len(updates) == 0 {
		return "", fmt.Errorf("no writable columns for %s", entity)
	}
	table := pgx.Identifier{entity}.Sanitize()
	cols := strings.Join(columns, ",")
	conflictTarget := "id"
	if entity == "user_biometric_templates" {
		conflictTarget = "user_id, finger_index"
		return fmt.Sprintf(`INSERT INTO %s (%s) SELECT %s FROM json_populate_record(NULL::%s,$1::json)
		ON CONFLICT(%s) DO UPDATE SET %s
		WHERE EXCLUDED.updated_at >= %s.updated_at`, table, cols, cols, table, conflictTarget, strings.Join(updates, ","), table), nil
	}
	if entity == "customers" {
		// A cloud delta must not replace a locally created customer whose
		// outbox item has not been acknowledged yet (including quarantined/failed items).
		return fmt.Sprintf(`INSERT INTO %s (%s) SELECT %s FROM json_populate_record(NULL::%s,$1::json)
		ON CONFLICT(id) DO UPDATE SET %s
		WHERE NOT EXISTS (SELECT 1 FROM sync_queue q WHERE q.entity_type='customers'
		AND q.entity_id=%s.id::text AND q.status IN ('pending','failed','quarantined'))`,
			table, cols, cols, table, strings.Join(updates, ","), table), nil
	}
	return fmt.Sprintf(`INSERT INTO %s (%s) SELECT %s FROM json_populate_record(NULL::%s,$1::json)
		ON CONFLICT(%s) DO UPDATE SET %s`, table, cols, cols, table, conflictTarget, strings.Join(updates, ",")), nil
}
