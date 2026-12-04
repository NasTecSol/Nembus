package server

import (
	"testing"

	legacyconfig "github.com/NasTecSol/nembus-sap-agent/config"
	"github.com/NasTecSol/nembus-sap-agent/internal/nembus"
	"github.com/NasTecSol/nembus-sap/contracts"
)

func TestFilterDownstreamDomainsByCloudPolicy(t *testing.T) {
	cloudCfg := &nembus.CloudERPConfig{
		IsEnabled: true,
		DomainPolicies: map[string]nembus.CloudERPDomainPolicy{
			"products":    {Domain: "products", Direction: "bidirectional"},
			"price_lists": {Domain: "price_lists", Direction: "disabled"},
			"stock":       {Domain: "stock", Direction: "nembus_to_erp"},
		},
	}
	got := filterDownstreamDomainsByCloudPolicy([]contracts.DomainType{
		contracts.DomainProducts,
		contracts.DomainPriceLists,
		contracts.DomainInventory,
	}, cloudCfg)
	if len(got) != 1 || got[0] != contracts.DomainProducts {
		t.Fatalf("expected only DomainProducts to pass downstream policy, got %+v", got)
	}
}

func TestApplyStoreMappingToPipeConfig(t *testing.T) {
	base := &legacyconfig.Config{
		NembusStoreID:          1,
		NembusDefaultWarehouse: "01",
		NembusPriceListID:      1,
	}
	branchID := int32(4)
	invSeries := int32(91)
	sm := nembus.CloudERPStoreMapping{
		StoreID:                   2,
		ExternalWarehouseCode:     "WH-RYD-02",
		ExternalBranchID:          &branchID,
		DefaultCustomerCode:       "C-WALKIN-2",
		DefaultSalesPriceListCode: "PL-3",
		InvoiceSeries:             &invSeries,
		CashAccount:               "111002",
	}
	got := applyStoreMappingToPipeConfig(base, sm)
	if got.NembusStoreID != 2 || got.NembusDefaultWarehouse != "WH-RYD-02" || got.SAPBranchID != 4 || got.NembusDefaultCustomer != "C-WALKIN-2" || got.NembusPriceListID != 3 || got.SAPInvoiceSeries != 91 || got.SAPCashAccount != "111002" {
		t.Fatalf("unexpected store-mapped pipeConfig: %+v", got)
	}
	// Base config must remain untouched
	if base.NembusStoreID != 1 || base.NembusDefaultWarehouse != "01" {
		t.Fatalf("base config was mutated: %+v", base)
	}
}
