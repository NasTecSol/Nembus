package usecase

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strconv"
	"time"

	"github.com/NasTecSol/nembus-core/repository"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgtype"
)

// ShortageItemInfo records line-item deficit details between Nembus checkout and SAP inventory.
type ShortageItemInfo struct {
	ProductID   int32   `json:"product_id"`
	ProductSKU  string  `json:"product_sku"`
	ProductName string  `json:"product_name"`
	Quantity    float64 `json:"quantity"`
	SAPOnHand   float64 `json:"sap_on_hand"`
}

// SAPInvoiceStockPayload carries held invoice information for stock review.
type SAPInvoiceStockPayload struct {
	TrackedOversale   bool               `json:"tracked_oversale,omitempty"`
	TransactionID     uuid.UUID          `json:"transaction_id,omitempty"`
	TransactionNumber string             `json:"transaction_number,omitempty"`
	SalesOrderID      string             `json:"sales_order_id,omitempty"`
	OrderNumber       string             `json:"order_number,omitempty"`
	StoreID           int32              `json:"store_id"`
	WarehouseCode     string             `json:"warehouse_code"`
	TotalAmount       float64            `json:"total_amount"`
	ShortageItems     []ShortageItemInfo `json:"shortage_items"`
	Reason            string             `json:"reason,omitempty"`
}

// SAPInvoicePoster defines the interface for triggering an SAP AR Invoice post.
type SAPInvoicePoster interface {
	PostHeldInvoiceToSAP(ctx context.Context, transactionID uuid.UUID, force bool) (docEntry int, docNum int, err error)
}

// SAPInvoiceStockAccommodator handles governance decisions for stock-held invoices.
type SAPInvoiceStockAccommodator struct {
	poster SAPInvoicePoster
}

func NewSAPInvoiceStockAccommodator(poster ...SAPInvoicePoster) *SAPInvoiceStockAccommodator {
	var p SAPInvoicePoster
	if len(poster) > 0 {
		p = poster[0]
	}
	return &SAPInvoiceStockAccommodator{poster: p}
}

func (a *SAPInvoiceStockAccommodator) SetPoster(p SAPInvoicePoster) {
	a.poster = p
}

func (a *SAPInvoiceStockAccommodator) Accommodate(ctx context.Context, repo *repository.Queries, req repository.ApprovalRequest, reviewerID int32) error {
	return a.accommodate(ctx, repo, req, &reviewerID)
}

// accommodateSystem uses the same domain action without attributing it to a user.
func (a *SAPInvoiceStockAccommodator) accommodateSystem(ctx context.Context, repo *repository.Queries, req repository.ApprovalRequest) error {
	return a.accommodate(ctx, repo, req, nil)
}

func (a *SAPInvoiceStockAccommodator) accommodate(ctx context.Context, repo *repository.Queries, req repository.ApprovalRequest, reviewerID *int32) error {
	if repo == nil {
		return errors.New("repository is not configured")
	}
	var payload SAPInvoiceStockPayload
	if err := json.Unmarshal(req.Payload, &payload); err != nil {
		return fmt.Errorf("invalid sap invoice stock payload: %w", err)
	}
	if payload.TrackedOversale {
		policy, err := repo.GetApprovalPolicy(ctx, repository.GetApprovalPolicyParams{
			OrganizationID: req.OrganizationID, Domain: "sap_invoice", Action: "stock_hold",
		})
		if err != nil || !policy.IsEnabled || !policy.RequiresApproval {
			return errors.New("SAP stock hold approval policy is unavailable; tracked sale must remain held")
		}
	}

	for _, item := range payload.ShortageItems {
		if item.SAPOnHand < item.Quantity {
			return fmt.Errorf(
				"cannot approve: SKU %s still has low stock in SAP (on hand: %.2f, required: %.2f); restock in SAP first",
				item.ProductSKU, item.SAPOnHand, item.Quantity,
			)
		}
	}

	if payload.SalesOrderID != "" {
		return a.accommodateSalesOrder(ctx, repo, payload, reviewerID)
	}

	if payload.TransactionID == uuid.Nil {
		return errors.New("transaction_id or sales_order_id is required in payload")
	}

	if a.poster != nil && !payload.TrackedOversale {
		docEntry, docNum, err := a.poster.PostHeldInvoiceToSAP(ctx, payload.TransactionID, false)
		if err != nil {
			return fmt.Errorf("failed posting held invoice to SAP: %w", err)
		}
		meta := map[string]any{
			"sap_doc_entry":  docEntry,
			"sap_doc_num":    docNum,
			"sap_sync_state": "synced",
			"sap_posted_at":  time.Now().Format(time.RFC3339),
		}
		setSAPApprovalActor(meta, reviewerID)
		rawMeta, _ := json.Marshal(meta)
		return repo.UpdatePosTransactionMetadata(ctx, repository.UpdatePosTransactionMetadataParams{
			ID:       payload.TransactionID,
			Metadata: rawMeta,
		})
	} else {
		meta := map[string]any{
			"sap_sync_state": "approved_pending_upload",
			"approved_at":    time.Now().Format(time.RFC3339),
		}
		setSAPApprovalActor(meta, reviewerID)
		rawMeta, _ := json.Marshal(meta)
		return repo.PatchPosTransactionMetadata(ctx, repository.PatchPosTransactionMetadataParams{
			ID:      payload.TransactionID,
			Column2: rawMeta,
		})
	}
	return nil
}

func setSAPApprovalActor(meta map[string]any, reviewerID *int32) {
	if reviewerID != nil {
		meta["approved_by"] = *reviewerID
	} else {
		meta["approval_origin"] = "system"
	}
}

