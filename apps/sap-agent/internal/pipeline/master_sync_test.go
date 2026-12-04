package pipeline

import (
	"context"
	"testing"
	"time"

	"github.com/NasTecSol/nembus-sap-agent/internal/nembus"
	"github.com/NasTecSol/nembus-sap-agent/internal/sap"
	"github.com/google/uuid"
)

type fakeMasterSAP struct {
	createdItems     []*sap.SAPItemUpsertRequest
	updatedItems     []string
	createdBPs       []*sap.SAPBusinessPartner
	updatedBPs       []string
	downstreamBPs    []sap.SAPBusinessPartner
}

func (f *fakeMasterSAP) CreateItem(_ context.Context, req *sap.SAPItemUpsertRequest) (*sap.SAPItem, error) {
	f.createdItems = append(f.createdItems, req)
	return &sap.SAPItem{ItemCode: req.ItemCode, ItemName: req.ItemName}, nil
}

func (f *fakeMasterSAP) UpdateItem(_ context.Context, itemCode string, _ *sap.SAPItemUpsertRequest) error {
	f.updatedItems = append(f.updatedItems, itemCode)
	return nil
}

func (f *fakeMasterSAP) FetchBusinessPartners(_ context.Context, _ string, _ *time.Time, _, skip int) ([]sap.SAPBusinessPartner, bool, error) {
	if skip > 0 {
		return nil, false, nil
	}
	return f.downstreamBPs, false, nil
}

func (f *fakeMasterSAP) CreateBusinessPartner(_ context.Context, bp *sap.SAPBusinessPartner) (*sap.SAPBusinessPartner, error) {
	f.createdBPs = append(f.createdBPs, bp)
	return &sap.SAPBusinessPartner{CardCode: "SAP-" + bp.CardCode, CardName: bp.CardName}, nil
}

func (f *fakeMasterSAP) UpdateBusinessPartner(_ context.Context, cardCode string, _ *sap.SAPBusinessPartner) error {
	f.updatedBPs = append(f.updatedBPs, cardCode)
	return nil
}

type fakeMasterCloud struct {
	dirtyProducts  []nembus.DirtyERPProduct
	dirtyCustomers []nembus.DirtyERPCustomer
	singleCustomer *nembus.DirtyERPCustomer
	syncStates     []nembus.ERPSyncStateUpsert
	inboundBatches [][]nembus.InboundERPCustomer
}

func (f *fakeMasterCloud) FetchDirtyProducts(_ context.Context, _ string, _ int) ([]nembus.DirtyERPProduct, error) {
	return f.dirtyProducts, nil
}

func (f *fakeMasterCloud) FetchDirtyCustomers(_ context.Context, _ string, _ int) ([]nembus.DirtyERPCustomer, error) {
	return f.dirtyCustomers, nil
}

func (f *fakeMasterCloud) FetchCustomerForERPPush(_ context.Context, _, _ string) (*nembus.DirtyERPCustomer, error) {
	return f.singleCustomer, nil
}

func (f *fakeMasterCloud) UpsertERPSyncState(_ context.Context, _ string, state nembus.ERPSyncStateUpsert) error {
	f.syncStates = append(f.syncStates, state)
	return nil
}

func (f *fakeMasterCloud) UpsertInboundCustomers(_ context.Context, _ string, customers []nembus.InboundERPCustomer) (*nembus.InboundCustomersResponse, error) {
	f.inboundBatches = append(f.inboundBatches, customers)
	return &nembus.InboundCustomersResponse{Upserted: len(customers)}, nil
}

