package possync

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strconv"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

var ErrDeviceConfigIncomplete = errors.New("select a store before starting sync")

type DeviceIdentity struct {
	StoreID      int32
	TerminalID   *int32
	TerminalCode string
	Name         string
	SyncToken    string
}

func ParseDeviceIdentity(configJSON string) (DeviceIdentity, error) {
	var fields map[string]json.RawMessage
	if err := json.Unmarshal([]byte(configJSON), &fields); err != nil {
		return DeviceIdentity{}, fmt.Errorf("invalid device configuration: %w", err)
	}
	parseID := func(key string) (*int32, error) {
		raw := fields[key]
		if len(raw) == 0 || string(raw) == "null" {
			return nil, nil
		}
		value := string(raw)
		if raw[0] == '"' {
			if err := json.Unmarshal(raw, &value); err != nil {
				return nil, err
			}
		}
		value = strings.TrimSpace(value)
		if value == "" {
			return nil, nil
		}
		id, err := strconv.ParseInt(value, 10, 32)
		if err != nil || id <= 0 {
			return nil, fmt.Errorf("%s must be a positive integer", key)
		}
		result := int32(id)
		return &result, nil
	}
	storeID, err := parseID("store_id")
	if err != nil {
		return DeviceIdentity{}, err
	}
	if storeID == nil {
		return DeviceIdentity{}, ErrDeviceConfigIncomplete
	}
	terminalID, err := parseID("terminal_id")
	if err != nil {
		return DeviceIdentity{}, err
	}
	var terminalCode string
	if raw := fields["terminal_code"]; len(raw) > 0 && string(raw) != "null" {
		_ = json.Unmarshal(raw, &terminalCode)
		terminalCode = strings.TrimSpace(terminalCode)
	}
	name := "POS Terminal"
	if raw := fields["terminal_name"]; len(raw) > 0 {
		if err := json.Unmarshal(raw, &name); err != nil {
			return DeviceIdentity{}, fmt.Errorf("invalid terminal_name: %w", err)
		}
		if strings.TrimSpace(name) == "" {
			name = "POS Terminal"
		}
	}
	var syncToken string
	if raw := fields["sync_token"]; len(raw) > 0 && string(raw) != "null" {
		_ = json.Unmarshal(raw, &syncToken)
		syncToken = strings.TrimSpace(syncToken)
	}
	return DeviceIdentity{
		StoreID:      *storeID,
		TerminalID:   terminalID,
		TerminalCode: terminalCode,
		Name:         name,
		SyncToken:    syncToken,
	}, nil
}

