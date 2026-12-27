package usecase

import (
	"context"
	"encoding/json"
	"fmt"
	"strconv"
	"strings"
	"time"

	"github.com/NasTecSol/nembus-core/repository"
	"github.com/NasTecSol/nembus-core/utils"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
)

type OrderUseCase struct {
	repo *repository.Queries
}

func NewOrderUseCase() *OrderUseCase {
	return &OrderUseCase{}
}

func (uc *OrderUseCase) SetRepository(repo *repository.Queries) {
	uc.repo = repo
}

// WithRepository returns a request-scoped use case bound to repo, so concurrent
// requests never share mutable repository state.
func (uc *OrderUseCase) WithRepository(repo *repository.Queries) *OrderUseCase {
	return &OrderUseCase{repo: repo}
}

func (uc *OrderUseCase) repoOrErr() *repository.Response {
	if uc.repo == nil {
		return utils.NewResponse(utils.CodeError, "repository not set", nil)
	}
	return nil
}

// GetOrder retrieves an order by its ID.
func (uc *OrderUseCase) GetOrder(ctx context.Context, orderID uuid.UUID) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}

	order, err := uc.repo.GetSalesOrderV2(ctx, orderID)
	if err != nil {
		return utils.NewResponse(utils.CodeNotFound, "order not found", nil)
	}

	lines, err := uc.repo.ListSalesOrderLinesV2(ctx, orderID)
	if err != nil {
		return utils.NewResponse(utils.CodeError, "failed to fetch order lines", nil)
	}

	result := map[string]interface{}{
		"order": order,
		"lines": lines,
	}

	return utils.NewResponse(utils.CodeOK, "order fetched successfully", result)
}

func (uc *OrderUseCase) GetOrderByNumber(ctx context.Context, orderNumber string) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	order, err := uc.repo.GetSalesOrderV2ByNumber(ctx, orderNumber)
	if err != nil {
		return utils.NewResponse(utils.CodeNotFound, "order not found", nil)
	}
	lines, err := uc.repo.ListSalesOrderLinesV2(ctx, order.ID)
	if err != nil {
		return utils.NewResponse(utils.CodeError, "failed to fetch order lines", nil)
	}
	return utils.NewResponse(utils.CodeOK, "order fetched successfully", map[string]interface{}{
		"order": order,
		"lines": lines,
	})
}

func (uc *OrderUseCase) CreateOrder(ctx context.Context, arg repository.CreateSalesOrderV2Params) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	order, err := uc.repo.CreateSalesOrderV2(ctx, arg)
	if err != nil {
		return utils.NewResponse(utils.CodeError, "failed to create order", err.Error())
	}
	return utils.NewResponse(utils.CodeCreated, "order created successfully", order)
}

func (uc *OrderUseCase) UpdateOrder(ctx context.Context, arg repository.UpdateSalesOrderV2Params) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	order, err := uc.repo.UpdateSalesOrderV2(ctx, arg)
	if err != nil {
		return utils.NewResponse(utils.CodeError, "failed to update order", err.Error())
	}
	return utils.NewResponse(utils.CodeOK, "order updated successfully", order)
}

