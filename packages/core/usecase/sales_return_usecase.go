package usecase

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"math/big"
	"strconv"
	"strings"
	"time"

	"github.com/NasTecSol/nembus-core/repository"
	"github.com/NasTecSol/nembus-core/utils"
	"github.com/google/uuid"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
)

type SalesReturnUseCase struct {
	repo    *repository.Queries
	zatcaUC *ZatcaUseCase
}

func NewSalesReturnUseCase() *SalesReturnUseCase {
	return &SalesReturnUseCase{}
}

func (uc *SalesReturnUseCase) SetRepository(repo *repository.Queries) {
	uc.repo = repo
}

func (uc *SalesReturnUseCase) SetZatcaUseCase(zuc *ZatcaUseCase) {
	uc.zatcaUC = zuc
}

func (uc *SalesReturnUseCase) repoOrErr() *repository.Response {
	if uc.repo == nil {
		return utils.NewResponse(utils.CodeError, "repository not set", nil)
	}
	return nil
}

type ProcessReturnInput struct {
	StoreID               int32
	PosTerminalID         *int32
	TerminalCode          string
	CashierID             *int32
	SessionID             *uuid.UUID
	OriginalTransactionID *uuid.UUID
	CustomerID            *uuid.UUID
	ReturnReason          string
	Subtotal              string
	TaxAmount             string
	TotalRefundAmount     string
	RefundMethod          string
	RefundReference       string
	Lines                 []ProcessReturnLineInput
	// AuthorizedByUserID is set when a supervisor override was used to allow this return.
	// It is stored in the sales_return metadata for audit trail purposes.
	AuthorizedByUserID *int32
	RequestedByUserID  int32
}

type ProcessReturnLineInput struct {
	ProductID        int32
	ProductVariantID *int32
	OriginalLineID   *uuid.UUID
	Quantity         string
	UnitPrice        string
	RefundAmount     string
	ReturnToStock    bool
	SerialNumber     *string
	BatchNumber      *string
	Condition        string
	CostPrice        string
}