// SaveDeviceIdentity uses separate statements in one transaction. Existing
// configuration and sync timestamps survive a rejected store/terminal change.
func SaveDeviceIdentity(ctx context.Context, pool *pgxpool.Pool, device DeviceIdentity) error {
	if device.StoreID <= 0 {
		return ErrDeviceConfigIncomplete
	}
	tx, err := pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtext('nembus.local_device_config'))`); err != nil {
		return err
	}
	if err := saveDeviceIdentityTx(ctx, tx, device); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

func ensureColumnTx(ctx context.Context, tx pgx.Tx, table, column, alterSQL string) {
	var exists bool
	if err := tx.QueryRow(ctx, `
		SELECT EXISTS (
			SELECT 1 FROM information_schema.columns
			WHERE table_schema = current_schema()
			  AND table_name = $1
			  AND column_name = $2
		)
	`, table, column).Scan(&exists); err == nil && exists {
		return
	}
	spName := fmt.Sprintf("sp_add_%s_%s", table, column)
	if _, spErr := tx.Exec(ctx, "SAVEPOINT "+spName); spErr == nil {
		if _, err := tx.Exec(ctx, alterSQL); err != nil {
			_, _ = tx.Exec(ctx, "ROLLBACK TO SAVEPOINT "+spName)
		}
		_, _ = tx.Exec(ctx, "RELEASE SAVEPOINT "+spName)
	}
}

func saveDeviceIdentityTx(ctx context.Context, tx pgx.Tx, device DeviceIdentity) error {
	ensureColumnTx(ctx, tx, "local_device_config", "sync_token", `ALTER TABLE IF EXISTS local_device_config ADD COLUMN IF NOT EXISTS sync_token TEXT`)
	ensureColumnTx(ctx, tx, "local_device_config", "terminal_code", `ALTER TABLE IF EXISTS local_device_config ADD COLUMN IF NOT EXISTS terminal_code TEXT`)
	ensureColumnTx(ctx, tx, "pos_terminals", "terminal_code", `ALTER TABLE IF EXISTS pos_terminals ADD COLUMN IF NOT EXISTS terminal_code TEXT`)

	terminalCode := strings.TrimSpace(device.TerminalCode)
	if device.TerminalID != nil {
		var dbTerminalCode string
		err := tx.QueryRow(ctx, `SELECT COALESCE(terminal_code, '') FROM pos_terminals WHERE id=$1 AND store_id=$2`, *device.TerminalID, device.StoreID).Scan(&dbTerminalCode)
		if errors.Is(err, pgx.ErrNoRows) {
			return fmt.Errorf("terminal %d does not belong to store %d", *device.TerminalID, device.StoreID)
		}
		if err != nil {
			return err
		}
		if strings.TrimSpace(dbTerminalCode) != "" {
			terminalCode = strings.TrimSpace(dbTerminalCode)
		}
	}
	var id int32
	err := tx.QueryRow(ctx, `SELECT id FROM local_device_config ORDER BY id LIMIT 1 FOR UPDATE`).Scan(&id)
	if err == pgx.ErrNoRows {
		_, err = tx.Exec(ctx, `INSERT INTO local_device_config(device_name,store_id,pos_terminal_id,sync_token,terminal_code) VALUES($1,$2,$3,NULLIF($4,''),NULLIF($5,''))`,
			device.Name, device.StoreID, device.TerminalID, device.SyncToken, terminalCode)
	} else if err == nil {
		_, err = tx.Exec(ctx, `UPDATE local_device_config SET device_name=$1,store_id=$2,pos_terminal_id=$3,sync_token=COALESCE(NULLIF($4,''),sync_token),terminal_code=NULLIF($5,'') WHERE id=$6`,
			device.Name, device.StoreID, device.TerminalID, device.SyncToken, terminalCode, id)
	}
	if err != nil {
		return fmt.Errorf("save local device identity: %w", err)
	}
	// Seed __change_log__ watermark from restored backup change_log if not yet initialized
	var hasChangeLogTables bool
	_ = tx.QueryRow(ctx, `SELECT to_regclass('change_log') IS NOT NULL AND to_regclass('sync_watermarks') IS NOT NULL`).Scan(&hasChangeLogTables)
	if hasChangeLogTables {
		if _, spErr := tx.Exec(ctx, `SAVEPOINT sp_seed_changelog_watermark`); spErr == nil {
			if _, seedErr := tx.Exec(ctx, `
				INSERT INTO sync_watermarks (entity_type, store_id, last_sync_at, metadata)
				SELECT '__change_log__', $1, NOW(),
				       jsonb_build_object('direction', 'pull', 'status', 'synced', 'last_seq', COALESCE((SELECT MAX(seq) FROM change_log), 0))
				ON CONFLICT (entity_type, store_id) DO NOTHING
			`, device.StoreID); seedErr != nil {
				_, _ = tx.Exec(ctx, `ROLLBACK TO SAVEPOINT sp_seed_changelog_watermark`)
			}
			_, _ = tx.Exec(ctx, `RELEASE SAVEPOINT sp_seed_changelog_watermark`)
		}
	}
	return nil
}

// ReadLocalTerminalCode resolves the active terminal_code from local_device_config
// and/or pos_terminals when pos_terminal_id is configured.
func ReadLocalTerminalCode(ctx context.Context, pool *pgxpool.Pool) string {
	if pool == nil {
		return ""
	}
	var terminalCode string
	err := pool.QueryRow(ctx, `
		SELECT COALESCE(
			NULLIF(TRIM(l.terminal_code), ''),
			(SELECT COALESCE(TRIM(t.terminal_code), '') FROM pos_terminals t WHERE t.id = l.pos_terminal_id),
			''
		)
		FROM local_device_config l
		ORDER BY l.id
		LIMIT 1
	`).Scan(&terminalCode)
	if err != nil {
		_ = pool.QueryRow(ctx, `
			SELECT COALESCE(TRIM(t.terminal_code), '')
			FROM local_device_config l
			JOIN pos_terminals t ON t.id = l.pos_terminal_id
			ORDER BY l.id
			LIMIT 1
		`).Scan(&terminalCode)
	}
	return strings.TrimSpace(terminalCode)
}

// EnrichDeviceConfigJSON resolves terminal_code from pos_terminals (or local_device_config)
// when terminal_id is configured and injects "terminal_code" into the JSON object.
func EnrichDeviceConfigJSON(ctx context.Context, pool *pgxpool.Pool, configJSON string) string {
	trimmed := strings.TrimSpace(configJSON)
	if trimmed == "" || pool == nil {
		return configJSON
	}
	var fields map[string]json.RawMessage
	if err := json.Unmarshal([]byte(trimmed), &fields); err != nil {
		return configJSON
	}
	identity, err := ParseDeviceIdentity(trimmed)
	var terminalCode string
	if err == nil && identity.TerminalID != nil && *identity.TerminalID > 0 {
		_ = pool.QueryRow(ctx, `SELECT COALESCE(TRIM(terminal_code), '') FROM pos_terminals WHERE id = $1`, *identity.TerminalID).Scan(&terminalCode)
	}
	if terminalCode == "" {
		terminalCode = ReadLocalTerminalCode(ctx, pool)
	}
	if terminalCode == "" && err == nil {
		terminalCode = strings.TrimSpace(identity.TerminalCode)
	}
	if terminalCode == "" {
		return configJSON
	}
	encodedCode, mErr := json.Marshal(terminalCode)
	if mErr != nil {
		return configJSON
	}
	fields["terminal_code"] = encodedCode
	enriched, mErr := json.Marshal(fields)
	if mErr != nil {
		return configJSON
	}
	return string(enriched)
}

// ReadLocalDeviceCredentials loads the configured store_id, stable device_id, and sync_token
// from local_device_config.
func ReadLocalDeviceCredentials(ctx context.Context, pool *pgxpool.Pool) (storeID int32, deviceID string, syncToken string, err error) {
	if pool == nil {
		return 0, "", "", fmt.Errorf("database pool is nil")
	}
	var terminalID int32
	var deviceName string
	err = pool.QueryRow(ctx, `
		SELECT COALESCE(store_id, 0),
		       COALESCE(pos_terminal_id, 0),
		       COALESCE(device_name, 'POS Terminal'),
		       COALESCE(sync_token, '')
		FROM local_device_config
		ORDER BY id
		LIMIT 1
	`).Scan(&storeID, &terminalID, &deviceName, &syncToken)
	if err != nil {
		// Fallback if sync_token column was not yet added
		err2 := pool.QueryRow(ctx, `
			SELECT COALESCE(store_id, 0),
			       COALESCE(pos_terminal_id, 0),
			       COALESCE(device_name, 'POS Terminal')
			FROM local_device_config
			ORDER BY id
			LIMIT 1
		`).Scan(&storeID, &terminalID, &deviceName)
		if err2 != nil {
			return 0, "", "", err2
		}
		err = nil
	}
	if terminalID > 0 {
		deviceID = fmt.Sprintf("terminal-%d", terminalID)
	} else if storeID > 0 {
		cleanName := strings.ReplaceAll(strings.ToLower(strings.TrimSpace(deviceName)), " ", "-")
		if cleanName == "" {
			cleanName = "pos"
		}
		deviceID = fmt.Sprintf("store-%d-%s", storeID, cleanName)
	}
	return storeID, deviceID, strings.TrimSpace(syncToken), nil
}

// ValidateStoredDeviceIdentity verifies that the store_id and pos_terminal_id
// persisted in local_device_config still exist and match in the current database
// (e.g., after restoring a cloud backup).
func ValidateStoredDeviceIdentity(ctx context.Context, pool *pgxpool.Pool) (valid bool, reason string, err error) {
	if pool == nil {
		return false, "database pool is nil", fmt.Errorf("database pool is nil")
	}
	var storeID, terminalID *int32
	err = pool.QueryRow(ctx, `SELECT store_id, pos_terminal_id FROM local_device_config ORDER BY id LIMIT 1`).Scan(&storeID, &terminalID)
	if errors.Is(err, pgx.ErrNoRows) {
		return false, "no store configured", nil
	}
	if err != nil {
		return false, "", err
	}
	if storeID == nil || *storeID <= 0 {
		return false, "no store configured", nil
	}

	var storeExists int
	err = pool.QueryRow(ctx, `SELECT 1 FROM stores WHERE id = $1`, *storeID).Scan(&storeExists)
	if errors.Is(err, pgx.ErrNoRows) {
		return false, fmt.Sprintf("store %d does not exist in restored database", *storeID), nil
	}
	if err != nil {
		return false, "", err
	}

	if terminalID != nil && *terminalID > 0 {
		var terminalExists int
		err = pool.QueryRow(ctx, `SELECT 1 FROM pos_terminals WHERE id = $1 AND store_id = $2`, *terminalID, *storeID).Scan(&terminalExists)
		if errors.Is(err, pgx.ErrNoRows) {
			return false, fmt.Sprintf("terminal %d does not belong to store %d", *terminalID, *storeID), nil
		}
		if err != nil {
			return false, "", err
		}
	}

	return true, "", nil
}

// SwitchStoreOptions controls how SwitchDeviceStore handles unrecoverable or
// cross-store outbox rows when re-binding a terminal.
type SwitchStoreOptions struct {
	// DiscardQuarantined marks 'quarantined' and 'failed' sync_queue rows as
	// 'discarded' atomically inside the store-switch transaction.
	DiscardQuarantined bool `json:"discard_quarantined,omitempty"`
	// DiscardMismatchedPending marks 'pending' sync_queue rows whose payload
	// store_id (or whose correlation batch) belongs to a different store than
	// the currently bound store (or newIdentity.StoreID when unbound) as
	// 'discarded'. Live pending rows for the bound store are never discarded.
	DiscardMismatchedPending bool `json:"discard_mismatched_pending,omitempty"`
}

// ParseSwitchStoreOptions extracts optional store-switch recovery flags from a
// device config JSON payload.
func ParseSwitchStoreOptions(configJSON string) SwitchStoreOptions {
	var opts SwitchStoreOptions
	_ = json.Unmarshal([]byte(configJSON), &opts)
	return opts
}

// SwitchDeviceStore safely re-binds the local POS device to a different store
// and terminal after confirming no unsynced or quarantined outbox items remain
// inside the same advisory-locked transaction.
func SwitchDeviceStore(ctx context.Context, pool *pgxpool.Pool, newIdentity DeviceIdentity) error {
	return SwitchDeviceStoreWithOptions(ctx, pool, newIdentity, SwitchStoreOptions{})
}

// SwitchDeviceStoreWithOptions safely re-binds the local POS device to a
// different store and terminal inside an advisory-locked transaction. When
// explicitly requested via opts, permanently quarantined/failed rows and/or
// wrong-store pending rows (along with their correlated child rows) are marked
// 'discarded' before checking whether any valid unsynced rows still remain.
func SwitchDeviceStoreWithOptions(ctx context.Context, pool *pgxpool.Pool, newIdentity DeviceIdentity, opts SwitchStoreOptions) error {
	if pool == nil {
		return fmt.Errorf("database pool is nil")
	}
	if newIdentity.StoreID <= 0 {
		return ErrDeviceConfigIncomplete
	}
	if newIdentity.TerminalID == nil || *newIdentity.TerminalID <= 0 {
		return fmt.Errorf("switching store requires selecting a valid terminal for store %d", newIdentity.StoreID)
	}

	tx, err := pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)

	if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtext('nembus.local_device_config'))`); err != nil {
		return err
	}

	var currentBoundStoreID int32
	if err := tx.QueryRow(ctx, `SELECT COALESCE(store_id, 0) FROM local_device_config ORDER BY id LIMIT 1`).Scan(&currentBoundStoreID); err != nil && !errors.Is(err, pgx.ErrNoRows) {
		currentBoundStoreID = 0
	}

	var hasSyncQueue bool
	if err := tx.QueryRow(ctx, `SELECT to_regclass('sync_queue') IS NOT NULL`).Scan(&hasSyncQueue); err != nil {
		return fmt.Errorf("check sync_queue existence: %w", err)
	}
	if hasSyncQueue {
		// Drop rows that can never sync on this terminal (wrong store, or an
		// ownership rejection). Sales for the current store stay and still block
		// the switch. Sales for the destination store do not block, so a rebind
		// can proceed and then sync them. The first bind after a restore
		// (no current store) is not blocked by leftover rows.
		if err := discardUnrecoverableOutboxTx(ctx, tx, currentBoundStoreID, newIdentity.StoreID); err != nil {
			return fmt.Errorf("discard unrecoverable outbox items: %w", err)
		}
		if opts.DiscardQuarantined {
			if err := discardSyncQueueByStatusTx(ctx, tx, "discarded during store switch"); err != nil {
				return fmt.Errorf("discard quarantined outbox items: %w", err)
			}
		}
		if opts.DiscardMismatchedPending {
			expectedStoreID := currentBoundStoreID
			if expectedStoreID <= 0 {
				expectedStoreID = newIdentity.StoreID
			}
			if err := discardMismatchedPendingOutboxTx(ctx, tx, expectedStoreID); err != nil {
				return fmt.Errorf("discard mismatched-store pending outbox items: %w", err)
			}
		}

		pendingCount, quarantinedCount, err := countBlockingOutboxTx(ctx, tx, currentBoundStoreID, newIdentity.StoreID)
		if err != nil {
			return fmt.Errorf("count unsynced outbox items: %w", err)
		}
		if total := pendingCount + quarantinedCount; total > 0 {
			return fmt.Errorf("cannot switch store while %d unsynced or quarantined outbox item(s) remain (%d pending, %d quarantined/failed); sync or resolve them first", total, pendingCount, quarantinedCount)
		}
	}

	if err := saveDeviceIdentityTx(ctx, tx, newIdentity); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

