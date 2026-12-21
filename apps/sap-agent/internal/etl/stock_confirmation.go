package etl

import (
	"context"
	"database/sql"
	"fmt"
	"math"
	"strconv"
	"strings"
	"time"

	"github.com/NasTecSol/nembus-sap-agent/internal/db"
	"github.com/NasTecSol/nembus-sap-agent/internal/transport"
	"github.com/NasTecSol/nembus-sap/contracts"
	"github.com/NasTecSol/nembus-sap/mappings"
	"github.com/google/uuid"
)

// Read the warehouse balance and its invoice ledger evidence in one
// transaction. A posted document alone does not prove a stock movement.
func confirmStockBalance(ctx context.Context, db *sql.DB, targets []contracts.SAPStockConfirmationTarget) (*mappings.CanonicalInventoryStock, error) {
	if len(targets) == 0 {
		return nil, nil
	}
	observed := time.Now().UTC().Format(time.RFC3339Nano)
	tx, err := db.BeginTx(ctx, &sql.TxOptions{Isolation: sql.LevelSerializable})
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	first := targets[0]
	var hand, committed, ordered, min, max float64
	err = tx.QueryRowContext(ctx, `SELECT COALESCE(OnHand,0),COALESCE(IsCommited,0),COALESCE(OnOrder,0),
		COALESCE(MinStock,0),COALESCE(MaxStock,0) FROM OITW WITH (HOLDLOCK)
		WHERE ItemCode=@p1 AND WhsCode=@p2`, first.ProductSKU, first.StoreCode).Scan(&hand, &committed, &ordered, &min, &max)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	var proofs []contracts.SAPStockConfirmationTarget
	for _, target := range targets {
		entry, err := strconv.ParseInt(target.DocEntry, 10, 64)
		if err != nil || entry <= 0 {
			continue
		}
		var qty float64
		query := `SELECT COALESCE(SUM(m.OutQty),0) FROM OINM m
			JOIN OINV i ON i.DocEntry=m.CreatedBy AND i.CANCELED='N'
			WHERE m.TransType=13 AND m.CreatedBy=@p1 AND m.ItemCode=@p2 AND m.Warehouse=@p3`
		if target.SourceType == "sales_return" {
			query = `SELECT COALESCE(SUM(m.InQty),0) FROM OINM m
				JOIN ORIN i ON i.DocEntry=m.CreatedBy AND i.CANCELED='N'
				WHERE m.TransType=14 AND m.CreatedBy=@p1 AND m.ItemCode=@p2 AND m.Warehouse=@p3`
		}
		err = tx.QueryRowContext(ctx, query, entry, first.ProductSKU, first.StoreCode).Scan(&qty)
		if err != nil {
			return nil, err
		}
		if qty > 0 && math.Abs(qty-target.Quantity) < 0.0005 {
			proofs = append(proofs, target)
		}
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	if len(proofs) == 0 {
		return nil, nil
	}
	return &mappings.CanonicalInventoryStock{ProductSKU: first.ProductSKU, StoreCode: first.StoreCode,
		QuantityOnHand: hand, QuantityAllocated: committed, QuantityAvailable: math.Max(0, hand-committed),
		QuantityOnOrder: ordered, ReorderLevel: min, MaxStockLevel: max,
		Metadata: map[string]interface{}{"sap_confirmed_effects": proofs, "sap_observed_at": observed}}, nil
}

func markInventoryObserved(stock []mappings.CanonicalInventoryStock, observed time.Time) {
	for i := range stock {
		if stock[i].Metadata == nil {
			stock[i].Metadata = map[string]interface{}{}
		}
		stock[i].Metadata["sap_observed_at"] = observed.UTC().Format(time.RFC3339Nano)
	}
}

func reconcilePostedStock(ctx context.Context, sap *db.MSSQLClient, cloud *transport.CloudClient, org int, runID string) error {
	targets, err := cloud.StockConfirmationTargets(ctx)
	if err != nil {
		return err
	}
	groups := make(map[string][]contracts.SAPStockConfirmationTarget)
	for _, t := range targets {
		key := strings.ToUpper(t.ProductSKU) + "\x00" + strings.ToUpper(t.StoreCode)
		groups[key] = append(groups[key], t)
	}
	for _, group := range groups {
		stock, err := confirmStockBalance(ctx, sap.DB, group)
		if err != nil {
			return fmt.Errorf("confirm SAP stock %s/%s: %w", group[0].ProductSKU, group[0].StoreCode, err)
		}
		if stock == nil {
			continue
		}
		resp, err := cloud.SendBatchWithRetry(ctx, &contracts.MigrationBatchPayload{
			BatchID: uuid.NewString(), RunID: runID, OrganizationID: org, Domain: contracts.DomainInventory,
			Inventory: []mappings.CanonicalInventoryStock{*stock}, IsLastBatch: true, Timestamp: time.Now(),
		})
		if err != nil {
			return err
		}
		if !isBatchFullySucceeded(resp) {
			return fmt.Errorf("SAP stock confirmation was not accepted for %s/%s", group[0].ProductSKU, group[0].StoreCode)
		}
	}
	return nil
}
