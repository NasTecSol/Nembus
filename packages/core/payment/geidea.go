package payment

import (
	"context"
	"encoding/json"
	"fmt"
	"math"
	"strings"
	"time"

	"github.com/NasTecSol/nembus-core/payment/geidea"
)

// geideaAdapter wraps the existing Geidea Local ECR terminal flow (SA) behind GatewayAdapter.
type geideaAdapter struct {
	cfg AdapterConfig
}

func newGeideaAdapter(cfg AdapterConfig) (GatewayAdapter, error) {
	return &geideaAdapter{cfg: cfg}, nil
}

func (a *geideaAdapter) Provider() string    { return ProviderGeidea }
func (a *geideaAdapter) CountryCode() string { return "SA" }

func (a *geideaAdapter) now() time.Time {
	if a.cfg.Now != nil {
		return a.cfg.Now()
	}
	return time.Now()
}

func (a *geideaAdapter) clearingRole() string {
	return firstNonEmpty(a.cfg.ClearingRoleKey, DefaultSettlementRole)
}

func (a *geideaAdapter) driver() (geidea.TerminalDriver, error) {
	if a.cfg.DriverFactory != nil {
		return a.cfg.DriverFactory(map[string]interface{}{"is_test_mode": a.cfg.TestMode})
	}
	if a.cfg.TestMode {
		return geidea.NewSimulator(nil), nil
	}
	ip := strings.TrimSpace(a.cfg.Extra["terminal_ip"])
	if ip == "" {
		return nil, fmt.Errorf("%w: geidea terminal_ip is required", ErrNotConfigured)
	}
	return geidea.NewEcrTcpClient(ip, 90*time.Second, nil), nil
}

func mapGeideaStatus(status string) string {
	switch strings.ToLower(strings.TrimSpace(status)) {
	case geidea.StatusApproved:
		return StatusApproved
	case geidea.StatusDeclined:
		return StatusDeclined
	case geidea.StatusUncertain:
		return StatusUncertain
	case geidea.StatusInitiated:
		return StatusInitiated
	case geidea.StatusVoided:
		return StatusVoided
	default:
		return StatusUncertain
	}
}

// Initiate performs a Geidea Local ECR purchase through the terminal driver.
func (a *geideaAdapter) Initiate(ctx context.Context, req InitiateRequest) (*InitiateResult, error) {
	if err := validateInitiate(req); err != nil {
		return nil, err
	}
	driver, err := a.driver()
	if err != nil {
		return nil, err
	}
	resp, err := driver.Purchase(ctx, &geidea.PurchaseRequest{
		ECRReferenceID: req.Reference,
		Amount:         req.Amount.Major(),
		Currency:       defaultCurrency(req.Amount.Currency, "SAR"),
		Timeout:        90 * time.Second,
	})
	if err != nil {
		// Network drop / timeout on local ECR: report uncertain so the till can reconcile.
		return &InitiateResult{
			Provider:        ProviderGeidea,
			Status:          StatusUncertain,
			Reference:       req.Reference,
			ResponseMessage: err.Error(),
		}, nil
	}
	return &InitiateResult{
		Provider:         ProviderGeidea,
		Status:           mapGeideaStatus(resp.Status),
		Reference:        req.Reference,
		GatewayReference: firstNonEmpty(resp.RRN, resp.ECRReferenceID),
		AuthCode:         resp.AuthCode,
		MaskedAccount:    resp.MaskedPAN,
		ResponseCode:     resp.ResponseCode,
		ResponseMessage:  resp.ResponseMessage,
		Raw:              resp.RawResponse,
	}, nil
}