func (uc *SalesReturnUseCase) ProcessSalesReturn(ctx context.Context, in ProcessReturnInput) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	store, err := uc.repo.GetStore(ctx, in.StoreID)
	if err != nil {
		return utils.NewResponse(utils.CodeBadReq, "store not found for sales return", nil)
	}
	approvalPolicy, policyErr := uc.repo.GetApprovalPolicy(ctx, repository.GetApprovalPolicyParams{
		OrganizationID: store.OrganizationID,
		Domain:         "pos_return",
		Action:         "process",
	})
	if policyErr != nil && !errors.Is(policyErr, pgx.ErrNoRows) {
		return utils.NewResponse(utils.CodeError, "failed to read sales return approval policy: "+policyErr.Error(), nil)
	}
	approvalRequired := policyErr == nil && approvalPolicy.IsEnabled && approvalPolicy.RequiresApproval
	if approvalRequired && in.RequestedByUserID <= 0 {
		return utils.NewResponse(utils.CodeUnauthorized, "authenticated user is required to submit this return for approval", nil)
	}

	// 1. Prepare Return Header
	var posTerminalID int32
	if in.PosTerminalID != nil && *in.PosTerminalID > 0 {
		posTerminalID = *in.PosTerminalID
	} else if in.SessionID != nil && *in.SessionID != uuid.Nil {
		if session, err := uc.repo.GetSessionByID(ctx, *in.SessionID); err == nil {
			posTerminalID = session.PosTerminalID
		}
	}
	termCode := LookupTerminalCode(ctx, uc.repo, posTerminalID, in.TerminalCode)
	returnNumber := GenerateTerminalDocNumber("RET", termCode)

	subtotal, _ := uc.repo.ParseNumeric(ctx, in.Subtotal)
	taxAmount, _ := uc.repo.ParseNumeric(ctx, in.TaxAmount)
	totalRefund, _ := uc.repo.ParseNumeric(ctx, in.TotalRefundAmount)

	// Store disposition state on the return so approval application can be retried
	// safely without adjusting inventory twice.
	returnMetadata := map[string]interface{}{"inventory_approval_status": "not_required"}
	if approvalRequired {
		returnMetadata["inventory_approval_status"] = "pending"
	}
	if in.AuthorizedByUserID != nil {
		returnMetadata["authorized_by_user_id"] = *in.AuthorizedByUserID
	}
	metaBytes, _ := json.Marshal(returnMetadata)

	headerParams := repository.CreateSalesReturnParams{
		ReturnNumber:      returnNumber,
		StoreID:           in.StoreID,
		ReturnDate:        pgtype.Timestamp{Time: time.Now(), Valid: true},
		ReturnReason:      pgtype.Text{String: in.ReturnReason, Valid: in.ReturnReason != ""},
		Status:            pgtype.Text{String: "completed", Valid: true},
		Subtotal:          subtotal,
		TaxAmount:         taxAmount,
		TotalRefundAmount: totalRefund,
		RefundMethod:      pgtype.Text{String: in.RefundMethod, Valid: in.RefundMethod != ""},
		RefundReference:   pgtype.Text{String: in.RefundReference, Valid: in.RefundReference != ""},
		Metadata:          metaBytes,
	}

	if in.CashierID != nil {
		headerParams.CashierID = pgtype.Int4{Int32: *in.CashierID, Valid: true}
	}
	if in.SessionID != nil && *in.SessionID != uuid.Nil {
		headerParams.CashierSessionID = pgtype.UUID{Bytes: *in.SessionID, Valid: true}
	}
	if in.OriginalTransactionID != nil && *in.OriginalTransactionID != uuid.Nil {
		headerParams.OriginalTransactionID = pgtype.UUID{Bytes: *in.OriginalTransactionID, Valid: true}
	}
	if in.CustomerID != nil && *in.CustomerID != uuid.Nil {
		headerParams.CustomerID = pgtype.UUID{Bytes: *in.CustomerID, Valid: true}
	}

	salesReturn, err := uc.repo.CreateSalesReturn(ctx, headerParams)
	if err != nil {
		return utils.NewResponse(utils.CodeError, "failed to create return header: "+err.Error(), nil)
	}

	// 2. Prepare and Create Return Lines
	createdReturnLines := make([]repository.SalesReturnLine, 0, len(in.Lines))
	for i, l := range in.Lines {
		qty, _ := uc.repo.ParseNumeric(ctx, l.Quantity)
		uPrice, _ := uc.repo.ParseNumeric(ctx, l.UnitPrice)
		refAmount, _ := uc.repo.ParseNumeric(ctx, l.RefundAmount)

		// Validation: Check if returning more than available quantity on original line
		if l.OriginalLineID != nil && *l.OriginalLineID != uuid.Nil {
			prevReturned, prevErr := uc.repo.GetReturnedQuantityByLineID(ctx, pgtype.UUID{Bytes: *l.OriginalLineID, Valid: true})
			if prevErr == nil && prevReturned.Valid && qty.Valid {
				var prevQtyFloat float64
				if vPrev, vErr := prevReturned.Value(); vErr == nil && vPrev != nil {
					if s, ok := vPrev.(string); ok {
						prevQtyFloat, _ = strconv.ParseFloat(s, 64)
					}
				}
				var reqQtyFloat float64
				if vReq, vErr := qty.Value(); vErr == nil && vReq != nil {
					if s, ok := vReq.(string); ok {
						reqQtyFloat, _ = strconv.ParseFloat(s, 64)
					}
				}
				if reqQtyFloat <= 0 {
					return utils.NewResponse(utils.CodeError, fmt.Sprintf("invalid return quantity %.3f for line %d: must be greater than zero", reqQtyFloat, i+1), nil)
				}
				origLine, origErr := uc.repo.GetPosTransactionLineByID(ctx, *l.OriginalLineID)
				if origErr == nil && origLine.Quantity.Valid {
					var origQtyFloat float64
					if vOrig, vErr := origLine.Quantity.Value(); vErr == nil && vOrig != nil {
						if s, ok := vOrig.(string); ok {
							origQtyFloat, _ = strconv.ParseFloat(s, 64)
						}
					}
					if origQtyFloat > 0 && (reqQtyFloat+prevQtyFloat) > origQtyFloat {
						return utils.NewResponse(utils.CodeError, fmt.Sprintf("return quantity %.3f exceeds available returnable quantity %.3f (original: %.3f, previously returned: %.3f)", reqQtyFloat, origQtyFloat-prevQtyFloat, origQtyFloat, prevQtyFloat), nil)
					}
				}
			}
		}

		lineParams := repository.CreateSalesReturnLineParams{
			ReturnID:      salesReturn.ID,
			ProductID:     l.ProductID,
			Quantity:      qty,
			UnitPrice:     uPrice,
			RefundAmount:  refAmount,
			ReturnToStock: pgtype.Bool{Bool: l.ReturnToStock, Valid: true},
			Condition:     pgtype.Text{String: l.Condition, Valid: l.Condition != ""},
			LineNumber:    pgtype.Int4{Int32: int32(i + 1), Valid: true},
		}

		if l.ProductVariantID != nil {
			lineParams.ProductVariantID = pgtype.Int4{Int32: *l.ProductVariantID, Valid: true}
		}
		if l.OriginalLineID != nil && *l.OriginalLineID != uuid.Nil {
			lineParams.OriginalLineID = pgtype.UUID{Bytes: *l.OriginalLineID, Valid: true}
		}
		if l.SerialNumber != nil {
			lineParams.SerialNumber = pgtype.Text{String: *l.SerialNumber, Valid: true}
		}
		if l.BatchNumber != nil {
			lineParams.BatchNumber = pgtype.Text{String: *l.BatchNumber, Valid: true}
		}

		createdLine, err := uc.repo.CreateSalesReturnLine(ctx, lineParams)
		if err != nil {
			return utils.NewResponse(utils.CodeError, fmt.Sprintf("failed to create return line %d: %s", i+1, err.Error()), nil)
		}
		createdReturnLines = append(createdReturnLines, createdLine)
		if approvalRequired {
			// The refund record is committed now, but inventory disposition is
			// deferred to the approval accommodator.
			continue
		}

		// Condition determines the inventory disposition. Good items return to
		// sellable stock; every other condition is recorded as damaged/waste.
		condition := strings.ToLower(strings.TrimSpace(l.Condition))
		if condition == "" {
			condition = "good"
		}
		isGoodCondition := condition == "good"
		if l.ReturnToStock && isGoodCondition {
			// Return quantities are captured in the UOM used on the original sale,
			// while inventory_stock is maintained in the product's base UOM.
			stockQty := qty
			stockUomID := pgtype.Int4{}
			if l.OriginalLineID != nil && *l.OriginalLineID != uuid.Nil {
				if originalLine, lineErr := uc.repo.GetPosTransactionLineByID(ctx, *l.OriginalLineID); lineErr == nil && originalLine.UomID.Valid {
					if product, productErr := uc.repo.GetProduct(ctx, l.ProductID); productErr == nil && product.BaseUomID.Valid {
						stockUomID = product.BaseUomID
						if originalLine.UomID.Int32 != product.BaseUomID.Int32 {
							conversion, conversionErr := uc.repo.GetProductUOMConversion(ctx, repository.GetProductUOMConversionParams{
								ProductID: l.ProductID,
								FromUomID: originalLine.UomID.Int32,
								ToUomID:   product.BaseUomID.Int32,
							})
							if conversionErr == nil && conversion.ConversionFactor.Valid {
								factor := numericToFloat(conversion.ConversionFactor)
								if factor > 0 {
									stockQty = utils.Float64ToPgNumeric(numericToFloat(qty) * factor)
								}
							}
						}
					}
				}
			}
			handled, trackErr := uc.repo.ApplyTrackedSalesReturn(ctx, repository.ApplyTrackedSalesReturnParams{
				ReturnLineID: createdLine.ID, Quantity: stockQty,
			})
			if trackErr != nil {
				return utils.NewResponse(utils.CodeError, "apply tracked return: "+trackErr.Error(), nil)
			}
			if handled {
				continue
			}
			_, adjErr := uc.repo.AdjustInventoryStockByProductAndStore(ctx, repository.AdjustInventoryStockByProductAndStoreParams{
				ProductID:         l.ProductID,
				ProductVariantID:  lineParams.ProductVariantID,
				StoreID:           in.StoreID,
				QuantityOnHand:    stockQty,
				QuantityAvailable: stockQty,
			})
			if adjErr != nil {
				fmt.Printf("Warning: failed to adjust inventory stock on return: %v\n", adjErr)
			}

			// Determine unit cost and total cost for stock movement audit
			unitCost := uPrice
			if l.CostPrice != "" {
				if parsedCost, err := uc.repo.ParseNumeric(ctx, l.CostPrice); err == nil && parsedCost.Valid {
					unitCost = parsedCost
				}
			} else {
				if prod, pErr := uc.repo.GetProduct(ctx, l.ProductID); pErr == nil && prod.CostPrice.Valid {
					unitCost = prod.CostPrice
				}
			}

			totalCost := refAmount
			var costVal, qtyVal float64
			if cV, err := unitCost.Value(); err == nil && cV != nil {
				if s, ok := cV.(string); ok {
					costVal, _ = strconv.ParseFloat(s, 64)
				}
			}
			if qV, err := stockQty.Value(); err == nil && qV != nil {
				if s, ok := qV.(string); ok {
					qtyVal, _ = strconv.ParseFloat(s, 64)
				}
			}
			if costVal > 0 && qtyVal > 0 {
				if parsedTot, err := uc.repo.ParseNumeric(ctx, fmt.Sprintf("%.2f", costVal*qtyVal)); err == nil && parsedTot.Valid {
					totalCost = parsedTot
				}
			}

			_, movErr := uc.repo.CreateStockMovement(ctx, repository.CreateStockMovementParams{
				MovementType:     "return",
				ReferenceType:    pgtype.Text{String: "sales_return", Valid: true},
				ReferenceID:      pgtype.Text{String: salesReturn.ID.String(), Valid: true},
				ProductID:        l.ProductID,
				ProductVariantID: lineParams.ProductVariantID,
				ToStoreID:        pgtype.Int4{Int32: in.StoreID, Valid: true},
				Quantity:         stockQty,
				UomID:            stockUomID,
				BatchNumber:      lineParams.BatchNumber,
				SerialNumber:     lineParams.SerialNumber,
				MovementDate:     pgtype.Timestamp{Time: time.Now(), Valid: true},
				Status:           pgtype.Text{String: "completed", Valid: true},
				CostPerUnit:      unitCost,
				TotalValue:       totalCost,
				Metadata:         json.RawMessage([]byte("{}")),
			})
			if movErr != nil {
				fmt.Printf("Warning: failed to create stock movement on return: %v\n", movErr)
			}
		} else if !isGoodCondition {
			// There is no separate damaged quantity column in inventory_stock.
			// Track non-resalable returned items through the existing waste ledger.
			unitCost := uPrice
			if l.CostPrice != "" {
				if parsedCost, err := uc.repo.ParseNumeric(ctx, l.CostPrice); err == nil && parsedCost.Valid {
					unitCost = parsedCost
				}
			} else if prod, pErr := uc.repo.GetProduct(ctx, l.ProductID); pErr == nil && prod.CostPrice.Valid {
				unitCost = prod.CostPrice
			}
			totalCost := refAmount
			var costVal, qtyVal float64
			if cV, err := unitCost.Value(); err == nil && cV != nil {
				if s, ok := cV.(string); ok {
					costVal, _ = strconv.ParseFloat(s, 64)
				}
			}
			if qV, err := qty.Value(); err == nil && qV != nil {
				if s, ok := qV.(string); ok {
					qtyVal, _ = strconv.ParseFloat(s, 64)
				}
			}
			if costVal >= 0 && qtyVal > 0 {
				if parsedTotal, err := uc.repo.ParseNumeric(ctx, fmt.Sprintf("%.2f", costVal*qtyVal)); err == nil && parsedTotal.Valid {
					totalCost = parsedTotal
				}
			}
			reason := fmt.Sprintf("Customer Return - Condition: %s. Reason: %s", condition, in.ReturnReason)
			metadata, _ := json.Marshal(map[string]string{
				"return_id":      salesReturn.ID.String(),
				"return_line_id": createdLine.ID.String(),
				"condition":      condition,
			})
			_, wasteErr := uc.repo.CreateWasteLog(ctx, repository.CreateWasteLogParams{
				StoreID:     in.StoreID,
				ProductID:   pgtype.Int4{Int32: l.ProductID, Valid: true},
				WasteSource: "register",
				Quantity:    qty,
				UnitCost:    unitCost,
				TotalCost:   totalCost,
				Reason:      pgtype.Text{String: reason, Valid: true},
				WastedAt:    pgtype.Timestamp{Time: time.Now(), Valid: true},
				Metadata:    metadata,
			})
			if wasteErr != nil {
				fmt.Printf("Warning: failed to record damaged returned stock: %v\n", wasteErr)
			}
		}
	}

	var approvalRequestID *int64
	if approvalRequired {
		approvalLines := make([]map[string]interface{}, 0, len(createdReturnLines))
		lineSummaries := make([]string, 0, len(createdReturnLines))
		for _, line := range createdReturnLines {
			productName := fmt.Sprintf("Product #%d", line.ProductID)
			if product, productErr := uc.repo.GetProduct(ctx, line.ProductID); productErr == nil && product.Name != "" {
				productName = product.Name
			}
			condition := strings.TrimSpace(line.Condition.String)
			if condition == "" {
				condition = "good"
			}
			disposition := "record as waste"
			if line.ReturnToStock.Bool && strings.EqualFold(condition, "good") {
				disposition = "restock"
			} else if strings.EqualFold(condition, "good") {
				disposition = "no restock"
			}
			quantity := utils.NumericToString(line.Quantity)
			lineSummaries = append(lineSummaries, fmt.Sprintf("%s: %s, %s, %s", productName, quantity, condition, disposition))
			approvalLines = append(approvalLines, map[string]interface{}{
				"product_id":         line.ProductID,
				"product_name":       productName,
				"product_variant_id": line.ProductVariantID,
				"quantity":           utils.NumericToString(line.Quantity),
				"condition":          line.Condition.String,
				"return_to_stock":    line.ReturnToStock.Bool,
				"refund_amount":      utils.NumericToString(line.RefundAmount),
			})
		}
		payload, marshalErr := json.Marshal(map[string]interface{}{
			"return_id":               salesReturn.ID.String(),
			"return_number":           salesReturn.ReturnNumber,
			"store_id":                in.StoreID,
			"original_transaction_id": in.OriginalTransactionID,
			"total_refund_amount":     in.TotalRefundAmount,
			"lines_summary":           strings.Join(lineSummaries, "; "),
			"lines":                   approvalLines,
		})
		if marshalErr != nil {
			return utils.NewResponse(utils.CodeError, "failed to prepare sales return approval request", nil)
		}
		approvalsUC := NewApprovalsUseCase()
		approvalsUC.SetRepository(uc.repo)
		entityID := salesReturn.ID.String()
		request, submitErr := approvalsUC.Submit(ctx, ApprovalInput{
			OrganizationID: store.OrganizationID,
			Domain:         "pos_return",
			Action:         "process",
			EntityType:     "sales_return",
			EntityID:       &entityID,
			RequestedBy:    in.RequestedByUserID,
			Summary:        fmt.Sprintf("Sales return %s requires inventory disposition approval", returnNumber),
			Payload:        payload,
			Notes:          &in.ReturnReason,
		})
		if submitErr != nil {
			return utils.NewResponse(utils.CodeError, "failed to create sales return approval request: "+submitErr.Error(), nil)
		}
		approvalRequestID = &request.ID
	}

	// 3. Update original POS transaction status if referenced
	if in.OriginalTransactionID != nil && *in.OriginalTransactionID != uuid.Nil {
		newStatus := "partially_refunded"
		origTxn, err := uc.repo.GetPosTransaction(ctx, *in.OriginalTransactionID)
		if err == nil && origTxn.TotalAmount.Valid && totalRefund.Valid {
			if origTxn.TotalAmount.Int != nil && totalRefund.Int != nil && origTxn.TotalAmount.Int.Cmp(totalRefund.Int) <= 0 {
				newStatus = "refunded"
			}
		}
		err = uc.repo.UpdatePOSTransactionStatus(ctx, repository.UpdatePOSTransactionStatusParams{
			ID:     *in.OriginalTransactionID,
			Status: pgtype.Text{String: newStatus, Valid: true},
		})
		if err != nil {
			fmt.Printf("Warning: failed to update pos_transaction status: %s\n", err.Error())
		}
	}

	// 4. Adjust drawer expected_balance for cash/drawer refunds
	if in.SessionID != nil && *in.SessionID != uuid.Nil && totalRefund.Valid && (in.RefundMethod == "cash" || in.RefundMethod == "") {
		negRefund := totalRefund
		if negRefund.Int != nil {
			negRefund = pgtype.Numeric{Int: new(big.Int).Neg(negRefund.Int), Exp: negRefund.Exp, Valid: true}
		}

		err = uc.repo.UpdateSessionExpectedBalance(ctx, repository.UpdateSessionExpectedBalanceParams{
			ID:              *in.SessionID,
			ExpectedBalance: negRefund,
		})
		if err != nil {
			fmt.Printf("Error: failed to update session balance for refund: %s\n", err.Error())
		}
	}

	// 5. F2.4: ZATCA Phase 2 Credit Note Signing (381)
	var qrCode string
	var zatcaUUID string
	if uc.zatcaUC != nil && uc.zatcaUC.GetConfig() != nil {
		store, storeErr := uc.repo.GetStore(ctx, in.StoreID)
		if storeErr == nil {
			org, orgErr := uc.repo.GetOrganization(ctx, store.OrganizationID)
			enabled, enableErr := OrganizationZatcaEnabled(&org)
			if orgErr == nil && enableErr == nil && enabled {
				var device repository.ZatcaDeviceConfig
				var devErr error
				var origInvoiceNumber string
				var originalDeviceID int32
				if in.OriginalTransactionID != nil && *in.OriginalTransactionID != uuid.Nil {
					origTxn, err := uc.repo.GetPosTransaction(ctx, *in.OriginalTransactionID)
					if err == nil {
						origInvoiceNumber, _ = uc.zatcaUC.OriginalIssuedInvoiceNumber(ctx, &origTxn)
						if doc, err := uc.zatcaUC.IssuedTransactionDocument(ctx, &origTxn); err == nil {
							originalDeviceID = doc.DeviceConfigID
						}
					}
				}
				if originalDeviceID > 0 {
					device, devErr = uc.repo.GetZatcaDeviceConfig(ctx, originalDeviceID)
				} else {
					var terminal pgtype.Int4
					if in.SessionID != nil && *in.SessionID != uuid.Nil {
						if session, err := uc.repo.GetSessionByID(ctx, *in.SessionID); err == nil {
							terminal = pgtype.Int4{Int32: session.PosTerminalID, Valid: true}
						}
					}
					device, devErr = uc.zatcaUC.SelectZatcaDevice(ctx, store.OrganizationID, terminal, salesReturn.Metadata)
				}
				if devErr == nil {
					if device.OrganizationID != store.OrganizationID || !device.IsActive.Bool || device.IsRevoked.Bool {
						devErr = fmt.Errorf("original ZATCA device is unavailable")
					}
					if _, err := ZatcaDeviceEnvironment(&device); err != nil {
						devErr = err
					}
				}
				if devErr == nil {

					// ZATCA Credit Note (381) strictly requires BillingReference to the original tax invoice
					if origInvoiceNumber != "" {
						signedDoc, _, signErr := uc.zatcaUC.SignCreditNote(ctx, &salesReturn, createdReturnLines, origInvoiceNumber, &org, &device)
						if signErr == nil && signedDoc != nil {
							qrCode = signedDoc.QRCode
							zatcaUUID = signedDoc.ZatcaUUID

							var metaMap map[string]interface{}
							if len(salesReturn.Metadata) > 0 {
								_ = json.Unmarshal(salesReturn.Metadata, &metaMap)
							}
							if metaMap == nil {
								metaMap = make(map[string]interface{})
							}
							metaMap["qr_code_base64"] = signedDoc.QRCode
							metaMap["icv"] = signedDoc.ICV
							metaMap["zatca_uuid"] = signedDoc.ZatcaUUID
							if updatedMeta, mErr := json.Marshal(metaMap); mErr == nil {
								salesReturn.Metadata = updatedMeta
								if uErr := uc.repo.UpdateSalesReturnMetadata(ctx, repository.UpdateSalesReturnMetadataParams{
									ID:       salesReturn.ID,
									Metadata: updatedMeta,
								}); uErr != nil {
									fmt.Printf("Warning: failed to persist sales_return metadata: %v\n", uErr)
								}
							}
						}
					}
				}
			}
		}
	}

	message := "sales return processed successfully"
	inventoryStatus := "applied"
	if approvalRequired {
		message = "sales return submitted; inventory disposition is awaiting approval"
		inventoryStatus = "pending"
	}
	return utils.NewResponse(utils.CodeCreated, message, ProcessSalesReturnOutput{
		SalesReturn:                salesReturn,
		Lines:                      createdReturnLines,
		QRCode:                     qrCode,
		ZatcaUUID:                  zatcaUUID,
		ApprovalRequestID:          approvalRequestID,
		InventoryDispositionStatus: inventoryStatus,
	})
}