func discardSyncQueueByStatusTx(ctx context.Context, tx pgx.Tx, note string) error {
	var hasLastError bool
	_ = tx.QueryRow(ctx, `
		SELECT EXISTS(
			SELECT 1 FROM information_schema.columns
			WHERE table_schema = current_schema() AND table_name = 'sync_queue' AND column_name = 'last_error'
		)
	`).Scan(&hasLastError)
	if hasLastError {
		_, err := tx.Exec(ctx, `
			UPDATE sync_queue
			SET status = 'discarded',
			    last_error = CASE
			        WHEN COALESCE(last_error, '') = '' THEN $1
			        ELSE last_error || ' [' || $1 || ']'
			    END
			WHERE status IN ('quarantined', 'failed')
		`, note)
		return err
	}
	_, err := tx.Exec(ctx, `UPDATE sync_queue SET status = 'discarded' WHERE status IN ('quarantined', 'failed')`)
	return err
}

func discardMismatchedPendingOutboxTx(ctx context.Context, tx pgx.Tx, expectedStoreID int32) error {
	if expectedStoreID <= 0 {
		return nil
	}
	var hasPayload, hasCorrelationID, hasLastError bool
	_ = tx.QueryRow(ctx, `
		SELECT
			EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'sync_queue' AND column_name = 'payload'),
			EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'sync_queue' AND column_name = 'correlation_id'),
			EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'sync_queue' AND column_name = 'last_error')
	`).Scan(&hasPayload, &hasCorrelationID, &hasLastError)
	if !hasPayload {
		return nil
	}

	note := fmt.Sprintf("discarded mismatched-store pending outbox item (bound store %d)", expectedStoreID)
	setLastError := ""
	if hasLastError {
		setLastError = `, last_error = CASE WHEN COALESCE(last_error, '') = '' THEN $2 ELSE last_error || ' [' || $2 || ']' END`
	}

	if hasCorrelationID {
		q := `
			WITH mismatched AS (
				SELECT id, NULLIF(TRIM(COALESCE(correlation_id, '')), '') AS corr_id
				FROM sync_queue
				WHERE status = 'pending'
				  AND (payload->>'store_id') ~ '^[0-9]+$'
				  AND (payload->>'store_id')::int > 0
				  AND (payload->>'store_id')::int <> $1
			)
			UPDATE sync_queue sq
			SET status = 'discarded'` + setLastError + `
			WHERE sq.status = 'pending'
			  AND (
				sq.id IN (SELECT id FROM mismatched)
				OR (
					NULLIF(TRIM(COALESCE(sq.correlation_id, '')), '') IS NOT NULL
					AND NULLIF(TRIM(COALESCE(sq.correlation_id, '')), '') IN (SELECT corr_id FROM mismatched WHERE corr_id IS NOT NULL)
				)
			  )
		`
		if hasLastError {
			_, err := tx.Exec(ctx, q, expectedStoreID, note)
			return err
		}
		_, err := tx.Exec(ctx, q, expectedStoreID)
		return err
	}

	q := `
		UPDATE sync_queue
		SET status = 'discarded'` + setLastError + `
		WHERE status = 'pending'
		  AND (payload->>'store_id') ~ '^[0-9]+$'
		  AND (payload->>'store_id')::int > 0
		  AND (payload->>'store_id')::int <> $1
	`
	if hasLastError {
		_, err := tx.Exec(ctx, q, expectedStoreID, note)
		return err
	}
	_, err := tx.Exec(ctx, q, expectedStoreID)
	return err
}

