package pipeline

import (
	"context"
	"testing"
	"time"

	"github.com/NasTecSol/nembus-sap-agent/internal/nembus"
	"github.com/NasTecSol/nembus-sap-agent/internal/sap"
)

type fakePurchasingSAP struct {
	vendors     []sap.SAPBusinessPartner
	items       []sap.SAPItem
	postedPOs   []*sap.SAPPurchaseDocument
	postedGRNs  []*sap.SAPPurchaseDocument
	sapPOs      []sap.SAPPurchaseDocument
	sapGRPOs    []sap.SAPPurchaseDocument
}

func (f *fakePurchasingSAP) FetchBusinessPartners(_ context.Context, _ string, _ *time.Time, _, skip int) ([]sap.SAPBusinessPartner, bool, error) {
	if skip > 0 {
		return nil, false, nil
	}
	return f.vendors, false, nil
}

func (f *fakePurchasingSAP) FetchItems(_ context.Context, _ *time.Time, _, skip int) ([]sap.SAPItem, bool, error) {
	if skip > 0 {
		return nil, false, nil
	}
	return f.items, false, nil
}

func (f *fakePurchasingSAP) FetchPurchaseOrders(_ context.Context, _ *time.Time, _, _ int) ([]sap.SAPPurchaseDocument, bool, error) {
	return f.sapPOs, false, nil
}

func (f *fakePurchasingSAP) PostPurchaseOrder(_ context.Context, doc *sap.SAPPurchaseDocument) (*sap.SAPPurchaseDocument, error) {
	f.postedPOs = append(f.postedPOs, doc)
	return &sap.SAPPurchaseDocument{DocEntry: 5001, DocNum: 9001}, nil
}

func (f *fakePurchasingSAP) FetchPurchaseDeliveryNotes(_ context.Context, _ *time.Time, _, _ int) ([]sap.SAPPurchaseDocument, bool, error) {
	return f.sapGRPOs, false, nil
}

func (f *fakePurchasingSAP) PostPurchaseDeliveryNote(_ context.Context, doc *sap.SAPPurchaseDocument) (*sap.SAPPurchaseDocument, error) {
	f.postedGRNs = append(f.postedGRNs, doc)
	return &sap.SAPPurchaseDocument{DocEntry: 6001, DocNum: 9101}, nil
}

type fakePurchasingCloud struct {
	vendorsUpserted int
	stockByStore    map[int32][]nembus.InboundERPStockItem
	dirtyPOs        []nembus.DirtyERPPurchaseOrder
	dirtyGRNs       []nembus.DirtyERPGoodsReceipt
	syncStates      []nembus.ERPSyncStateUpsert
	inboundPOs      []nembus.InboundERPPurchaseOrder
	inboundGRNs     []nembus.InboundERPGoodsReceipt
}

func (f *fakePurchasingCloud) UpsertInboundVendors(_ context.Context, _ string, vendors []nembus.InboundERPVendor) (*nembus.InboundBatchResponse, error) {
	f.vendorsUpserted += len(vendors)
	return &nembus.InboundBatchResponse{Upserted: len(vendors)}, nil
}

func (f *fakePurchasingCloud) UpsertInboundStoreStock(_ context.Context, _ string, storeID int32, items []nembus.InboundERPStockItem) (*nembus.InboundBatchResponse, error) {
	if f.stockByStore == nil {
		f.stockByStore = make(map[int32][]nembus.InboundERPStockItem)
	}
	f.stockByStore[storeID] = append(f.stockByStore[storeID], items...)
	return &nembus.InboundBatchResponse{Upserted: len(items)}, nil
}

func (f *fakePurchasingCloud) FetchDirtyPurchaseOrders(_ context.Context, _ string, _ int) ([]nembus.DirtyERPPurchaseOrder, error) {
	return f.dirtyPOs, nil
}

func (f *fakePurchasingCloud) FetchDirtyGoodsReceipts(_ context.Context, _ string, _ int) ([]nembus.DirtyERPGoodsReceipt, error) {
	return f.dirtyGRNs, nil
}

func (f *fakePurchasingCloud) UpsertInboundPurchaseOrders(_ context.Context, _ string, docs []nembus.InboundERPPurchaseOrder) (*nembus.InboundBatchResponse, error) {
	f.inboundPOs = append(f.inboundPOs, docs...)
	return &nembus.InboundBatchResponse{Upserted: len(docs)}, nil
}

func (f *fakePurchasingCloud) UpsertInboundGoodsReceipts(_ context.Context, _ string, docs []nembus.InboundERPGoodsReceipt) (*nembus.InboundBatchResponse, error) {
	f.inboundGRNs = append(f.inboundGRNs, docs...)
	return &nembus.InboundBatchResponse{Upserted: len(docs)}, nil
}

func (f *fakePurchasingCloud) UpsertERPSyncState(_ context.Context, _ string, state nembus.ERPSyncStateUpsert) error {
	f.syncStates = append(f.syncStates, state)
	return nil
}

