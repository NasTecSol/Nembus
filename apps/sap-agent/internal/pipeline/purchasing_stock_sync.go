package pipeline

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"strconv"
	"strings"
	"time"

	"github.com/NasTecSol/nembus-sap-agent/internal/nembus"
	"github.com/NasTecSol/nembus-sap-agent/internal/sap"
)

type PurchasingSAPClient interface {
	FetchBusinessPartners(ctx context.Context, cardType string, updatedSince *time.Time, top, skip int) ([]sap.SAPBusinessPartner, bool, error)
	FetchItems(ctx context.Context, updatedSince *time.Time, top, skip int) ([]sap.SAPItem, bool, error)
	FetchPurchaseOrders(ctx context.Context, updatedSince *time.Time, top, skip int) ([]sap.SAPPurchaseDocument, bool, error)
	PostPurchaseOrder(ctx context.Context, doc *sap.SAPPurchaseDocument) (*sap.SAPPurchaseDocument, error)
	FetchPurchaseDeliveryNotes(ctx context.Context, updatedSince *time.Time, top, skip int) ([]sap.SAPPurchaseDocument, bool, error)
	PostPurchaseDeliveryNote(ctx context.Context, doc *sap.SAPPurchaseDocument) (*sap.SAPPurchaseDocument, error)
}

type PurchasingCloudClient interface {
	UpsertInboundVendors(ctx context.Context, provider string, vendors []nembus.InboundERPVendor) (*nembus.InboundBatchResponse, error)
	UpsertInboundStoreStock(ctx context.Context, provider string, storeID int32, items []nembus.InboundERPStockItem) (*nembus.InboundBatchResponse, error)
	FetchDirtyPurchaseOrders(ctx context.Context, provider string, limit int) ([]nembus.DirtyERPPurchaseOrder, error)
	FetchDirtyGoodsReceipts(ctx context.Context, provider string, limit int) ([]nembus.DirtyERPGoodsReceipt, error)
	UpsertInboundPurchaseOrders(ctx context.Context, provider string, docs []nembus.InboundERPPurchaseOrder) (*nembus.InboundBatchResponse, error)
	UpsertInboundGoodsReceipts(ctx context.Context, provider string, docs []nembus.InboundERPGoodsReceipt) (*nembus.InboundBatchResponse, error)
	UpsertERPSyncState(ctx context.Context, provider string, state nembus.ERPSyncStateUpsert) error
}

type PurchasingStockStats struct {
	VendorsPulled      int
	StockStoresSynced  int
	StockItemsUpserted int
	POsPushed          int
	GRNsPushed         int
	POsPulled          int
	GRNsPulled         int
	Errors             int
}

type PurchasingStockSync struct {
	provider    string
	sapClient   PurchasingSAPClient
	cloudClient PurchasingCloudClient
	dryRun      bool
	logFunc     func(domain, level, msg string)
}

func NewPurchasingStockSync(sapClient PurchasingSAPClient, cloudClient PurchasingCloudClient, dryRun bool) *PurchasingStockSync {
	return &PurchasingStockSync{
		provider:    "sap_b1",
		sapClient:   sapClient,
		cloudClient: cloudClient,
		dryRun:      dryRun,
	}
}

func (p *PurchasingStockSync) SetLogger(fn func(domain, level, msg string)) {
	p.logFunc = fn
}

func (p *PurchasingStockSync) emitLog(domain, level, msg string) {
	if p.logFunc != nil {
		p.logFunc(domain, level, msg)
	}
}

func computeDocHash(parts ...string) string {
	sum := sha256.Sum256([]byte(strings.Join(parts, "|")))
	return hex.EncodeToString(sum[:])
}