func (uc *OrderUseCase) UpdateOrderStatus(ctx context.Context, arg repository.UpdateOrderStatusParams) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}

	// Normalize input (important if coming from Postman)
	status := strings.ToLower(strings.TrimSpace(string(arg.OrderStatus)))

	// Validate & map to correct enum constant
	switch status {
	case string(repository.OrderStatusV2Draft):
		arg.OrderStatus = repository.OrderStatusV2Draft

	case string(repository.OrderStatusV2Pending):
		arg.OrderStatus = repository.OrderStatusV2Pending

	case string(repository.OrderStatusV2Confirmed):
		arg.OrderStatus = repository.OrderStatusV2Confirmed

	case string(repository.OrderStatusV2Processing):
		arg.OrderStatus = repository.OrderStatusV2Processing

	case string(repository.OrderStatusV2PartiallyFulfilled):
		arg.OrderStatus = repository.OrderStatusV2PartiallyFulfilled

	case string(repository.OrderStatusV2Fulfilled):
		arg.OrderStatus = repository.OrderStatusV2Fulfilled

	case string(repository.OrderStatusV2PartiallyShipped):
		arg.OrderStatus = repository.OrderStatusV2PartiallyShipped

	case string(repository.OrderStatusV2Shipped):
		arg.OrderStatus = repository.OrderStatusV2Shipped

	case string(repository.OrderStatusV2Delivered):
		arg.OrderStatus = repository.OrderStatusV2Delivered

	case string(repository.OrderStatusV2Cancelled):
		arg.OrderStatus = repository.OrderStatusV2Cancelled

	case string(repository.OrderStatusV2Refunded):
		arg.OrderStatus = repository.OrderStatusV2Refunded

	case string(repository.OrderStatusV2OnHold):
		arg.OrderStatus = repository.OrderStatusV2OnHold

	default:
		return utils.NewResponse(utils.CodeBadReq, "invalid order status", nil)
	}

	order, err := uc.repo.UpdateOrderStatus(ctx, arg)
	if err != nil {
		return utils.NewResponse(utils.CodeError, "failed to update order status", err.Error())
	}

	switch arg.OrderStatus {
	case repository.OrderStatusV2Cancelled, repository.OrderStatusV2Refunded:
		syncOrderStockReservations(ctx, uc.repo, order.ID, "cancelled")
	case repository.OrderStatusV2Fulfilled, repository.OrderStatusV2Shipped, repository.OrderStatusV2Delivered:
		syncOrderStockReservations(ctx, uc.repo, order.ID, "fulfilled")
	}

	return utils.NewResponse(utils.CodeOK, "order status updated", order)
}

type OrderPaymentLegInput struct {
	PaymentID       *uuid.UUID
	PaymentMethod   string
	PaymentGateway  *string
	Amount          pgtype.Numeric
	AmountFloat     float64
	ReferenceNumber *string
	Metadata        json.RawMessage
}

type OrderPaymentSettlementInput struct {
	AmountTendered *pgtype.Numeric
	ChangeGiven    pgtype.Numeric
	ChangeFloat    float64
	PaidFloat      float64
	Payments       []OrderPaymentLegInput
}

func (uc *OrderUseCase) UpdateOrderPaymentStatus(ctx context.Context, arg repository.UpdateOrderPaymentStatusParams) *repository.Response {
	return uc.UpdateOrderPaymentStatusWithDetails(ctx, arg, nil)
}

