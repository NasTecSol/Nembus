package offline

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"net/url"
	"os"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"
	_ "modernc.org/sqlite"
)

var (
	dbPathMu     sync.RWMutex
	globalDBPath string
)

// SetGlobalDBPath configures the active SQLite database path used by DispatchHandler.
func SetGlobalDBPath(path string) {
	dbPathMu.Lock()
	globalDBPath = strings.TrimSpace(path)
	dbPathMu.Unlock()
}

// GetGlobalDBPath returns the currently configured SQLite database path.
func GetGlobalDBPath() string {
	dbPathMu.RLock()
	defer dbPathMu.RUnlock()
	return globalDBPath
}

// resolveEndpoints parses a cloud URL or gRPC address and produces both
// a valid gRPC address (host:port) and an absolute HTTP/HTTPS base URL.
// Returns ("", "") when cloudURL is empty or invalid (no hardcoded production fallback).
func resolveEndpoints(cloudURL string) (grpcAddr string, httpBaseURL string) {
	trimmed := strings.TrimSpace(cloudURL)
	if trimmed == "" {
		return "", ""
	}

	var host string
	scheme := "https"
	var customHTTPPort string

	if strings.HasPrefix(trimmed, "http://") || strings.HasPrefix(trimmed, "https://") {
		u, err := url.Parse(trimmed)
		if err != nil || u.Hostname() == "" {
			return "", ""
		}
		host = u.Hostname()
		scheme = u.Scheme
		port := u.Port()
		if port != "" && port != "80" && port != "443" && port != "50051" {
			customHTTPPort = port
		}
	} else {
		parts := strings.Split(trimmed, ":")
		host = strings.TrimSpace(parts[0])
		if host == "" {
			return "", ""
		}
		if host == "localhost" || host == "127.0.0.1" || strings.HasPrefix(host, "192.168.") || strings.HasPrefix(host, "10.") {
			scheme = "http"
			if len(parts) > 1 && parts[1] != "50051" {
				customHTTPPort = parts[1]
			}
		}
	}

	if strings.Contains(trimmed, ":50051") || !strings.Contains(trimmed, ":") {
		grpcAddr = fmt.Sprintf("%s:50051", host)
	} else if strings.Contains(trimmed, ":") && !strings.HasPrefix(trimmed, "http") {
		grpcAddr = trimmed
	} else {
		grpcAddr = fmt.Sprintf("%s:50051", host)
	}

	if customHTTPPort != "" {
		httpBaseURL = fmt.Sprintf("%s://%s:%s", scheme, host, customHTTPPort)
	} else {
		httpBaseURL = fmt.Sprintf("%s://%s", scheme, host)
	}

	return grpcAddr, httpBaseURL
}

// fetchCloudAuthToken returns an explicitly configured bearer token from the environment.
// It intentionally does NOT call any unauthenticated dev token endpoint.
func fetchCloudAuthToken(_ *http.Client, _ string) string {
	return strings.TrimSpace(os.Getenv("NEMBUS_SYNC_AUTH_TOKEN"))
}

// httpGetJSON performs a tenant-scoped HTTP GET request and decodes the JSON object response.
func httpGetJSON(client *http.Client, targetURL, tenantSlug, authToken string) (map[string]interface{}, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, targetURL, nil)
	if err != nil {
		return nil, err
	}

	cleanSlug := strings.TrimSpace(tenantSlug)
	req.Header.Set("Accept", "application/json")
	if cleanSlug != "" && !strings.EqualFold(cleanSlug, "masterdb") {
		req.Header.Set("x-tenant-id", cleanSlug)
		req.Header.Set("x-tenant-slug", cleanSlug)
		req.Header.Set("X-Tenant-ID", cleanSlug)
		req.Header.Set("X-Tenant-Slug", cleanSlug)
	}
	if authToken != "" {
		req.Header.Set("Authorization", "Bearer "+authToken)
	}

	resp, err := client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return nil, fmt.Errorf("HTTP %d for %s", resp.StatusCode, targetURL)
	}

	var result map[string]interface{}
	if err := json.NewDecoder(resp.Body).Decode(&result); err != nil {
		return nil, err
	}
	return result, nil
}

func isValidSQLiteIdent(ident string) bool {
	if ident == "" {
		return false
	}
	for i, r := range ident {
		isLetter := (r >= 'a' && r <= 'z') || (r >= 'A' && r <= 'Z') || r == '_'
		isDigit := r >= '0' && r <= '9'
		if i == 0 && !isLetter {
			return false
		}
		if !isLetter && !isDigit {
			return false
		}
	}
	return true
}