// VerifyCallback verifies a signed Geidea terminal/webhook callback.
func (a *geideaAdapter) VerifyCallback(_ context.Context, req CallbackRequest) (*CallbackResult, error) {
	params := copyParams(req.Params)
	if len(params) == 0 && len(req.Body) > 0 {
		params = parseFormOrJSON(req.Body)
	}
	if len(params) == 0 {
		return nil, fmt.Errorf("%w: empty callback", ErrInvalidRequest)
	}
	secret := strings.TrimSpace(a.cfg.Credentials.Secret)
	if secret == "" {
		if !a.cfg.TestMode {
			return nil, fmt.Errorf("%w: geidea callback secret is not configured", ErrMissingCredentials)
		}
	} else {
		provided := strings.ToUpper(strings.TrimSpace(params["signature"]))
		expected := canonicalHMACSignature(params, "signature", secret)
		if provided == "" || provided != expected {
			return nil, ErrInvalidSignature
		}
	}

	amountMinor := parseInt64(params["amount_minor"])
	if amountMinor == 0 && params["amount"] != "" {
		amountMinor = decimalStringToMinor(params["amount"])
	}
	res := &CallbackResult{
		Provider:         ProviderGeidea,
		Status:           mapGeideaStatus(firstNonEmpty(params["status"], params["response_code"])),
		Reference:        firstNonEmpty(params["reference"], params["ecr_reference_id"]),
		GatewayReference: firstNonEmpty(params["rrn"], params["gateway_reference"]),
		Amount:           Money{AmountMinor: amountMinor, Currency: defaultCurrency(params["currency"], "SAR")},
		ResponseCode:     params["response_code"],
		ResponseMessage:  params["response_message"],
		SignatureValid:   true,
	}
	if len(req.Body) > 0 {
		res.Raw = append(json.RawMessage(nil), req.Body...)
	}
	return res, nil
}

// Refund issues a Geidea terminal refund.
func (a *geideaAdapter) Refund(ctx context.Context, req RefundRequest) (*RefundResult, error) {
	if err := validateRefund(req); err != nil {
		return nil, err
	}
	driver, err := a.driver()
	if err != nil {
		return nil, err
	}
	resp, err := driver.Refund(ctx, &geidea.RefundRequest{
		ECRReferenceID: req.Reference,
		OriginalRRN:    firstNonEmpty(req.GatewayReference, req.OriginalReference),
		Amount:         req.Amount.Major(),
		Currency:       defaultCurrency(req.Amount.Currency, "SAR"),
	})
	if err != nil {
		return nil, err
	}
	return &RefundResult{
		Provider:         ProviderGeidea,
		Status:           mapGeideaStatus(resp.Status),
		Reference:        req.Reference,
		GatewayReference: firstNonEmpty(resp.RRN, req.GatewayReference, req.OriginalReference),
		Amount:           req.Amount,
		ResponseCode:     resp.ResponseCode,
		ResponseMessage:  resp.ResponseMessage,
		Raw:              resp.RawResponse,
	}, nil
}

// ReconcileClearing reconciles the Geidea terminal batch into balanced clearing GL legs.
func (a *geideaAdapter) ReconcileClearing(ctx context.Context, req ClearingRequest) (*ClearingResult, error) {
	driver, err := a.driver()
	if err != nil {
		return nil, err
	}
	batch, err := driver.ReconcileBatch(ctx)
	if err != nil {
		return nil, err
	}
	currency := defaultCurrency(req.Currency, "SAR")
	gross := req.GrossMinor
	count := 0
	batchRef := req.BatchReference
	if batch != nil {
		if gross == 0 && batch.TotalAmount > 0 {
			gross = int64(math.Round(batch.TotalAmount * 100))
		}
		count = batch.TotalCount
		batchRef = firstNonEmpty(batchRef, batch.BatchNumber)
	}
	fee := req.FeeMinor
	clearingRole := a.clearingRole()
	legs, err := BuildClearingLegs(clearingRole, a.cfg.SettlementRoleKey, a.cfg.GatewayFeeRoleKey, gross, fee, currency)
	if err != nil {
		return nil, err
	}
	return &ClearingResult{
		Provider:        ProviderGeidea,
		Status:          StatusApproved,
		BatchReference:  batchRef,
		Count:           count,
		GrossMinor:      gross,
		FeeMinor:        fee,
		SettlementMinor: gross - fee,
		Currency:        currency,
		ClearingRoleKey: clearingRole,
		Legs:            legs,
	}, nil
}
