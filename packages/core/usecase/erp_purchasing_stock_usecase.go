package usecase

import (
	"context"
	"encoding/json"
	"fmt"
	"strconv"
	"strings"
	"time"

	"github.com/NasTecSol/nembus-core/repository"
	"github.com/jackc/pgx/v5/pgtype"
)

type InboundERPVendorInput struct {
	ExternalID   string         `json:"external_id" binding:"required"`
	Code         string         `json:"code"`
	Name         string         `json:"name" binding:"required"`
	TaxID        string         `json:"tax_id,omitempty"`
	CurrencyCode string         `json:"currency_code,omitempty"`
	CreditLimit  float64        `json:"credit_limit"`
	IsActive     bool           `json:"is_active"`
	PayloadHash  string         `json:"payload_hash,omitempty"`
	Metadata     map[string]any `json:"metadata,omitempty"`
}

type InboundERPStockItemInput struct {
	SKU               string  `json:"sku" binding:"required"`
	QuantityOnHand    float64 `json:"quantity_on_hand"`
	QuantityAllocated float64 `json:"quantity_allocated"`
	QuantityOnOrder   float64 `json:"quantity_on_order"`
}

type DirtyERPPurchaseOrderLineDTO struct {
	ID         int32   `json:"id"`
	ProductID  int32   `json:"product_id"`
	ProductSKU string  `json:"product_sku"`
	ProductName string `json:"product_name"`
	Quantity   float64 `json:"quantity"`
	UnitPrice  float64 `json:"unit_price"`
	LineNumber int32   `json:"line_number"`
}

type DirtyERPPurchaseOrderDTO struct {
	ID                    int32                          `json:"id"`
	OrganizationID        int32                          `json:"organization_id"`
	PONumber              string                         `json:"po_number"`
	StoreID               int32                          `json:"store_id"`
	PODate                string                         `json:"po_date"`
	ExpectedDeliveryDate  string                         `json:"expected_delivery_date,omitempty"`
	Status                string                         `json:"status"`
	TotalAmount           float64                        `json:"total_amount"`
	VendorCode            string                         `json:"vendor_code"`
	VendorName            string                         `json:"vendor_name"`
	ExternalWarehouseCode string                         `json:"external_warehouse_code,omitempty"`
	ExternalBranchID      *int32                         `json:"external_branch_id,omitempty"`
	ExternalID            string                         `json:"external_id,omitempty"`
	SyncStatus            string                         `json:"sync_status"`
	PayloadHash           string                         `json:"payload_hash,omitempty"`
	RetryCount            int32                          `json:"retry_count"`
	Lines                 []DirtyERPPurchaseOrderLineDTO `json:"lines"`
}

type DirtyERPGoodsReceiptItemDTO struct {
	ID                  int32   `json:"id"`
	PurchaseOrderLineID *int32  `json:"purchase_order_line_id,omitempty"`
	ProductID           int32   `json:"product_id"`
	ProductSKU          string  `json:"product_sku"`
	ProductName         string  `json:"product_name"`
	QuantityReceived    float64 `json:"quantity_received"`
	UnitCost            float64 `json:"unit_cost"`
	POLineNumber        int32   `json:"po_line_number"`
}

type DirtyERPGoodsReceiptDTO struct {
	ID                    int32                         `json:"id"`
	OrganizationID        int32                         `json:"organization_id"`
	GRNNumber             string                        `json:"grn_number"`
	PurchaseOrderID       *int32                        `json:"purchase_order_id,omitempty"`
	StoreID               int32                         `json:"store_id"`
	ReceiptDate           string                        `json:"receipt_date"`
	DeliveryNoteNumber    string                        `json:"delivery_note_number,omitempty"`
	Status                string                        `json:"status"`
	VendorCode            string                        `json:"vendor_code"`
	VendorName            string                        `json:"vendor_name"`
	ExternalWarehouseCode string                        `json:"external_warehouse_code,omitempty"`
	ExternalBranchID      *int32                        `json:"external_branch_id,omitempty"`
	ParentPOExternalID    string                        `json:"parent_po_external_id,omitempty"`
	ExternalID            string                        `json:"external_id,omitempty"`
	SyncStatus            string                        `json:"sync_status"`
	PayloadHash           string                        `json:"payload_hash,omitempty"`
	RetryCount            int32                         `json:"retry_count"`
	Items                 []DirtyERPGoodsReceiptItemDTO `json:"items"`
}