// insertRecords upserts pulled entity records into the matching local SQLite table
// without triggering ON DELETE CASCADE/RESTRICT, and records local-integer-to-cloud-UUID
// mappings in sync_uuid_map when applicable.
func insertRecords(db *sql.DB, tableName string, records []map[string]interface{}) int {
	if db == nil || len(records) == 0 || !isValidSQLiteIdent(tableName) {
		return 0
	}

	sqliteColsMap := make(map[string]bool)
	var pkCols []string
	idIsIntegerPK := false
	rows, err := db.Query(fmt.Sprintf(`PRAGMA table_info("%s")`, tableName))
	if err != nil {
		log.Printf("[insertRecords] PRAGMA table_info(%s) failed: %v", tableName, err)
		return 0
	}
	for rows.Next() {
		var cid int
		var name, ctype string
		var notnull, pk int
		var dfltValue sql.NullString
		if scanErr := rows.Scan(&cid, &name, &ctype, &notnull, &dfltValue, &pk); scanErr == nil {
			lowerName := strings.ToLower(name)
			sqliteColsMap[lowerName] = true
			if pk > 0 {
				pkCols = append(pkCols, name)
			}
			if lowerName == "id" && pk > 0 && strings.Contains(strings.ToUpper(ctype), "INT") {
				idIsIntegerPK = true
			}
		}
	}
	if rowsErr := rows.Err(); rowsErr != nil {
		_ = rows.Close()
		log.Printf("[insertRecords] PRAGMA table_info(%s) rows error: %v", tableName, rowsErr)
		return 0
	}
	_ = rows.Close()

	if len(sqliteColsMap) == 0 {
		return 0
	}

	ensureSyncUUIDMapSchema(db)

	tx, err := db.Begin()
	if err != nil {
		log.Printf("[insertRecords] begin tx for '%s' failed: %v", tableName, err)
		return 0
	}
	defer func() { _ = tx.Rollback() }()

	pkSet := make(map[string]bool, len(pkCols))
	for _, pk := range pkCols {
		pkSet[strings.ToLower(pk)] = true
	}

	inserted := 0
	for _, rec := range records {
		keys := make([]string, 0, len(rec))
		for k := range rec {
			keys = append(keys, k)
		}
		sort.Strings(keys)

		var cols []string
		var rawCols []string
		var placeholders []string
		var vals []interface{}
		var cloudUUIDToMap string

		for _, k := range keys {
			v := rec[k]
			lowerK := strings.ToLower(k)
			if !sqliteColsMap[lowerK] || !isValidSQLiteIdent(k) {
				continue
			}

			if lowerK == "id" && idIsIntegerPK {
				if idStr, ok := v.(string); ok {
					trimmedID := strings.TrimSpace(idStr)
					if _, parseErr := uuid.Parse(trimmedID); parseErr == nil {
						cloudUUIDToMap = trimmedID
						// Look up existing local_id in sync_uuid_map to update in-place instead of duplicating.
						var existingLocalID string
						lookupErr := tx.QueryRow(
							`SELECT local_id FROM sync_uuid_map WHERE entity_type = ? AND cloud_uuid = ?`,
							tableName, trimmedID,
						).Scan(&existingLocalID)
						if lookupErr == nil {
							if parsedInt, convErr := strconv.ParseInt(existingLocalID, 10, 64); convErr == nil && parsedInt > 0 {
								cols = append(cols, fmt.Sprintf(`"%s"`, k))
								rawCols = append(rawCols, k)
								placeholders = append(placeholders, "?")
								vals = append(vals, parsedInt)
							}
						}
						continue
					}
				}
			}

			switch val := v.(type) {
			case []interface{}:
				continue
			case map[string]interface{}:
				b, _ := json.Marshal(val)
				cols = append(cols, fmt.Sprintf(`"%s"`, k))
				rawCols = append(rawCols, k)
				placeholders = append(placeholders, "?")
				vals = append(vals, string(b))
			default:
				cols = append(cols, fmt.Sprintf(`"%s"`, k))
				rawCols = append(rawCols, k)
				placeholders = append(placeholders, "?")
				vals = append(vals, val)
			}
		}

		if len(cols) == 0 {
			continue
		}

		// Check if all PK columns are present so we can use ON CONFLICT DO UPDATE (avoids DELETE+INSERT FK cascades).
		hasAllPK := len(pkCols) > 0
		if hasAllPK {
			colPresent := make(map[string]bool, len(rawCols))
			for _, c := range rawCols {
				colPresent[strings.ToLower(c)] = true
			}
			for _, pk := range pkCols {
				if !colPresent[strings.ToLower(pk)] {
					hasAllPK = false
					break
				}
			}
		}

		var query string
		if hasAllPK {
			var conflictTarget []string
			for _, pk := range pkCols {
				conflictTarget = append(conflictTarget, fmt.Sprintf(`"%s"`, pk))
			}
			var updateAssignments []string
			for _, c := range rawCols {
				if !pkSet[strings.ToLower(c)] {
					updateAssignments = append(updateAssignments, fmt.Sprintf(`"%s" = excluded."%s"`, c, c))
				}
			}
			if len(updateAssignments) > 0 {
				query = fmt.Sprintf(`INSERT INTO "%s" (%s) VALUES (%s) ON CONFLICT(%s) DO UPDATE SET %s`,
					tableName,
					strings.Join(cols, ", "),
					strings.Join(placeholders, ", "),
					strings.Join(conflictTarget, ", "),
					strings.Join(updateAssignments, ", "),
				)
			} else {
				query = fmt.Sprintf(`INSERT INTO "%s" (%s) VALUES (%s) ON CONFLICT(%s) DO NOTHING`,
					tableName,
					strings.Join(cols, ", "),
					strings.Join(placeholders, ", "),
					strings.Join(conflictTarget, ", "),
				)
			}
		} else {
			query = fmt.Sprintf(`INSERT INTO "%s" (%s) VALUES (%s)`,
				tableName,
				strings.Join(cols, ", "),
				strings.Join(placeholders, ", "),
			)
		}

		if res, execErr := tx.Exec(query, vals...); execErr == nil {
			inserted++
			if cloudUUIDToMap != "" {
				if localRowID, idErr := res.LastInsertId(); idErr == nil && localRowID > 0 {
					_, _ = tx.Exec(`
						INSERT INTO sync_uuid_map (entity_type, local_id, cloud_uuid, created_at)
						VALUES (?, ?, ?, CURRENT_TIMESTAMP)
						ON CONFLICT(entity_type, local_id) DO UPDATE SET cloud_uuid = excluded.cloud_uuid;
					`, tableName, fmt.Sprintf("%d", localRowID), cloudUUIDToMap)
				}
			}
		} else {
			log.Printf("[insertRecords] Row upsert into '%s' failed: %v", tableName, execErr)
		}
	}
	if err := tx.Commit(); err != nil {
		log.Printf("[insertRecords] commit failed for '%s': %v", tableName, err)
		return 0
	}
	return inserted
}