// ProcessSalesReturnOutput represents the result of processing a sales return.
type ProcessSalesReturnOutput struct {
	repository.SalesReturn
	Lines                      []repository.SalesReturnLine `json:"lines"`
	QRCode                     string                       `json:"qr_code,omitempty"`
	ZatcaUUID                  string                       `json:"zatca_uuid,omitempty"`
	ApprovalRequestID          *int64                       `json:"approval_request_id,omitempty"`
	InventoryDispositionStatus string                       `json:"inventory_disposition_status"`
}

type SalesReturnResult = ProcessSalesReturnOutput

// ListUnpostedSalesReturnsForSAP returns completed sales returns awaiting SAP Credit Note creation.
func (uc *SalesReturnUseCase) ListUnpostedSalesReturnsForSAP(ctx context.Context, storeID int32, limit int32) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	if limit <= 0 {
		limit = 50
	}
	rows, err := uc.repo.ListUnpostedSalesReturnsForSAP(ctx, repository.ListUnpostedSalesReturnsForSAPParams{
		StoreID: storeID,
		Limit:   limit,
	})
	if err != nil {
		return utils.NewResponse(utils.CodeError, err.Error(), nil)
	}
	return utils.NewResponse(utils.CodeOK, "unposted sales returns fetched", rows)
}

