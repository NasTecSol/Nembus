package offline

import (
	"context"
	"crypto/sha256"
	"crypto/tls"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"net/url"
	"os"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/NasTecSol/nembus-core/grpc/syncpb"
	"github.com/google/uuid"
	"google.golang.org/grpc"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/credentials"
	"google.golang.org/grpc/credentials/insecure"
	"google.golang.org/grpc/keepalive"
	"google.golang.org/grpc/metadata"
	"google.golang.org/grpc/status"
	"google.golang.org/protobuf/types/known/timestamppb"
)

// nembusMobileSyncNamespace is a fixed UUIDv5 namespace for deterministic local-int -> cloud-UUID mapping.
var nembusMobileSyncNamespace = uuid.MustParse("6f5a3e91-8b2d-4c1f-9a7e-2d4c6b8e1f05")

type OutboxItem struct {
	ID            int64           `json:"id"`
	EntityType    string          `json:"entity_type"`
	EntityID      string          `json:"entity_id"`
	Action        string          `json:"action"`
	Payload       json.RawMessage `json:"payload"`
	CreatedAt     time.Time       `json:"created_at"`
	CorrelationID *string         `json:"correlation_id"`
}

type SyncService struct {
	ctx         context.Context
	db          *sql.DB
	cloudURL    string
	httpBaseURL string
	authToken   string
	tenantSlug  string
	grpcAddr    string
	storeID     int32
	deviceSeed  string
	httpClient  *http.Client
}

func NewSyncService(ctx context.Context, db *sql.DB, cloudURL, slug string, storeID int32) *SyncService {
	if ctx == nil {
		ctx = context.Background()
	}
	grpcTarget, httpBase := resolveEndpoints(cloudURL)
	if storeID <= 0 {
		storeID = 1
	}

	return &SyncService{
		ctx:         ctx,
		db:          db,
		cloudURL:    cloudURL,
		httpBaseURL: httpBase,
		tenantSlug:  strings.TrimSpace(slug),
		grpcAddr:    grpcTarget,
		storeID:     storeID,
	}
}

// SetHTTPConfig overrides the cloud HTTP base URL and Bearer auth token used to resolve
// existing cloud customer UUIDs by customer_code when local integer IDs are referenced.
func (s *SyncService) SetHTTPConfig(httpBaseURL, authToken string) {
	if trimmed := strings.TrimSpace(httpBaseURL); trimmed != "" {
		_, resolvedHTTP := resolveEndpoints(trimmed)
		s.httpBaseURL = resolvedHTTP
	}
	if trimmed := strings.TrimSpace(authToken); trimmed != "" {
		s.authToken = trimmed
	}
}

func extractSyncGRPCTarget(cloudURL string) string {
	grpcTarget, _ := resolveEndpoints(cloudURL)
	return grpcTarget
}

