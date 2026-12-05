package mobileengine

import (
	"bufio"
	"context"
	"crypto/sha256"
	"crypto/tls"
	"database/sql"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/NasTecSol/nembus-core/grpc/backuppb"
	"github.com/NasTecSol/nembus-mobile-engine/internal/offline"
	"github.com/gin-gonic/gin"
	"google.golang.org/grpc"
	"google.golang.org/grpc/credentials"
	"google.golang.org/grpc/credentials/insecure"
)

// CloneStatus tracks the lifecycle and progress of a StreamBackup + delta clone job.
type CloneStatus struct {
	Status          string `json:"status"`
	TenantSlug      string `json:"tenant_slug"`
	RecordsRestored int    `json:"records_restored"`
	DeltaPulled     int    `json:"delta_pulled"`
	Progress        int    `json:"progress"`
	Error           string `json:"error,omitempty"`
	StartedAt       string `json:"started_at,omitempty"`
	CompletedAt     string `json:"completed_at,omitempty"`
}

type cloneRequest struct {
	TenantSlug string `json:"tenant_slug"`
}

type instanceCloneState struct {
	mu     sync.RWMutex
	status CloneStatus
}

var (
	cloneStatesMu sync.Mutex
	cloneStates   = make(map[*EngineInstance]*instanceCloneState)
)

func getCloneState(e *EngineInstance) *instanceCloneState {
	cloneStatesMu.Lock()
	defer cloneStatesMu.Unlock()

	st, ok := cloneStates[e]
	if !ok {
		st = &instanceCloneState{
			status: CloneStatus{Status: "idle"},
		}
		cloneStates[e] = st
	}
	return st
}

// cleanupCloneState removes per-instance clone state from the registry.
func cleanupCloneState(e *EngineInstance) {
	if e == nil {
		return
	}
	cloneStatesMu.Lock()
	delete(cloneStates, e)
	cloneStatesMu.Unlock()
}

// registerCloneRoutes mounts the mobile SQLite clone endpoints under /api.
func (e *EngineInstance) registerCloneRoutes(api *gin.RouterGroup) {
	if api == nil {
		return
	}
	api.POST("/mobile/clone", e.handleStartClone)
	api.GET("/mobile/clone/status", e.handleCloneStatus)
}

