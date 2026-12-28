package main

import (
	"context"
	"encoding/json"
	"flag"
	"fmt"
	"log"
	"os"
	"time"

	"github.com/NasTecSol/nembus-core/tenantprovision"
	"github.com/jackc/pgx/v5/pgxpool"
)

func main() {
	var (
		tenant  = flag.String("tenant", "", "Tenant slug to backfill (empty = all active tenants)")
		dryRun  = flag.Bool("dry-run", true, "Dry-run (no writes). Set --dry-run=false to apply.")
		timeout = flag.Duration("timeout", 2*time.Minute, "Overall timeout")
	)
	flag.Parse()

	masterURL := stringsTrim(os.Getenv("MASTER_DB_URL"))
	if masterURL == "" {
		masterURL = stringsTrim(os.Getenv("DATABASE_URL"))
	}
	if masterURL == "" {
		log.Fatal("MASTER_DB_URL (or DATABASE_URL) is required")
	}

	ctx, cancel := context.WithTimeout(context.Background(), *timeout)
	defer cancel()

	pool, err := pgxpool.New(ctx, masterURL)
	if err != nil {
		log.Fatalf("connect master db: %v", err)
	}
	defer pool.Close()

	svc := &tenantprovision.Service{MasterPool: pool}
	report, err := svc.BackfillLocalePack(ctx, tenantprovision.BackfillOptions{
		TenantSlug: *tenant,
		DryRun:     *dryRun,
	})
	if err != nil {
		log.Fatalf("backfill locale pack: %v", err)
	}
	enc := json.NewEncoder(os.Stdout)
	enc.SetIndent("", "  ")
	if err := enc.Encode(report); err != nil {
		log.Fatalf("encode report: %v", err)
	}
	if *dryRun {
		fmt.Fprintln(os.Stderr, "DRY RUN: no changes applied. Re-run with --dry-run=false to apply.")
	}
}

func stringsTrim(s string) string {
	// local helper to avoid importing strings in tiny main
	out := make([]rune, 0, len(s))
	start := 0
	end := len(s)
	for start < end && (s[start] == ' ' || s[start] == '\n' || s[start] == '\t' || s[start] == '\r') {
		start++
	}
	for end > start && (s[end-1] == ' ' || s[end-1] == '\n' || s[end-1] == '\t' || s[end-1] == '\r') {
		end--
	}
	for _, r := range s[start:end] {
		out = append(out, r)
	}
	return string(out)
}