type InboundERPPurchaseLineInput struct {
	SKU        string  `json:"sku" binding:"required"`
	Quantity   float64 `json:"quantity"`
	UnitPrice  float64 `json:"unit_price"`
	LineNumber int32   `json:"line_number"`
}

type InboundERPPurchaseOrderInput struct {
	ExternalID           string                        `json:"external_id" binding:"required"`
	PONumber             string                        `json:"po_number" binding:"required"`
	VendorCode           string                        `json:"vendor_code" binding:"required"`
	StoreID              int32                         `json:"store_id" binding:"required"`
	PODate               string                        `json:"po_date"`
	ExpectedDeliveryDate string                        `json:"expected_delivery_date,omitempty"`
	Status               string                        `json:"status"`
	TotalAmount          float64                       `json:"total_amount"`
	PayloadHash          string                        `json:"payload_hash,omitempty"`
	Lines                []InboundERPPurchaseLineInput `json:"lines"`
}

type InboundERPGoodsReceiptInput struct {
	ExternalID         string                        `json:"external_id" binding:"required"`
	GRNNumber          string                        `json:"grn_number" binding:"required"`
	ParentPOExternalID string                        `json:"parent_po_external_id,omitempty"`
	VendorCode         string                        `json:"vendor_code" binding:"required"`
	StoreID            int32                         `json:"store_id" binding:"required"`
	ReceiptDate        string                        `json:"receipt_date"`
	DeliveryNoteNumber string                        `json:"delivery_note_number,omitempty"`
	Status             string                        `json:"status"`
	PayloadHash        string                        `json:"payload_hash,omitempty"`
	Items              []InboundERPPurchaseLineInput `json:"items"`
}

type InboundBatchResult struct {
	Upserted int `json:"upserted"`
	Skipped  int `json:"skipped"`
}

func erpFloatToNumeric4(v float64) pgtype.Numeric {
	var n pgtype.Numeric
	_ = n.Scan(fmt.Sprintf("%.4f", v))
	return n
}

func erpFloatToNumeric3(v float64) pgtype.Numeric {
	var n pgtype.Numeric
	_ = n.Scan(fmt.Sprintf("%.3f", v))
	return n
}

func parseDateOrToday(raw string) pgtype.Date {
	t, err := time.Parse("2006-01-02", strings.TrimSpace(raw))
	if err != nil {
		t = time.Now().UTC()
	}
	return pgtype.Date{Time: t, Valid: true}
}

func (uc *ERPIntegrationUseCase) UpsertInboundVendors(ctx context.Context, repo *repository.Queries, orgID int32, provider string, items []InboundERPVendorInput) (*InboundBatchResult, error) {
	if orgID <= 0 {
		orgID = 1
	}
	integ, err := uc.ensureIntegration(ctx, repo, orgID, provider)
	if err != nil {
		return nil, err
	}
	res := &InboundBatchResult{}
	nowTS := pgtype.Timestamp{Time: time.Now().UTC(), Valid: true}

	for _, item := range items {
		extID := strings.TrimSpace(item.ExternalID)
		if extID == "" || strings.TrimSpace(item.Name) == "" {
			res.Skipped++
			continue
		}
		if item.PayloadHash != "" {
			if existing, err := repo.GetERPEntitySyncStateByExternalID(ctx, repository.GetERPEntitySyncStateByExternalIDParams{
				ErpIntegrationID: integ.ID,
				EntityType:       "vendor",
				ExternalID:       pgtype.Text{String: extID, Valid: true},
			}); err == nil && existing.PayloadHash.String == item.PayloadHash && existing.SyncStatus == "synced" {
				res.Skipped++
				continue
			}
		}
		code := strings.TrimSpace(item.Code)
		if code == "" {
			code = extID
		}
		meta := map[string]any{"sap_card_code": extID, "erp_provider": integ.Provider}
		for k, v := range item.Metadata {
			meta[k] = v
		}
		metaBytes, _ := json.Marshal(meta)

		bp, err := repo.UpsertVendorFromERP(ctx, repository.UpsertVendorFromERPParams{
			OrganizationID: orgID,
			Code:           code,
			Name:           strings.TrimSpace(item.Name),
			Column4:        strings.TrimSpace(item.TaxID),
			Column5:        strings.TrimSpace(item.CurrencyCode),
			CreditLimit:    erpFloatToNumeric(item.CreditLimit),
			IsActive:       pgtype.Bool{Bool: item.IsActive, Valid: true},
			Metadata:       metaBytes,
		})
		if err != nil {
			return res, fmt.Errorf("upsert inbound vendor %s: %w", extID, err)
		}
		_, _ = repo.UpsertERPEntitySyncState(ctx, repository.UpsertERPEntitySyncStateParams{
			ErpIntegrationID: integ.ID,
			EntityType:       "vendor",
			EntityID:         strconv.Itoa(int(bp.ID)),
			ExternalID:       pgtype.Text{String: extID, Valid: true},
			SyncStatus:       "synced",
			LastDirection:    pgtype.Text{String: "erp_to_nembus", Valid: true},
			PayloadHash:      optText(item.PayloadHash),
			LastSyncedAt:     nowTS,
			RetryCount:       0,
		})
		res.Upserted++
	}
	return res, nil
}