func (e *EngineInstance) handleStartClone(c *gin.Context) {
	var req cloneRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, apiResponse{
			Code:    http.StatusBadRequest,
			Message: "INVALID_REQUEST_BODY",
			Data:    nil,
		})
		return
	}

	tenantSlug := strings.TrimSpace(req.TenantSlug)
	if tenantSlug == "" {
		c.JSON(http.StatusBadRequest, apiResponse{
			Code:    http.StatusBadRequest,
			Message: "tenant_slug is required",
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

	bearerToken := extractBearerToken(c.GetHeader("Authorization"))

	state := getCloneState(e)
	state.mu.Lock()
	if state.status.Status == "running" {
		snapshot := state.status
		state.mu.Unlock()
		c.JSON(http.StatusConflict, apiResponse{
			Code:    http.StatusConflict,
			Message: "CLONE_ALREADY_RUNNING",
			Data:    snapshot,
		})
		return
	}

	state.status = CloneStatus{
		Status:     "running",
		TenantSlug: tenantSlug,
		Progress:   5,
		StartedAt:  time.Now().UTC().Format(time.RFC3339),
	}
	snapshot := state.status
	state.mu.Unlock()

	e.wg.Add(1)
	go e.runCloneJob(tenantSlug, bearerToken)

	c.JSON(http.StatusAccepted, apiResponse{
		Code:    http.StatusAccepted,
		Message: "Clone started",
		Data:    snapshot,
	})
}

func (e *EngineInstance) handleCloneStatus(c *gin.Context) {
	state := getCloneState(e)
	state.mu.RLock()
	snapshot := state.status
	state.mu.RUnlock()

	c.JSON(http.StatusOK, apiResponse{
		Code:    http.StatusOK,
		Message: "OK",
		Data:    snapshot,
	})
}

func (e *EngineInstance) updateCloneStatus(fn func(*CloneStatus)) {
	state := getCloneState(e)
	state.mu.Lock()
	fn(&state.status)
	state.mu.Unlock()
}

func (e *EngineInstance) failClone(err error) {
	msg := "unknown clone error"
	if err != nil {
		msg = err.Error()
	}
	e.updateCloneStatus(func(s *CloneStatus) {
		s.Status = "failed"
		s.Error = msg
		s.CompletedAt = time.Now().UTC().Format(time.RFC3339)
	})
}

func (e *EngineInstance) runCloneJob(tenantSlug, bearerToken string) {
	defer e.wg.Done()
	defer func() {
		if r := recover(); r != nil {
			e.failClone(fmt.Errorf("clone panic: %v", r))
		}
	}()

	baseCtx := e.baseContext()

	db := e.dbConn()
	if db == nil {
		e.failClone(errors.New("local SQLite database is not initialized"))
		return
	}

	grpcAddr := strings.TrimSpace(e.GRPCAddr())
	if grpcAddr == "" {
		e.failClone(errors.New("gRPC address is not configured"))
		return
	}

	// Step 1: Stream pg_dump backup from Cloud via gRPC BackupService.StreamBackup
	tmpFile, err := os.CreateTemp("", "nembus-mobile-clone-*.sql")
	if err != nil {
		e.failClone(fmt.Errorf("create temp backup file: %w", err))
		return
	}
	tmpPath := tmpFile.Name()
	defer os.Remove(tmpPath)

	if err := e.streamBackupToFile(baseCtx, grpcAddr, tenantSlug, bearerToken, tmpFile); err != nil {
		_ = tmpFile.Close()
		e.failClone(err)
		return
	}
	if err := tmpFile.Close(); err != nil {
		e.failClone(fmt.Errorf("close temp backup file: %w", err))
		return
	}

	e.updateCloneStatus(func(s *CloneStatus) {
		s.Progress = 55
	})

	// Step 2: Apply PostgreSQL dump to local SQLite
	recordsRestored, err := applyPgDumpFileToSQLite(db, tmpPath)
	if err != nil {
		e.failClone(fmt.Errorf("apply pg_dump to SQLite: %w", err))
		return
	}

	e.updateCloneStatus(func(s *CloneStatus) {
		s.RecordsRestored = recordsRestored
		s.Progress = 80
	})

	// Step 3: Delta catch-up pull using caller's real JWT (never /api/dev/token, never hardcoded tenant)
	deltaPulled := 0
	if grpcAddr != "" {
		pullCtx, pullCancel := context.WithTimeout(baseCtx, 2*time.Minute)
		defer pullCancel()

		syncSvc := offline.NewSyncService(pullCtx, db, grpcAddr, tenantSlug, 1)
		syncSvc.SetHTTPConfig(e.CloudURL(), bearerToken)
		pullResult := syncSvc.FetchDeltaGRPC()
		if pulled, ok := pullResult["pulled_count"].(int); ok {
			deltaPulled = pulled
		}
	}

	e.updateCloneStatus(func(s *CloneStatus) {
		s.Status = "completed"
		s.RecordsRestored = recordsRestored
		s.DeltaPulled = deltaPulled
		s.Progress = 100
		s.Error = ""
		s.CompletedAt = time.Now().UTC().Format(time.RFC3339)
	})
}

func (e *EngineInstance) streamBackupToFile(ctx context.Context, grpcAddr, tenantSlug, bearerToken string, out *os.File) error {
	if ctx == nil {
		ctx = context.Background()
	}
	dialCtx, dialCancel := context.WithTimeout(ctx, 20*time.Second)
	defer dialCancel()

	conn, err := grpc.DialContext(
		dialCtx,
		grpcAddr,
		grpc.WithTransportCredentials(cloneGRPCTransportCredentials(grpcAddr)),
		grpc.WithBlock(),
	)
	if err != nil {
		return fmt.Errorf("gRPC connect to %s failed: %w", grpcAddr, err)
	}
	defer conn.Close()

	streamCtx, streamCancel := context.WithTimeout(ctx, 30*time.Minute)
	defer streamCancel()

	client := backuppb.NewBackupServiceClient(conn)
	stream, err := client.StreamBackup(streamCtx, &backuppb.BackupRequest{
		TenantSlug: tenantSlug,
		AuthToken:  bearerToken,
		Compressed: false,
	})
	if err != nil {
		return fmt.Errorf("StreamBackup start failed: %w", err)
	}

	bufWriter := bufio.NewWriterSize(out, 256*1024)
	chunkCount := 0
	for {
		chunk, err := stream.Recv()
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			return fmt.Errorf("StreamBackup recv error: %w", err)
		}

		data := chunk.GetData()
		if expectedSha := strings.TrimSpace(chunk.GetSha256()); expectedSha != "" {
			sum := sha256.Sum256(data)
			gotSha := hex.EncodeToString(sum[:])
			if !strings.EqualFold(gotSha, expectedSha) {
				return fmt.Errorf("StreamBackup checksum mismatch at offset %d: expected %s got %s", chunk.GetOffset(), expectedSha, gotSha)
			}
		}

		if len(data) > 0 {
			if _, err := bufWriter.Write(data); err != nil {
				return fmt.Errorf("write backup chunk: %w", err)
			}
		}

		chunkCount++
		if chunkCount%16 == 0 {
			e.updateCloneStatus(func(s *CloneStatus) {
				if s.Progress < 50 {
					s.Progress++
				}
			})
		}

		if chunk.GetIsLast() {
			break
		}
	}

	if err := bufWriter.Flush(); err != nil {
		return fmt.Errorf("flush backup file: %w", err)
	}
	return nil
}

func extractBearerToken(authHeader string) string {
	trimmed := strings.TrimSpace(authHeader)
	if len(trimmed) >= 7 && strings.EqualFold(trimmed[:7], "Bearer ") {
		return strings.TrimSpace(trimmed[7:])
	}
	return trimmed
}

func isLoopbackTarget(target string) bool {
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

func cloneGRPCTransportCredentials(target string) credentials.TransportCredentials {
	if isLoopbackTarget(target) || strings.EqualFold(strings.TrimSpace(os.Getenv("NEMBUS_GRPC_INSECURE")), "true") {
		return insecure.NewCredentials()
	}
	return credentials.NewTLS(&tls.Config{
		MinVersion: tls.VersionTLS12,
	})
}

// --- PostgreSQL pg_dump -> SQLite applier ---

type sqliteColInfo struct {
	name    string
	isBool  bool
	pkOrder int
}

type sqliteTableInfo struct {
	exists bool
	cols   map[string]sqliteColInfo // lowercase col name -> info
	order  []string                 // original column order in SQLite
	pkCols []string                 // PK column names ordered by pkOrder
}

var (
	copyHeaderRe   = regexp.MustCompile(`(?i)^\s*COPY\s+([^\s(]+)\s*\(([^)]+)\)\s+FROM\s+stdin\s*;\s*$`)
	insertHeaderRe = regexp.MustCompile(`(?is)^\s*INSERT\s+INTO\s+([^\s(]+)\s*(?:\(([^)]+)\))?\s*(?:OVERRIDING\s+(?:SYSTEM|USER)\s+VALUE\s+)?VALUES\s*(.+?)\s*;?\s*$`)
)

// applyPgDumpFileToSQLite parses a plain-SQL PostgreSQL pg_dump file (supporting both
// COPY ... FROM stdin blocks and INSERT INTO statements) and loads all rows belonging
// to existing SQLite tables inside a single transaction.
// PRAGMA foreign_keys is disabled before the transaction and unconditionally re-enabled after.
func applyPgDumpFileToSQLite(db *sql.DB, dumpPath string) (int, error) {
	if db == nil {
		return 0, errors.New("applyPgDumpFileToSQLite: db is nil")
	}
	if strings.TrimSpace(dumpPath) == "" {
		return 0, errors.New("applyPgDumpFileToSQLite: dumpPath is empty")
	}

	f, err := os.Open(dumpPath)
	if err != nil {
		return 0, fmt.Errorf("open dump file: %w", err)
	}
	defer f.Close()

	// PRAGMA foreign_keys MUST be toggled outside an active transaction in SQLite.
	if _, err := db.Exec("PRAGMA foreign_keys = OFF;"); err != nil {
		return 0, fmt.Errorf("disable foreign_keys: %w", err)
	}
	defer func() {
		_, _ = db.Exec("PRAGMA foreign_keys = ON;")
	}()

	tx, err := db.Begin()
	if err != nil {
		return 0, fmt.Errorf("begin sqlite transaction: %w", err)
	}
	committed := false
	defer func() {
		if !committed {
			_ = tx.Rollback()
		}
	}()

	tableCache := make(map[string]*sqliteTableInfo)
	reader := bufio.NewReaderSize(f, 256*1024)

	recordsRestored := 0
	inCopy := false
	var copyStmt *sql.Stmt
	var copyColIndices []int
	var copyColIsBool []bool

	closeCopyStmt := func() {
		if copyStmt != nil {
			_ = copyStmt.Close()
			copyStmt = nil
		}
		copyColIndices = nil
		copyColIsBool = nil
	}
	defer closeCopyStmt()

	var insertBuf strings.Builder
	inInsert := false
	dollarQuoteTag := ""

	for {
		line, readErr := reader.ReadString('\n')
		if readErr != nil && !errors.Is(readErr, io.EOF) {
			return recordsRestored, fmt.Errorf("read dump file: %w", readErr)
		}

		// Strip trailing \n and optional \r without altering intentional tabs/spaces.
		rawLine := strings.TrimSuffix(line, "\n")
		rawLine = strings.TrimSuffix(rawLine, "\r")

		if errors.Is(readErr, io.EOF) && rawLine == "" {
			break
		}

		if inCopy {
			if rawLine == `\.` {
				closeCopyStmt()
				inCopy = false
			} else if copyStmt != nil {
				fields := strings.Split(rawLine, "\t")
				args := make([]interface{}, len(copyColIndices))
				for i, srcIdx := range copyColIndices {
					if srcIdx >= len(fields) {
						args[i] = nil
						continue
					}
					args[i] = decodePgCopyField(fields[srcIdx], copyColIsBool[i])
				}
				if _, err := copyStmt.Exec(args...); err != nil {
					return recordsRestored, fmt.Errorf("exec COPY row: %w", err)
				}
				recordsRestored++
			}
			if errors.Is(readErr, io.EOF) {
				break
			}
			continue
		}

		trimmed := strings.TrimSpace(rawLine)

		// Skip everything inside PostgreSQL dollar-quoted blocks (e.g. CREATE FUNCTION ... AS $_$ ... $_$;)
		// so PL/pgSQL INSERT INTO statements inside trigger/function bodies are never mistaken for dump data.
		if dollarQuoteTag != "" {
			dollarQuoteTag = advanceDollarQuoteState(rawLine, dollarQuoteTag)
			if errors.Is(readErr, io.EOF) {
				break
			}
			continue
		}

		if inInsert {
			if trimmed != "" && !strings.HasPrefix(trimmed, "--") {
				insertBuf.WriteByte('\n')
				insertBuf.WriteString(rawLine)
				if statementEndsWithSemicolon(insertBuf.String()) {
					n, err := execPgInsertStatement(tx, tableCache, insertBuf.String())
					if err != nil {
						return recordsRestored, err
					}
					recordsRestored += n
					insertBuf.Reset()
					inInsert = false
				}
			}
			if errors.Is(readErr, io.EOF) {
				break
			}
			continue
		}

		if trimmed == "" || strings.HasPrefix(trimmed, "--") || strings.HasPrefix(trimmed, `\`) {
			if errors.Is(readErr, io.EOF) {
				break
			}
			continue
		}

		if m := copyHeaderRe.FindStringSubmatch(rawLine); m != nil {
			tableName := normalizePgIdentifier(m[1])
			rawCols := parseIdentifierList(m[2])
			tInfo, err := getSQLiteTableInfo(tx, tableCache, tableName)
			if err != nil {
				return recordsRestored, err
			}

			inCopy = true
			if !tInfo.exists {
				// Gracefully skip Postgres-only tables.
				copyStmt = nil
			} else {
				filteredCols, colIndices, colIsBool := filterColumnsForSQLite(tInfo, rawCols)
				if len(filteredCols) > 0 {
					upsertSQL := buildSQLiteUpsertSQL(tableName, filteredCols, tInfo)
					stmt, err := tx.Prepare(upsertSQL)
					if err != nil {
						return recordsRestored, fmt.Errorf("prepare upsert for %s: %w", tableName, err)
					}
					copyStmt = stmt
					copyColIndices = colIndices
					copyColIsBool = colIsBool
				}
			}

			if errors.Is(readErr, io.EOF) {
				break
			}
			continue
		}

		if hasPrefixFold(trimmed, "INSERT INTO ") {
			insertBuf.Reset()
			insertBuf.WriteString(rawLine)
			if statementEndsWithSemicolon(rawLine) {
				n, err := execPgInsertStatement(tx, tableCache, insertBuf.String())
				if err != nil {
					return recordsRestored, err
				}
				recordsRestored += n
				insertBuf.Reset()
			} else {
				inInsert = true
			}
		} else {
			// Track entry into dollar-quoted DDL/function bodies (e.g. AS $_$ or DO $$).
			dollarQuoteTag = advanceDollarQuoteState(rawLine, dollarQuoteTag)
		}

		if errors.Is(readErr, io.EOF) {
			break
		}
	}

	closeCopyStmt()

	if inCopy {
		return recordsRestored, errors.New("pg_dump truncated: unterminated COPY block")
	}

	if err := tx.Commit(); err != nil {
		return recordsRestored, fmt.Errorf("commit sqlite transaction: %w", err)
	}
	committed = true
	return recordsRestored, nil
}

func hasPrefixFold(s, prefix string) bool {
	if len(s) < len(prefix) {
		return false
	}
	return strings.EqualFold(s[:len(prefix)], prefix)
}

// advanceDollarQuoteState scans a single SQL line and tracks PostgreSQL dollar-quoted
// string tags (e.g. $$, $_$, $body$), ignoring single-quoted literals and -- comments
// when outside a dollar-quoted block.
func advanceDollarQuoteState(line, currentTag string) string {
	n := len(line)
	i := 0
	inSingleQuote := false

	for i < n {
		if currentTag != "" {
			if strings.HasPrefix(line[i:], currentTag) {
				i += len(currentTag)
				currentTag = ""
				continue
			}
			i++
			continue
		}

		ch := line[i]
		if inSingleQuote {
			if ch == '\'' {
				if i+1 < n && line[i+1] == '\'' {
					i += 2
					continue
				}
				inSingleQuote = false
			}
			i++
			continue
		}

		if ch == '-' && i+1 < n && line[i+1] == '-' {
			break
		}
		if ch == '\'' {
			inSingleQuote = true
			i++
			continue
		}
		if ch == '$' {
			if tag, ok := matchPgDollarTag(line[i:]); ok {
				currentTag = tag
				i += len(tag)
				continue
			}
		}
		i++
	}
	return currentTag
}

func matchPgDollarTag(s string) (string, bool) {
	if len(s) < 2 || s[0] != '$' {
		return "", false
	}
	if s[1] == '$' {
		return "$$", true
	}
	// First char after '$' in a named tag must be a letter or '_' (not a digit, so $1 positional params don't match).
	if !((s[1] >= 'a' && s[1] <= 'z') || (s[1] >= 'A' && s[1] <= 'Z') || s[1] == '_') {
		return "", false
	}
	for j := 2; j < len(s); j++ {
		c := s[j]
		if c == '$' {
			return s[:j+1], true
		}
		if !((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || c == '_') {
			return "", false
		}
	}
	return "", false
}

// normalizePgIdentifier strips optional schema prefixes (e.g. "public"."customers" or public.customers)
// and surrounding double quotes.
func normalizePgIdentifier(ident string) string {
	s := strings.TrimSpace(ident)
	if dotIdx := strings.LastIndex(s, "."); dotIdx >= 0 {
		s = s[dotIdx+1:]
	}
	s = strings.TrimSpace(s)
	s = strings.Trim(s, `"`)
	return s
}

func parseIdentifierList(raw string) []string {
	parts := strings.Split(raw, ",")
	cols := make([]string, 0, len(parts))
	for _, p := range parts {
		col := strings.Trim(strings.TrimSpace(p), `"`)
		if col != "" {
			cols = append(cols, col)
		}
	}
	return cols
}

func getSQLiteTableInfo(tx *sql.Tx, cache map[string]*sqliteTableInfo, tableName string) (*sqliteTableInfo, error) {
	key := strings.ToLower(tableName)
	if cached, ok := cache[key]; ok {
		return cached, nil
	}

	// Sanitize identifier before embedding in PRAGMA (only valid SQL identifier chars).
	escaped := strings.ReplaceAll(tableName, `"`, `""`)
	rows, err := tx.Query(fmt.Sprintf(`PRAGMA table_info("%s");`, escaped))
	if err != nil {
		return nil, fmt.Errorf("pragma table_info(%s): %w", tableName, err)
	}
	defer rows.Close()

	info := &sqliteTableInfo{
		cols: make(map[string]sqliteColInfo),
	}

	type pkEntry struct {
		name  string
		order int
	}
	var pks []pkEntry

	for rows.Next() {
		var cid int
		var name, colType string
		var notNull int
		var dfltValue sql.NullString
		var pk int
		if err := rows.Scan(&cid, &name, &colType, &notNull, &dfltValue, &pk); err != nil {
			return nil, fmt.Errorf("scan table_info(%s): %w", tableName, err)
		}
		isBool := strings.Contains(strings.ToUpper(colType), "BOOL")
		info.cols[strings.ToLower(name)] = sqliteColInfo{
			name:    name,
			isBool:  isBool,
			pkOrder: pk,
		}
		info.order = append(info.order, name)
		if pk > 0 {
			pks = append(pks, pkEntry{name: name, order: pk})
		}
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	sort.Slice(pks, func(i, j int) bool {
		return pks[i].order < pks[j].order
	})
	for _, p := range pks {
		info.pkCols = append(info.pkCols, p.name)
	}
	info.exists = len(info.cols) > 0
	cache[key] = info
	return info, nil
}

func filterColumnsForSQLite(tInfo *sqliteTableInfo, dumpCols []string) ([]string, []int, []bool) {
	filtered := make([]string, 0, len(dumpCols))
	indices := make([]int, 0, len(dumpCols))
	isBool := make([]bool, 0, len(dumpCols))

	for i, c := range dumpCols {
		if meta, ok := tInfo.cols[strings.ToLower(c)]; ok {
			filtered = append(filtered, meta.name)
			indices = append(indices, i)
			isBool = append(isBool, meta.isBool)
		}
	}
	return filtered, indices, isBool
}

func buildSQLiteUpsertSQL(tableName string, cols []string, tInfo *sqliteTableInfo) string {
	quotedTable := `"` + strings.ReplaceAll(tableName, `"`, `""`) + `"`
	quotedCols := make([]string, len(cols))
	placeholders := make([]string, len(cols))
	presentCols := make(map[string]bool, len(cols))
	for i, c := range cols {
		quotedCols[i] = `"` + strings.ReplaceAll(c, `"`, `""`) + `"`
		placeholders[i] = "?"
		presentCols[strings.ToLower(c)] = true
	}

	// Use ON CONFLICT(pk...) DO UPDATE when all PK columns are present and there are non-PK columns.
	if len(tInfo.pkCols) > 0 {
		allPKPresent := true
		pkSet := make(map[string]bool, len(tInfo.pkCols))
		quotedPKs := make([]string, len(tInfo.pkCols))
		for i, pk := range tInfo.pkCols {
			lowerPK := strings.ToLower(pk)
			if !presentCols[lowerPK] {
				allPKPresent = false
				break
			}
			pkSet[lowerPK] = true
			quotedPKs[i] = `"` + strings.ReplaceAll(pk, `"`, `""`) + `"`
		}

		if allPKPresent {
			var updates []string
			for _, c := range cols {
				if !pkSet[strings.ToLower(c)] {
					qc := `"` + strings.ReplaceAll(c, `"`, `""`) + `"`
					updates = append(updates, fmt.Sprintf(`%s = excluded.%s`, qc, qc))
				}
			}
			if len(updates) > 0 {
				return fmt.Sprintf(
					`INSERT INTO %s (%s) VALUES (%s) ON CONFLICT(%s) DO UPDATE SET %s;`,
					quotedTable,
					strings.Join(quotedCols, ", "),
					strings.Join(placeholders, ", "),
					strings.Join(quotedPKs, ", "),
					strings.Join(updates, ", "),
				)
			}
		}
	}

	return fmt.Sprintf(
		`INSERT OR IGNORE INTO %s (%s) VALUES (%s);`,
		quotedTable,
		strings.Join(quotedCols, ", "),
		strings.Join(placeholders, ", "),
	)
}

// decodePgCopyField decodes a single PostgreSQL COPY text-format field:
//   - \N -> nil (SQL NULL)
//   - single-pass unescaping of \\, \t, \n, \r, \b, \f, \v
//   - boolean columns: 't'/'true' -> 1, 'f'/'false' -> 0
func decodePgCopyField(raw string, isBool bool) interface{} {
	if raw == `\N` {
		return nil
	}
	unescaped := unescapePgCopyString(raw)
	if isBool {
		switch strings.ToLower(unescaped) {
		case "t", "true", "1":
			return 1
		case "f", "false", "0":
			return 0
		}
	}
	return unescaped
}

func unescapePgCopyString(s string) string {
	if !strings.ContainsRune(s, '\\') {
		return s
	}
	var b strings.Builder
	b.Grow(len(s))
	for i := 0; i < len(s); i++ {
		if s[i] == '\\' && i+1 < len(s) {
			i++
			switch s[i] {
			case '\\':
				b.WriteByte('\\')
			case 't':
				b.WriteByte('\t')
			case 'n':
				b.WriteByte('\n')
			case 'r':
				b.WriteByte('\r')
			case 'b':
				b.WriteByte('\b')
			case 'f':
				b.WriteByte('\f')
			case 'v':
				b.WriteByte('\v')
			default:
				b.WriteByte('\\')
				b.WriteByte(s[i])
			}
		} else {
			b.WriteByte(s[i])
		}
	}
	return b.String()
}

// statementEndsWithSemicolon checks whether a SQL statement terminates with ';'
// outside single-quoted string literals.
func statementEndsWithSemicolon(stmt string) bool {
	inSingleQuote := false
	for i := 0; i < len(stmt); i++ {
		ch := stmt[i]
		if ch == '\'' {
			if inSingleQuote && i+1 < len(stmt) && stmt[i+1] == '\'' {
				i++ // escaped ''
				continue
			}
			inSingleQuote = !inSingleQuote
		}
	}
	if inSingleQuote {
		return false
	}
	return strings.HasSuffix(strings.TrimSpace(stmt), ";")
}

func execPgInsertStatement(tx *sql.Tx, cache map[string]*sqliteTableInfo, stmt string) (int, error) {
	m := insertHeaderRe.FindStringSubmatch(stmt)
	if m == nil {
		return 0, nil
	}

	tableName := normalizePgIdentifier(m[1])
	tInfo, err := getSQLiteTableInfo(tx, cache, tableName)
	if err != nil {
		return 0, err
	}
	if !tInfo.exists {
		return 0, nil
	}

	var rawCols []string
	if strings.TrimSpace(m[2]) != "" {
		rawCols = parseIdentifierList(m[2])
	} else {
		rawCols = tInfo.order
	}

	filteredCols, colIndices, colIsBool := filterColumnsForSQLite(tInfo, rawCols)
	if len(filteredCols) == 0 {
		return 0, nil
	}

	tuples, err := parseSQLValueTuples(m[3])
	if err != nil {
		return 0, fmt.Errorf("parse INSERT VALUES for %s: %w", tableName, err)
	}

	upsertSQL := buildSQLiteUpsertSQL(tableName, filteredCols, tInfo)
	prepared, err := tx.Prepare(upsertSQL)
	if err != nil {
		return 0, fmt.Errorf("prepare INSERT for %s: %w", tableName, err)
	}
	defer prepared.Close()

	restored := 0
	for _, tuple := range tuples {
		args := make([]interface{}, len(colIndices))
		for i, srcIdx := range colIndices {
			if srcIdx >= len(tuple) {
				args[i] = nil
				continue
			}
			args[i] = coerceSQLInsertValue(tuple[srcIdx], colIsBool[i])
		}
		if _, err := prepared.Exec(args...); err != nil {
			return restored, fmt.Errorf("exec INSERT row for %s: %w", tableName, err)
		}
		restored++
	}
	return restored, nil
}

// parseSQLValueTuples parses one or more "(v1, v2, ...), (v3, v4, ...)" tuples from an INSERT statement.
func parseSQLValueTuples(valuesClause string) ([][]interface{}, error) {
	var tuples [][]interface{}
	s := strings.TrimSpace(valuesClause)
	i := 0
	n := len(s)

	for i < n {
		// Skip whitespace and commas between tuples
		for i < n && (s[i] == ' ' || s[i] == '\t' || s[i] == '\n' || s[i] == '\r' || s[i] == ',') {
			i++
		}
		if i >= n || s[i] == ';' {
			break
		}
		// Stop if ON CONFLICT ... follows VALUES (...)
		if hasPrefixFold(s[i:], "ON ") {
			break
		}
		if s[i] != '(' {
			return nil, fmt.Errorf("expected '(' at offset %d", i)
		}
		i++ // consume '('

		var tuple []interface{}
		for i < n {
			for i < n && (s[i] == ' ' || s[i] == '\t' || s[i] == '\n' || s[i] == '\r') {
				i++
			}
			if i < n && s[i] == ')' {
				i++
				break
			}

			val, nextIdx, err := parseSQLValueToken(s, i)
			if err != nil {
				return nil, err
			}
			tuple = append(tuple, val)
			i = nextIdx

			// Skip trailing PostgreSQL type cast like ::jsonb, ::uuid, ::timestamp with time zone
			for i < n && (s[i] == ' ' || s[i] == '\t' || s[i] == '\n' || s[i] == '\r') {
				i++
			}
			if i+1 < n && s[i] == ':' && s[i+1] == ':' {
				i += 2
				for i < n && s[i] != ',' && s[i] != ')' {
					if s[i] == '(' {
						depth := 1
						i++
						for i < n && depth > 0 {
							if s[i] == '(' {
								depth++
							} else if s[i] == ')' {
								depth--
							}
							i++
						}
						continue
					}
					i++
				}
			}

			for i < n && (s[i] == ' ' || s[i] == '\t' || s[i] == '\n' || s[i] == '\r') {
				i++
			}
			if i < n && s[i] == ',' {
				i++
				continue
			}
			if i < n && s[i] == ')' {
				i++
				break
			}
		}
		tuples = append(tuples, tuple)
	}
	return tuples, nil
}

func parseSQLValueToken(s string, start int) (interface{}, int, error) {
	n := len(s)
	i := start

	// Handle PostgreSQL E'...' escaped string literal
	isEscapeStr := false
	if i+1 < n && (s[i] == 'E' || s[i] == 'e') && s[i+1] == '\'' {
		isEscapeStr = true
		i++
	}

	if i < n && s[i] == '\'' {
		i++ // consume opening quote
		var b strings.Builder
		for i < n {
			ch := s[i]
			if isEscapeStr && ch == '\\' && i+1 < n {
				i++
				switch s[i] {
				case '\\':
					b.WriteByte('\\')
				case '\'':
					b.WriteByte('\'')
				case 'n':
					b.WriteByte('\n')
				case 'r':
					b.WriteByte('\r')
				case 't':
					b.WriteByte('\t')
				default:
					b.WriteByte(s[i])
				}
				i++
				continue
			}
			if ch == '\'' {
				if i+1 < n && s[i+1] == '\'' {
					b.WriteByte('\'')
					i += 2
					continue
				}
				i++ // consume closing quote
				return b.String(), i, nil
			}
			b.WriteByte(ch)
			i++
		}
		return nil, i, errors.New("unterminated SQL string literal")
	}

	// Unquoted token (NULL, true, false, number, function call)
	tokStart := i
	depth := 0
	for i < n {
		ch := s[i]
		if ch == '(' {
			depth++
		} else if ch == ')' {
			if depth == 0 {
				break
			}
			depth--
		} else if (ch == ',' || (ch == ':' && i+1 < n && s[i+1] == ':')) && depth == 0 {
			break
		}
		i++
	}

	raw := strings.TrimSpace(s[tokStart:i])
	if strings.EqualFold(raw, "NULL") || strings.EqualFold(raw, "DEFAULT") {
		return nil, i, nil
	}
	if strings.EqualFold(raw, "true") {
		return true, i, nil
	}
	if strings.EqualFold(raw, "false") {
		return false, i, nil
	}
	if intVal, err := strconv.ParseInt(raw, 10, 64); err == nil {
		return intVal, i, nil
	}
	if floatVal, err := strconv.ParseFloat(raw, 64); err == nil {
		return floatVal, i, nil
	}
	return raw, i, nil
}

func coerceSQLInsertValue(val interface{}, isBool bool) interface{} {
	if val == nil {
		return nil
	}
	if !isBool {
		return val
	}
	switch v := val.(type) {
	case bool:
		if v {
			return 1
		}
		return 0
	case string:
		switch strings.ToLower(strings.TrimSpace(v)) {
		case "t", "true", "1":
			return 1
		case "f", "false", "0":
			return 0
		}
	}
	return val
}