// SyncVendorsDownstream pulls SAP B1 Vendors (cSupplier) incrementally into Nembus business_partners.
func (p *PurchasingStockSync) SyncVendorsDownstream(ctx context.Context, cloudCfg *nembus.CloudERPConfig, updatedSince *time.Time) (*PurchasingStockStats, error) {
	stats := &PurchasingStockStats{}
	if cloudCfg == nil || !cloudCfg.IsEnabled || !cloudCfg.AllowsDownstream("vendors") {
		return stats, nil
	}
	const pageSize = 100
	skip := 0
	for {
		bps, hasNext, err := p.sapClient.FetchBusinessPartners(ctx, "cSupplier", updatedSince, pageSize, skip)
		if err != nil {
			stats.Errors++
			return stats, err
		}
		if len(bps) == 0 {
			break
		}
		batch := make([]nembus.InboundERPVendor, 0, len(bps))
		for _, bp := range bps {
			code := strings.TrimSpace(bp.CardCode)
			name := strings.TrimSpace(bp.CardName)
			if code == "" || name == "" {
				continue
			}
			isActive := strings.ToUpper(bp.Frozen) != "TYES" && strings.ToUpper(bp.Valid) != "TNO"
			hash := computeDocHash("vendor", code, name, bp.Currency, fmt.Sprintf("%.2f", bp.CreditLimit), fmt.Sprintf("%t", isActive))
			batch = append(batch, nembus.InboundERPVendor{
				ExternalID:   code,
				Code:         code,
				Name:         name,
				CurrencyCode: strings.TrimSpace(bp.Currency),
				CreditLimit:  bp.CreditLimit,
				IsActive:     isActive,
				PayloadHash:  hash,
			})
		}
		if len(batch) > 0 && !p.dryRun {
			res, err := p.cloudClient.UpsertInboundVendors(ctx, p.provider, batch)
			if err != nil {
				stats.Errors++
				return stats, err
			}
			if res != nil {
				stats.VendorsPulled += res.Upserted
			}
		}
		if !hasNext {
			break
		}
		skip += len(bps)
	}
	return stats, nil
}

// SyncMultiStoreStockDownstream pulls SAP warehouse stock for all enabled stores in cloudCfg
// and upserts each warehouse's stock into its mapped Nembus store_id.
func (p *PurchasingStockSync) SyncMultiStoreStockDownstream(ctx context.Context, cloudCfg *nembus.CloudERPConfig, updatedSince *time.Time) (*PurchasingStockStats, error) {
	stats := &PurchasingStockStats{}
	if cloudCfg == nil || !cloudCfg.IsEnabled || !cloudCfg.AllowsDownstream("stock") {
		return stats, nil
	}
	stores := cloudCfg.EnabledStores()
	if len(stores) == 0 {
		return stats, nil
	}
	whToStore := make(map[string]int32, len(stores))
	for _, sm := range stores {
		if wh := strings.TrimSpace(sm.ExternalWarehouseCode); wh != "" {
			whToStore[wh] = sm.StoreID
		}
	}
	if len(whToStore) == 0 {
		return stats, nil
	}

	perStore := make(map[int32][]nembus.InboundERPStockItem, len(whToStore))
	const pageSize = 100
	skip := 0
	for {
		items, hasNext, err := p.sapClient.FetchItems(ctx, updatedSince, pageSize, skip)
		if err != nil {
			stats.Errors++
			return stats, err
		}
		if len(items) == 0 {
			break
		}
		for _, it := range items {
			sku := strings.TrimSpace(it.ItemCode)
			if sku == "" {
				continue
			}
			for _, wh := range it.ItemWarehouseInfoCollection {
				storeID, ok := whToStore[strings.TrimSpace(wh.WarehouseCode)]
				if !ok {
					continue
				}
				perStore[storeID] = append(perStore[storeID], nembus.InboundERPStockItem{
					SKU:               sku,
					QuantityOnHand:    wh.InStock,
					QuantityAllocated: wh.Committed,
					QuantityOnOrder:   wh.Ordered,
				})
			}
		}
		if !hasNext {
			break
		}
		skip += len(items)
	}

	for storeID, stockItems := range perStore {
		if len(stockItems) == 0 || p.dryRun {
			continue
		}
		res, err := p.cloudClient.UpsertInboundStoreStock(ctx, p.provider, storeID, stockItems)
		if err != nil {
			stats.Errors++
			p.emitLog("stock", "ERROR", fmt.Sprintf("[MultiStoreStock] store=%d upsert failed: %v", storeID, err))
			continue
		}
		stats.StockStoresSynced++
		if res != nil {
			stats.StockItemsUpserted += res.Upserted
		}
	}
	return stats, nil
}