func (uc *ERPIntegrationUseCase) UpsertInboundStoreStock(ctx context.Context, repo *repository.Queries, orgID int32, storeID int32, items []InboundERPStockItemInput) (*InboundBatchResult, error) {
	if orgID <= 0 {
		orgID = 1
	}
	if storeID <= 0 {
		return nil, fmt.Errorf("store_id must be positive")
	}
	res := &InboundBatchResult{}
	for _, item := range items {
		sku := strings.TrimSpace(item.SKU)
		if sku == "" {
			res.Skipped++
			continue
		}
		prodID, err := repo.GetProductIDBySKUForERP(ctx, repository.GetProductIDBySKUForERPParams{
			OrganizationID: orgID,
			Sku:            sku,
		})
		if err != nil {
			res.Skipped++
			continue
		}
		if err := repo.UpsertStoreInventoryStockFromERP(ctx, repository.UpsertStoreInventoryStockFromERPParams{
			ProductID:         prodID,
			StoreID:           storeID,
			QuantityOnHand:    erpFloatToNumeric3(item.QuantityOnHand),
			QuantityAllocated: erpFloatToNumeric3(item.QuantityAllocated),
			QuantityOnOrder:   erpFloatToNumeric3(item.QuantityOnOrder),
		}); err != nil {
			return res, fmt.Errorf("upsert stock sku=%s store=%d: %w", sku, storeID, err)
		}
		res.Upserted++
	}
	return res, nil
}

func (uc *ERPIntegrationUseCase) ListDirtyPurchaseOrders(ctx context.Context, repo *repository.Queries, orgID int32, provider string, limit int32) ([]DirtyERPPurchaseOrderDTO, error) {
	if orgID <= 0 {
		orgID = 1
	}
	if limit <= 0 || limit > 200 {
		limit = 50
	}
	integ, err := uc.ensureIntegration(ctx, repo, orgID, provider)
	if err != nil {
		return nil, err
	}
	rows, err := repo.ListDirtyPurchaseOrdersForERP(ctx, repository.ListDirtyPurchaseOrdersForERPParams{
		ErpIntegrationID: integ.ID,
		OrganizationID:   orgID,
		Limit:            limit,
	})
	if err != nil {
		return nil, fmt.Errorf("list dirty purchase orders: %w", err)
	}
	out := make([]DirtyERPPurchaseOrderDTO, 0, len(rows))
	for _, r := range rows {
		dto := DirtyERPPurchaseOrderDTO{
			ID:                    r.ID,
			OrganizationID:        r.OrganizationID,
			PONumber:              r.PoNumber,
			StoreID:               r.StoreID,
			Status:                r.Status,
			TotalAmount:           erpNumericToFloat(r.TotalAmount),
			VendorCode:            r.VendorCode,
			VendorName:            r.VendorName,
			ExternalWarehouseCode: r.ExternalWarehouseCode,
			ExternalID:            r.ExternalID,
			SyncStatus:            r.SyncStatus,
			PayloadHash:           r.PayloadHash,
			RetryCount:            r.RetryCount,
		}
		if r.PoDate.Valid {
			dto.PODate = r.PoDate.Time.Format("2006-01-02")
		}
		if r.ExpectedDeliveryDate.Valid {
			dto.ExpectedDeliveryDate = r.ExpectedDeliveryDate.Time.Format("2006-01-02")
		}
		if r.ExternalBranchID.Valid {
			v := r.ExternalBranchID.Int32
			dto.ExternalBranchID = &v
		}
		lines, err := repo.ListPurchaseOrderLinesForERP(ctx, r.ID)
		if err == nil {
			for _, l := range lines {
				dto.Lines = append(dto.Lines, DirtyERPPurchaseOrderLineDTO{
					ID:          l.ID,
					ProductID:   l.ProductID,
					ProductSKU:  l.ProductSku,
					ProductName: l.ProductName,
					Quantity:    erpNumericToFloat(l.Quantity),
					UnitPrice:   erpNumericToFloat(l.UnitPrice),
					LineNumber:  l.LineNumber,
				})
			}
		}
		out = append(out, dto)
	}
	return out, nil
}