func (uc *OrderUseCase) UpdateOrderPaymentStatusWithDetails(
	ctx context.Context,
	arg repository.UpdateOrderPaymentStatusParams,
	settlement *OrderPaymentSettlementInput,
) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}

	activeRepo := uc.repo
	var tx pgx.Tx
	if pool := resolvePoolFromContext(ctx, nil); pool != nil {
		startedTx, err := pool.Begin(ctx)
		if err != nil {
			return utils.NewResponse(utils.CodeError, "failed to begin payment status transaction", err.Error())
		}
		tx = startedTx
		defer func() { _ = tx.Rollback(ctx) }()
		activeRepo = uc.repo.WithTx(tx)
	}

	order, err := activeRepo.UpdateOrderPaymentStatus(ctx, arg)
	if err != nil {
		return utils.NewResponse(utils.CodeError, "failed to update payment status", err.Error())
	}

	if arg.PaymentStatus == repository.PaymentStatusPaid {
		posTxn, txnErr := activeRepo.GetPosTransactionBySalesOrderID(ctx, pgtype.UUID{Bytes: arg.ID, Valid: true})
		if txnErr == nil {
			var changeNum pgtype.Numeric
			_ = changeNum.Scan("0.00")
			changeFloat := 0.0
			paidFloat := 0.0
			if val, err := arg.PaidAmount.Value(); err == nil {
				if s, ok := val.(string); ok {
					paidFloat, _ = strconv.ParseFloat(s, 64)
				}
			}
			if settlement != nil {
				if settlement.ChangeGiven.Valid {
					changeNum = settlement.ChangeGiven
				}
				changeFloat = settlement.ChangeFloat
				if settlement.PaidFloat > 0 {
					paidFloat = settlement.PaidFloat
				}
			}

			metaPatch := map[string]interface{}{
				"change_given": fmt.Sprintf("%.2f", changeFloat),
			}
			if arg.PaymentMethod.Valid && arg.PaymentMethod.String != "" {
				metaPatch["payment_method"] = arg.PaymentMethod.String
			}
			if settlement != nil && settlement.AmountTendered != nil && settlement.AmountTendered.Valid {
				if val, err := settlement.AmountTendered.Value(); err == nil {
					metaPatch["amount_tendered"] = val
				}
			}
			if settlement != nil && len(settlement.Payments) > 0 {
				var legsMeta []map[string]interface{}
				for _, leg := range settlement.Payments {
					legsMeta = append(legsMeta, map[string]interface{}{
						"payment_method": leg.PaymentMethod,
						"amount":         leg.AmountFloat,
					})
				}
				metaPatch["payments"] = legsMeta
			}
			metaBytes, _ := json.Marshal(metaPatch)

			if err := activeRepo.UpdatePosTransactionPaymentDetails(ctx, repository.UpdatePosTransactionPaymentDetailsParams{
				ID:          posTxn.ID,
				AmountPaid:  arg.PaidAmount,
				ChangeGiven: changeNum,
				Column4:     metaBytes,
			}); err != nil {
				return utils.NewResponse(utils.CodeError, "failed to update pos transaction payment details", err.Error())
			}

			existingPayments, _ := activeRepo.GetPaymentsForTransactionFull(ctx, posTxn.ID)
			existingByID := make(map[uuid.UUID]repository.PosPayment, len(existingPayments))
			hasExistingCash := false
			for _, ep := range existingPayments {
				existingByID[ep.ID] = ep
				if strings.EqualFold(strings.TrimSpace(ep.PaymentMethod), "cash") {
					hasExistingCash = true
				}
			}

			if settlement != nil && len(settlement.Payments) > 0 {
				cashTotal := 0.0
				for _, leg := range settlement.Payments {
					method := strings.ToLower(strings.TrimSpace(leg.PaymentMethod))
					if method == "cash" {
						cashTotal += leg.AmountFloat
					}
					if leg.PaymentID != nil {
						if _, exists := existingByID[*leg.PaymentID]; exists {
							continue
						}
					}
					var gateway pgtype.Text
					if leg.PaymentGateway != nil && *leg.PaymentGateway != "" {
						gateway = pgtype.Text{String: *leg.PaymentGateway, Valid: true}
					}
					var refNum pgtype.Text
					if leg.ReferenceNumber != nil && *leg.ReferenceNumber != "" {
						refNum = pgtype.Text{String: *leg.ReferenceNumber, Valid: true}
					}
					legMeta := leg.Metadata
					if len(legMeta) == 0 {
						legMeta = []byte("{}")
					}
					if _, err := activeRepo.CreatePosPayment(ctx, repository.CreatePosPaymentParams{
						TransactionID:    posTxn.ID,
						PaymentMethod:    method,
						PaymentGateway:   gateway,
						Amount:           leg.Amount,
						PaymentReference: pgtype.Text{},
						ReferenceNumber:  refNum,
						Metadata:         legMeta,
					}); err != nil {
						return utils.NewResponse(utils.CodeError, "failed to create pos payment leg", err.Error())
					}
				}
				if !hasExistingCash && cashTotal > 0 && posTxn.CashierSessionID != uuid.Nil {
					netCash := cashTotal - changeFloat
					if netCash < 0 {
						netCash = 0
					}
					if netCash > 0 {
						var netNum pgtype.Numeric
						if err := netNum.Scan(fmt.Sprintf("%.2f", netCash)); err == nil {
							_ = activeRepo.UpdateSessionExpectedBalance(ctx, repository.UpdateSessionExpectedBalanceParams{
								ID:              posTxn.CashierSessionID,
								ExpectedBalance: netNum,
							})
						}
					}
				}
			} else if len(existingPayments) == 0 && arg.PaymentMethod.Valid && arg.PaymentMethod.String != "" {
				method := strings.ToLower(strings.TrimSpace(arg.PaymentMethod.String))
				if _, err := activeRepo.CreatePosPayment(ctx, repository.CreatePosPaymentParams{
					TransactionID:    posTxn.ID,
					PaymentMethod:    method,
					PaymentGateway:   arg.PaymentGateway,
					Amount:           arg.PaidAmount,
					PaymentReference: pgtype.Text{},
					ReferenceNumber:  pgtype.Text{},
					Metadata:         metaBytes,
				}); err != nil {
					return utils.NewResponse(utils.CodeError, "failed to create pos payment", err.Error())
				}
				if method == "cash" && posTxn.CashierSessionID != uuid.Nil {
					netCash := paidFloat - changeFloat
					if netCash < 0 {
						netCash = 0
					}
					if netCash > 0 {
						var netNum pgtype.Numeric
						if err := netNum.Scan(fmt.Sprintf("%.2f", netCash)); err == nil {
							_ = activeRepo.UpdateSessionExpectedBalance(ctx, repository.UpdateSessionExpectedBalanceParams{
								ID:              posTxn.CashierSessionID,
								ExpectedBalance: netNum,
							})
						}
					}
				}
			}
		}
	}

	if tx != nil {
		if err := tx.Commit(ctx); err != nil {
			return utils.NewResponse(utils.CodeError, "failed to commit payment status transaction", err.Error())
		}
	}

	return utils.NewResponse(utils.CodeOK, "payment status updated", order)
}

