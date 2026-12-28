package contracts

import "testing"

func TestIsDomainEnabled_NilManifestFallback(t *testing.T) {
	var m *SAPAgentSyncManifest
	enabled, decided := m.IsDomainEnabled(DomainProducts, "sap_to_nembus")
	if !enabled || decided {
		t.Fatalf("nil manifest should fallback enabled=true decided=false, got enabled=%v decided=%v", enabled, decided)
	}
}

func TestIsDomainEnabled_EmptyScopeFallback(t *testing.T) {
	m := &SAPAgentSyncManifest{}
	enabled, decided := m.IsDomainEnabled(DomainProducts, "sap_to_nembus")
	if !enabled || decided {
		t.Fatalf("empty scope should fallback enabled=true decided=false, got enabled=%v decided=%v", enabled, decided)
	}
}

func TestIsDomainEnabled_DisabledDomain(t *testing.T) {
	m := &SAPAgentSyncManifest{SyncScope: []SAPSyncScope{{EntityDomain: "products", Direction: "sap_to_nembus", IsEnabled: false}}}
	enabled, decided := m.IsDomainEnabled(DomainProducts, "sap_to_nembus")
	if enabled || !decided {
		t.Fatalf("disabled domain should be blocked, got enabled=%v decided=%v", enabled, decided)
	}
}

func TestIsDomainEnabled_DirectionMismatch(t *testing.T) {
	m := &SAPAgentSyncManifest{SyncScope: []SAPSyncScope{{EntityDomain: "products", Direction: "nembus_to_sap", IsEnabled: true}}}
	enabled, decided := m.IsDomainEnabled(DomainProducts, "sap_to_nembus")
	if enabled || !decided {
		t.Fatalf("direction mismatch should block downstream, got enabled=%v decided=%v", enabled, decided)
	}
	enabled2, decided2 := m.IsDomainEnabled(DomainProducts, "nembus_to_sap")
	if !enabled2 || !decided2 {
		t.Fatalf("upstream should be enabled, got enabled=%v decided=%v", enabled2, decided2)
	}
}

func TestIsDomainEnabled_Bidirectional(t *testing.T) {
	m := &SAPAgentSyncManifest{SyncScope: []SAPSyncScope{{EntityDomain: "products", Direction: "bidirectional", IsEnabled: true}}}
	down, d1 := m.IsDomainEnabled(DomainProducts, "sap_to_nembus")
	up, d2 := m.IsDomainEnabled(DomainProducts, "nembus_to_sap")
	if !down || !d1 || !up || !d2 {
		t.Fatalf("bidirectional should enable both, down=%v/%v up=%v/%v", down, d1, up, d2)
	}
}

func TestIsDomainEnabled_NormalizesDomainName(t *testing.T) {
	m := &SAPAgentSyncManifest{SyncScope: []SAPSyncScope{{EntityDomain: "goods_receipt_notes", Direction: "sap_to_nembus", IsEnabled: true}}}
	enabled, decided := m.IsDomainEnabled(DomainType("goods_receipts"), "sap_to_nembus")
	if !enabled || !decided {
		t.Fatalf("legacy domain name should normalize, got enabled=%v decided=%v", enabled, decided)
	}
}