func TestMasterSync_EchoLoopPreventionAndPush(t *testing.T) {
	newProd := nembus.DirtyERPProduct{
		ID: 10, SKU: "SKU-NEW-1", Name: "New Coffee", IsActive: true, IsSellable: true, TrackInventory: true, SyncStatus: "pending_push",
	}
	unchangedProd := nembus.DirtyERPProduct{
		ID: 11, SKU: "SKU-SAME-1", Name: "Same Coffee", IsActive: true, IsSellable: true, TrackInventory: true, ExternalID: "SKU-SAME-1", SyncStatus: "synced",
	}
	unchangedProd.PayloadHash = ComputeProductPayloadHash(unchangedProd)

	custID := uuid.New()
	newCust := nembus.DirtyERPCustomer{
		ID: custID.String(), CustomerCode: "C-100", Name: "Acme Corp", Phone: "0500000001", IsActive: true, SyncStatus: "pending_push",
	}

	fakeSAP := &fakeMasterSAP{}
	fakeCloud := &fakeMasterCloud{
		dirtyProducts:  []nembus.DirtyERPProduct{newProd, unchangedProd},
		dirtyCustomers: []nembus.DirtyERPCustomer{newCust},
	}

	cloudCfg := &nembus.CloudERPConfig{
		IsEnabled: true,
		DomainPolicies: map[string]nembus.CloudERPDomainPolicy{
			"products":  {Domain: "products", Direction: "bidirectional"},
			"customers": {Domain: "customers", Direction: "bidirectional"},
		},
	}

	ms := NewMasterSync(fakeSAP, fakeCloud, false)
	stats, err := ms.SyncMasterUpstream(context.Background(), cloudCfg)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if stats.ProductsPushed != 1 || stats.ProductsSkipped != 1 {
		t.Fatalf("expected 1 pushed & 1 skipped product, got %+v", stats)
	}
	if stats.CustomersPushed != 1 {
		t.Fatalf("expected 1 pushed customer, got %+v", stats)
	}
	if len(fakeSAP.createdItems) != 1 || fakeSAP.createdItems[0].ItemCode != "SKU-NEW-1" {
		t.Fatalf("expected CreateItem for SKU-NEW-1, got %+v", fakeSAP.createdItems)
	}
	if len(fakeCloud.syncStates) != 2 {
		t.Fatalf("expected 2 sync state callbacks, got %d", len(fakeCloud.syncStates))
	}
	if fakeCloud.syncStates[1].ExternalID != "SAP-C-100" || fakeCloud.syncStates[1].SyncStatus != "synced" {
		t.Fatalf("expected confirmed SAP CardCode SAP-C-100, got %+v", fakeCloud.syncStates[1])
	}
}

func TestMasterSync_EnsureCustomerSyncedToSAPAndDownstream(t *testing.T) {
	custID := uuid.New()
	fakeSAP := &fakeMasterSAP{
		downstreamBPs: []sap.SAPBusinessPartner{
			{CardCode: "C2000", CardName: "Riyadh Cafe", Phone1: "0551112222", Valid: "tYES", Frozen: "tNO"},
		},
	}
	fakeCloud := &fakeMasterCloud{
		singleCustomer: &nembus.DirtyERPCustomer{
			ID: custID.String(), CustomerCode: "POS-CUST-9", Name: "Walkin VIP", IsActive: true, SyncStatus: "pending_push",
		},
	}

	ms := NewMasterSync(fakeSAP, fakeCloud, false)
	cardCode, err := ms.EnsureCustomerSyncedToSAP(context.Background(), custID)
	if err != nil {
		t.Fatalf("EnsureCustomerSyncedToSAP error: %v", err)
	}
	if cardCode != "SAP-POS-CUST-9" {
		t.Fatalf("expected SAP-POS-CUST-9, got %s", cardCode)
	}

	cloudCfg := &nembus.CloudERPConfig{
		IsEnabled: true,
		DomainPolicies: map[string]nembus.CloudERPDomainPolicy{
			"customers": {Domain: "customers", Direction: "bidirectional"},
		},
	}
	dsStats, err := ms.SyncCustomersDownstream(context.Background(), cloudCfg, nil)
	if err != nil {
		t.Fatalf("SyncCustomersDownstream error: %v", err)
	}
	if dsStats.CustomersPulled != 1 || len(fakeCloud.inboundBatches) != 1 || fakeCloud.inboundBatches[0][0].PayloadHash == "" {
		t.Fatalf("unexpected downstream customer stats/batch: %+v %+v", dsStats, fakeCloud.inboundBatches)
	}
}