// isLoopbackGRPCTarget returns true for loopback/test endpoints that speak plaintext gRPC.
func isLoopbackGRPCTarget(target string) bool {
	trimmed := strings.TrimSpace(target)
	if strings.HasPrefix(trimmed, "passthrough:///") || strings.HasPrefix(trimmed, "bufnet") {
		return true
	}
	host, _, err := net.SplitHostPort(trimmed)
	if err != nil {
		host = trimmed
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

// grpcTransportCredentials returns TLS credentials for remote gRPC endpoints (such as
// nembus.nashrms.com:50051) and plaintext credentials only for loopback/test targets or
// explicit NEMBUS_GRPC_INSECURE=true overrides.
func grpcTransportCredentials(target string) credentials.TransportCredentials {
	if isLoopbackGRPCTarget(target) || strings.EqualFold(strings.TrimSpace(os.Getenv("NEMBUS_GRPC_INSECURE")), "true") {
		return insecure.NewCredentials()
	}
	return credentials.NewTLS(&tls.Config{
		MinVersion: tls.VersionTLS12,
	})
}

// IsUnauthenticatedError reports whether err represents a gRPC Unauthenticated
// (or HTTP 401 / expired token) authentication rejection from upstream Cloud.
func IsUnauthenticatedError(err error) bool {
	if err == nil {
		return false
	}
	if status.Code(err) == codes.Unauthenticated {
		return true
	}
	lower := strings.ToLower(err.Error())
	return strings.Contains(lower, "unauthenticated") ||
		strings.Contains(lower, "http 401") ||
		strings.Contains(lower, "status 401") ||
		strings.Contains(lower, "code = unauthenticated")
}

// outgoingSyncContext attaches Bearer JWT, terminal sync token, device, store,
// and tenant metadata to outgoing gRPC sync streams.
func (s *SyncService) outgoingSyncContext(parent context.Context, deviceID string) context.Context {
	pairs := make([]string, 0, 10)
	if token := strings.TrimSpace(s.authToken); token != "" {
		pairs = append(pairs,
			"authorization", "Bearer "+token,
			syncpb.SyncTokenMetadataKey, token,
		)
	}
	if trimmedDevice := strings.TrimSpace(deviceID); trimmedDevice != "" {
		pairs = append(pairs, syncpb.SyncDeviceIDMetadataKey, trimmedDevice)
	}
	if s.storeID > 0 {
		pairs = append(pairs, syncpb.SyncStoreIDMetadataKey, strconv.Itoa(int(s.storeID)))
	}
	if slug := strings.TrimSpace(s.tenantSlug); slug != "" {
		pairs = append(pairs, "x-tenant-slug", slug)
	}
	if len(pairs) == 0 {
		return parent
	}
	return metadata.NewOutgoingContext(parent, metadata.Pairs(pairs...))
}

func dialGRPCWithTimeout(ctx context.Context, target string, timeout time.Duration) (*grpc.ClientConn, error) {
	dialCtx, dialCancel := context.WithTimeout(ctx, timeout)
	defer dialCancel()

	return grpc.DialContext(
		dialCtx,
		target,
		grpc.WithTransportCredentials(grpcTransportCredentials(target)),
		grpc.WithBlock(),
		grpc.WithKeepaliveParams(keepalive.ClientParameters{
			Time:                30 * time.Second,
			Timeout:             10 * time.Second,
			PermitWithoutStream: true,
		}),
	)
}

// ensureSyncUUIDMapSchema creates the persistent local-ID -> cloud-UUID mapping table in SQLite.
func ensureSyncUUIDMapSchema(db *sql.DB) {
	if db == nil {
		return
	}
	_, _ = db.Exec(`
		CREATE TABLE IF NOT EXISTS sync_uuid_map (
			entity_type TEXT NOT NULL,
			local_id    TEXT NOT NULL,
			cloud_uuid  TEXT NOT NULL,
			created_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
			PRIMARY KEY (entity_type, local_id)
		);
	`)
}

// RegisterCloudUUIDMapping persists a known local_id -> cloud_uuid mapping (e.g. from HTTP customer sync or cloning).
func RegisterCloudUUIDMapping(db *sql.DB, entityType, localID, cloudUUID string) error {
	if db == nil {
		return fmt.Errorf("database not initialized")
	}
	entityType = strings.TrimSpace(entityType)
	localID = strings.TrimSpace(localID)
	cloudUUID = strings.TrimSpace(cloudUUID)
	if entityType == "" || localID == "" {
		return fmt.Errorf("entity_type and local_id are required")
	}
	if _, err := uuid.Parse(cloudUUID); err != nil {
		return fmt.Errorf("invalid cloud_uuid %q: %w", cloudUUID, err)
	}
	ensureSyncUUIDMapSchema(db)
	_, err := db.Exec(`
		INSERT INTO sync_uuid_map (entity_type, local_id, cloud_uuid, created_at)
		VALUES (?, ?, ?, CURRENT_TIMESTAMP)
		ON CONFLICT(entity_type, local_id) DO UPDATE SET cloud_uuid = excluded.cloud_uuid;
	`, entityType, localID, cloudUUID)
	return err
}

func (s *SyncService) getOrCreateDeviceSeed() string {
	if s.deviceSeed != "" {
		return s.deviceSeed
	}
	ensureSyncUUIDMapSchema(s.db)
	var seed string
	err := s.db.QueryRowContext(s.ctx, `SELECT cloud_uuid FROM sync_uuid_map WHERE entity_type = '_meta' AND local_id = 'device_seed'`).Scan(&seed)
	if err == nil && strings.TrimSpace(seed) != "" {
		s.deviceSeed = strings.TrimSpace(seed)
		return s.deviceSeed
	}
	seed = uuid.New().String()
	_, _ = s.db.ExecContext(s.ctx, `
		INSERT OR IGNORE INTO sync_uuid_map (entity_type, local_id, cloud_uuid, created_at)
		VALUES ('_meta', 'device_seed', ?, CURRENT_TIMESTAMP);
	`, seed)
	// Re-read in case of concurrent init
	if err := s.db.QueryRowContext(s.ctx, `SELECT cloud_uuid FROM sync_uuid_map WHERE entity_type = '_meta' AND local_id = 'device_seed'`).Scan(&s.deviceSeed); err != nil || s.deviceSeed == "" {
		s.deviceSeed = seed
	}
	return s.deviceSeed
}

func (s *SyncService) resolveDeviceID() string {
	var deviceID sql.NullString
	_ = s.db.QueryRowContext(s.ctx, `SELECT device_id FROM local_device_config LIMIT 1;`).Scan(&deviceID)
	if deviceID.Valid && strings.TrimSpace(deviceID.String) != "" {
		return strings.TrimSpace(deviceID.String)
	}
	seed := s.getOrCreateDeviceSeed()
	if len(seed) >= 8 {
		return "mobile-" + seed[:8]
	}
	return "mobile-pos"
}

func (s *SyncService) getHTTPClient() *http.Client {
	if s.httpClient != nil {
		return s.httpClient
	}
	s.httpClient = &http.Client{
		Timeout: 8 * time.Second,
		Transport: &http.Transport{
			TLSClientConfig: &tls.Config{MinVersion: tls.VersionTLS12},
		},
	}
	return s.httpClient
}

// lookupCloudCustomerUUIDByCode queries Cloud REST GET /api/customers/code/{code}?organization_id={orgID}
// so offline orders referencing a customer already created on Cloud via HTTP get the exact Cloud UUID.
func (s *SyncService) lookupCloudCustomerUUIDByCode(customerCode string, orgID int) string {
	customerCode = strings.TrimSpace(customerCode)
	if customerCode == "" || strings.TrimSpace(s.httpBaseURL) == "" || strings.TrimSpace(s.tenantSlug) == "" {
		return ""
	}
	if orgID <= 0 {
		orgID = 1
	}

	client := s.getHTTPClient()
	token := strings.TrimSpace(s.authToken)
	if token == "" {
		token = fetchCloudAuthToken(client, s.httpBaseURL)
		if token != "" {
			s.authToken = token
		}
	}

	endpoint := fmt.Sprintf("%s/api/customers/code/%s?organization_id=%d",
		strings.TrimRight(s.httpBaseURL, "/"),
		url.PathEscape(customerCode),
		orgID,
	)
	resp, err := httpGetJSON(client, endpoint, s.tenantSlug, token)
	if err != nil || resp == nil {
		return ""
	}
	if data, ok := resp["data"].(map[string]interface{}); ok {
		if idStr, ok := data["id"].(string); ok {
			if _, parseErr := uuid.Parse(strings.TrimSpace(idStr)); parseErr == nil {
				return strings.TrimSpace(idStr)
			}
		}
	}
	if idStr, ok := resp["id"].(string); ok {
		if _, parseErr := uuid.Parse(strings.TrimSpace(idStr)); parseErr == nil {
			return strings.TrimSpace(idStr)
		}
	}
	return ""
}

func normalizeRawIDString(rawVal interface{}) string {
	if rawVal == nil {
		return ""
	}
	switch v := rawVal.(type) {
	case string:
		s := strings.TrimSpace(v)
		if s == "" || s == "0" || strings.EqualFold(s, "null") || strings.EqualFold(s, "<nil>") {
			return ""
		}
		return s
	case int:
		if v <= 0 {
			return ""
		}
		return strconv.Itoa(v)
	case int32:
		if v <= 0 {
			return ""
		}
		return strconv.FormatInt(int64(v), 10)
	case int64:
		if v <= 0 {
			return ""
		}
		return strconv.FormatInt(v, 10)
	case float64:
		if v <= 0 {
			return ""
		}
		return strconv.FormatInt(int64(v), 10)
	case json.Number:
		if n, err := v.Int64(); err == nil {
			if n <= 0 {
				return ""
			}
			return strconv.FormatInt(n, 10)
		}
		return strings.TrimSpace(v.String())
	default:
		s := strings.TrimSpace(fmt.Sprintf("%v", v))
		if s == "" || s == "0" || strings.EqualFold(s, "null") || strings.EqualFold(s, "<nil>") {
			return ""
		}
		return s
	}
}

// resolveCloudUUID converts a local SQLite ID (integer or string) into a consistent Cloud UUID.
// If rawVal is already a valid UUID, it is returned unchanged.
// If rawVal is empty/0/nil, it returns ("", false).
func (s *SyncService) resolveCloudUUID(entityType string, rawVal interface{}) (string, bool) {
	localID := normalizeRawIDString(rawVal)
	if localID == "" {
		return "", false
	}
	if _, err := uuid.Parse(localID); err == nil {
		return localID, true
	}

	ensureSyncUUIDMapSchema(s.db)
	var mapped string
	if err := s.db.QueryRowContext(s.ctx, `
		SELECT cloud_uuid FROM sync_uuid_map WHERE entity_type = ? AND local_id = ?
	`, entityType, localID).Scan(&mapped); err == nil && mapped != "" {
		if _, parseErr := uuid.Parse(mapped); parseErr == nil {
			return mapped, true
		}
	}

	// For customers, check if the customer already exists on Cloud (e.g. synced via HTTP POST /api/customers)
	if entityType == "customers" {
		var custCode sql.NullString
		var orgID sql.NullInt64
		if err := s.db.QueryRowContext(s.ctx, `SELECT customer_code, organization_id FROM customers WHERE id = ?`, localID).Scan(&custCode, &orgID); err == nil && custCode.Valid && strings.TrimSpace(custCode.String) != "" {
			oID := 1
			if orgID.Valid && orgID.Int64 > 0 {
				oID = int(orgID.Int64)
			}
			if cloudID := s.lookupCloudCustomerUUIDByCode(custCode.String, oID); cloudID != "" {
				_ = RegisterCloudUUIDMapping(s.db, entityType, localID, cloudID)
				return cloudID, true
			}
		}
	}

	// Generate deterministic per-device UUIDv5 so parent & child FKs match identically and never collide across devices
	seed := s.getOrCreateDeviceSeed()
	material := fmt.Sprintf("nembus:%s:%d:%s:%s:%s", s.tenantSlug, s.storeID, seed, entityType, localID)
	generated := uuid.NewSHA1(nembusMobileSyncNamespace, []byte(material)).String()
	_ = RegisterCloudUUIDMapping(s.db, entityType, localID, generated)
	return generated, true
}

func isMobileSupportedPushEntity(entityType string) bool {
	switch entityType {
	case "pos_transactions", "pos_transaction_lines", "pos_payments", "cashier_sessions",
		"customers",
		"sales_returns", "sales_return_lines", "stock_movements",
		"carts", "sales_orders_v2", "sales_order_lines_v2", "draft_cart_templates",
		"restaurant_orders", "restaurant_order_items",
		"kiosk_sessions", "stock_counts", "stock_count_lines", "waste_logs",
		"user_biometric_templates":
		return true
	default:
		return false
	}
}

// mobilePushEntityRank orders entities in strict parent-before-child topological FK order.
// Notably: pos_transactions (30) precedes restaurant_orders (50) because restaurant_orders.pos_transaction_id
// references pos_transactions(id) on Cloud PostgreSQL.
func mobilePushEntityRank(entityType string) int {
	switch entityType {
	case "customers":
		return 10
	case "cashier_sessions":
		return 20
	case "carts":
		return 22
	case "sales_orders_v2":
		return 25
	case "sales_order_lines_v2":
		return 26
	case "pos_transactions":
		return 30
	case "pos_transaction_lines":
		return 40
	case "pos_payments":
		return 45
	case "kiosk_sessions":
		return 48
	case "restaurant_orders":
		return 50
	case "restaurant_order_items":
		return 55
	case "sales_returns":
		return 60
	case "sales_return_lines":
		return 65
	case "stock_counts":
		return 70
	case "stock_count_lines":
		return 75
	case "stock_movements":
		return 80
	case "waste_logs":
		return 85
	default:
		return 90
	}
}

// PerformFullSync runs outbox push to cloud and delta pull from cloud.
func (s *SyncService) PerformFullSync() map[string]interface{} {
	if s.db == nil {
		return map[string]interface{}{
			"success": false,
			"error":   "Database connection is not initialized",
		}
	}

	pushResult := s.DrainOutboxGRPC()
	pullResult := s.FetchDeltaGRPC()
	statusResult := s.GetSyncQueueStatus()

	return map[string]interface{}{
		"success":      pushResult["success"] == true || pullResult["success"] == true,
		"pushed_count": pushResult["pushed_count"],
		"push_errors":  pushResult["errors"],
		"pulled_count": pullResult["pulled_count"],
		"pull_errors":  pullResult["errors"],
		"queue_status": statusResult,
		"synced_at":    time.Now().Format(time.RFC3339),
	}
}

// loadSQLiteRowAsMap fetches a single row by id from a local SQLite table as a column->value map.
func (s *SyncService) loadSQLiteRowAsMap(tableName, idVal string) map[string]interface{} {
	if s.db == nil || strings.TrimSpace(idVal) == "" {
		return nil
	}
	if !isMobileSupportedPushEntity(tableName) {
		return nil
	}
	rows, err := s.db.QueryContext(s.ctx, fmt.Sprintf(`SELECT * FROM "%s" WHERE id = ? LIMIT 1`, tableName), idVal)
	if err != nil {
		return nil
	}
	defer rows.Close()

	cols, err := rows.Columns()
	if err != nil || len(cols) == 0 || !rows.Next() {
		return nil
	}
	vals := make([]interface{}, len(cols))
	ptrs := make([]interface{}, len(cols))
	for i := range vals {
		ptrs[i] = &vals[i]
	}
	if err := rows.Scan(ptrs...); err != nil {
		return nil
	}
	out := make(map[string]interface{}, len(cols))
	for i, col := range cols {
		v := vals[i]
		if b, ok := v.([]byte); ok {
			out[col] = string(b)
		} else {
			out[col] = v
		}
	}
	return out
}

// ensureMissingParentsQueued inspects pending outbox items and guarantees that any referenced
// local cashier_session or local unmapped customer is queued ahead of dependent child records.
func (s *SyncService) ensureMissingParentsQueued() {
	rows, err := s.db.QueryContext(s.ctx, `
		SELECT entity_type, payload
		FROM sync_queue
		WHERE status = 'pending'
		  AND entity_type IN ('pos_transactions', 'sales_orders_v2', 'restaurant_orders', 'sales_returns');
	`)
	if err != nil {
		return
	}
	defer rows.Close()

	neededSessions := map[string]bool{}
	neededCustomers := map[string]bool{}

	for rows.Next() {
		var entType, payloadStr string
		if err := rows.Scan(&entType, &payloadStr); err != nil {
			continue
		}
		var m map[string]interface{}
		if err := json.Unmarshal([]byte(payloadStr), &m); err != nil {
			continue
		}
		if sid := normalizeRawIDString(m["cashier_session_id"]); sid != "" {
			neededSessions[sid] = true
		} else if entType == "pos_transactions" {
			var fallbackSessID string
			if err := s.db.QueryRowContext(s.ctx, `SELECT CAST(id AS TEXT) FROM cashier_sessions ORDER BY CASE WHEN status = 'open' THEN 0 ELSE 1 END, id DESC LIMIT 1`).Scan(&fallbackSessID); err == nil && fallbackSessID != "" {
				neededSessions[fallbackSessID] = true
			}
		}
		if cid := normalizeRawIDString(m["customer_id"]); cid != "" {
			neededCustomers[cid] = true
		}
	}
	rows.Close()

	// Ensure referenced cashier_sessions are queued if not already pending/synced
	for sid := range neededSessions {
		var exists int
		_ = s.db.QueryRowContext(s.ctx, `
			SELECT COUNT(*) FROM sync_queue
			WHERE entity_type = 'cashier_sessions' AND entity_id = ? AND status IN ('pending', 'synced');
		`, sid).Scan(&exists)
		if exists > 0 {
			continue
		}
		if rowMap := s.loadSQLiteRowAsMap("cashier_sessions", sid); rowMap != nil {
			_ = EnqueueOutboxRecord(s.db, "cashier_sessions", sid, "INSERT", rowMap, 25, fmt.Sprintf("parent-session-%s", sid))
		}
	}

	// Ensure referenced local customers are mapped to a real Cloud UUID OR queued for gRPC INSERT
	for cid := range neededCustomers {
		if _, parseErr := uuid.Parse(cid); parseErr == nil {
			continue
		}
		// Check if already mapped in sync_uuid_map (e.g. from HTTP sync or cloning)
		var mapped string
		if err := s.db.QueryRowContext(s.ctx, `SELECT cloud_uuid FROM sync_uuid_map WHERE entity_type = 'customers' AND local_id = ?`, cid).Scan(&mapped); err == nil && mapped != "" {
			continue
		}
		// Check if Cloud already has this customer by customer_code (e.g. previous HTTP 201 sync)
		rowMap := s.loadSQLiteRowAsMap("customers", cid)
		if rowMap == nil {
			continue
		}
		custCode := strings.TrimSpace(fmt.Sprintf("%v", rowMap["customer_code"]))
		orgID := 1
		if o, ok := asInt64(rowMap["organization_id"]); ok && o > 0 {
			orgID = int(o)
		}
		if custCode != "" {
			if cloudID := s.lookupCloudCustomerUUIDByCode(custCode, orgID); cloudID != "" {
				_ = RegisterCloudUUIDMapping(s.db, "customers", cid, cloudID)
				continue
			}
		}
		// Not found on Cloud -> ensure customer INSERT is queued ahead of dependent orders/transactions
		var pendingCount int
		_ = s.db.QueryRowContext(s.ctx, `
			SELECT COUNT(*) FROM sync_queue
			WHERE entity_type = 'customers' AND entity_id = ? AND status = 'pending';
		`, cid).Scan(&pendingCount)
		if pendingCount == 0 {
			_ = EnqueueOutboxRecord(s.db, "customers", cid, "INSERT", rowMap, 30, fmt.Sprintf("parent-customer-%s", cid))
		}
	}
}

func asInt64(v interface{}) (int64, bool) {
	switch n := v.(type) {
	case int:
		return int64(n), true
	case int32:
		return int64(n), true
	case int64:
		return n, true
	case float64:
		return int64(n), true
	case json.Number:
		parsed, err := n.Int64()
		return parsed, err == nil
	case string:
		parsed, err := strconv.ParseInt(strings.TrimSpace(n), 10, 64)
		return parsed, err == nil
	default:
		return 0, false
	}
}

func asBool(v interface{}) (bool, bool) {
	switch b := v.(type) {
	case bool:
		return b, true
	case int:
		return b != 0, true
	case int64:
		return b != 0, true
	case float64:
		return b != 0, true
	case string:
		switch strings.ToLower(strings.TrimSpace(b)) {
		case "true", "1", "t", "yes":
			return true, true
		case "false", "0", "f", "no":
			return false, true
		}
	}
	return false, false
}

func normalizeJSONBField(m map[string]interface{}, key string, defaultObj interface{}, wrapPlainStringKey string) {
	val, exists := m[key]
	if !exists || val == nil {
		if defaultObj != nil {
			m[key] = defaultObj
		}
		return
	}
	switch v := val.(type) {
	case map[string]interface{}, []interface{}:
		return
	case string:
		trimmed := strings.TrimSpace(v)
		if trimmed == "" {
			if defaultObj != nil {
				m[key] = defaultObj
			} else {
				m[key] = nil
			}
			return
		}
		var parsed interface{}
		if err := json.Unmarshal([]byte(trimmed), &parsed); err == nil {
			switch parsed.(type) {
			case map[string]interface{}, []interface{}:
				m[key] = parsed
				return
			}
		}
		if wrapPlainStringKey != "" {
			m[key] = map[string]interface{}{wrapPlainStringKey: trimmed}
		} else if defaultObj != nil {
			m[key] = defaultObj
		}
	}
}

func normalizePGTextArrayField(m map[string]interface{}, key string) {
	val, exists := m[key]
	if !exists || val == nil {
		return
	}
	switch v := val.(type) {
	case string:
		trimmed := strings.TrimSpace(v)
		if trimmed == "" || trimmed == "{}" || trimmed == "[]" {
			m[key] = nil
			return
		}
		if strings.HasPrefix(trimmed, "[") && strings.HasSuffix(trimmed, "]") {
			var arr []string
			if err := json.Unmarshal([]byte(trimmed), &arr); err == nil {
				if len(arr) == 0 {
					m[key] = nil
				} else {
					m[key] = formatPGTextArray(arr)
				}
				return
			}
		}
	case []interface{}:
		if len(v) == 0 {
			m[key] = nil
			return
		}
		strs := make([]string, 0, len(v))
		for _, elem := range v {
			if elem != nil {
				strs = append(strs, fmt.Sprintf("%v", elem))
			}
		}
		if len(strs) == 0 {
			m[key] = nil
		} else {
			m[key] = formatPGTextArray(strs)
		}
	}
}

func formatPGTextArray(items []string) string {
	escaped := make([]string, 0, len(items))
	for _, s := range items {
		q := strings.ReplaceAll(s, `\`, `\\`)
		q = strings.ReplaceAll(q, `"`, `\"`)
		escaped = append(escaped, `"`+q+`"`)
	}
	return "{" + strings.Join(escaped, ",") + "}"
}

// normalizeOutboxPayload enriches partial payloads from local SQLite, translates all local
// integer PKs/FKs into consistent Cloud UUIDs, and normalizes SQLite types (JSONB strings,
// booleans, empty timestamp strings, text arrays) for PostgreSQL json_populate_record.
func (s *SyncService) normalizeOutboxPayload(item OutboxItem) ([]byte, string, error) {
	payloadMap := make(map[string]interface{})
	if len(item.Payload) > 0 {
		dec := json.NewDecoder(strings.NewReader(string(item.Payload)))
		dec.UseNumber()
		if err := dec.Decode(&payloadMap); err != nil {
			return nil, "", fmt.Errorf("invalid JSON payload for %s #%d: %w", item.EntityType, item.ID, err)
		}
	}

	// Legacy stock_counts payload used "count_id" instead of "id"
	if item.EntityType == "stock_counts" {
		if _, hasID := payloadMap["id"]; !hasID {
			if cid, ok := payloadMap["count_id"]; ok && cid != nil {
				payloadMap["id"] = cid
			}
		}
	}

	// Determine local entity ID for SQLite row enrichment
	localEntityID := normalizeRawIDString(payloadMap["id"])
	if localEntityID == "" {
		localEntityID = normalizeRawIDString(item.EntityID)
	}

	// Enrich partial payloads (such as cashier_sessions UPDATE, stock_counts UPDATE,
	// or pos_transactions from offline handlers) with full local SQLite row columns
	// so PostgreSQL NOT NULL and ownership WHERE checks always have required fields.
	if localEntityID != "" {
		if dbRow := s.loadSQLiteRowAsMap(item.EntityType, localEntityID); dbRow != nil {
			for col, val := range dbRow {
				existing, exists := payloadMap[col]
				if !exists || existing == nil || existing == "" {
					payloadMap[col] = val
				}
			}
		}
	}

	// Entity-specific schema & business-rule normalization
	switch item.EntityType {
	case "sales_orders_v2":
		if ot, ok := payloadMap["order_type"].(string); ok {
			switch strings.ToLower(strings.TrimSpace(ot)) {
			case "standard", "quote", "subscription", "return", "exchange":
				payloadMap["order_type"] = strings.ToLower(strings.TrimSpace(ot))
			default:
				payloadMap["order_type"] = "standard"
			}
		} else {
			payloadMap["order_type"] = "standard"
		}
		// Local cart UUID does not exist on Cloud; always nullify FK
		payloadMap["source_cart_id"] = nil
		normalizeJSONBField(payloadMap, "shipping_address", map[string]interface{}{}, "address")
		normalizeJSONBField(payloadMap, "billing_address", map[string]interface{}{}, "address")
		normalizePGTextArrayField(payloadMap, "discount_codes")
		normalizePGTextArrayField(payloadMap, "tags")
		if _, ok := asInt64(payloadMap["organization_id"]); !ok {
			payloadMap["organization_id"] = 1
		}

	case "sales_order_lines_v2":
		normalizePGTextArrayField(payloadMap, "serial_numbers")
		if _, ok := asInt64(payloadMap["organization_id"]); !ok {
			payloadMap["organization_id"] = 1
		}

	case "pos_transactions":
		payloadMap["source_cart_id"] = nil
		if sid, ok := asInt64(payloadMap["store_id"]); !ok || sid <= 0 {
			payloadMap["store_id"] = int64(s.storeID)
		}
		// pos_transactions.cashier_session_id is NOT NULL on Cloud PostgreSQL
		if normalizeRawIDString(payloadMap["cashier_session_id"]) == "" {
			var fallbackSessID string
			if err := s.db.QueryRowContext(s.ctx, `SELECT CAST(id AS TEXT) FROM cashier_sessions ORDER BY CASE WHEN status = 'open' THEN 0 ELSE 1 END, id DESC LIMIT 1`).Scan(&fallbackSessID); err == nil && fallbackSessID != "" {
				payloadMap["cashier_session_id"] = fallbackSessID
			}
		}

	case "restaurant_orders":
		payloadMap["source_cart_id"] = nil
		if sid, ok := asInt64(payloadMap["store_id"]); !ok || sid <= 0 {
			payloadMap["store_id"] = int64(s.storeID)
		}
		normalizeJSONBField(payloadMap, "delivery_address", nil, "address")

	case "restaurant_order_items":
		normalizeJSONBField(payloadMap, "modifiers_snapshot", []interface{}{}, "")
		normalizeJSONBField(payloadMap, "combo_components_snapshot", []interface{}{}, "")

	case "customers":
		if oid, ok := asInt64(payloadMap["organization_id"]); !ok || oid <= 0 {
			payloadMap["organization_id"] = 1
		}
		if code, ok := payloadMap["customer_code"].(string); !ok || strings.TrimSpace(code) == "" {
			payloadMap["customer_code"] = fmt.Sprintf("CUST-%s", localEntityID)
		}
		if _, exists := payloadMap["is_active"]; !exists {
			payloadMap["is_active"] = true
		}

	case "cashier_sessions":
		if _, exists := payloadMap["opening_time"]; !exists || normalizeRawIDString(payloadMap["opening_time"]) == "" {
			if oa, ok := payloadMap["opened_at"]; ok && normalizeRawIDString(oa) != "" {
				payloadMap["opening_time"] = oa
			} else if ca, ok := payloadMap["created_at"]; ok && normalizeRawIDString(ca) != "" {
				payloadMap["opening_time"] = ca
			} else {
				payloadMap["opening_time"] = time.Now().UTC().Format(time.RFC3339)
			}
		}
		delete(payloadMap, "opened_at")

	case "stock_counts":
		if sid, ok := asInt64(payloadMap["store_id"]); !ok || sid <= 0 {
			payloadMap["store_id"] = int64(s.storeID)
		}
		delete(payloadMap, "count_id")
		delete(payloadMap, "lines")
		delete(payloadMap, "total_lines")
	}

	// Normalize common JSONB columns across all entities
	normalizeJSONBField(payloadMap, "metadata", map[string]interface{}{}, "")
	if _, exists := payloadMap["device_info"]; exists {
		normalizeJSONBField(payloadMap, "device_info", map[string]interface{}{}, "")
	}
	if _, exists := payloadMap["customization_details"]; exists {
		normalizeJSONBField(payloadMap, "customization_details", map[string]interface{}{}, "")
	}

	// Normalize SQLite integer booleans (0/1) to JSON booleans for known PostgreSQL boolean columns
	for _, boolCol := range []string{"is_active", "is_gift", "is_voided", "is_tax_inclusive", "is_tax_exempt", "is_default"} {
		if raw, exists := payloadMap[boolCol]; exists && raw != nil {
			if b, ok := asBool(raw); ok {
				payloadMap[boolCol] = b
			}
		}
	}

	// Convert empty strings on timestamp/date fields to nil so PostgreSQL never errors on ""
	for k, v := range payloadMap {
		if strVal, ok := v.(string); ok {
			trimmed := strings.TrimSpace(strVal)
			if trimmed == "" && (strings.HasSuffix(k, "_at") || strings.HasSuffix(k, "_time") || strings.HasSuffix(k, "_date") || strings.HasSuffix(k, "_id")) {
				payloadMap[k] = nil
			}
		}
	}

	// Translate primary key "id" to UUID for all UUID-PK entities
	entityKey := localEntityID
	if syncpb.IsUUIDEntity(item.EntityType) {
		rawID := payloadMap["id"]
		if normalizeRawIDString(rawID) == "" {
			rawID = item.EntityID
		}
		if cloudUUID, ok := s.resolveCloudUUID(item.EntityType, rawID); ok {
			payloadMap["id"] = cloudUUID
			entityKey = cloudUUID
		} else {
			return nil, "", fmt.Errorf("missing primary key id for UUID entity %s (outbox #%d)", item.EntityType, item.ID)
		}
	}

	// Translate all UUID foreign-key columns per entity type
	fkSpecs := uuidFKColumnsForEntity(item.EntityType)
	for _, spec := range fkSpecs {
		if rawFK, exists := payloadMap[spec.column]; exists && rawFK != nil {
			if mappedUUID, ok := s.resolveCloudUUID(spec.targetTable, rawFK); ok {
				payloadMap[spec.column] = mappedUUID
			} else {
				payloadMap[spec.column] = nil
			}
		}
	}

	// Polymorphic reference_id on stock_movements
	if item.EntityType == "stock_movements" {
		if refRaw, exists := payloadMap["reference_id"]; exists && refRaw != nil {
			refType := strings.ToLower(strings.TrimSpace(fmt.Sprintf("%v", payloadMap["reference_type"])))
			var targetTable string
			switch refType {
			case "stock_count", "stock_counts":
				targetTable = "stock_counts"
			case "pos_transaction", "pos_transactions":
				targetTable = "pos_transactions"
			case "sales_return", "sales_returns":
				targetTable = "sales_returns"
			case "restaurant_order", "restaurant_orders":
				targetTable = "restaurant_orders"
			}
			if targetTable != "" {
				if mappedUUID, ok := s.resolveCloudUUID(targetTable, refRaw); ok {
					payloadMap["reference_id"] = mappedUUID
				}
			}
		}
	}

	normalizedBytes, err := json.Marshal(payloadMap)
	if err != nil {
		return nil, "", fmt.Errorf("marshal normalized payload for %s #%d: %w", item.EntityType, item.ID, err)
	}
	return normalizedBytes, entityKey, nil
}

type uuidFKSpec struct {
	column      string
	targetTable string
}

func uuidFKColumnsForEntity(entityType string) []uuidFKSpec {
	switch entityType {
	case "sales_orders_v2":
		return []uuidFKSpec{
			{column: "customer_id", targetTable: "customers"},
		}
	case "sales_order_lines_v2":
		return []uuidFKSpec{
			{column: "sales_order_id", targetTable: "sales_orders_v2"},
		}
	case "pos_transactions":
		return []uuidFKSpec{
			{column: "cashier_session_id", targetTable: "cashier_sessions"},
			{column: "customer_id", targetTable: "customers"},
			{column: "sales_order_id", targetTable: "sales_orders_v2"},
		}
	case "pos_transaction_lines":
		return []uuidFKSpec{
			{column: "transaction_id", targetTable: "pos_transactions"},
		}
	case "pos_payments":
		return []uuidFKSpec{
			{column: "transaction_id", targetTable: "pos_transactions"},
		}
	case "restaurant_orders":
		return []uuidFKSpec{
			{column: "cashier_session_id", targetTable: "cashier_sessions"},
			{column: "customer_id", targetTable: "customers"},
			{column: "kiosk_session_id", targetTable: "kiosk_sessions"},
			{column: "pos_transaction_id", targetTable: "pos_transactions"},
		}
	case "restaurant_order_items":
		return []uuidFKSpec{
			{column: "order_id", targetTable: "restaurant_orders"},
		}
	case "sales_returns":
		return []uuidFKSpec{
			{column: "cashier_session_id", targetTable: "cashier_sessions"},
			{column: "customer_id", targetTable: "customers"},
			{column: "original_transaction_id", targetTable: "pos_transactions"},
		}
	case "sales_return_lines":
		return []uuidFKSpec{
			{column: "return_id", targetTable: "sales_returns"},
			{column: "original_line_id", targetTable: "pos_transaction_lines"},
		}
	case "stock_count_lines":
		return []uuidFKSpec{
			{column: "stock_count_id", targetTable: "stock_counts"},
		}
	case "waste_logs":
		return []uuidFKSpec{
			{column: "order_id", targetTable: "restaurant_orders"},
		}
	case "carts", "draft_cart_templates":
		return []uuidFKSpec{
			{column: "customer_id", targetTable: "customers"},
		}
	default:
		return nil
	}
}

// DrainOutboxGRPC streams pending sync_queue items to Cloud via gRPC StreamPush with TLS,
// UUID normalization, topological dependency ordering, and SHA-256 checksums.
func (s *SyncService) DrainOutboxGRPC() map[string]interface{} {
	if s.db == nil {
		return map[string]interface{}{
			"success":      false,
			"pushed_count": 0,
			"errors":       []string{"Database connection is not initialized"},
		}
	}

	ensureSyncUUIDMapSchema(s.db)

	// Reset previously failed items so user-triggered sync retries all outbox items
	_, _ = s.db.ExecContext(s.ctx, `
		UPDATE sync_queue
		SET status = 'pending', retry_count = 0
		WHERE status = 'failed';
	`)

	// Ensure any referenced parent cashier_sessions or local customers are queued ahead of children
	s.ensureMissingParentsQueued()

	rows, err := s.db.QueryContext(s.ctx, `
		SELECT id, entity_type, entity_id, action, payload, created_at, correlation_id
		FROM sync_queue
		WHERE status = 'pending'
		ORDER BY id ASC
		LIMIT 500;
	`)
	if err != nil {
		log.Printf("[gRPC OUTBOX SYNC] Failed to query local sync_queue: %v", err)
		return map[string]interface{}{
			"success":      false,
			"pushed_count": 0,
			"errors":       []string{fmt.Sprintf("Failed to query sync_queue: %v", err)},
		}
	}
	defer rows.Close()

	var items []OutboxItem
	var unsupportedIDs []int64
	for rows.Next() {
		var item OutboxItem
		var entityIDStr string
		var createdAtStr string
		var payloadStr string

		if err := rows.Scan(&item.ID, &item.EntityType, &entityIDStr, &item.Action, &payloadStr, &createdAtStr, &item.CorrelationID); err != nil {
			continue
		}
		item.EntityID = strings.TrimSpace(entityIDStr)

		// Skip entities not supported by Cloud gRPC StreamPush (e.g. cashiers, restaurant_tables)
		if !isMobileSupportedPushEntity(item.EntityType) {
			unsupportedIDs = append(unsupportedIDs, item.ID)
			continue
		}

		item.Payload = json.RawMessage(payloadStr)

		if parsedTime, err := time.Parse(time.RFC3339, createdAtStr); err == nil {
			item.CreatedAt = parsedTime
		} else if parsedTime, err := time.Parse(time.RFC3339Nano, createdAtStr); err == nil {
			item.CreatedAt = parsedTime
		} else if parsedTime, err := time.Parse("2006-01-02 15:04:05", createdAtStr); err == nil {
			item.CreatedAt = parsedTime
		} else {
			item.CreatedAt = time.Now().UTC()
		}

		items = append(items, item)
	}
	rows.Close()

	// Mark unsupported entities synced AFTER closing rows so SQLite never hits SQLITE_LOCKED
	for _, uid := range unsupportedIDs {
		_, _ = s.db.ExecContext(s.ctx, `
			UPDATE sync_queue
			SET status = 'synced', synced_at = CURRENT_TIMESTAMP, last_error = NULL
			WHERE id = ?;
		`, uid)
	}

	if len(items) == 0 {
		return map[string]interface{}{
			"success":      true,
			"pushed_count": 0,
			"errors":       []string{},
		}
	}

	// Sort strictly in parent-before-child topological FK order, tie-breaking by outbox row ID ASC
	sort.SliceStable(items, func(i, j int) bool {
		ri := mobilePushEntityRank(items[i].EntityType)
		rj := mobilePushEntityRank(items[j].EntityType)
		if ri != rj {
			return ri < rj
		}
		return items[i].ID < items[j].ID
	})

	if strings.TrimSpace(s.grpcAddr) == "" {
		return map[string]interface{}{
			"success":         false,
			"pushed_count":    0,
			"unauthenticated": false,
			"errors":          []string{"gRPC sync address is not configured"},
		}
	}

	conn, err := dialGRPCWithTimeout(s.ctx, s.grpcAddr, 15*time.Second)
	if err != nil {
		log.Printf("[gRPC OUTBOX SYNC] Connection failed to %s: %v", s.grpcAddr, err)
		s.recordOutboxFailure(items, err.Error())
		return map[string]interface{}{
			"success":         false,
			"pushed_count":    0,
			"unauthenticated": false,
			"errors":          []string{fmt.Sprintf("gRPC connection failed to %s: %v", s.grpcAddr, err)},
		}
	}
	defer conn.Close()

	deviceID := s.resolveDeviceID()
	deviceSeed := s.getOrCreateDeviceSeed()

	pushCtx, pushCancel := context.WithTimeout(s.outgoingSyncContext(s.ctx, deviceID), 90*time.Second)
	defer pushCancel()

	client := syncpb.NewSyncServiceClient(conn)
	stream, err := client.StreamPush(pushCtx)
	if err != nil {
		log.Printf("[gRPC OUTBOX SYNC] StreamPush initialization error: %v", err)
		if IsUnauthenticatedError(err) {
			return map[string]interface{}{
				"success":         false,
				"pushed_count":    0,
				"unauthenticated": true,
				"errors":          []string{err.Error()},
			}
		}
		s.recordOutboxFailure(items, err.Error())
		return map[string]interface{}{
			"success":         false,
			"pushed_count":    0,
			"unauthenticated": false,
			"errors":          []string{fmt.Sprintf("StreamPush init error: %v", err)},
		}
	}

	var syncedIDs []int64
	var pushErrors []string
	unauthenticated := false

	for _, item := range items {
		payloadBytes, entityKey, normErr := s.normalizeOutboxPayload(item)
		if normErr != nil {
			errMsg := fmt.Sprintf("Payload normalization error for item %d (%s): %v", item.ID, item.EntityType, normErr)
			log.Printf("[gRPC OUTBOX SYNC] %s", errMsg)
			s.recordOutboxFailure([]OutboxItem{item}, errMsg)
			pushErrors = append(pushErrors, errMsg)
			continue
		}

		hasher := sha256.New()
		hasher.Write(payloadBytes)
		shaHex := hex.EncodeToString(hasher.Sum(nil))

		var corrID string
		if item.CorrelationID != nil {
			corrID = *item.CorrelationID
		}

		outboxUUID := uuid.NewSHA1(
			nembusMobileSyncNamespace,
			[]byte(fmt.Sprintf("outbox:%s:%s:%d", s.tenantSlug, deviceSeed, item.ID)),
		).String()

		var numericEntityID int64
		if numID, ok := syncpb.ParseNumericEntityID(entityKey); ok {
			numericEntityID = numID
		}

		action := strings.ToUpper(strings.TrimSpace(item.Action))
		if action == "" {
			action = "INSERT"
		}
		if item.EntityType == "customers" {
			// Cloud SyncServer upsertCreatedCustomerDB only accepts INSERT for customers
			action = "INSERT"
		}

		event := &syncpb.SyncEvent{
			Id:            item.ID,
			EntityType:    item.EntityType,
			EntityId:      numericEntityID,
			EntityKey:     entityKey,
			OutboxUuid:    outboxUUID,
			DeviceId:      deviceID,
			Action:        action,
			PayloadJson:   payloadBytes,
			StoreId:       s.storeID,
			TenantSlug:    s.tenantSlug,
			EventTime:     timestamppb.New(item.CreatedAt),
			Sha256:        shaHex,
			IsLastChunk:   true,
			CorrelationId: corrID,
		}

		if err := stream.Send(event); err != nil {
			if errors.Is(err, io.EOF) {
				if _, recvErr := stream.Recv(); recvErr != nil {
					err = recvErr
				}
			}
			if IsUnauthenticatedError(err) {
				unauthenticated = true
				pushErrors = append(pushErrors, err.Error())
				break
			}
			errMsg := fmt.Sprintf("Send error for item %d (%s): %v", item.ID, item.EntityType, err)
			log.Printf("[gRPC OUTBOX SYNC] %s", errMsg)
			s.recordOutboxFailure([]OutboxItem{item}, errMsg)
			pushErrors = append(pushErrors, errMsg)
			break
		}

		ack, err := stream.Recv()
		if err != nil {
			if IsUnauthenticatedError(err) {
				unauthenticated = true
				pushErrors = append(pushErrors, err.Error())
				break
			}
			errMsg := fmt.Sprintf("Recv error for item %d (%s): %v", item.ID, item.EntityType, err)
			log.Printf("[gRPC OUTBOX SYNC] %s", errMsg)
			s.recordOutboxFailure([]OutboxItem{item}, errMsg)
			pushErrors = append(pushErrors, errMsg)
			break
		}

		if ack.Success && (ack.Sha256 == "" || ack.Sha256 == shaHex) {
			syncedIDs = append(syncedIDs, item.ID)
			_, _ = s.db.ExecContext(s.ctx, `
				UPDATE sync_queue
				SET status = 'synced', synced_at = CURRENT_TIMESTAMP, last_error = NULL
				WHERE id = ?;
			`, item.ID)
		} else {
			if !ack.Success && IsUnauthenticatedError(errors.New(ack.ErrorMessage)) {
				unauthenticated = true
				errMsg := strings.TrimSpace(ack.ErrorMessage)
				if errMsg == "" {
					errMsg = "upstream gRPC authentication failed"
				}
				pushErrors = append(pushErrors, errMsg)
				break
			}
			errMsg := fmt.Sprintf("Server rejected item %d (%s): %s", item.ID, item.EntityType, ack.ErrorMessage)
			log.Printf("[gRPC OUTBOX SYNC] %s", errMsg)
			s.recordOutboxFailure([]OutboxItem{item}, errMsg)
			pushErrors = append(pushErrors, errMsg)
		}
	}

	_ = stream.CloseSend()

	log.Printf("[gRPC OUTBOX SYNC] Pushed %d/%d items upstream to Cloud via gRPC stream (errors=%d, unauthenticated=%v)", len(syncedIDs), len(items), len(pushErrors), unauthenticated)

	return map[string]interface{}{
		"success":         len(pushErrors) == 0,
		"pushed_count":    len(syncedIDs),
		"failed_count":    len(pushErrors),
		"unauthenticated": unauthenticated,
		"errors":          pushErrors,
	}
}

func (s *SyncService) recordOutboxFailure(items []OutboxItem, errMsg string) {
	for _, item := range items {
		_, _ = s.db.ExecContext(s.ctx, `
			UPDATE sync_queue
			SET retry_count = COALESCE(retry_count, 0) + 1,
			    last_error = ?,
			    status = CASE WHEN COALESCE(retry_count, 0) + 1 >= COALESCE(max_retries, 5) THEN 'failed' ELSE 'pending' END
			WHERE id = ?;
		`, errMsg, item.ID)
	}
}

// FetchDeltaGRPC pulls updated entities from Cloud via gRPC StreamPull using sync watermarks.
func (s *SyncService) FetchDeltaGRPC() map[string]interface{} {
	if s.db == nil {
		return map[string]interface{}{
			"success":         false,
			"pulled_count":    0,
			"unauthenticated": false,
			"errors":          []string{"Database connection is not initialized"},
		}
	}
	if strings.TrimSpace(s.grpcAddr) == "" {
		return map[string]interface{}{
			"success":         false,
			"pulled_count":    0,
			"unauthenticated": false,
			"errors":          []string{"gRPC sync address is not configured"},
		}
	}

	var lastSyncAtStr sql.NullString
	_ = s.db.QueryRowContext(s.ctx, `
		SELECT last_zatca_sync_at FROM local_device_config LIMIT 1;
	`).Scan(&lastSyncAtStr)

	lastSyncAt := time.Unix(0, 0)
	if lastSyncAtStr.Valid && lastSyncAtStr.String != "" {
		if t, err := time.Parse("2006-01-02 15:04:05", lastSyncAtStr.String); err == nil {
			lastSyncAt = t
		} else if t, err := time.Parse(time.RFC3339, lastSyncAtStr.String); err == nil {
			lastSyncAt = t
		}
	}

	conn, err := dialGRPCWithTimeout(s.ctx, s.grpcAddr, 15*time.Second)
	if err != nil {
		return map[string]interface{}{
			"success":         false,
			"pulled_count":    0,
			"unauthenticated": false,
			"errors":          []string{fmt.Sprintf("gRPC connection failed to %s: %v", s.grpcAddr, err)},
		}
	}
	defer conn.Close()

	pullCtx, pullCancel := context.WithTimeout(s.outgoingSyncContext(s.ctx, s.resolveDeviceID()), 60*time.Second)
	defer pullCancel()

	client := syncpb.NewSyncServiceClient(conn)
	req := &syncpb.PullRequest{
		TenantSlug: s.tenantSlug,
		StoreId:    s.storeID,
		Since:      timestamppb.New(lastSyncAt),
		EntityTypes: []string{
			"product_barcodes", "product_prices", "promotions",
			"customers",
			"menu_items", "menu_modifier_groups", "combo_bundles", "recipes", "menu_item_availability_schedules",
			"inventory_stock", "stock_movements",
		},
		Limit: 200,
	}

	stream, err := client.StreamPull(pullCtx, req)
	if err != nil {
		if status.Code(err) == codes.Unimplemented {
			return map[string]interface{}{
				"success":         true,
				"pulled_count":    0,
				"unimplemented":   true,
				"unauthenticated": false,
				"errors":          []string{},
			}
		}
		log.Printf("[gRPC DELTA SYNC] StreamPull request error: %v", err)
		return map[string]interface{}{
			"success":         false,
			"pulled_count":    0,
			"unauthenticated": IsUnauthenticatedError(err),
			"errors":          []string{fmt.Sprintf("StreamPull request error: %v", err)},
		}
	}

	pulledCount := 0
	var pullErrors []string
	unauthenticated := false

	for {
		event, err := stream.Recv()
		if err == io.EOF {
			break
		}
		if err != nil {
			if status.Code(err) == codes.Unimplemented {
				return map[string]interface{}{
					"success":         true,
					"pulled_count":    pulledCount,
					"unimplemented":   true,
					"unauthenticated": false,
					"errors":          []string{},
				}
			}
			if IsUnauthenticatedError(err) {
				unauthenticated = true
			}
			pullErrors = append(pullErrors, fmt.Sprintf("Error receiving delta stream: %v", err))
			break
		}

		// Checksum verification
		hasher := sha256.New()
		hasher.Write(event.PayloadJson)
		calculatedSha := hex.EncodeToString(hasher.Sum(nil))

		if event.Sha256 != "" && event.Sha256 != calculatedSha {
			pullErrors = append(pullErrors, fmt.Sprintf("SHA-256 mismatch for %s key %s", event.EntityType, syncpb.ResolveEntityKey(event.EntityKey, event.EntityId)))
			continue
		}

		s.applyPulledEntitySQLite(event)
		pulledCount++
	}

	if pulledCount > 0 {
		_, _ = s.db.ExecContext(s.ctx, `
			UPDATE local_device_config
			SET last_zatca_sync_at = CURRENT_TIMESTAMP
			WHERE id = 1;
		`)
		log.Printf("[gRPC DELTA SYNC] Pulled & verified %d delta updates from Cloud via gRPC", pulledCount)
	}

	return map[string]interface{}{
		"success":         !unauthenticated && (pulledCount > 0 || len(pullErrors) == 0),
		"pulled_count":    pulledCount,
		"unauthenticated": unauthenticated,
		"errors":          pullErrors,
	}
}

func (s *SyncService) applyPulledEntitySQLite(event *syncpb.SyncEvent) {
	if len(event.PayloadJson) == 0 {
		return
	}

	var rowMap map[string]interface{}
	if err := json.Unmarshal(event.PayloadJson, &rowMap); err != nil {
		return
	}

	insertRecords(s.db, event.EntityType, []map[string]interface{}{rowMap})
}

// GetSyncQueueStatus queries counts and details of local sync queue.
func (s *SyncService) GetSyncQueueStatus() map[string]interface{} {
	var pendingCount, syncedCount, failedCount int
	var lastSyncedAt sql.NullString

	_ = s.db.QueryRowContext(s.ctx, `SELECT COUNT(*) FROM sync_queue WHERE status = 'pending';`).Scan(&pendingCount)
	_ = s.db.QueryRowContext(s.ctx, `SELECT COUNT(*) FROM sync_queue WHERE status = 'synced';`).Scan(&syncedCount)
	_ = s.db.QueryRowContext(s.ctx, `SELECT COUNT(*) FROM sync_queue WHERE status = 'failed';`).Scan(&failedCount)
	_ = s.db.QueryRowContext(s.ctx, `SELECT MAX(synced_at) FROM sync_queue WHERE status = 'synced';`).Scan(&lastSyncedAt)

	return map[string]interface{}{
		"pending_count":  pendingCount,
		"synced_count":   syncedCount,
		"failed_count":   failedCount,
		"last_synced_at": lastSyncedAt.String,
	}
}

// EnqueueOutboxRecord enqueues an offline action into sync_queue.
func EnqueueOutboxRecord(db *sql.DB, entityType, entityID, action string, payload map[string]interface{}, priority int, correlationID string) error {
	payloadBytes, err := json.Marshal(payload)
	if err != nil {
		return err
	}

	if priority <= 0 {
		priority = 5
		if entityType == "pos_transactions" || entityType == "pos_payments" || entityType == "sales_orders_v2" {
			priority = 10
		}
	}

	_, err = db.Exec(`
		INSERT INTO sync_queue (entity_type, entity_id, action, payload, status, priority, correlation_id, created_at)
		VALUES (?, ?, ?, ?, 'pending', ?, ?, CURRENT_TIMESTAMP);
	`, entityType, entityID, action, string(payloadBytes), priority, correlationID)

	return err
}