// SyncPurchasingUpstream pushes dirty Nembus Purchase Orders first, then dirty
// Goods Receipt Notes (linking GRPO lines via BaseType=22, BaseEntry, BaseLine when a parent PO exists).
func (p *PurchasingStockSync) SyncPurchasingUpstream(ctx context.Context, cloudCfg *nembus.CloudERPConfig) (*PurchasingStockStats, error) {
	stats := &PurchasingStockStats{}
	if cloudCfg == nil || !cloudCfg.IsEnabled {
		return stats, nil
	}
	if cloudCfg.AllowsUpstream("purchase_orders") {
		if err := p.pushDirtyPOs(ctx, stats); err != nil {
			stats.Errors++
			p.emitLog("purchase_orders", "ERROR", fmt.Sprintf("[PurchasingUpstream] PO sync error: %v", err))
		}
	}
	if cloudCfg.AllowsUpstream("goods_receipts") {
		if err := p.pushDirtyGRNs(ctx, stats); err != nil {
			stats.Errors++
			p.emitLog("goods_receipts", "ERROR", fmt.Sprintf("[PurchasingUpstream] GRN sync error: %v", err))
		}
	}
	return stats, nil
}

func (p *PurchasingStockSync) pushDirtyPOs(ctx context.Context, stats *PurchasingStockStats) error {
	pos, err := p.cloudClient.FetchDirtyPurchaseOrders(ctx, p.provider, 50)
	if err != nil {
		return err
	}
	for _, po := range pos {
		if len(po.Lines) == 0 || strings.TrimSpace(po.VendorCode) == "" {
			continue
		}
		hash := computeDocHash("po", po.PONumber, po.VendorCode, po.PODate, fmt.Sprintf("%.2f", po.TotalAmount), strconv.Itoa(len(po.Lines)))
		if po.ExternalID != "" && po.PayloadHash == hash && po.SyncStatus == "synced" {
			continue
		}
		if p.dryRun {
			continue
		}
		docLines := make([]sap.SAPPurchaseDocumentLine, 0, len(po.Lines))
		for _, l := range po.Lines {
			docLines = append(docLines, sap.SAPPurchaseDocumentLine{
				ItemCode:      strings.TrimSpace(l.ProductSKU),
				Quantity:      l.Quantity,
				Price:         l.UnitPrice,
				WarehouseCode: strings.TrimSpace(po.ExternalWarehouseCode),
			})
		}
		req := &sap.SAPPurchaseDocument{
			CardCode:      strings.TrimSpace(po.VendorCode),
			DocDate:       po.PODate,
			DocDueDate:    po.ExpectedDeliveryDate,
			NumAtCard:     po.PONumber,
			Comments:      fmt.Sprintf("Nembus PO: %s", po.PONumber),
			DocumentLines: docLines,
		}
		if po.ExternalBranchID != nil && *po.ExternalBranchID > 0 {
			bpl := int(*po.ExternalBranchID)
			req.BPLID = &bpl
		}
		created, err := p.sapClient.PostPurchaseOrder(ctx, req)
		entityID := strconv.Itoa(int(po.ID))
		if err != nil {
			stats.Errors++
			_ = p.cloudClient.UpsertERPSyncState(ctx, p.provider, nembus.ERPSyncStateUpsert{
				EntityType:    "purchase_order",
				EntityID:      entityID,
				SyncStatus:    "failed",
				LastDirection: "nembus_to_erp",
				RetryCount:    po.RetryCount + 1,
				LastError:     err.Error(),
			})
			continue
		}
		extID := strconv.Itoa(created.DocEntry)
		_ = p.cloudClient.UpsertERPSyncState(ctx, p.provider, nembus.ERPSyncStateUpsert{
			EntityType:    "purchase_order",
			EntityID:      entityID,
			ExternalID:    extID,
			SyncStatus:    "synced",
			LastDirection: "nembus_to_erp",
			PayloadHash:   hash,
			RetryCount:    0,
		})
		stats.POsPushed++
	}
	return nil
}