// LookupTerminalHomeStoreID returns the store that currently owns terminalID.
// A stale device config can name a different store; callers use this so restore
// keeps that terminal's real sales and only quarantines the others.
func LookupTerminalHomeStoreID(ctx context.Context, pool *pgxpool.Pool, terminalID int32) int32 {
	if pool == nil || terminalID <= 0 {
		return 0
	}
	var storeID int32
	if err := pool.QueryRow(ctx, `SELECT COALESCE(store_id, 0) FROM pos_terminals WHERE id = $1`, terminalID).Scan(&storeID); err != nil {
		return 0
	}
	return storeID
}

// LookupConfiguredTerminalStoreID returns the home store of the terminal saved
// in local_device_config, or 0 when that terminal cannot be resolved.
func LookupConfiguredTerminalStoreID(ctx context.Context, pool *pgxpool.Pool) int32 {
	if pool == nil {
		return 0
	}
	var terminalID int32
	if err := pool.QueryRow(ctx, `SELECT COALESCE(pos_terminal_id, 0) FROM local_device_config ORDER BY id LIMIT 1`).Scan(&terminalID); err != nil || terminalID <= 0 {
		return 0
	}
	return LookupTerminalHomeStoreID(ctx, pool, terminalID)
}

// QuarantineStaleRestoreOutbox quarantines pending or failed sync_queue rows
// whose payload store_id is not keepStoreID, plus correlated child rows.
// keepStoreID <= 0 quarantines nothing: valid sales stay pending until a store
// is bound, and ownership mismatches are quarantined on the next push.
func QuarantineStaleRestoreOutbox(ctx context.Context, pool *pgxpool.Pool, reason string, keepStoreID int32) (int64, error) {
	if pool == nil || keepStoreID <= 0 {
		return 0, nil
	}
	var hasSyncQueue bool
	if err := pool.QueryRow(ctx, `SELECT to_regclass('sync_queue') IS NOT NULL`).Scan(&hasSyncQueue); err != nil || !hasSyncQueue {
		return 0, err
	}
	var hasPayload, hasCorrelationID, hasLastError, hasErrorClass, hasQuarantinedAt bool
	_ = pool.QueryRow(ctx, `
		SELECT
			EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'sync_queue' AND column_name = 'payload'),
			EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'sync_queue' AND column_name = 'correlation_id'),
			EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'sync_queue' AND column_name = 'last_error'),
			EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'sync_queue' AND column_name = 'error_class'),
			EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'sync_queue' AND column_name = 'quarantined_at')
	`).Scan(&hasPayload, &hasCorrelationID, &hasLastError, &hasErrorClass, &hasQuarantinedAt)
	if !hasPayload {
		return 0, nil
	}

	note := "quarantined after database restore: stale device binding cleared"
	if strings.TrimSpace(reason) != "" {
		note = fmt.Sprintf("%s (%s)", note, strings.TrimSpace(reason))
	}

	setExtra := ""
	if hasLastError {
		setExtra += `, last_error = CASE WHEN COALESCE(last_error, '') = '' THEN $2 ELSE last_error || ' [' || $2 || ']' END`
	}
	if hasErrorClass {
		setExtra += `, error_class = 'permanent'`
	}
	if hasQuarantinedAt {
		setExtra += `, quarantined_at = COALESCE(quarantined_at, NOW())`
	}

	correlationClause := "FALSE"
	if hasCorrelationID {
		correlationClause = `
			NULLIF(TRIM(COALESCE(sq.correlation_id, '')), '') IS NOT NULL
			AND NULLIF(TRIM(COALESCE(sq.correlation_id, '')), '') IN (SELECT corr_id FROM mismatched WHERE corr_id IS NOT NULL)
			AND NOT COALESCE(
				(sq.payload->>'store_id') ~ '^[0-9]+$'
				AND (sq.payload->>'store_id')::int = $1,
				FALSE
			)`
	}

	q := `
		WITH mismatched AS (
			SELECT id, NULLIF(TRIM(COALESCE(correlation_id, '')), '') AS corr_id
			FROM sync_queue
			WHERE status IN ('pending', 'failed')
			  AND (payload->>'store_id') ~ '^[0-9]+$'
			  AND (payload->>'store_id')::int > 0
			  AND (payload->>'store_id')::int <> $1
		)
		UPDATE sync_queue sq
		SET status = 'quarantined'` + setExtra + `
		WHERE sq.status IN ('pending', 'failed')
		  AND (
			sq.id IN (SELECT id FROM mismatched)
			OR (` + correlationClause + `)
		  )
	`
	if !hasCorrelationID {
		q = `
			UPDATE sync_queue
			SET status = 'quarantined'` + setExtra + `
			WHERE status IN ('pending', 'failed')
			  AND (payload->>'store_id') ~ '^[0-9]+$'
			  AND (payload->>'store_id')::int > 0
			  AND (payload->>'store_id')::int <> $1
		`
	}
	var tag interface{ RowsAffected() int64 }
	var err error
	if hasLastError {
		tag, err = pool.Exec(ctx, q, keepStoreID, note)
	} else {
		// Rebuild without the $2 last_error placeholder.
		q = strings.ReplaceAll(q, setExtra, "")
		tag, err = pool.Exec(ctx, q, keepStoreID)
	}
	if err != nil {
		return 0, err
	}
	return tag.RowsAffected(), nil
}

