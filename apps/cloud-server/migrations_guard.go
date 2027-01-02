package main

import (
	"context"
	"log"
	"os"
	"os/exec"
	"path/filepath"
	"runtime/debug"
	"sort"
	"strings"
	"time"
)

// logMigrationsSanity is a startup guardrail against running a stale binary
// against on-disk migrations from a different branch/commit (which surfaces as
// SQLSTATE 42703 during tenant provisioning). It only logs; it never blocks boot.
func logMigrationsSanity(migDir string) {
	if strings.TrimSpace(migDir) == "" {
		log.Printf("[MIGRATIONS-GUARD] WARNING: migrations directory not resolved; tenant provisioning will fail. Set NEMBUS_MIGRATIONS_DIR.")
		return
	}
	entries, err := os.ReadDir(migDir)
	if err != nil {
		log.Printf("[MIGRATIONS-GUARD] WARNING: cannot read migrations dir %s: %v", migDir, err)
		return
	}
	var files []string
	for _, e := range entries {
		if !e.IsDir() && strings.HasSuffix(e.Name(), ".sql") {
			files = append(files, e.Name())
		}
	}
	sort.Strings(files)
	latest := "none"
	if len(files) > 0 {
		latest = files[len(files)-1]
	}
	log.Printf("[MIGRATIONS-GUARD] dir=%s files=%d latest=%s", migDir, len(files), latest)

	builtRev := ""
	if info, ok := debug.ReadBuildInfo(); ok {
		for _, s := range info.Settings {
			if s.Key == "vcs.revision" {
				builtRev = s.Value
			}
		}
	}
	if builtRev == "" {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, "git", "-C", filepath.Dir(migDir), "rev-parse", "HEAD")
	out, err := cmd.Output()
	if err != nil {
		return // not a git checkout (e.g. container image); nothing to compare
	}
	head := strings.TrimSpace(string(out))
	if head != "" && head != builtRev {
		log.Printf("[MIGRATIONS-GUARD] WARNING: binary built from %.8s but repo HEAD is %.8s; migrations on disk may not match this binary. Rebuild (make build-server) or run `make dev`.", builtRev, head)
	}
}