func (uc *ERPIntegrationUseCase) ListDirtyGoodsReceipts(ctx context.Context, repo *repository.Queries, orgID int32, provider string, limit int32) ([]DirtyERPGoodsReceiptDTO, error) {
	if orgID <= 0 {
		orgID = 1
	}
	if limit <= 0 || limit > 200 {
		limit = 50
	}
	integ, err := uc.ensureIntegration(ctx, repo, orgID, provider)
	if err != nil {
		return nil, err
	}
	rows, err := repo.ListDirtyGoodsReceiptsForERP(ctx, repository.ListDirtyGoodsReceiptsForERPParams{
		ErpIntegrationID: integ.ID,
		OrganizationID:   orgID,
		Limit:            limit,
	})
	if err != nil {
		return nil, fmt.Errorf("list dirty goods receipts: %w", err)
	}
	out := make([]DirtyERPGoodsReceiptDTO, 0, len(rows))
	for _, r := range rows {
		dto := DirtyERPGoodsReceiptDTO{
			ID:                    r.ID,
			OrganizationID:        r.OrganizationID,
			GRNNumber:             r.GrnNumber,
			StoreID:               r.StoreID,
			DeliveryNoteNumber:    r.DeliveryNoteNumber,
			Status:                r.Status,
			VendorCode:            r.VendorCode,
			VendorName:            r.VendorName,
			ExternalWarehouseCode: r.ExternalWarehouseCode,
			ParentPOExternalID:    r.ParentPoExternalID,
			ExternalID:            r.ExternalID,
			SyncStatus:            r.SyncStatus,
			PayloadHash:           r.PayloadHash,
			RetryCount:            r.RetryCount,
		}
		if r.PurchaseOrderID.Valid {
			v := r.PurchaseOrderID.Int32
			dto.PurchaseOrderID = &v
		}
		if r.ReceiptDate.Valid {
			dto.ReceiptDate = r.ReceiptDate.Time.Format("2006-01-02")
		}
		if r.ExternalBranchID.Valid {
			v := r.ExternalBranchID.Int32
			dto.ExternalBranchID = &v
		}
		items, err := repo.ListGoodsReceiptItemsForERP(ctx, r.ID)
		if err == nil {
			for _, it := range items {
				itemDTO := DirtyERPGoodsReceiptItemDTO{
					ID:               it.ID,
					ProductID:        it.ProductID,
					ProductSKU:       it.ProductSku,
					ProductName:      it.ProductName,
					QuantityReceived: erpNumericToFloat(it.QuantityReceived),
					UnitCost:         erpNumericToFloat(it.UnitCost),
					POLineNumber:     it.PoLineNumber,
				}
				if it.PurchaseOrderLineID.Valid {
					v := it.PurchaseOrderLineID.Int32
					itemDTO.PurchaseOrderLineID = &v
				}
				dto.Items = append(dto.Items, itemDTO)
			}
		}
		out = append(out, dto)
	}
	return out, nil
}