func discardUnrecoverableOutboxTx(ctx context.Context, tx pgx.Tx, currentStoreID, newStoreID int32) error {
	var hasPayload, hasCorrelationID, hasLastError bool
	_ = tx.QueryRow(ctx, `
		SELECT
			EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'sync_queue' AND column_name = 'payload'),
			EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'sync_queue' AND column_name = 'correlation_id'),
			EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'sync_queue' AND column_name = 'last_error')
	`).Scan(&hasPayload, &hasCorrelationID, &hasLastError)
	if !hasPayload || (currentStoreID <= 0 && newStoreID <= 0) {
		return nil
	}
	if newStoreID <= 0 {
		newStoreID = currentStoreID
	}

	note := fmt.Sprintf("discarded unrecoverable outbox item (bound store %d, new store %d)", currentStoreID, newStoreID)
	setLastError := ""
	if hasLastError {
		setLastError = `, last_error = CASE WHEN COALESCE(last_error, '') = '' THEN $3 ELSE last_error || ' [' || $3 || ']' END`
	}
	ownership := `FALSE`
	if hasLastError {
		ownership = `(
			sq.status IN ('failed', 'quarantined')
			AND (
				sq.last_error ILIKE '%ownership violation%'
				OR sq.last_error ILIKE '%does not match authorized store%'
				OR sq.last_error ILIKE '%does not match authenticated terminal%'
				OR sq.last_error ILIKE '%store_id mismatch%'
				OR sq.last_error ILIKE '%does not belong to store%'
			)
			AND NOT COALESCE(
				(sq.payload->>'store_id') ~ '^[0-9]+$'
				AND (sq.payload->>'store_id')::int = $2,
				FALSE
			)
		)`
	}
	correlationClause := "FALSE"
	if hasCorrelationID {
		correlationClause = `
			NULLIF(TRIM(COALESCE(sq.correlation_id, '')), '') IS NOT NULL
			AND NULLIF(TRIM(COALESCE(sq.correlation_id, '')), '') IN (SELECT corr_id FROM mismatched WHERE corr_id IS NOT NULL)
			AND NOT COALESCE(
				(sq.payload->>'store_id') ~ '^[0-9]+$'
				AND ((sq.payload->>'store_id')::int = $1 OR (sq.payload->>'store_id')::int = $2),
				FALSE
			)`
	}
	corrSelect := `NULL::text`
	if hasCorrelationID {
		corrSelect = `NULLIF(TRIM(COALESCE(correlation_id, '')), '')`
	}
	q := `
		WITH mismatched AS (
			SELECT id, ` + corrSelect + ` AS corr_id
			FROM sync_queue
			WHERE status IN ('pending', 'failed', 'quarantined')
			  AND (payload->>'store_id') ~ '^[0-9]+$'
			  AND (payload->>'store_id')::int > 0
			  AND (payload->>'store_id')::int <> $1
			  AND (payload->>'store_id')::int <> $2
		)
		UPDATE sync_queue sq
		SET status = 'discarded'` + setLastError + `
		WHERE sq.status IN ('pending', 'failed', 'quarantined')
		  AND (
			sq.id IN (SELECT id FROM mismatched)
			OR ` + ownership + `
			OR (` + correlationClause + `)
		  )
	`
	if hasLastError {
		_, err := tx.Exec(ctx, q, currentStoreID, newStoreID, note)
		return err
	}
	_, err := tx.Exec(ctx, q, currentStoreID, newStoreID)
	return err
}

