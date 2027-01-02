package handler

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"strings"

	"github.com/NasTecSol/nembus-core/middleware"
	"github.com/NasTecSol/nembus-core/repository"
	"github.com/NasTecSol/nembus-core/usecase"
	"github.com/NasTecSol/nembus-core/utils"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
)

// QuickSaleItemRequest is one basket line from the SME "Scan to Sell" screen.
type QuickSaleItemRequest struct {
	Name      string  `json:"name"`
	Barcode   string  `json:"barcode"`
	ProductID int32   `json:"product_id"`
	Quantity  float64 `json:"quantity" binding:"required,gt=0"`
	UnitPrice float64 `json:"unit_price" binding:"gte=0"`
	TaxRate   float64 `json:"tax_rate"`
	CostPrice float64 `json:"cost_price"`
	LineTotal float64 `json:"line_total"`
}

// QuickSaleRequest is the payload for POST /api/v1/pos/quick-sales.
// Store, terminal, cashier and cashier session are resolved server-side from the
// authenticated user so SME clients never have to manage them.
type QuickSaleRequest struct {
	Source        string                 `json:"source"`
	ClientSaleID  string                 `json:"client_sale_id"`
	StoreID       int32                  `json:"store_id"`
	PaymentMethod string                 `json:"payment_method"`
	Currency      string                 `json:"currency"`
	Subtotal      float64                `json:"subtotal"`
	TaxAmount     float64                `json:"tax_amount"`
	TotalAmount   float64                `json:"total_amount" binding:"required,gt=0"`
	Items         []QuickSaleItemRequest `json:"items" binding:"required,min=1,dive"`
}

func f2(v float64) string { return strconv.FormatFloat(v, 'f', 2, 64) }

// CreateQuickSale handles POST /api/v1/pos/quick-sales.
// It resolves the default store/terminal/cashier session for the caller, maps
// basket lines to catalog products, then delegates to PosUseCase.CreateTransaction
// and records the payment, so the sale is persisted like any POS checkout.
func (h *PosHandler) CreateQuickSale(c *gin.Context) {
	repo := h.getRepositoryFromContext(c)
	if repo == nil {
		return
	}
	var req QuickSaleRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, err.Error(), nil))
		return
	}
	ctx := c.Request.Context()

	raw, _ := c.Get(string(middleware.UserIDKey))
	userStr, _ := raw.(string)
	userID64, err := strconv.ParseInt(userStr, 10, 32)
	if err != nil || userID64 <= 0 {
		c.JSON(http.StatusUnauthorized, utils.NewResponse(utils.CodeUnauthorized, "authenticated user required", nil))
		return
	}
	userID := int32(userID64)

	// 1. Store
	storeID := req.StoreID
	if storeID <= 0 {
		stores, sErr := repo.GetUserStores(ctx, userID)
		if sErr != nil || len(stores) == 0 {
			c.JSON(http.StatusConflict, utils.NewResponse(utils.CodeBadReq, "no store is assigned to this user", nil))
			return
		}
		storeID = stores[0].ID
	}

	// 2. Terminal
	terminals, err := repo.ListActivePOSTerminalsByStore(ctx, storeID)
	if err != nil || len(terminals) == 0 {
		c.JSON(http.StatusConflict, utils.NewResponse(utils.CodeBadReq, "no active POS terminal configured for this store", nil))
		return
	}
	terminal := terminals[0]

	// 3. Cashier (auto-provision one per user/store for SME mode)
	cashier, err := repo.GetCashierByUserID(ctx, repository.GetCashierByUserIDParams{UserID: userID, StoreID: storeID})
	if err != nil {
		if !errors.Is(err, pgx.ErrNoRows) {
			c.JSON(http.StatusInternalServerError, utils.NewResponse(utils.CodeError, "failed to resolve cashier: "+err.Error(), nil))
			return
		}
		cashier, err = repo.CreateCashierWithDefaults(ctx, repository.CreateCashierWithDefaultsParams{
			UserID: userID, StoreID: storeID, CashierCode: fmt.Sprintf("SME-%d-%d", storeID, userID),
		})
		if err != nil {
			c.JSON(http.StatusInternalServerError, utils.NewResponse(utils.CodeError, "failed to create cashier: "+err.Error(), nil))
			return
		}
	}

	// 4. Cashier session (reuse open session, otherwise open one)
	var sessionID uuid.UUID
	var sessionTerminal int32
	if sess, sErr := repo.GetActiveSessionByCashier(ctx, cashier.ID); sErr == nil {
		sessionID, sessionTerminal = sess.ID, sess.PosTerminalID
	} else if errors.Is(sErr, pgx.ErrNoRows) {
		zero, _ := repo.ParseNumeric(ctx, "0")
		opened, oErr := repo.CreateCashierSession(ctx, repository.CreateCashierSessionParams{
			CashierID:      cashier.ID,
			PosTerminalID:  terminal.ID,
			SessionNumber:  usecase.GenerateTerminalDocNumber("SES", terminal.TerminalCode),
			OpeningBalance: zero,
			Metadata:       json.RawMessage(`{"source":"quick_sale_auto"}`),
		})
		if oErr != nil {
			c.JSON(http.StatusInternalServerError, utils.NewResponse(utils.CodeError, "failed to open cashier session: "+oErr.Error(), nil))
			return
		}
		sessionID, sessionTerminal = opened.ID, opened.PosTerminalID
	} else {
		c.JSON(http.StatusInternalServerError, utils.NewResponse(utils.CodeError, "failed to resolve cashier session: "+sErr.Error(), nil))
		return
	}
	if sessionTerminal <= 0 {
		sessionTerminal = terminal.ID
	}

	// 5. Lines: map each basket item to a catalog product
	lines := make([]CreatePosTransactionLineRequest, 0, len(req.Items))
	var unresolved []string
	for i, it := range req.Items {
		pid := it.ProductID
		if pid <= 0 && strings.TrimSpace(it.Barcode) != "" {
			if p, pErr := repo.PosGetProductByBarcode(ctx, strings.TrimSpace(it.Barcode), storeID); pErr == nil {
				pid = p.ProductID
			}
		}
		if pid <= 0 {
			label := strings.TrimSpace(it.Barcode)
			if label == "" {
				label = it.Name
			}
			unresolved = append(unresolved, label)
			continue
		}
		lineTotal := it.Quantity * it.UnitPrice
		if it.LineTotal > 0 {
			lineTotal = it.LineTotal
		}
		n := int32(i + 1)
		lines = append(lines, CreatePosTransactionLineRequest{
			LineNumber: &n,
			ProductID:  pid,
			Quantity:   strconv.FormatFloat(it.Quantity, 'f', -1, 64),
			UnitPrice:  f2(it.UnitPrice),
			Subtotal:   f2(it.Quantity * it.UnitPrice),
			LineTotal:  f2(lineTotal),
			CostPrice:  f2(it.CostPrice),
			Metadata:   map[string]any{"name": it.Name, "barcode": it.Barcode, "tax_rate": it.TaxRate},
		})
	}
	if len(unresolved) > 0 {
		c.JSON(http.StatusUnprocessableEntity, utils.NewResponse(utils.CodeBadReq,
			"items not found in catalog: "+strings.Join(unresolved, ", "), gin.H{"unresolved_items": unresolved}))
		return
	}

	// 6. Create transaction via the standard checkout use case
	checkoutUC := usecase.NewPosUseCase()
	checkoutUC.SetRepository(repo)
	if h.zatcaConfig != nil {
		zatcaUC := usecase.NewZatcaUseCase(h.zatcaConfig)
		zatcaUC.SetRepository(repo)
		checkoutUC.SetZatcaUseCase(zatcaUC)
	}
	input, perr := h.buildQuickSaleInput(c, repo, &req, storeID, sessionTerminal, terminal.TerminalCode, cashier.ID, sessionID, lines)
	if perr != "" {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, perr, nil))
		return
	}
	resp := checkoutUC.CreateTransaction(ctx, input)
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		c.JSON(resp.StatusCode, resp)
		return
	}

	// 7. Record payment
	if out, ok := resp.Data.(usecase.CreateTransactionOutput); ok {
		method := strings.ToLower(strings.TrimSpace(req.PaymentMethod))
		if method == "" {
			method = "cash"
		}
		amount, _ := repo.ParseNumeric(ctx, f2(req.TotalAmount))
		meta, _ := json.Marshal(map[string]any{"source": "quick_sale", "change_given": 0})
		payResp := checkoutUC.ProcessPOSPayment(ctx, repository.AddPaymentToTransactionParams{
			TransactionID: out.ID, PaymentMethod: method, Amount: amount, Metadata: meta,
		})
		if payResp.StatusCode < 200 || payResp.StatusCode >= 300 {
			c.JSON(payResp.StatusCode, utils.NewResponse(payResp.StatusCode,
				"transaction "+out.ID.String()+" created but payment failed: "+payResp.Message, gin.H{"transaction_id": out.ID}))
			return
		}
	}
	c.JSON(http.StatusCreated, resp)
}