func (p *PurchasingStockSync) pushDirtyGRNs(ctx context.Context, stats *PurchasingStockStats) error {
	grns, err := p.cloudClient.FetchDirtyGoodsReceipts(ctx, p.provider, 50)
	if err != nil {
		return err
	}
	baseTypePO := 22
	for _, grn := range grns {
		if len(grn.Items) == 0 || strings.TrimSpace(grn.VendorCode) == "" {
			continue
		}
		// If GRN is linked to a Nembus PO that hasn't synced to SAP yet, wait for next tick.
		if grn.PurchaseOrderID != nil && *grn.PurchaseOrderID > 0 && strings.TrimSpace(grn.ParentPOExternalID) == "" {
			continue
		}
		hash := computeDocHash("grn", grn.GRNNumber, grn.VendorCode, grn.ReceiptDate, strconv.Itoa(len(grn.Items)))
		if grn.ExternalID != "" && grn.PayloadHash == hash && grn.SyncStatus == "synced" {
			continue
		}
		if p.dryRun {
			continue
		}

		var baseEntry *int
		if strings.TrimSpace(grn.ParentPOExternalID) != "" {
			if parsed, err := strconv.Atoi(strings.TrimSpace(grn.ParentPOExternalID)); err == nil && parsed > 0 {
				baseEntry = &parsed
			}
		}

		docLines := make([]sap.SAPPurchaseDocumentLine, 0, len(grn.Items))
		for idx, it := range grn.Items {
			line := sap.SAPPurchaseDocumentLine{
				ItemCode:      strings.TrimSpace(it.ProductSKU),
				Quantity:      it.QuantityReceived,
				Price:         it.UnitCost,
				WarehouseCode: strings.TrimSpace(grn.ExternalWarehouseCode),
			}
			if baseEntry != nil {
				lineNum := int(it.POLineNumber)
				if lineNum < 0 {
					lineNum = idx
				}
				bt := baseTypePO
				be := *baseEntry
				bl := lineNum
				line.BaseType = &bt
				line.BaseEntry = &be
				line.BaseLine = &bl
			}
			docLines = append(docLines, line)
		}

		req := &sap.SAPPurchaseDocument{
			CardCode:      strings.TrimSpace(grn.VendorCode),
			DocDate:       grn.ReceiptDate,
			NumAtCard:     grn.GRNNumber,
			Comments:      fmt.Sprintf("Nembus GRN: %s", grn.GRNNumber),
			DocumentLines: docLines,
		}
		if grn.ExternalBranchID != nil && *grn.ExternalBranchID > 0 {
			bpl := int(*grn.ExternalBranchID)
			req.BPLID = &bpl
		}
		created, err := p.sapClient.PostPurchaseDeliveryNote(ctx, req)
		entityID := strconv.Itoa(int(grn.ID))
		if err != nil {
			stats.Errors++
			_ = p.cloudClient.UpsertERPSyncState(ctx, p.provider, nembus.ERPSyncStateUpsert{
				EntityType:    "goods_receipt",
				EntityID:      entityID,
				SyncStatus:    "failed",
				LastDirection: "nembus_to_erp",
				RetryCount:    grn.RetryCount + 1,
				LastError:     err.Error(),
			})
			continue
		}
		extID := strconv.Itoa(created.DocEntry)
		_ = p.cloudClient.UpsertERPSyncState(ctx, p.provider, nembus.ERPSyncStateUpsert{
			EntityType:    "goods_receipt",
			EntityID:      entityID,
			ExternalID:    extID,
			SyncStatus:    "synced",
			LastDirection: "nembus_to_erp",
			PayloadHash:   hash,
			RetryCount:    0,
		})
		stats.GRNsPushed++
	}
	return nil
}