func (uc *OrderUseCase) UpdateOrderFulfillmentStatus(ctx context.Context, arg repository.UpdateOrderFulfillmentStatusParams) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	order, err := uc.repo.UpdateOrderFulfillmentStatus(ctx, arg)
	if err != nil {
		return utils.NewResponse(utils.CodeError, "failed to update fulfillment status", err.Error())
	}
	return utils.NewResponse(utils.CodeOK, "fulfillment status updated", order)
}

func (uc *OrderUseCase) UpdateOrderTotals(ctx context.Context, arg repository.UpdateOrderTotalsParams) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	order, err := uc.repo.UpdateOrderTotals(ctx, arg)
	if err != nil {
		return utils.NewResponse(utils.CodeError, "failed to update totals", err.Error())
	}
	return utils.NewResponse(utils.CodeOK, "order totals updated", order)
}

func (uc *OrderUseCase) UpdateOrderDelivery(ctx context.Context, arg repository.UpdateOrderDeliveryParams) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	order, err := uc.repo.UpdateOrderDelivery(ctx, arg)
	if err != nil {
		return utils.NewResponse(utils.CodeError, "failed to update delivery", err.Error())
	}
	return utils.NewResponse(utils.CodeOK, "order delivery updated", order)
}

func (uc *OrderUseCase) AssignOrder(ctx context.Context, arg repository.AssignOrderParams) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	order, err := uc.repo.AssignOrder(ctx, arg)
	if err != nil {
		return utils.NewResponse(utils.CodeError, "failed to assign order", err.Error())
	}
	return utils.NewResponse(utils.CodeOK, "order assigned", order)
}

func (uc *OrderUseCase) CancelOrder(ctx context.Context, orderID uuid.UUID) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	order, err := uc.repo.CancelOrder(ctx, orderID)
	if err != nil {
		return utils.NewResponse(utils.CodeError, "failed to cancel order", err.Error())
	}
	syncOrderStockReservations(ctx, uc.repo, orderID, "cancelled")
	return utils.NewResponse(utils.CodeOK, "order cancelled", order)
}

// syncOrderStockReservations transitions active stock reservations tied to a
// sales order when the order is cancelled or fulfilled. Best-effort so legacy
// tenants or orders without reservations are never blocked.
func syncOrderStockReservations(ctx context.Context, repo *repository.Queries, orderID uuid.UUID, targetStatus string) {
	if repo == nil || orderID == uuid.Nil || targetStatus == "" {
		return
	}
	rows, err := repo.ListStockReservationsByReference(ctx, repository.ListStockReservationsByReferenceParams{
		ReferenceType: "sales_order",
		ReferenceID:   orderID.String(),
	})
	if err != nil || len(rows) == 0 {
		return
	}
	for _, r := range rows {
		_, _ = repo.UpdateStockReservationStatus(ctx, repository.UpdateStockReservationStatusParams{
			ID:     r.ID,
			Status: pgtype.Text{String: targetStatus, Valid: true},
		})
	}
}