func TestPurchasingStockSync_MultiStoreStockAndPOGRNLinking(t *testing.T) {
	poID := int32(42)
	fakeSAP := &fakePurchasingSAP{
		vendors: []sap.SAPBusinessPartner{
			{CardCode: "V100", CardName: "Roastery Supply", Currency: "SAR", Valid: "tYES", Frozen: "tNO"},
		},
		items: []sap.SAPItem{
			{
				ItemCode: "SKU-1",
				ItemWarehouseInfoCollection: []sap.SAPWarehouseInfo{
					{WarehouseCode: "WH-RUH", InStock: 25, Committed: 5, Ordered: 10},
					{WarehouseCode: "WH-JED", InStock: 12, Committed: 0, Ordered: 4},
					{WarehouseCode: "WH-UNMAPPED", InStock: 99},
				},
			},
		},
		sapPOs: []sap.SAPPurchaseDocument{
			{DocEntry: 7001, DocNum: 7001, CardCode: "V100", DocDate: "2026-12-04", DocTotal: 500, DocumentLines: []sap.SAPPurchaseDocumentLine{
				{LineNum: 0, ItemCode: "SKU-1", Quantity: 10, Price: 50, WarehouseCode: "WH-JED"},
			}},
		},
	}

	fakeCloud := &fakePurchasingCloud{
		dirtyPOs: []nembus.DirtyERPPurchaseOrder{
			{
				ID: poID, PONumber: "PO-2026-001", StoreID: 1, PODate: "2026-12-04", VendorCode: "V100",
				ExternalWarehouseCode: "WH-RUH", SyncStatus: "pending_push",
				Lines: []nembus.DirtyERPPurchaseOrderLine{{ProductSKU: "SKU-1", Quantity: 10, UnitPrice: 45, LineNumber: 0}},
			},
		},
		dirtyGRNs: []nembus.DirtyERPGoodsReceipt{
			{
				ID: 88, GRNNumber: "GRN-2026-001", PurchaseOrderID: &poID, StoreID: 1, ReceiptDate: "2026-12-04",
				VendorCode: "V100", ExternalWarehouseCode: "WH-RUH", ParentPOExternalID: "5001", SyncStatus: "pending_push",
				Items: []nembus.DirtyERPGoodsReceiptItem{{ProductSKU: "SKU-1", QuantityReceived: 10, UnitCost: 45, POLineNumber: 0}},
			},
		},
	}

	cloudCfg := &nembus.CloudERPConfig{
		IsEnabled: true,
		StoreMappings: []nembus.CloudERPStoreMapping{
			{StoreID: 1, IsSyncEnabled: true, ExternalWarehouseCode: "WH-RUH"},
			{StoreID: 2, IsSyncEnabled: true, ExternalWarehouseCode: "WH-JED"},
		},
		DomainPolicies: map[string]nembus.CloudERPDomainPolicy{
			"vendors":         {Domain: "vendors", Direction: "erp_to_nembus"},
			"stock":           {Domain: "stock", Direction: "erp_to_nembus"},
			"purchase_orders": {Domain: "purchase_orders", Direction: "bidirectional"},
			"goods_receipts":  {Domain: "goods_receipts", Direction: "bidirectional"},
		},
	}

	ps := NewPurchasingStockSync(fakeSAP, fakeCloud, false)

	// 1. Vendors downstream
	vStats, err := ps.SyncVendorsDownstream(context.Background(), cloudCfg, nil)
	if err != nil || vStats.VendorsPulled != 1 {
		t.Fatalf("expected 1 vendor pulled, got %+v err=%v", vStats, err)
	}

	// 2. Multi-store warehouse stock
	sStats, err := ps.SyncMultiStoreStockDownstream(context.Background(), cloudCfg, nil)
	if err != nil || sStats.StockStoresSynced != 2 || len(fakeCloud.stockByStore[1]) != 1 || len(fakeCloud.stockByStore[2]) != 1 {
		t.Fatalf("expected 2 stores synced with 1 item each, got stats=%+v map=%+v err=%v", sStats, fakeCloud.stockByStore, err)
	}

	// 3. Upstream PO + GRN with BaseType=22, BaseEntry=5001, BaseLine=0
	uStats, err := ps.SyncPurchasingUpstream(context.Background(), cloudCfg)
	if err != nil || uStats.POsPushed != 1 || uStats.GRNsPushed != 1 {
		t.Fatalf("expected 1 PO & 1 GRN pushed, got %+v err=%v", uStats, err)
	}
	if len(fakeSAP.postedGRNs) != 1 || fakeSAP.postedGRNs[0].DocumentLines[0].BaseType == nil || *fakeSAP.postedGRNs[0].DocumentLines[0].BaseType != 22 || *fakeSAP.postedGRNs[0].DocumentLines[0].BaseEntry != 5001 {
		t.Fatalf("expected GRPO linked to PO BaseType=22 BaseEntry=5001, got %+v", fakeSAP.postedGRNs)
	}

	// 4. Downstream PO mapped to StoreID=2 via WH-JED
	dStats, err := ps.SyncPurchasingDownstream(context.Background(), cloudCfg, nil)
	if err != nil || dStats.POsPulled != 1 || fakeCloud.inboundPOs[0].StoreID != 2 {
		t.Fatalf("expected 1 inbound PO mapped to store 2, got stats=%+v docs=%+v err=%v", dStats, fakeCloud.inboundPOs, err)
	}
}