func (uc *ERPIntegrationUseCase) UpsertInboundPurchaseOrders(ctx context.Context, repo *repository.Queries, orgID int32, provider string, docs []InboundERPPurchaseOrderInput) (*InboundBatchResult, error) {
	if orgID <= 0 {
		orgID = 1
	}
	integ, err := uc.ensureIntegration(ctx, repo, orgID, provider)
	if err != nil {
		return nil, err
	}
	res := &InboundBatchResult{}
	nowTS := pgtype.Timestamp{Time: time.Now().UTC(), Valid: true}

	for _, doc := range docs {
		extID := strings.TrimSpace(doc.ExternalID)
		if extID == "" || strings.TrimSpace(doc.PONumber) == "" || doc.StoreID <= 0 {
			res.Skipped++
			continue
		}
		if existing, err := repo.GetERPEntitySyncStateByExternalID(ctx, repository.GetERPEntitySyncStateByExternalIDParams{
			ErpIntegrationID: integ.ID,
			EntityType:       "purchase_order",
			ExternalID:       pgtype.Text{String: extID, Valid: true},
		}); err == nil && existing.SyncStatus == "synced" && (doc.PayloadHash == "" || existing.PayloadHash.String == doc.PayloadHash) {
			res.Skipped++
			continue
		}

		partnerID, err := repo.GetBusinessPartnerIDByCodeForERP(ctx, strings.TrimSpace(doc.VendorCode))
		if err != nil {
			res.Skipped++
			continue
		}
		status := strings.TrimSpace(doc.Status)
		if status == "" {
			status = "approved"
		}
		metaBytes, _ := json.Marshal(map[string]any{"erp_provider": integ.Provider, "sap_doc_entry": extID})
		var expDate pgtype.Date
		if strings.TrimSpace(doc.ExpectedDeliveryDate) != "" {
			expDate = parseDateOrToday(doc.ExpectedDeliveryDate)
		}

		po, err := repo.UpsertPurchaseOrderFromERP(ctx, repository.UpsertPurchaseOrderFromERPParams{
			OrganizationID:       orgID,
			PoNumber:             strings.TrimSpace(doc.PONumber),
			PartnerID:            partnerID,
			StoreID:              doc.StoreID,
			PoDate:               parseDateOrToday(doc.PODate),
			ExpectedDeliveryDate: expDate,
			Status:               pgtype.Text{String: status, Valid: true},
			Subtotal:             erpFloatToNumeric(doc.TotalAmount),
			TotalAmount:          erpFloatToNumeric(doc.TotalAmount),
			Metadata:             metaBytes,
		})
		if err != nil {
			return res, fmt.Errorf("upsert inbound PO %s: %w", doc.PONumber, err)
		}
		_ = repo.DeletePurchaseOrderLinesForERP(ctx, po.ID)
		for idx, l := range doc.Lines {
			prodID, pErr := repo.GetProductIDBySKUForERP(ctx, repository.GetProductIDBySKUForERPParams{
				OrganizationID: orgID,
				Sku:            strings.TrimSpace(l.SKU),
			})
			if pErr != nil {
				continue
			}
			lineSub := l.Quantity * l.UnitPrice
			lineNum := l.LineNumber
			if lineNum <= 0 {
				lineNum = int32(idx)
			}
			_ = repo.InsertPurchaseOrderLineFromERP(ctx, repository.InsertPurchaseOrderLineFromERPParams{
				PurchaseOrderID: po.ID,
				ProductID:       prodID,
				Quantity:        erpFloatToNumeric3(l.Quantity),
				UnitPrice:       erpFloatToNumeric4(l.UnitPrice),
				Subtotal:        erpFloatToNumeric(lineSub),
				LineTotal:       erpFloatToNumeric(lineSub),
				LineNumber:      pgtype.Int4{Int32: lineNum, Valid: true},
			})
		}
		_, _ = repo.UpsertERPEntitySyncState(ctx, repository.UpsertERPEntitySyncStateParams{
			ErpIntegrationID: integ.ID,
			EntityType:       "purchase_order",
			EntityID:         strconv.Itoa(int(po.ID)),
			ExternalID:       pgtype.Text{String: extID, Valid: true},
			SyncStatus:       "synced",
			LastDirection:    pgtype.Text{String: "erp_to_nembus", Valid: true},
			PayloadHash:      optText(doc.PayloadHash),
			LastSyncedAt:     nowTS,
			RetryCount:       0,
		})
		res.Upserted++
	}
	return res, nil
}

