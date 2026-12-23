package usecase

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"math"
	"strconv"
	"strings"

	"github.com/NasTecSol/nembus-core/repository"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
)

func stockHoldAutoApproveEnabled(policy repository.ApprovalPolicy) bool {
	if policy.Domain != "sap_invoice" || policy.Action != "stock_hold" || !policy.IsEnabled || !policy.RequiresApproval {
		return false
	}
	var rules map[string]any
	if json.Unmarshal(policy.Rules, &rules) != nil {
		return false
	}
	enabled, _ := ruleBool(rules, "auto_approve")
	return enabled
}

// reviewPendingStockHolds runs only after the inventory batch has committed.
// A later sync for the store retries requests whose actions failed.
func (uc *SAPMigrationUseCase) reviewPendingStockHolds(ctx context.Context, orgID int32, storeID int64, storeCode string) {
	rows, err := uc.pool.Query(ctx, `
		SELECT id FROM approval_requests
		WHERE organization_id = $1 AND domain = 'sap_invoice' AND action = 'stock_hold'
		  AND status = 'pending' AND payload->>'store_id' = $2
		ORDER BY id`, orgID, strconv.FormatInt(storeID, 10))
	if err != nil {
		log.Printf("[SAPStockHold] list org=%d store=%d: %v", orgID, storeID, err)
		return
	}
	var ids []int64
	for rows.Next() {
		var id int64
		if err = rows.Scan(&id); err != nil {
			break
		}
		ids = append(ids, id)
	}
	if err == nil {
		err = rows.Err()
	}
	rows.Close()
	if err != nil {
		log.Printf("[SAPStockHold] read org=%d store=%d: %v", orgID, storeID, err)
		return
	}
	for _, id := range ids {
		actionFailed, err := uc.reviewStockHold(ctx, orgID, storeID, storeCode, id)
		if err == nil {
			continue
		}
		log.Printf("[SAPStockHold] org=%d request=%d: %v", orgID, id, err)
		if actionFailed {
			_, logErr := repository.New(uc.pool).CreateApprovalRequestLog(ctx, repository.CreateApprovalRequestLogParams{
				ApprovalRequestID: id, Action: "auto_approve_failed",
				Notes:    pgtype.Text{String: err.Error(), Valid: true},
				Metadata: json.RawMessage(`{"origin":"system","trigger":"sap_inventory_sync"}`),
			})
			if logErr != nil {
				log.Printf("[SAPStockHold] log failure request=%d: %v", id, logErr)
			}
		}
	}
}

func (uc *SAPMigrationUseCase) reviewStockHold(ctx context.Context, orgID int32, storeID int64, storeCode string, id int64) (bool, error) {
	tx, err := uc.pool.Begin(ctx)
	if err != nil {
		return false, err
	}
	defer tx.Rollback(ctx)

	// Manual decisions claim the same row. Skip rows already being processed.
	var lockedID int64
	err = tx.QueryRow(ctx, `SELECT id FROM approval_requests
		WHERE id = $1 AND organization_id = $2 AND domain = 'sap_invoice'
		  AND action = 'stock_hold' AND status = 'pending' AND payload->>'store_id' = $3
		FOR UPDATE SKIP LOCKED`, id, orgID, strconv.FormatInt(storeID, 10)).Scan(&lockedID)
	if errors.Is(err, pgx.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	repo := repository.New(tx)
	req, err := repo.GetApprovalRequest(ctx, repository.GetApprovalRequestParams{ID: id, OrganizationID: orgID})
	if err != nil {
		return false, err
	}
	var payload SAPInvoiceStockPayload
	if json.Unmarshal(req.Payload, &payload) != nil || payload.StoreID != int32(storeID) || len(payload.ShortageItems) == 0 {
		return false, nil
	}
	// The inventory importer resolves SAP warehouse codes through stores.code.
	// Do not apply stock from a different warehouse or an unmapped hold.
	if strings.TrimSpace(payload.WarehouseCode) == "" || !strings.EqualFold(strings.TrimSpace(payload.WarehouseCode), strings.TrimSpace(storeCode)) {
		return false, nil
	}
	enough := stockHoldHasEnough(payload.ShortageItems)
	// Lock the policy while deciding so a concurrent policy change cannot race the action.
	var policyID int32
	err = tx.QueryRow(ctx, `SELECT id FROM approval_policies WHERE organization_id = $1
		AND domain = 'sap_invoice' AND action = 'stock_hold' FOR SHARE`, orgID).Scan(&policyID)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return false, err
	}
	if err == nil && enough {
		policy, policyErr := repo.GetApprovalPolicy(ctx, repository.GetApprovalPolicyParams{OrganizationID: orgID, Domain: "sap_invoice", Action: "stock_hold"})
		if policyErr != nil {
			return false, policyErr
		}
		if stockHoldAutoApproveEnabled(policy) {
			if err := validateStockHoldEntity(ctx, tx, req, payload, orgID, storeID); err != nil {
				return true, err
			}
			claimed, err := repo.ClaimApprovalRequest(ctx, repository.ClaimApprovalRequestParams{ID: id, OrganizationID: orgID})
			if err != nil || claimed != 1 {
				return false, fmt.Errorf("claim stock hold: rows=%d, error=%v", claimed, err)
			}
			// Cloud approval uses the pending-upload action; no external SAP call occurs inside this transaction.
			if err := NewSAPInvoiceStockAccommodator().accommodateSystem(ctx, repo, req); err != nil {
				return true, fmt.Errorf("stock hold action: %w", err)
			}
			note := pgtype.Text{String: "SAP inventory sync confirmed sufficient stock", Valid: true}
			_, err = repo.DecideApprovalRequest(ctx, repository.DecideApprovalRequestParams{
				ID: id, OrganizationID: orgID, Status: "approved", DecisionNotes: note,
			})
			if err != nil {
				return true, fmt.Errorf("record stock hold decision: %w", err)
			}
			_, err = repo.CreateApprovalRequestLog(ctx, repository.CreateApprovalRequestLogParams{
				ApprovalRequestID: id, Action: "approved", Notes: note,
				Metadata: json.RawMessage(`{"origin":"system","trigger":"sap_inventory_sync","auto_approved":true}`),
			})
			if err != nil {
				return true, fmt.Errorf("log stock hold decision: %w", err)
			}
		}
	}
	return false, tx.Commit(ctx)
}