func countBlockingOutboxTx(ctx context.Context, tx pgx.Tx, currentStoreID, newStoreID int32) (int64, int64, error) {
	var hasPayload bool
	_ = tx.QueryRow(ctx, `
		SELECT EXISTS(
			SELECT 1 FROM information_schema.columns
			WHERE table_schema = current_schema() AND table_name = 'sync_queue' AND column_name = 'payload'
		)
	`).Scan(&hasPayload)
	if !hasPayload || currentStoreID <= 0 {
		if !hasPayload {
			var pendingCount, quarantinedCount int64
			err := tx.QueryRow(ctx, `
				SELECT
					COUNT(*) FILTER (WHERE status = 'pending'),
					COUNT(*) FILTER (WHERE status IN ('failed', 'quarantined'))
				FROM sync_queue
			`).Scan(&pendingCount, &quarantinedCount)
			return pendingCount, quarantinedCount, err
		}
		return 0, 0, nil
	}
	if newStoreID <= 0 {
		newStoreID = currentStoreID
	}
	var pendingCount, quarantinedCount int64
	err := tx.QueryRow(ctx, `
		WITH destination AS (
			SELECT NULLIF(TRIM(COALESCE(correlation_id, '')), '') AS corr_id
			FROM sync_queue
			WHERE (payload->>'store_id') ~ '^[0-9]+$'
			  AND (payload->>'store_id')::int = $1
		)
		SELECT
			COUNT(*) FILTER (
				WHERE status = 'pending'
				  AND NOT (
					COALESCE((payload->>'store_id') ~ '^[0-9]+$' AND (payload->>'store_id')::int = $1, FALSE)
					OR (
						NULLIF(TRIM(COALESCE(correlation_id, '')), '') IS NOT NULL
						AND NULLIF(TRIM(COALESCE(correlation_id, '')), '') IN (SELECT corr_id FROM destination WHERE corr_id IS NOT NULL)
					)
				  )
			),
			COUNT(*) FILTER (
				WHERE status IN ('failed', 'quarantined')
				  AND NOT (
					COALESCE((payload->>'store_id') ~ '^[0-9]+$' AND (payload->>'store_id')::int = $1, FALSE)
					OR (
						NULLIF(TRIM(COALESCE(correlation_id, '')), '') IS NOT NULL
						AND NULLIF(TRIM(COALESCE(correlation_id, '')), '') IN (SELECT corr_id FROM destination WHERE corr_id IS NOT NULL)
					)
				  )
			)
		FROM sync_queue
	`, newStoreID).Scan(&pendingCount, &quarantinedCount)
	return pendingCount, quarantinedCount, err
}

// GetBoundStoreID returns the currently bound store_id from local_device_config,
// or 0 if no device binding has been saved yet.
func GetBoundStoreID(ctx context.Context, pool *pgxpool.Pool) (int32, error) {
	if pool == nil {
		return 0, nil
	}
	var storeID int32
	err := pool.QueryRow(ctx, `SELECT COALESCE(store_id, 0) FROM local_device_config ORDER BY id LIMIT 1`).Scan(&storeID)
	if errors.Is(err, pgx.ErrNoRows) {
		return 0, nil
	}
	if err != nil {
		return 0, err
	}
	return storeID, nil
}
