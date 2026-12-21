package usecase

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/NasTecSol/nembus-core/repository"
	"github.com/NasTecSol/nembus-core/utils"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
)

const salesReturnApprovalDomain = "pos_return"
const salesReturnApprovalAction = "process"

type SalesReturnApprovalAccommodator struct{}

func NewSalesReturnApprovalAccommodator() *SalesReturnApprovalAccommodator {
	return &SalesReturnApprovalAccommodator{}
}

func salesReturnApprovalID(req repository.ApprovalRequest) (uuid.UUID, error) {
	if req.Domain != salesReturnApprovalDomain || req.Action != salesReturnApprovalAction ||
		req.EntityType != "sales_return" || !req.EntityID.Valid {
		return uuid.Nil, errors.New("approval request is not linked to a sales return")
	}
	id, err := uuid.Parse(req.EntityID.String)
	if err != nil {
		return uuid.Nil, errors.New("approval request contains an invalid sales return ID")
	}
	return id, nil
}

func (a *SalesReturnApprovalAccommodator) Accommodate(ctx context.Context, repo *repository.Queries, req repository.ApprovalRequest, reviewerID int32) error {
	id, err := salesReturnApprovalID(req)
	if err != nil {
		return err
	}
	pool := resolvePoolFromContext(ctx, nil)
	if pool == nil {
		return errors.New("tenant database connection is not available for return approval")
	}
	tx, err := pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return fmt.Errorf("begin return approval transaction: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()
	txRepo := repo.WithTx(tx)
	ret, err := txRepo.GetSalesReturnByID(ctx, id)
	if err != nil {
		return errors.New("linked sales return not found")
	}
	store, err := txRepo.GetStore(ctx, ret.StoreID)
	if err != nil || store.OrganizationID != req.OrganizationID {
		return errors.New("linked sales return belongs to another organization")
	}
	meta, err := salesReturnMetadata(ret.Metadata)
	if err != nil {
		return err
	}
	state, _ := meta["inventory_approval_status"].(string)
	if state == "applied" {
		return tx.Commit(ctx)
	}
	if state != "pending" {
		return fmt.Errorf("sales return is not awaiting inventory approval (state %q)", state)
	}
	lines, err := txRepo.ListSalesReturnLinesByReturnID(ctx, id)
	if err != nil {
		return fmt.Errorf("load sales return lines: %w", err)
	}
	for _, line := range lines {
		if err := applyApprovedSalesReturnLine(ctx, txRepo, ret, line); err != nil {
			return err
		}
	}
	meta["inventory_approval_status"] = "applied"
	meta["inventory_approved_by"] = reviewerID
	meta["inventory_approved_at"] = time.Now().UTC().Format(time.RFC3339Nano)
	updated, err := json.Marshal(meta)
	if err != nil {
		return err
	}
	if err := txRepo.UpdateSalesReturnMetadata(ctx, repository.UpdateSalesReturnMetadataParams{ID: id, Metadata: json.RawMessage(updated)}); err != nil {
		return fmt.Errorf("mark sales return inventory disposition applied: %w", err)
	}
	return tx.Commit(ctx)
}

func (a *SalesReturnApprovalAccommodator) Reject(ctx context.Context, repo *repository.Queries, req repository.ApprovalRequest, note string) error {
	id, err := salesReturnApprovalID(req)
	if err != nil {
		return err
	}
	pool := resolvePoolFromContext(ctx, nil)
	if pool == nil {
		return errors.New("tenant database connection is not available for return rejection")
	}
	tx, err := pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return fmt.Errorf("begin return rejection transaction: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()
	txRepo := repo.WithTx(tx)
	ret, err := txRepo.GetSalesReturnByID(ctx, id)
	if err != nil {
		return errors.New("linked sales return not found")
	}
	store, err := txRepo.GetStore(ctx, ret.StoreID)
	if err != nil || store.OrganizationID != req.OrganizationID {
		return errors.New("linked sales return belongs to another organization")
	}
	meta, err := salesReturnMetadata(ret.Metadata)
	if err != nil {
		return err
	}
	state, _ := meta["inventory_approval_status"].(string)
	if state == "rejected" {
		return tx.Commit(ctx)
	}
	if state != "pending" {
		return fmt.Errorf("sales return is not awaiting inventory approval (state %q)", state)
	}
	meta["inventory_approval_status"] = "rejected"
	meta["inventory_rejection_note"] = note
	updated, err := json.Marshal(meta)
	if err != nil {
		return err
	}
	if err := txRepo.UpdateSalesReturnMetadata(ctx, repository.UpdateSalesReturnMetadataParams{ID: id, Metadata: json.RawMessage(updated)}); err != nil {
		return fmt.Errorf("mark sales return inventory disposition rejected: %w", err)
	}
	return tx.Commit(ctx)
}

func salesReturnMetadata(raw []byte) (map[string]interface{}, error) {
	meta := make(map[string]interface{})
	if len(raw) > 0 && string(raw) != "null" {
		if err := json.Unmarshal(raw, &meta); err != nil {
			return nil, fmt.Errorf("decode sales return metadata: %w", err)
		}
	}
	return meta, nil
}

func applyApprovedSalesReturnLine(ctx context.Context, repo *repository.Queries, ret repository.SalesReturn, line repository.SalesReturnLine) error {
	condition := strings.ToLower(strings.TrimSpace(line.Condition.String))
	if condition == "" {
		condition = "good"
	}
	isGood := condition == "good"
	if line.ReturnToStock.Bool && isGood {
		qty, baseUomID, err := salesReturnBaseQuantity(ctx, repo, line)
		if err != nil {
			return err
		}
		handled, err := repo.ApplyTrackedSalesReturn(ctx, repository.ApplyTrackedSalesReturnParams{ReturnLineID: line.ID, Quantity: qty})
		if err != nil { return fmt.Errorf("apply tracked return: %w", err) }
		if handled { return nil }
		_, err = repo.AdjustInventoryStockByProductAndStore(ctx, repository.AdjustInventoryStockByProductAndStoreParams{
			ProductID: line.ProductID, ProductVariantID: line.ProductVariantID,
			StoreID: ret.StoreID, QuantityOnHand: qty, QuantityAvailable: qty,
		})
		if err != nil {
			return fmt.Errorf("restock approved return line %s: %w", line.ID, err)
		}
		product, productErr := repo.GetProduct(ctx, line.ProductID)
		unitCost := line.UnitPrice
		if productErr == nil && product.CostPrice.Valid {
			unitCost = product.CostPrice
		}
		totalValue := utils.Float64ToPgNumeric(numericToFloat(unitCost) * numericToFloat(qty))
		_, err = repo.CreateStockMovement(ctx, repository.CreateStockMovementParams{
			MovementType: "return", ReferenceType: pgtype.Text{String: "sales_return", Valid: true},
			ReferenceID: pgtype.Text{String: ret.ID.String(), Valid: true}, ProductID: line.ProductID,
			ProductVariantID: line.ProductVariantID, ToStoreID: pgtype.Int4{Int32: ret.StoreID, Valid: true},
			Quantity: qty, UomID: baseUomID, BatchNumber: line.BatchNumber, SerialNumber: line.SerialNumber,
			MovementDate: pgtype.Timestamp{Time: time.Now(), Valid: true}, Status: pgtype.Text{String: "completed", Valid: true},
			CostPerUnit: unitCost, TotalValue: totalValue,
			Metadata: json.RawMessage(fmt.Sprintf(`{"return_line_id":%q,"condition":%q}`, line.ID.String(), condition)),
		})
		if err != nil {
			return fmt.Errorf("record approved return stock movement for line %s: %w", line.ID, err)
		}
		return nil
	}
	if !isGood {
		qty, _, err := salesReturnBaseQuantity(ctx, repo, line)
		if err != nil {
			return err
		}
		product, productErr := repo.GetProduct(ctx, line.ProductID)
		unitCost := line.UnitPrice
		if productErr == nil && product.CostPrice.Valid {
			unitCost = product.CostPrice
		}
		_, err = repo.CreateWasteLog(ctx, repository.CreateWasteLogParams{
			StoreID: ret.StoreID, ProductID: pgtype.Int4{Int32: line.ProductID, Valid: true},
			WasteSource: "register", Quantity: qty, UnitCost: unitCost,
			TotalCost: utils.Float64ToPgNumeric(numericToFloat(unitCost) * numericToFloat(qty)),
			Reason:    pgtype.Text{String: fmt.Sprintf("Customer Return - Condition: %s. Reason: %s", condition, ret.ReturnReason.String), Valid: true},
			WastedAt:  pgtype.Timestamp{Time: time.Now(), Valid: true},
			Metadata:  json.RawMessage(fmt.Sprintf(`{"return_id":%q,"return_line_id":%q,"condition":%q}`, ret.ID.String(), line.ID.String(), condition)),
		})
		if err != nil {
			return fmt.Errorf("record approved return waste for line %s: %w", line.ID, err)
		}
	}
	return nil
}

func salesReturnBaseQuantity(ctx context.Context, repo *repository.Queries, line repository.SalesReturnLine) (pgtype.Numeric, pgtype.Int4, error) {
	qty := line.Quantity
	baseUomID := pgtype.Int4{}
	if !line.OriginalLineID.Valid {
		return qty, baseUomID, nil
	}
	originalLine, err := repo.GetPosTransactionLineByID(ctx, uuid.UUID(line.OriginalLineID.Bytes))
	if err != nil {
		return pgtype.Numeric{}, baseUomID, fmt.Errorf("load original sale line for return %s: %w", line.ID, err)
	}
	product, err := repo.GetProduct(ctx, line.ProductID)
	if err != nil {
		return pgtype.Numeric{}, baseUomID, fmt.Errorf("load product UOM for return %s: %w", line.ID, err)
	}
	if !product.BaseUomID.Valid {
		return qty, baseUomID, nil
	}
	baseUomID = product.BaseUomID
	if !originalLine.UomID.Valid || originalLine.UomID.Int32 == product.BaseUomID.Int32 {
		return qty, baseUomID, nil
	}
	conversion, err := repo.GetProductUOMConversion(ctx, repository.GetProductUOMConversionParams{
		ProductID: line.ProductID, FromUomID: originalLine.UomID.Int32, ToUomID: product.BaseUomID.Int32,
	})
	if err != nil || !conversion.ConversionFactor.Valid || numericToFloat(conversion.ConversionFactor) <= 0 {
		return pgtype.Numeric{}, baseUomID, fmt.Errorf("missing valid UOM conversion for returned product %d from UOM %d to base UOM %d", line.ProductID, originalLine.UomID.Int32, product.BaseUomID.Int32)
	}
	return utils.Float64ToPgNumeric(numericToFloat(qty) * numericToFloat(conversion.ConversionFactor)), baseUomID, nil
}
