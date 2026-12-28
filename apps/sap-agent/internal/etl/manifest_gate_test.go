package etl

import (
	"context"
	"testing"
	"time"

	"github.com/NasTecSol/nembus-sap-agent/internal/config"
	"github.com/NasTecSol/nembus-sap-agent/internal/transport"
	"github.com/NasTecSol/nembus-sap/contracts"
)

func TestDomainEnabledByManifest_FallbackWhenUnavailable(t *testing.T) {
	// No cloud URL => FetchSyncManifest errors; engine must fall back safely (enabled, not decided).
	e := NewEngine(&config.AgentConfig{}, nil, nil, transport.NewCloudClient(config.CloudConfig{}))
	enabled, decided := e.DomainEnabledByManifest(context.Background(), contracts.DomainProducts, "sap_to_nembus")
	if !enabled || decided {
		t.Fatalf("expected fallback enabled=true decided=false, got enabled=%v decided=%v", enabled, decided)
	}
}

func TestDomainEnabledByManifest_UsesCachedManifest(t *testing.T) {
	e := NewEngine(&config.AgentConfig{}, nil, nil, transport.NewCloudClient(config.CloudConfig{}))
	e.manifestMu.Lock()
	e.cachedManifest = &contracts.SAPAgentSyncManifest{
		SyncScope: []contracts.SAPSyncScope{
			{EntityDomain: "products", Direction: "sap_to_nembus", IsEnabled: true},
			{EntityDomain: "partners", Direction: "disabled", IsEnabled: false},
		},
	}
	e.cachedManifestAt = time.Now()
	e.manifestMu.Unlock()

	enabled, decided := e.DomainEnabledByManifest(context.Background(), contracts.DomainProducts, "sap_to_nembus")
	if !enabled || !decided {
		t.Fatalf("products should be enabled by manifest, got enabled=%v decided=%v", enabled, decided)
	}
	enabled2, decided2 := e.DomainEnabledByManifest(context.Background(), contracts.DomainPartners, "sap_to_nembus")
	if enabled2 || !decided2 {
		t.Fatalf("partners should be disabled by manifest, got enabled=%v decided=%v", enabled2, decided2)
	}
	// Unknown domain falls back (enabled, not decided) per contract.
	enabled3, decided3 := e.DomainEnabledByManifest(context.Background(), contracts.DomainInvoices, "sap_to_nembus")
	if !enabled3 || decided3 {
		t.Fatalf("unknown domain should fall back, got enabled=%v decided=%v", enabled3, decided3)
	}
}

func TestRefreshSyncManifest_FailureKeepsStaleCache(t *testing.T) {
	e := NewEngine(&config.AgentConfig{}, nil, nil, transport.NewCloudClient(config.CloudConfig{}))
	stale := &contracts.SAPAgentSyncManifest{SyncScope: []contracts.SAPSyncScope{{EntityDomain: "products", Direction: "sap_to_nembus", IsEnabled: true}}}
	e.manifestMu.Lock()
	e.cachedManifest = stale
	e.cachedManifestAt = time.Now().Add(-2 * time.Hour) // stale
	e.manifestMu.Unlock()

	// Refresh will fail (no base URL) but getSyncManifest should return stale cache.
	got := e.getSyncManifest(context.Background())
	if got != stale {
		t.Fatalf("expected stale cache to be returned on refresh failure")
	}
}
