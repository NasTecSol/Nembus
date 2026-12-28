package payment

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"strconv"
	"strings"
	"time"
)

const (
	jazzCashSandboxEndpoint = "https://sandbox.jazzcash.com.pk/CustomerPortal/transactionmanagement/merchantform/"
	jazzCashLiveEndpoint    = "https://payments.jazzcash.com.pk/CustomerPortal/transactionmanagement/merchantform/"
	jazzCashTimeLayout      = "20060102150405"
)

// jazzCashAdapter implements the JazzCash (PK) hosted payment gateway boundary.
// Requests are signed with an HMAC-SHA256 integrity hash over sorted pp_* fields.
type jazzCashAdapter struct {
	cfg AdapterConfig
}

func newJazzCashAdapter(cfg AdapterConfig) (GatewayAdapter, error) {
	if strings.TrimSpace(cfg.Credentials.MerchantID) == "" {
		return nil, fmt.Errorf("%w: jazzcash merchant_id is required", ErrMissingCredentials)
	}
	if strings.TrimSpace(cfg.Credentials.Secret) == "" {
		return nil, fmt.Errorf("%w: jazzcash integrity salt is required", ErrMissingCredentials)
	}
	return &jazzCashAdapter{cfg: cfg}, nil
}

func (a *jazzCashAdapter) Provider() string    { return ProviderJazzCash }
func (a *jazzCashAdapter) CountryCode() string { return "PK" }

func (a *jazzCashAdapter) now() time.Time {
	if a.cfg.Now != nil {
		return a.cfg.Now()
	}
	return time.Now()
}

func (a *jazzCashAdapter) endpoint() string {
	if ep := strings.TrimSpace(a.cfg.EndpointURL); ep != "" {
		return ep
	}
	if a.cfg.TestMode {
		return jazzCashSandboxEndpoint
	}
	return jazzCashLiveEndpoint
}

func (a *jazzCashAdapter) clearingRole() string {
	return firstNonEmpty(a.cfg.ClearingRoleKey, DefaultSettlementRole)
}

func (a *jazzCashAdapter) password() string {
	return firstNonEmpty(a.cfg.Credentials.Password, a.cfg.Credentials.Extra["password"])
}

// JazzCashSecureHash computes the canonical JazzCash integrity hash:
// HMAC-SHA256(key = integritySalt, data = salt + "&" + sorted "pp_*=value" pairs),
// excluding pp_SecureHash and empty values, returned as uppercase hex.
func JazzCashSecureHash(params map[string]string, integritySalt string) string {
	canonical := canonicalParamsString(params, "pp_SecureHash")
	mac := hmac.New(sha256.New, []byte(integritySalt))
	mac.Write([]byte(integritySalt + "&" + canonical))
	return strings.ToUpper(hex.EncodeToString(mac.Sum(nil)))
}

func mapJazzCashStatus(code string) string {
	switch strings.TrimSpace(code) {
	case "000":
		return StatusApproved
	case "":
		return StatusUncertain
	default:
		return StatusDeclined
	}
}

// Initiate builds a signed JazzCash hosted redirect request.
func (a *jazzCashAdapter) Initiate(_ context.Context, req InitiateRequest) (*InitiateResult, error) {
	if err := validateInitiate(req); err != nil {
		return nil, err
	}
	now := a.now()
	currency := defaultCurrency(req.Amount.Currency, "PKR")
	fields := map[string]string{
		"pp_Version":           "1.1",
		"pp_TxnType":           "MWALLET",
		"pp_Language":          "EN",
		"pp_MerchantID":        a.cfg.Credentials.MerchantID,
		"pp_TxnRefNo":          req.Reference,
		"pp_Amount":            strconv.FormatInt(req.Amount.AmountMinor, 10),
		"pp_TxnCurrency":       currency,
		"pp_TxnDateTime":       now.UTC().Format(jazzCashTimeLayout),
		"pp_TxnExpiryDateTime": now.UTC().Add(30 * time.Minute).Format(jazzCashTimeLayout),
		"pp_BillReference":     req.Reference,
		"pp_Description":       defaultString(req.Description, "Payment"),
		"pp_ReturnURL":         req.ReturnURL,
		"pp_SecureHashType":    "HMAC-SHA256",
	}
	if req.CustomerMobile != "" {
		fields["pp_MobileNumber"] = req.CustomerMobile
	}
	if req.CustomerEmail != "" {
		fields["pp_EmailAddress"] = req.CustomerEmail
	}
	if pw := a.password(); pw != "" {
		fields["pp_Password"] = pw
	}
	for k, v := range fields {
		if strings.TrimSpace(v) == "" {
			delete(fields, k)
		}
	}
	fields["pp_SecureHash"] = JazzCashSecureHash(fields, a.cfg.Credentials.Secret)
	return &InitiateResult{
		Provider:        ProviderJazzCash,
		Status:          StatusPending,
		Reference:       req.Reference,
		RedirectURL:     a.endpoint(),
		RequestFields:   fields,
		ResponseMessage: "signed JazzCash redirect request built",
	}, nil
}