// SyncPurchasingDownstream pulls SAP-created PurchaseOrders and PurchaseDeliveryNotes (GRPOs)
// incrementally into Nembus, mapping SAP WarehouseCode to Nembus store_id.
func (p *PurchasingStockSync) SyncPurchasingDownstream(ctx context.Context, cloudCfg *nembus.CloudERPConfig, updatedSince *time.Time) (*PurchasingStockStats, error) {
	stats := &PurchasingStockStats{}
	if cloudCfg == nil || !cloudCfg.IsEnabled {
		return stats, nil
	}
	stores := cloudCfg.EnabledStores()
	if len(stores) == 0 {
		return stats, nil
	}
	whToStore := make(map[string]int32, len(stores))
	defaultStoreID := stores[0].StoreID
	for _, sm := range stores {
		if wh := strings.TrimSpace(sm.ExternalWarehouseCode); wh != "" {
			whToStore[wh] = sm.StoreID
		}
	}
	resolveStore := func(lines []sap.SAPPurchaseDocumentLine) int32 {
		for _, l := range lines {
			if sid, ok := whToStore[strings.TrimSpace(l.WarehouseCode)]; ok {
				return sid
			}
		}
		return defaultStoreID
	}

	if cloudCfg.AllowsDownstream("purchase_orders") {
		docs, _, err := p.sapClient.FetchPurchaseOrders(ctx, updatedSince, 50, 0)
		if err != nil {
			stats.Errors++
		} else if len(docs) > 0 && !p.dryRun {
			inbound := make([]nembus.InboundERPPurchaseOrder, 0, len(docs))
			for _, d := range docs {
				poNum := strings.TrimSpace(d.NumAtCard)
				if poNum == "" {
					poNum = fmt.Sprintf("SAP-PO-%d", d.DocNum)
				}
				lines := make([]nembus.InboundERPPurchaseLine, 0, len(d.DocumentLines))
				for _, l := range d.DocumentLines {
					lines = append(lines, nembus.InboundERPPurchaseLine{
						SKU: l.ItemCode, Quantity: l.Quantity, UnitPrice: l.Price, LineNumber: int32(l.LineNum),
					})
				}
				inbound = append(inbound, nembus.InboundERPPurchaseOrder{
					ExternalID:           strconv.Itoa(d.DocEntry),
					PONumber:             poNum,
					VendorCode:           d.CardCode,
					StoreID:              resolveStore(d.DocumentLines),
					PODate:               d.DocDate,
					ExpectedDeliveryDate: d.DocDueDate,
					Status:               "approved",
					TotalAmount:          d.DocTotal,
					PayloadHash:          computeDocHash("po", strconv.Itoa(d.DocEntry), d.CardCode, d.DocDate, fmt.Sprintf("%.2f", d.DocTotal)),
					Lines:                lines,
				})
			}
			if res, err := p.cloudClient.UpsertInboundPurchaseOrders(ctx, p.provider, inbound); err != nil {
				stats.Errors++
			} else if res != nil {
				stats.POsPulled += res.Upserted
			}
		}
	}

	if cloudCfg.AllowsDownstream("goods_receipts") {
		docs, _, err := p.sapClient.FetchPurchaseDeliveryNotes(ctx, updatedSince, 50, 0)
		if err != nil {
			stats.Errors++
		} else if len(docs) > 0 && !p.dryRun {
			inbound := make([]nembus.InboundERPGoodsReceipt, 0, len(docs))
			for _, d := range docs {
				grnNum := strings.TrimSpace(d.NumAtCard)
				if grnNum == "" {
					grnNum = fmt.Sprintf("SAP-GRN-%d", d.DocNum)
				}
				parentPO := ""
				items := make([]nembus.InboundERPPurchaseLine, 0, len(d.DocumentLines))
				for _, l := range d.DocumentLines {
					if parentPO == "" && l.BaseEntry != nil && *l.BaseEntry > 0 {
						parentPO = strconv.Itoa(*l.BaseEntry)
					}
					items = append(items, nembus.InboundERPPurchaseLine{
						SKU: l.ItemCode, Quantity: l.Quantity, UnitPrice: l.Price, LineNumber: int32(l.LineNum),
					})
				}
				inbound = append(inbound, nembus.InboundERPGoodsReceipt{
					ExternalID:         strconv.Itoa(d.DocEntry),
					GRNNumber:          grnNum,
					ParentPOExternalID: parentPO,
					VendorCode:         d.CardCode,
					StoreID:            resolveStore(d.DocumentLines),
					ReceiptDate:        d.DocDate,
					DeliveryNoteNumber: d.NumAtCard,
					Status:             "posted",
					PayloadHash:        computeDocHash("grn", strconv.Itoa(d.DocEntry), d.CardCode, d.DocDate, strconv.Itoa(len(items))),
					Items:              items,
				})
			}
			if res, err := p.cloudClient.UpsertInboundGoodsReceipts(ctx, p.provider, inbound); err != nil {
				stats.Errors++
			} else if res != nil {
				stats.GRNsPulled += res.Upserted
			}
		}
	}

	return stats, nil
}