func (uc *OrderUseCase) DeleteOrder(ctx context.Context, orderID uuid.UUID) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	if err := uc.repo.DeleteSalesOrderV2(ctx, orderID); err != nil {
		return utils.NewResponse(utils.CodeError, "failed to delete order", err.Error())
	}
	return utils.NewResponse(utils.CodeOK, "order deleted", nil)
}

func (uc *OrderUseCase) CreateOrderLine(ctx context.Context, arg repository.CreateSalesOrderLineV2Params) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	line, err := uc.repo.CreateSalesOrderLineV2(ctx, arg)
	if err != nil {
		return utils.NewResponse(utils.CodeError, "failed to create order line", err.Error())
	}
	return utils.NewResponse(utils.CodeCreated, "order line created", line)
}

func (uc *OrderUseCase) GetOrderLine(ctx context.Context, lineID uuid.UUID) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	line, err := uc.repo.GetSalesOrderLineV2(ctx, lineID)
	if err != nil {
		return utils.NewResponse(utils.CodeNotFound, "order line not found", nil)
	}
	return utils.NewResponse(utils.CodeOK, "order line fetched", line)
}

func (uc *OrderUseCase) ListOrderLines(ctx context.Context, orderID uuid.UUID) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	lines, err := uc.repo.ListSalesOrderLinesV2(ctx, orderID)
	if err != nil {
		return utils.NewResponse(utils.CodeError, "failed to list order lines", err.Error())
	}
	return utils.NewResponse(utils.CodeOK, "order lines listed", lines)
}

func (uc *OrderUseCase) UpdateOrderLine(ctx context.Context, arg repository.UpdateSalesOrderLineV2Params) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	line, err := uc.repo.UpdateSalesOrderLineV2(ctx, arg)
	if err != nil {
		return utils.NewResponse(utils.CodeError, "failed to update order line", err.Error())
	}
	return utils.NewResponse(utils.CodeOK, "order line updated", line)
}

func (uc *OrderUseCase) UpdateOrderLineFulfillment(ctx context.Context, arg repository.UpdateOrderLineFulfillmentParams) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	line, err := uc.repo.UpdateOrderLineFulfillment(ctx, arg)
	if err != nil {
		return utils.NewResponse(utils.CodeError, "failed to update line fulfillment", err.Error())
	}
	return utils.NewResponse(utils.CodeOK, "line fulfillment updated", line)
}

func (uc *OrderUseCase) UpdateOrderLineStatus(ctx context.Context, arg repository.UpdateOrderLineStatusParams) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	line, err := uc.repo.UpdateOrderLineStatus(ctx, arg)
	if err != nil {
		return utils.NewResponse(utils.CodeError, "failed to update line status", err.Error())
	}
	return utils.NewResponse(utils.CodeOK, "line status updated", line)
}

func (uc *OrderUseCase) DeleteOrderLine(ctx context.Context, lineID uuid.UUID) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	if err := uc.repo.DeleteSalesOrderLineV2(ctx, lineID); err != nil {
		return utils.NewResponse(utils.CodeError, "failed to delete order line", err.Error())
	}
	return utils.NewResponse(utils.CodeOK, "order line deleted", nil)
}

func (uc *OrderUseCase) GetOrderLineTotals(ctx context.Context, orderID uuid.UUID) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	row, err := uc.repo.GetOrderLineTotals(ctx, orderID)
	if err != nil {
		return utils.NewResponse(utils.CodeError, "failed to get line totals", err.Error())
	}
	return utils.NewResponse(utils.CodeOK, "order line totals fetched", row)
}

func (uc *OrderUseCase) GetOrderLineMargin(ctx context.Context, orderID uuid.UUID) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	row, err := uc.repo.GetOrderLineMargin(ctx, orderID)
	if err != nil {
		return utils.NewResponse(utils.CodeError, "failed to get margin", err.Error())
	}
	return utils.NewResponse(utils.CodeOK, "order line margin fetched", row)
}

func (uc *OrderUseCase) CreateOrderStatusHistory(ctx context.Context, arg repository.CreateOrderStatusHistoryParams) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	row, err := uc.repo.CreateOrderStatusHistory(ctx, arg)
	if err != nil {
		return utils.NewResponse(utils.CodeError, "failed to create status history", err.Error())
	}
	return utils.NewResponse(utils.CodeCreated, "status history created", row)
}

