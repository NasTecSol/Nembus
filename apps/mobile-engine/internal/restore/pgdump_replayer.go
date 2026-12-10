package restore

import (
	"bufio"
	"context"
	"fmt"
	"io"
	"regexp"
	"strings"

	"github.com/jackc/pgx/v5/pgxpool"
)

var (
	// Matches: COPY public.products (id, name) FROM stdin;
	copyFromStdinRe = regexp.MustCompile(`(?i)^COPY\s+([^\s(]+)\s*\(([^)]+)\)\s+FROM\s+stdin\s*;$`)
	// Matches dollar-quote tags like $$ or $tag$
	dollarTagRe = regexp.MustCompile(`\$[A-Za-z0-9_]*\$`)
)

const copyInsertBatchSize = 200

// Stats summarizes a streaming pg_dump replay.
type Stats struct {
	StatementsExecuted int
	CopyBlocksExecuted int
	RowsCopied         int64
	SkippedStatements  int
}

// ReplayPlainDump streams a plain-format pg_dump (SQL DDL/DML + COPY ... FROM stdin)
// directly into a PostgreSQL / PGlite database over pgx without requiring psql.
//
// It handles:
//   - Multi-line SQL statements and dollar-quoted PL/pgSQL blocks ($$ ... $$)
//   - COPY ... FROM stdin blocks converted on-the-fly into batched parameterized
//     multi-row INSERT statements (compatible with both PGlite single-user wire
//     protocol and standard PostgreSQL)
//   - Skipping cloud-only directives (OWNER TO, GRANT/REVOKE, unsupported SETs)
func ReplayPlainDump(ctx context.Context, pool *pgxpool.Pool, r io.Reader) (*Stats, error) {
	if pool == nil {
		return nil, fmt.Errorf("restore: pool is nil")
	}
	if r == nil {
		return nil, fmt.Errorf("restore: reader is nil")
	}

	conn, err := pool.Acquire(ctx)
	if err != nil {
		return nil, fmt.Errorf("restore: acquire connection: %w", err)
	}
	defer conn.Release()

	stats := &Stats{}
	reader := bufio.NewReaderSize(r, 256*1024)

	var stmtBuf strings.Builder
	inDollarTag := ""

	for {
		line, readErr := reader.ReadString('\n')
		if readErr != nil && readErr != io.EOF {
			return stats, fmt.Errorf("restore: read dump stream: %w", readErr)
		}

		if line != "" {
			trimmed := strings.TrimSpace(line)

			// Skip pure comment lines and blank lines when not inside a statement
			if stmtBuf.Len() == 0 && (trimmed == "" || strings.HasPrefix(trimmed, "--")) {
				if readErr == io.EOF {
					break
				}
				continue
			}

			// Handle COPY <table> (<cols>) FROM stdin; via batched parameterized INSERTs
			if stmtBuf.Len() == 0 && inDollarTag == "" {
				if m := copyFromStdinRe.FindStringSubmatch(trimmed); len(m) == 3 {
					tableName := strings.TrimSpace(m[1])
					colList := strings.TrimSpace(m[2])
					cols := splitColumns(colList)

					rowsCopied, err := replayCopyBlockAsInserts(ctx, conn, reader, tableName, colList, len(cols))
					if err != nil {
						return stats, fmt.Errorf("restore: COPY %s: %w", tableName, err)
					}
					stats.CopyBlocksExecuted++
					stats.RowsCopied += rowsCopied
					if readErr == io.EOF {
						break
					}
					continue
				}
			}

			// Accumulate SQL statement, tracking dollar-quoted blocks
			stmtBuf.WriteString(line)
			inDollarTag = updateDollarQuoteState(line, inDollarTag)

			if inDollarTag == "" && strings.HasSuffix(trimmed, ";") {
				stmt := strings.TrimSpace(stmtBuf.String())
				stmtBuf.Reset()

				if shouldSkipStatement(stmt) {
					stats.SkippedStatements++
				} else if stmt != "" && stmt != ";" {
					if err := executeRestoreStatement(ctx, conn, stmt); err != nil {
						return stats, fmt.Errorf("restore: exec SQL (%s): %w", truncateForErr(stmt), err)
					}
					stats.StatementsExecuted++
				}
			}
		}

		if readErr == io.EOF {
			break
		}
	}

	// Execute any trailing statement without trailing newline
	if rem := strings.TrimSpace(stmtBuf.String()); rem != "" && rem != ";" {
		if shouldSkipStatement(rem) {
			stats.SkippedStatements++
		} else {
			if err := executeRestoreStatement(ctx, conn, rem); err != nil {
				return stats, fmt.Errorf("restore: exec trailing SQL (%s): %w", truncateForErr(rem), err)
			}
			stats.StatementsExecuted++
		}
	}

	// Restore default search_path because pg_dump sets search_path to '' at the
	// top of plain dumps and single-connection PGlite pools reuse this session.
	_, _ = conn.Exec(ctx, `SET search_path TO public;`)

	return stats, nil
}

func splitColumns(colList string) []string {
	parts := strings.Split(colList, ",")
	out := make([]string, 0, len(parts))
	for _, p := range parts {
		if s := strings.TrimSpace(p); s != "" {
			out = append(out, s)
		}
	}
	return out
}