// ListSalesReturnLinesDetailedForSAP returns sales return lines enriched with SKU, UoM, and SAP tax metadata.
func (uc *SalesReturnUseCase) ListSalesReturnLinesDetailedForSAP(ctx context.Context, returnID uuid.UUID) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	rows, err := uc.repo.ListSalesReturnLinesDetailedForSAP(ctx, returnID)
	if err != nil {
		return utils.NewResponse(utils.CodeError, err.Error(), nil)
	}
	return utils.NewResponse(utils.CodeOK, "sales return lines fetched", rows)
}

// MarkSalesReturnSAPSynced records SAP DocEntry/DocNum metadata on a sales return.
func (uc *SalesReturnUseCase) MarkSalesReturnSAPSynced(ctx context.Context, returnID uuid.UUID, sapDocEntry, sapDocNum int) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	patch, _ := json.Marshal(map[string]any{
		"sap_doc_entry":  sapDocEntry,
		"sap_doc_num":    sapDocNum,
		"sap_posted_at":  time.Now().UTC().Format(time.RFC3339),
		"sap_sync_state": "synced",
	})
	row, err := uc.repo.MarkSalesReturnSAPSynced(ctx, repository.MarkSalesReturnSAPSyncedParams{
		ID:      returnID,
		Column2: patch,
	})
	if err != nil {
		return utils.NewResponse(utils.CodeError, err.Error(), nil)
	}
	return utils.NewResponse(utils.CodeOK, "sales return marked synced to SAP", row)
}