func (uc *OrderUseCase) ListOrderStatusHistory(ctx context.Context, orderID uuid.UUID) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	rows, err := uc.repo.ListOrderStatusHistory(ctx, orderID)
	if err != nil {
		return utils.NewResponse(utils.CodeError, "failed to list status history", err.Error())
	}
	return utils.NewResponse(utils.CodeOK, "status history listed", rows)
}

func (uc *OrderUseCase) CreateOrderFulfillment(ctx context.Context, arg repository.CreateOrderFulfillmentParams) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	row, err := uc.repo.CreateOrderFulfillment(ctx, arg)
	if err != nil {
		return utils.NewResponse(utils.CodeError, "failed to create fulfillment", err.Error())
	}
	return utils.NewResponse(utils.CodeCreated, "fulfillment created", row)
}

func (uc *OrderUseCase) GetOrderFulfillment(ctx context.Context, fulfillmentID uuid.UUID) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	row, err := uc.repo.GetOrderFulfillment(ctx, fulfillmentID)
	if err != nil {
		return utils.NewResponse(utils.CodeNotFound, "fulfillment not found", nil)
	}
	return utils.NewResponse(utils.CodeOK, "fulfillment fetched", row)
}

func (uc *OrderUseCase) GetOrderFulfillmentByNumber(ctx context.Context, fulfillmentNumber string) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	row, err := uc.repo.GetOrderFulfillmentByNumber(ctx, fulfillmentNumber)
	if err != nil {
		return utils.NewResponse(utils.CodeNotFound, "fulfillment not found", nil)
	}
	return utils.NewResponse(utils.CodeOK, "fulfillment fetched", row)
}

func (uc *OrderUseCase) ListOrderFulfillments(ctx context.Context, orderID uuid.UUID) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	rows, err := uc.repo.ListOrderFulfillments(ctx, orderID)
	if err != nil {
		return utils.NewResponse(utils.CodeError, "failed to list fulfillments", err.Error())
	}
	return utils.NewResponse(utils.CodeOK, "fulfillments listed", rows)
}

func (uc *OrderUseCase) UpdateOrderFulfillment(ctx context.Context, arg repository.UpdateOrderFulfillmentParams) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	row, err := uc.repo.UpdateOrderFulfillment(ctx, arg)
	if err != nil {
		return utils.NewResponse(utils.CodeError, "failed to update fulfillment", err.Error())
	}
	return utils.NewResponse(utils.CodeOK, "fulfillment updated", row)
}

func (uc *OrderUseCase) UpdateFulfillmentShipment(ctx context.Context, arg repository.UpdateFulfillmentShipmentParams) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	row, err := uc.repo.UpdateFulfillmentShipment(ctx, arg)
	if err != nil {
		return utils.NewResponse(utils.CodeError, "failed to update shipment", err.Error())
	}
	return utils.NewResponse(utils.CodeOK, "shipment updated", row)
}

func (uc *OrderUseCase) UpdateFulfillmentPickPack(ctx context.Context, arg repository.UpdateFulfillmentPickPackParams) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	row, err := uc.repo.UpdateFulfillmentPickPack(ctx, arg)
	if err != nil {
		return utils.NewResponse(utils.CodeError, "failed to update pick/pack", err.Error())
	}
	return utils.NewResponse(utils.CodeOK, "pick/pack updated", row)
}

func (uc *OrderUseCase) DeleteOrderFulfillment(ctx context.Context, fulfillmentID uuid.UUID) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	if err := uc.repo.DeleteOrderFulfillment(ctx, fulfillmentID); err != nil {
		return utils.NewResponse(utils.CodeError, "failed to delete fulfillment", err.Error())
	}
	return utils.NewResponse(utils.CodeOK, "fulfillment deleted", nil)
}

func (uc *OrderUseCase) CreateOrderFulfillmentItem(ctx context.Context, arg repository.CreateOrderFulfillmentItemParams) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	row, err := uc.repo.CreateOrderFulfillmentItem(ctx, arg)
	if err != nil {
		return utils.NewResponse(utils.CodeError, "failed to create fulfillment item", err.Error())
	}
	return utils.NewResponse(utils.CodeCreated, "fulfillment item created", row)
}