func (h *PosHandler) buildQuickSaleInput(c *gin.Context, repo *repository.Queries, req *QuickSaleRequest,
	storeID, terminalID int32, terminalCode string, cashierID int32, sessionID uuid.UUID,
	lines []CreatePosTransactionLineRequest) (*usecase.PosCreateTransactionInput, string) {
	ctx := c.Request.Context()
	num := func(v string) (n pgtype.Numeric, ok bool) {
		x, err := repo.ParseNumeric(ctx, v)
		return x, err == nil
	}
	subtotal, ok1 := num(f2(req.Subtotal))
	tax, ok2 := num(f2(req.TaxAmount))
	total, ok3 := num(f2(req.TotalAmount))
	zero, _ := num("0")
	if !ok1 || !ok2 || !ok3 {
		return nil, "invalid amount format"
	}
	in := &usecase.PosCreateTransactionInput{
		StoreID: storeID, PosTerminalID: terminalID, TerminalCode: terminalCode,
		CashierSessionID: sessionID, CashierID: cashierID,
		Subtotal: subtotal, TaxAmount: tax, DiscountAmount: zero, TotalAmount: total, TotalCost: zero,
	}
	meta, _ := json.Marshal(map[string]any{
		"source": "sme_mobile_quick_sale", "client_sale_id": req.ClientSaleID,
		"currency": req.Currency, "payment_method": req.PaymentMethod,
	})
	in.Metadata = meta
	for _, l := range lines {
		q, e1 := repo.ParseNumeric(ctx, l.Quantity)
		up, e2 := repo.ParseNumeric(ctx, l.UnitPrice)
		st, e3 := repo.ParseNumeric(ctx, l.Subtotal)
		lt, e4 := repo.ParseNumeric(ctx, l.LineTotal)
		cp, e5 := repo.ParseNumeric(ctx, l.CostPrice)
		if e1 != nil || e2 != nil || e3 != nil || e4 != nil || e5 != nil {
			return nil, "invalid line amount format"
		}
		lm, _ := json.Marshal(l.Metadata)
		in.Lines = append(in.Lines, usecase.PosCreateTransactionLineInput{
			LineNumber: l.LineNumber, ProductID: l.ProductID, Quantity: q, UnitPrice: up,
			DiscountAmount: zero, TaxAmount: zero, Subtotal: st, LineTotal: lt, CostPrice: cp, Metadata: lm,
		})
	}
	return in, ""
}