// Evaluate the SAP quantities recorded on the request by inventory sync.
func stockHoldHasEnough(items []ShortageItemInfo) bool {
	if len(items) == 0 {
		return false
	}
	type balance struct{ required, onHand float64 }
	balances := make(map[string]balance)
	for _, item := range items {
		key := strings.ToLower(strings.TrimSpace(item.ProductSKU))
		if key == "" && item.ProductID > 0 {
			key = fmt.Sprintf("id:%d", item.ProductID)
		}
		if key == "" || item.Quantity <= 0 || math.IsNaN(item.Quantity) || math.IsInf(item.Quantity, 0) || math.IsNaN(item.SAPOnHand) || math.IsInf(item.SAPOnHand, 0) {
			return false
		}
		b, exists := balances[key]
		if !exists || item.SAPOnHand < b.onHand {
			b.onHand = item.SAPOnHand
		}
		b.required += item.Quantity
		balances[key] = b
	}
	for _, b := range balances {
		if b.onHand < b.required {
			return false
		}
	}
	return true
}

func validateStockHoldEntity(ctx context.Context, tx pgx.Tx, req repository.ApprovalRequest, payload SAPInvoiceStockPayload, orgID int32, storeID int64) error {
	if !req.EntityID.Valid {
		return errors.New("stock hold has no entity ID")
	}
	id, err := uuid.Parse(req.EntityID.String)
	if err != nil {
		return errors.New("stock hold has invalid entity ID")
	}
	var found uuid.UUID
	switch req.EntityType {
	case "pos_transaction":
		if id != payload.TransactionID || payload.SalesOrderID != "" {
			return errors.New("stock hold transaction does not match payload")
		}
		err = tx.QueryRow(ctx, `SELECT t.id FROM pos_transactions t JOIN stores s ON s.id = t.store_id
			WHERE t.id = $1 AND t.store_id = $2 AND s.organization_id = $3 FOR UPDATE OF t`, id, storeID, orgID).Scan(&found)
	case "sales_order_v2":
		orderID, parseErr := uuid.Parse(payload.SalesOrderID)
		if parseErr != nil || id != orderID {
			return errors.New("stock hold sales order does not match payload")
		}
		err = tx.QueryRow(ctx, `SELECT id FROM sales_orders_v2 WHERE id = $1 AND store_id = $2
			AND organization_id = $3 FOR UPDATE`, id, storeID, orgID).Scan(&found)
	default:
		return fmt.Errorf("unsupported stock hold entity %q", req.EntityType)
	}
	if err != nil {
		return fmt.Errorf("stock hold entity not found in store: %w", err)
	}
	return nil
}