func (a *SAPInvoiceStockAccommodator) accommodateSalesOrder(ctx context.Context, repo *repository.Queries, payload SAPInvoiceStockPayload, reviewerID *int32) error {
	orderID, err := uuid.Parse(payload.SalesOrderID)
	if err != nil {
		return fmt.Errorf("invalid sales_order_id: %w", err)
	}
	meta := map[string]any{
		"sap_sync_state": "approved_pending_upload",
		"approved_at":    time.Now().Format(time.RFC3339),
	}
	setSAPApprovalActor(meta, reviewerID)
	rawMeta, _ := json.Marshal(meta)
	return repo.PatchSalesOrderV2Metadata(ctx, repository.PatchSalesOrderV2MetadataParams{
		ID:      orderID,
		Column2: rawMeta,
	})
}

func (a *SAPInvoiceStockAccommodator) allowAdjustmentForce(ctx context.Context, repo *repository.Queries, orgID int32) bool {
	policy, err := repo.GetApprovalPolicy(ctx, repository.GetApprovalPolicyParams{
		OrganizationID: orgID,
		Domain:         "sap_invoice",
		Action:         "stock_hold",
	})
	if err != nil || !policy.IsEnabled {
		return false
	}
	var rules map[string]any
	if len(policy.Rules) == 0 || json.Unmarshal(policy.Rules, &rules) != nil {
		return false
	}
	v, _ := ruleBool(rules, "allow_adjustment_force")
	return v
}

func (a *SAPInvoiceStockAccommodator) Reject(ctx context.Context, repo *repository.Queries, req repository.ApprovalRequest, notes string) error {
	if repo == nil {
		return errors.New("repository is not configured")
	}
	var payload SAPInvoiceStockPayload
	if err := json.Unmarshal(req.Payload, &payload); err != nil {
		return fmt.Errorf("invalid sap invoice stock payload: %w", err)
	}

	allowForce := !payload.TrackedOversale && a.allowAdjustmentForce(ctx, repo, req.OrganizationID)

	if payload.SalesOrderID != "" {
		orderID, err := uuid.Parse(payload.SalesOrderID)
		if err != nil {
			return fmt.Errorf("invalid sales_order_id: %w", err)
		}
		syncState := "rejected"
		if allowForce {
			syncState = "adjustment_created_pending_force"
		}
		meta := map[string]any{
			"sap_sync_state": syncState,
			"rejected_notes": notes,
			"rejected_at":    time.Now().Format(time.RFC3339),
		}
		rawMeta, _ := json.Marshal(meta)
		return repo.PatchSalesOrderV2Metadata(ctx, repository.PatchSalesOrderV2MetadataParams{
			ID:      orderID,
			Column2: rawMeta,
		})
	}

	if payload.TransactionID == uuid.Nil {
		return errors.New("transaction_id is required in payload")
	}

	if !allowForce {
		meta := map[string]any{
			"sap_sync_state": "rejected",
			"rejected_notes": notes,
			"rejected_at":    time.Now().Format(time.RFC3339),
		}
		rawMeta, _ := json.Marshal(meta)
		_ = repo.PatchPosTransactionMetadata(ctx, repository.PatchPosTransactionMetadataParams{
			ID:      payload.TransactionID,
			Column2: rawMeta,
		})
		return nil
	}

	for _, item := range payload.ShortageItems {
		if item.ProductID > 0 {
			qtyNumeric := pgtype.Numeric{}
			_ = qtyNumeric.Scan(fmt.Sprintf("%.3f", item.Quantity))

			meta := map[string]any{
				"reason":           "SAP stock hold rejected: physical inventory adjustment",
				"transaction_id":   payload.TransactionID,
				"notes":            notes,
				"sap_shortage_qty": item.Quantity - item.SAPOnHand,
			}
			metaBytes, _ := json.Marshal(meta)

			var storeID pgtype.Int4
			if payload.StoreID > 0 {
				storeID = pgtype.Int4{Int32: payload.StoreID, Valid: true}
			}

			_, _ = repo.CreateStockMovement(ctx, repository.CreateStockMovementParams{
				MovementType:  "adjustment",
				ReferenceType: pgtype.Text{String: "approval_rejection", Valid: true},
				ReferenceID:   pgtype.Text{String: strconv.FormatInt(req.ID, 10), Valid: true},
				ProductID:     item.ProductID,
				FromStoreID:   storeID,
				Quantity:      qtyNumeric,
				Metadata:      metaBytes,
			})
		}
	}

	if a.poster != nil {
		docEntry, docNum, err := a.poster.PostHeldInvoiceToSAP(ctx, payload.TransactionID, true)
		if err == nil {
			meta := map[string]any{
				"sap_doc_entry":  docEntry,
				"sap_doc_num":    docNum,
				"sap_sync_state": "force_synced_after_adjustment",
				"rejected_notes": notes,
				"sap_posted_at":  time.Now().Format(time.RFC3339),
			}
			rawMeta, _ := json.Marshal(meta)
			_ = repo.UpdatePosTransactionMetadata(ctx, repository.UpdatePosTransactionMetadataParams{
				ID:       payload.TransactionID,
				Metadata: rawMeta,
			})
			return nil
		}
	}

	meta := map[string]any{
		"sap_sync_state": "adjustment_created_pending_force",
		"rejected_notes": notes,
		"adjusted_at":    time.Now().Format(time.RFC3339),
	}
	rawMeta, _ := json.Marshal(meta)
	_ = repo.PatchPosTransactionMetadata(ctx, repository.PatchPosTransactionMetadataParams{
		ID:      payload.TransactionID,
		Column2: rawMeta,
	})
	return nil
}
