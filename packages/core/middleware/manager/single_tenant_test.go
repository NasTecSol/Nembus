package manager

import (
	"context"
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"
)

func TestSingleTenantManagerBypassesMasterRepo(t *testing.T) {
	sentinel := &pgxpool.Pool{}

	t.Run("pinned slug returns single pool and rejects mismatch", func(t *testing.T) {
		mgr := NewSingleTenantManager(sentinel, "acme")
		pool, err := mgr.GetPool(context.Background(), "acme")
		if err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		if pool != sentinel {
			t.Fatalf("expected sentinel pool, got %p", pool)
		}

		// Case-insensitive match
		pool, err = mgr.GetPool(context.Background(), "ACME")
		if err != nil || pool != sentinel {
			t.Fatalf("expected case-insensitive match, got pool=%p err=%v", pool, err)
		}

		if _, err := mgr.GetPool(context.Background(), "other"); err == nil {
			t.Fatalf("expected error for mismatched tenant slug")
		}
	})

	t.Run("wildcard slug accepts any tenant without masterRepo", func(t *testing.T) {
		mgr := NewSingleTenantManager(sentinel, "")
		pool, err := mgr.GetPool(context.Background(), "any-tenant")
		if err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		if pool != sentinel {
			t.Fatalf("expected sentinel pool, got %p", pool)
		}
	})

	t.Run("nil pool returns error", func(t *testing.T) {
		mgr := NewSingleTenantManager(nil, "acme")
		if _, err := mgr.GetPool(context.Background(), "acme"); err == nil {
			t.Fatalf("expected error when single-tenant pool is nil")
		}
	})
}