// DispatchHandler routes offline handler actions against the configured local SQLite database.
func DispatchHandler(handlerName, action string, payload []byte) map[string]interface{} {
	activeDB := GetGlobalDBPath()
	if activeDB == "" {
		return map[string]interface{}{
			"success": false,
			"error":   "Local SQLite database not initialized",
		}
	}

	db, err := sql.Open("sqlite", activeDB)
	if err != nil {
		return map[string]interface{}{
			"success": false,
			"error":   fmt.Sprintf("Failed to open SQLite database: %v", err),
		}
	}
	defer db.Close()
	_, _ = db.Exec(`PRAGMA busy_timeout = 5000;`)

	payloadMap := map[string]interface{}{}
	if len(payload) > 0 {
		if err := json.Unmarshal(payload, &payloadMap); err != nil {
			return map[string]interface{}{
				"success": false,
				"status":  400,
				"error":   fmt.Sprintf("invalid JSON payload: %v", err),
			}
		}
	}

	switch strings.ToLower(strings.TrimSpace(handlerName)) {
	case "restaurant":
		if resp, handled := handleRestaurantOfflineAction(db, action, payloadMap); handled {
			return resp
		}
	case "pos", "pos_transaction", "pos_transactions":
		if resp, handled := handlePosTransactionOfflineAction(db, action, payloadMap); handled {
			return resp
		}
	case "cashier_session", "cashier_sessions", "cashiersession":
		return handleCashierSessionOfflineAction(db, action, payload)
	}

	return map[string]interface{}{
		"success": false,
		"status":  404,
		"error":   fmt.Sprintf("unsupported offline handler %q action %q", handlerName, action),
	}
}