func (uc *ERPIntegrationUseCase) UpsertInboundGoodsReceipts(ctx context.Context, repo *repository.Queries, orgID int32, provider string, docs []InboundERPGoodsReceiptInput) (*InboundBatchResult, error) {
	if orgID <= 0 {
		orgID = 1
	}
	integ, err := uc.ensureIntegration(ctx, repo, orgID, provider)
	if err != nil {
		return nil, err
	}
	res := &InboundBatchResult{}
	nowTS := pgtype.Timestamp{Time: time.Now().UTC(), Valid: true}

	for _, doc := range docs {
		extID := strings.TrimSpace(doc.ExternalID)
		if extID == "" || strings.TrimSpace(doc.GRNNumber) == "" || doc.StoreID <= 0 {
			res.Skipped++
			continue
		}
		if existing, err := repo.GetERPEntitySyncStateByExternalID(ctx, repository.GetERPEntitySyncStateByExternalIDParams{
			ErpIntegrationID: integ.ID,
			EntityType:       "goods_receipt",
			ExternalID:       pgtype.Text{String: extID, Valid: true},
		}); err == nil && existing.SyncStatus == "synced" && (doc.PayloadHash == "" || existing.PayloadHash.String == doc.PayloadHash) {
			res.Skipped++
			continue
		}

		partnerID, err := repo.GetBusinessPartnerIDByCodeForERP(ctx, strings.TrimSpace(doc.VendorCode))
		if err != nil {
			res.Skipped++
			continue
		}
		var poID pgtype.Int4
		if strings.TrimSpace(doc.ParentPOExternalID) != "" {
			if poState, err := repo.GetERPEntitySyncStateByExternalID(ctx, repository.GetERPEntitySyncStateByExternalIDParams{
				ErpIntegrationID: integ.ID,
				EntityType:       "purchase_order",
				ExternalID:       pgtype.Text{String: strings.TrimSpace(doc.ParentPOExternalID), Valid: true},
			}); err == nil {
				if parsedPOID, pErr := strconv.Atoi(poState.EntityID); pErr == nil && parsedPOID > 0 {
					poID = pgtype.Int4{Int32: int32(parsedPOID), Valid: true}
				}
			}
		}

		receiptTS := pgtype.Timestamp{Time: parseDateOrToday(doc.ReceiptDate).Time, Valid: true}
		status := strings.TrimSpace(doc.Status)
		if status == "" {
			status = "posted"
		}
		metaBytes, _ := json.Marshal(map[string]any{"erp_provider": integ.Provider, "sap_doc_entry": extID})

		grn, err := repo.UpsertGoodsReceiptFromERP(ctx, repository.UpsertGoodsReceiptFromERPParams{
			OrganizationID:     orgID,
			GrnNumber:          strings.TrimSpace(doc.GRNNumber),
			PurchaseOrderID:    poID,
			PartnersID:         partnerID,
			StoreID:            doc.StoreID,
			ReceiptDate:        receiptTS,
			DeliveryNoteNumber: optText(doc.DeliveryNoteNumber),
			Status:             pgtype.Text{String: status, Valid: true},
			Metadata:           metaBytes,
		})
		if err != nil {
			return res, fmt.Errorf("upsert inbound GRN %s: %w", doc.GRNNumber, err)
		}
		_ = repo.DeleteGoodsReceiptItemsForERP(ctx, grn.ID)
		for _, it := range doc.Items {
			prodID, pErr := repo.GetProductIDBySKUForERP(ctx, repository.GetProductIDBySKUForERPParams{
				OrganizationID: orgID,
				Sku:            strings.TrimSpace(it.SKU),
			})
			if pErr != nil {
				continue
			}
			_ = repo.InsertGoodsReceiptItemFromERP(ctx, repository.InsertGoodsReceiptItemFromERPParams{
				GrnID:            grn.ID,
				ProductID:        prodID,
				QuantityReceived: erpFloatToNumeric3(it.Quantity),
				UnitCost:         erpFloatToNumeric4(it.UnitPrice),
			})
		}
		_, _ = repo.UpsertERPEntitySyncState(ctx, repository.UpsertERPEntitySyncStateParams{
			ErpIntegrationID: integ.ID,
			EntityType:       "goods_receipt",
			EntityID:         strconv.Itoa(int(grn.ID)),
			ExternalID:       pgtype.Text{String: extID, Valid: true},
			SyncStatus:       "synced",
			LastDirection:    pgtype.Text{String: "erp_to_nembus", Valid: true},
			PayloadHash:      optText(doc.PayloadHash),
			LastSyncedAt:     nowTS,
			RetryCount:       0,
		})
		res.Upserted++
	}
	return res, nil
}