// VerifyCallback verifies the pp_SecureHash of a JazzCash callback.
func (a *jazzCashAdapter) VerifyCallback(_ context.Context, req CallbackRequest) (*CallbackResult, error) {
	params := copyParams(req.Params)
	if len(params) == 0 && len(req.Body) > 0 {
		params = parseFormOrJSON(req.Body)
	}
	if len(params) == 0 {
		return nil, fmt.Errorf("%w: empty callback", ErrInvalidRequest)
	}
	provided := strings.ToUpper(strings.TrimSpace(firstNonEmpty(params["pp_SecureHash"], params["secure_hash"])))
	if provided == "" {
		return nil, fmt.Errorf("%w: missing pp_SecureHash", ErrInvalidSignature)
	}
	delete(params, "secure_hash")
	params["pp_SecureHash"] = provided
	expected := JazzCashSecureHash(params, a.cfg.Credentials.Secret)
	if !hmac.Equal([]byte(provided), []byte(expected)) {
		return nil, ErrInvalidSignature
	}
	code := strings.TrimSpace(params["pp_ResponseCode"])
	res := &CallbackResult{
		Provider:         ProviderJazzCash,
		Status:           mapJazzCashStatus(code),
		Reference:        firstNonEmpty(params["pp_TxnRefNo"], params["pp_BillReference"]),
		GatewayReference: firstNonEmpty(params["pp_RetreivalReferenceNo"], params["pp_RetrievalReferenceNo"]),
		Amount: Money{
			AmountMinor: parseInt64(params["pp_Amount"]),
			Currency:    defaultCurrency(params["pp_TxnCurrency"], "PKR"),
		},
		ResponseCode:    code,
		ResponseMessage: firstNonEmpty(params["pp_ResponseMessage"], params["pp_ResponseErrorDesc"]),
		SignatureValid:  true,
	}
	if len(req.Body) > 0 {
		res.Raw = append(json.RawMessage(nil), req.Body...)
	}
	return res, nil
}

// Refund builds a signed JazzCash refund request.
func (a *jazzCashAdapter) Refund(_ context.Context, req RefundRequest) (*RefundResult, error) {
	if err := validateRefund(req); err != nil {
		return nil, err
	}
	now := a.now()
	fields := map[string]string{
		"pp_Version":          "1.1",
		"pp_TxnType":          "REFUND",
		"pp_Language":         "EN",
		"pp_MerchantID":       a.cfg.Credentials.MerchantID,
		"pp_TxnRefNo":         req.Reference,
		"pp_OriginalTxnRefNo": req.OriginalReference,
		"pp_Amount":           strconv.FormatInt(req.Amount.AmountMinor, 10),
		"pp_TxnCurrency":      defaultCurrency(req.Amount.Currency, "PKR"),
		"pp_TxnDateTime":      now.UTC().Format(jazzCashTimeLayout),
		"pp_BillReference":    req.Reference,
		"pp_Description":      defaultString(req.Reason, "Refund"),
		"pp_SecureHashType":   "HMAC-SHA256",
	}
	if rrn := firstNonEmpty(req.GatewayReference, req.Metadata["retrieval_reference_no"]); rrn != "" {
		fields["pp_RetrievalReferenceNo"] = rrn
	}
	if pw := a.password(); pw != "" {
		fields["pp_Password"] = pw
	}
	for k, v := range fields {
		if strings.TrimSpace(v) == "" {
			delete(fields, k)
		}
	}
	fields["pp_SecureHash"] = JazzCashSecureHash(fields, a.cfg.Credentials.Secret)
	return &RefundResult{
		Provider:         ProviderJazzCash,
		Status:           StatusPending,
		Reference:        req.Reference,
		GatewayReference: firstNonEmpty(req.GatewayReference, fields["pp_RetrievalReferenceNo"]),
		Amount:           req.Amount,
		RequestFields:    fields,
		ResponseMessage:  "signed JazzCash refund request built",
	}, nil
}

// ReconcileClearing builds a signed JazzCash settlement reconciliation request and
// balanced clearing GL legs.
func (a *jazzCashAdapter) ReconcileClearing(_ context.Context, req ClearingRequest) (*ClearingResult, error) {
	now := a.now()
	from := req.DateFrom
	if from.IsZero() {
		from = now.AddDate(0, 0, -1)
	}
	to := req.DateTo
	if to.IsZero() {
		to = now
	}
	currency := defaultCurrency(req.Currency, "PKR")
	fields := map[string]string{
		"pp_Version":        "1.1",
		"pp_TxnType":        "RECON",
		"pp_MerchantID":     a.cfg.Credentials.MerchantID,
		"pp_DateFrom":       from.UTC().Format("20060102"),
		"pp_DateTo":         to.UTC().Format("20060102"),
		"pp_TxnCurrency":    currency,
		"pp_SecureHashType": "HMAC-SHA256",
	}
	if ref := strings.TrimSpace(req.BatchReference); ref != "" {
		fields["pp_BatchReference"] = ref
	}
	if pw := a.password(); pw != "" {
		fields["pp_Password"] = pw
	}
	fields["pp_SecureHash"] = JazzCashSecureHash(fields, a.cfg.Credentials.Secret)

	clearingRole := a.clearingRole()
	legs, err := BuildClearingLegs(clearingRole, a.cfg.SettlementRoleKey, a.cfg.GatewayFeeRoleKey, req.GrossMinor, req.FeeMinor, currency)
	if err != nil {
		return nil, err
	}
	return &ClearingResult{
		Provider:        ProviderJazzCash,
		Status:          StatusPending,
		BatchReference:  req.BatchReference,
		GrossMinor:      req.GrossMinor,
		FeeMinor:        req.FeeMinor,
		SettlementMinor: req.GrossMinor - req.FeeMinor,
		Currency:        currency,
		ClearingRoleKey: clearingRole,
		Legs:            legs,
		RequestFields:   fields,
	}, nil
}