func replayCopyBlockAsInserts(ctx context.Context, conn *pgxpool.Conn, reader *bufio.Reader, tableName, colList string, numCols int) (int64, error) {
	tx, err := conn.Begin(ctx)
	if err != nil {
		return 0, fmt.Errorf("begin tx: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	var totalRows int64
	batchRows := make([][]any, 0, copyInsertBatchSize)

	flush := func() error {
		if len(batchRows) == 0 {
			return nil
		}
		var sb strings.Builder
		sb.WriteString("INSERT INTO ")
		sb.WriteString(tableName)
		sb.WriteString(" (")
		sb.WriteString(colList)
		sb.WriteString(") VALUES ")

		args := make([]any, 0, len(batchRows)*numCols)
		paramIdx := 1
		for rIdx, row := range batchRows {
			if rIdx > 0 {
				sb.WriteString(", ")
			}
			sb.WriteByte('(')
			for cIdx, val := range row {
				if cIdx > 0 {
					sb.WriteString(", ")
				}
				fmt.Fprintf(&sb, "$%d", paramIdx)
				paramIdx++
				args = append(args, val)
			}
			sb.WriteByte(')')
		}

		if _, err := tx.Exec(ctx, sb.String(), args...); err != nil {
			return fmt.Errorf("insert batch (%d rows): %w", len(batchRows), err)
		}
		totalRows += int64(len(batchRows))
		batchRows = batchRows[:0]
		return nil
	}

	for {
		rawLine, err := reader.ReadString('\n')
		if err != nil && err != io.EOF {
			return totalRows, err
		}
		if rawLine != "" {
			line := strings.TrimRight(rawLine, "\r\n")
			if line == `\.` {
				break
			}
			fields := strings.Split(line, "\t")
			if len(fields) != numCols {
				return totalRows, fmt.Errorf("expected %d columns, got %d in COPY row", numCols, len(fields))
			}
			row := make([]any, numCols)
			for i, f := range fields {
				if f == `\N` {
					row[i] = nil
				} else {
					row[i] = unescapeCopyValue(f)
				}
			}
			batchRows = append(batchRows, row)
			if len(batchRows) >= copyInsertBatchSize {
				if err := flush(); err != nil {
					return totalRows, err
				}
			}
		}
		if err == io.EOF {
			break
		}
	}

	if err := flush(); err != nil {
		return totalRows, err
	}
	if err := tx.Commit(ctx); err != nil {
		return totalRows, fmt.Errorf("commit tx: %w", err)
	}
	return totalRows, nil
}

// unescapeCopyValue decodes PostgreSQL text-format COPY escape sequences.
func unescapeCopyValue(s string) string {
	if !strings.ContainsRune(s, '\\') {
		return s
	}
	var sb strings.Builder
	sb.Grow(len(s))
	for i := 0; i < len(s); i++ {
		if s[i] == '\\' && i+1 < len(s) {
			i++
			switch s[i] {
			case 'b':
				sb.WriteByte('\b')
			case 'f':
				sb.WriteByte('\f')
			case 'n':
				sb.WriteByte('\n')
			case 'r':
				sb.WriteByte('\r')
			case 't':
				sb.WriteByte('\t')
			case 'v':
				sb.WriteByte('\v')
			case '\\':
				sb.WriteByte('\\')
			default:
				sb.WriteByte(s[i])
			}
		} else {
			sb.WriteByte(s[i])
		}
	}
	return sb.String()
}

func updateDollarQuoteState(line, currentTag string) string {
	// Strip single-line SQL comments outside dollar quotes
	if currentTag == "" {
		if idx := strings.Index(line, "--"); idx >= 0 {
			line = line[:idx]
		}
	}
	matches := dollarTagRe.FindAllString(line, -1)
	for _, tag := range matches {
		if currentTag == "" {
			currentTag = tag
		} else if currentTag == tag {
			currentTag = ""
		}
	}
	return currentTag
}

func shouldSkipStatement(stmt string) bool {
	upper := strings.ToUpper(strings.TrimSpace(stmt))
	switch {
	case strings.HasPrefix(upper, "SET IDLE_IN_TRANSACTION_SESSION_TIMEOUT"):
		return true
	case strings.HasPrefix(upper, "SET TRANSACTION_TIMEOUT"):
		return true
	case strings.HasPrefix(upper, "SET DEFAULT_TABLE_ACCESS_METHOD"):
		return true
	case strings.HasPrefix(upper, "SET DEFAULT_TABLESPACE"):
		return true
	case strings.HasPrefix(upper, "SET CHECK_FUNCTION_BODIES"):
		return true
	case strings.HasPrefix(upper, "SET ROW_SECURITY"):
		return true
	case strings.HasPrefix(upper, "SET LOCK_TIMEOUT"):
		return true
	case strings.HasPrefix(upper, "SET STATEMENT_TIMEOUT"):
		return true
	case strings.Contains(upper, " OWNER TO "):
		return true
	case strings.HasPrefix(upper, "GRANT ") || strings.HasPrefix(upper, "REVOKE "):
		return true
	case strings.HasPrefix(upper, "COMMENT ON EXTENSION "):
		return true
	case strings.HasPrefix(upper, "CREATE EXTENSION "):
		return true
	case upper == "CREATE SCHEMA PUBLIC;" || upper == `CREATE SCHEMA "PUBLIC";`:
		return true
	case strings.HasPrefix(upper, "\\"):
		return true
	default:
		return false
	}
}

func truncateForErr(s string) string {
	s = strings.Join(strings.Fields(s), " ")
	if len(s) > 140 {
		return s[:140] + "..."
	}
	return s
}
