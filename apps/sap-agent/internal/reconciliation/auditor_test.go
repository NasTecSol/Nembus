package reconciliation

import (
	"context"
	"path/filepath"
	"testing"

	"github.com/NasTecSol/nembus-sap-agent/internal/db"
)

func TestReconcileSkipsWithoutCompletedFullMigrationBaseline(t *testing.T) {
	store, err := db.NewSQLiteStore(filepath.Join(t.TempDir(), "agent.db"))
	if err != nil {
		t.Fatalf("NewSQLiteStore: %v", err)
	}
	defer store.Close()

	report, err := NewAuditEngine(nil, nil, store).Reconcile(context.Background(), "", 1)
	if err != nil {
		t.Fatalf("Reconcile: %v", err)
	}
	if report.AuditSummary != "Audit skipped: no completed full-migration baseline is available." {
		t.Fatalf("unexpected summary: %q", report.AuditSummary)
	}
	if report.FailedDomains != 0 {
		t.Fatalf("missing baseline must not be reported as mismatched: failed=%d", report.FailedDomains)
	}
	if len(report.Domains) == 0 {
		t.Fatal("expected baseline-status domain entries")
	}
	for _, domain := range report.Domains {
		if domain.Status != "SKIPPED" {
			t.Fatalf("domain %s status=%s, want SKIPPED", domain.Domain, domain.Status)
		}
	}
}
