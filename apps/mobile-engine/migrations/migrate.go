package migrations

import (
	"database/sql"
	"embed"
	"fmt"
	"io/fs"
	"sort"
	"strings"
)

//go:embed *.sql
var migrationFiles embed.FS

// ApplyMigrations applies all embedded SQLite migration files in lexicographical
// order, tracking applied versions in the schema_migrations table. It is
// idempotent and safe to call on every application startup.
func ApplyMigrations(db *sql.DB) error {
	if db == nil {
		return fmt.Errorf("migrations: db is nil")
	}

	const createMetaTable = `
CREATE TABLE IF NOT EXISTS schema_migrations (
	version TEXT PRIMARY KEY,
	applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);`
	if _, err := db.Exec(createMetaTable); err != nil {
		return fmt.Errorf("migrations: create schema_migrations table: %w", err)
	}

	entries, err := fs.ReadDir(migrationFiles, ".")
	if err != nil {
		return fmt.Errorf("migrations: read embedded migrations: %w", err)
	}

	var sqlFiles []string
	for _, entry := range entries {
		if entry.IsDir() {
			continue
		}
		name := entry.Name()
		if strings.HasSuffix(name, ".sql") {
			sqlFiles = append(sqlFiles, name)
		}
	}
	sort.Strings(sqlFiles)

	applied := make(map[string]bool, len(sqlFiles))
	rows, err := db.Query(`SELECT version FROM schema_migrations`)
	if err != nil {
		return fmt.Errorf("migrations: query applied versions: %w", err)
	}
	for rows.Next() {
		var version string
		if err := rows.Scan(&version); err != nil {
			_ = rows.Close()
			return fmt.Errorf("migrations: scan applied version: %w", err)
		}
		applied[version] = true
	}
	if err := rows.Err(); err != nil {
		_ = rows.Close()
		return fmt.Errorf("migrations: iterate applied versions: %w", err)
	}
	if err := rows.Close(); err != nil {
		return fmt.Errorf("migrations: close applied versions rows: %w", err)
	}

	for _, name := range sqlFiles {
		if applied[name] {
			continue
		}

		content, err := migrationFiles.ReadFile(name)
		if err != nil {
			return fmt.Errorf("migrations: read %s: %w", name, err)
		}

		tx, err := db.Begin()
		if err != nil {
			return fmt.Errorf("migrations: begin tx for %s: %w", name, err)
		}

		// Re-check inside transaction to prevent concurrent startup TOCTOU races.
		var alreadyApplied int
		if err := tx.QueryRow(`SELECT COUNT(1) FROM schema_migrations WHERE version = ?`, name).Scan(&alreadyApplied); err != nil {
			_ = tx.Rollback()
			return fmt.Errorf("migrations: re-check %s: %w", name, err)
		}
		if alreadyApplied > 0 {
			_ = tx.Rollback()
			continue
		}

		if _, err := tx.Exec(string(content)); err != nil {
			_ = tx.Rollback()
			return fmt.Errorf("migrations: execute %s: %w", name, err)
		}

		if _, err := tx.Exec(`INSERT INTO schema_migrations (version) VALUES (?)`, name); err != nil {
			_ = tx.Rollback()
			return fmt.Errorf("migrations: record %s in schema_migrations: %w", name, err)
		}

		if err := tx.Commit(); err != nil {
			return fmt.Errorf("migrations: commit %s: %w", name, err)
		}
	}

	return nil
}