func (uc *OrderUseCase) ListOrderFulfillmentItems(ctx context.Context, fulfillmentID uuid.UUID) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	rows, err := uc.repo.ListOrderFulfillmentItems(ctx, fulfillmentID)
	if err != nil {
		return utils.NewResponse(utils.CodeError, "failed to list fulfillment items", err.Error())
	}
	return utils.NewResponse(utils.CodeOK, "fulfillment items listed", rows)
}

func (uc *OrderUseCase) DeleteOrderFulfillmentItem(ctx context.Context, itemID uuid.UUID) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	if err := uc.repo.DeleteOrderFulfillmentItem(ctx, itemID); err != nil {
		return utils.NewResponse(utils.CodeError, "failed to delete fulfillment item", err.Error())
	}
	return utils.NewResponse(utils.CodeOK, "fulfillment item deleted", nil)
}

// ListOrders lists orders with filters.
func (uc *OrderUseCase) ListOrders(ctx context.Context, orgID int32, status string) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}

	arg := repository.ListSalesOrdersV2Params{
		OrganizationID: orgID,
		StoreID:        pgtype.Int4{Valid: false},
		OrderStatus:    repository.NullOrderStatusV2{Valid: false},
		FromDate:       pgtype.Timestamp{Valid: false},
		ToDate:         pgtype.Timestamp{Valid: false},
		Limit:          50,
		Offset:         0,
	}

	if status != "" {
		arg.OrderStatus = repository.NullOrderStatusV2{
			OrderStatusV2: repository.OrderStatusV2(status),
			Valid:         true,
		}
	}

	orders, err := uc.repo.ListSalesOrdersV2(ctx, arg)
	if err != nil {
		return utils.NewResponse(utils.CodeError, "failed to list orders", nil)
	}

	return utils.NewResponse(utils.CodeOK, "orders listed successfully", orders)
}

// ListUnpostedSalesOrdersForSAP returns non-POS fulfilled/confirmed sales orders awaiting SAP posting.
func (uc *OrderUseCase) ListUnpostedSalesOrdersForSAP(ctx context.Context, orgID int32, limit int32) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	if limit <= 0 {
		limit = 50
	}
	orders, err := uc.repo.ListUnpostedSalesOrdersV2ForSAP(ctx, repository.ListUnpostedSalesOrdersV2ForSAPParams{
		OrganizationID: orgID,
		Limit:          limit,
	})
	if err != nil {
		return utils.NewResponse(utils.CodeError, "failed to list unposted sales orders", err.Error())
	}
	return utils.NewResponse(utils.CodeOK, "unposted sales orders listed", orders)
}

// ListApprovedPendingSalesOrdersForSAP returns non-POS sales orders approved for SAP upload.
func (uc *OrderUseCase) ListApprovedPendingSalesOrdersForSAP(ctx context.Context, orgID int32, limit int32) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	if limit <= 0 {
		limit = 50
	}
	orders, err := uc.repo.ListApprovedPendingSalesOrdersV2ForSAP(ctx, repository.ListApprovedPendingSalesOrdersV2ForSAPParams{
		OrganizationID: orgID,
		Limit:          limit,
	})
	if err != nil {
		return utils.NewResponse(utils.CodeError, "failed to list approved pending sales orders", err.Error())
	}
	return utils.NewResponse(utils.CodeOK, "approved pending sales orders listed", orders)
}

// MarkSalesOrderSAPSynced records SAP DocEntry/DocNum metadata on a sales order.
func (uc *OrderUseCase) MarkSalesOrderSAPSynced(ctx context.Context, orderID uuid.UUID, sapDocEntry, sapDocNum int) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	patch, _ := json.Marshal(map[string]any{
		"sap_doc_entry":  sapDocEntry,
		"sap_doc_num":    sapDocNum,
		"sap_posted_at":  time.Now().UTC().Format(time.RFC3339),
		"sap_sync_state": "synced",
	})
	row, err := uc.repo.MarkSalesOrderV2SAPSynced(ctx, repository.MarkSalesOrderV2SAPSyncedParams{
		ID:      orderID,
		Column2: patch,
	})
	if err != nil {
		return utils.NewResponse(utils.CodeError, "failed to mark sales order synced to SAP", err.Error())
	}
	return utils.NewResponse(utils.CodeOK, "sales order marked synced to SAP", row)
}
