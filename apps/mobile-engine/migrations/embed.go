package migrations

import (
	"embed"
	"strings"
)

// PostgresFS embeds the canonical Nembus PostgreSQL Goose migrations shared
// with apps/pos-client so the mobile PGlite engine initializes the exact same
// schema offline with zero SQLite dialect divergence.
//
//go:embed *.sql
var PostgresFS embed.FS

//go:embed 99999999999999_pos_extensions.sql
var posExtensionsRaw string

// PosExtensionsUpSQL returns the idempotent Up DDL from
// 99999999999999_pos_extensions.sql (creating sync_queue, local_device_config,
// local_printer_configs, and outbox triggers) so it can be re-applied cleanly
// after restoring a cloud pg_dump that omits local POS-only tables.
func PosExtensionsUpSQL() string {
	up := posExtensionsRaw
	if idx := strings.Index(up, "-- +goose Down"); idx >= 0 {
		up = up[:idx]
	}
	var sb strings.Builder
	for _, line := range strings.Split(up, "\n") {
		trimmed := strings.TrimSpace(line)
		if strings.HasPrefix(trimmed, "-- +goose") {
			continue
		}
		sb.WriteString(line)
		sb.WriteByte('\n')
	}
	return sb.String()
}
