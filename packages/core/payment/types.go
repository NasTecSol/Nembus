package payment

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"
)

// Sentinel errors returned by the payment gateway boundary.
var (
	ErrUnknownProvider    = errors.New("payment: unknown gateway provider")
	ErrGatewayDisabled    = errors.New("payment: payment method is disabled or not a gateway")
	ErrCountryMismatch    = errors.New("payment: gateway is not supported for tenant country")
	ErrMissingCredentials = errors.New("payment: gateway credentials are missing")
	ErrInvalidSignature   = errors.New("payment: callback signature verification failed")
	ErrInvalidRequest     = errors.New("payment: invalid payment request")
	ErrUnsupported        = errors.New("payment: operation not supported by adapter")
	ErrNotConfigured      = errors.New("payment: gateway is not configured")
	ErrMethodNotFound     = errors.New("payment: payment method not found")
)

// Canonical cross-gateway payment statuses.
const (
	StatusInitiated = "initiated"
	StatusPending   = "pending"
	StatusApproved  = "approved"
	StatusDeclined  = "declined"
	StatusVoided    = "voided"
	StatusRefunded  = "refunded"
	StatusUncertain = "uncertain"
	StatusFailed    = "failed"
)

// Canonical GL entry sides.
const (
	SideDebit  = "DR"
	SideCredit = "CR"
)

// Supported provider identifiers (tenant_payment_methods.provider).
const (
	ProviderGeidea    = "geidea"
	ProviderJazzCash  = "jazzcash"
	ProviderEasypaisa = "easypaisa"
)

// Default GL role keys used by clearing reconciliation legs.
const (
	DefaultSettlementRole = "bank_clearing"
	DefaultGatewayFeeRole = "operating_expense"
)

// Money is an amount expressed in minor units (paisa/halala/fils) with an ISO currency.
type Money struct {
	AmountMinor int64  `json:"amount_minor"`
	Currency    string `json:"currency"`
}

// Major returns the amount as a major-unit float (for gateway APIs that take decimals).
func (m Money) Major() float64 {
	return float64(m.AmountMinor) / 100
}

// DecimalString formats the amount with exactly two decimals, e.g. "1250.50".
func (m Money) DecimalString() string {
	v := m.AmountMinor
	sign := ""
	if v < 0 {
		sign = "-"
		v = -v
	}
	return fmt.Sprintf("%s%d.%02d", sign, v/100, v%100)
}

// InitiateRequest is the provider-agnostic payment initiation input.
type InitiateRequest struct {
	Reference      string            `json:"reference"`
	Amount         Money             `json:"amount"`
	CustomerMobile string            `json:"customer_mobile,omitempty"`
	CustomerEmail  string            `json:"customer_email,omitempty"`
	Instrument     string            `json:"instrument,omitempty"`
	Description    string            `json:"description,omitempty"`
	ReturnURL      string            `json:"return_url,omitempty"`
	Metadata       map[string]string `json:"metadata,omitempty"`
}

// InitiateResult captures the immediate outcome of a payment initiation.
type InitiateResult struct {
	Provider         string            `json:"provider"`
	Status           string            `json:"status"`
	Reference        string            `json:"reference"`
	GatewayReference string            `json:"gateway_reference,omitempty"`
	AuthCode         string            `json:"auth_code,omitempty"`
	MaskedAccount    string            `json:"masked_account,omitempty"`
	RedirectURL      string            `json:"redirect_url,omitempty"`
	RequestFields    map[string]string `json:"request_fields,omitempty"`
	ResponseCode     string            `json:"response_code,omitempty"`
	ResponseMessage  string            `json:"response_message,omitempty"`
	Raw              json.RawMessage   `json:"raw,omitempty"`
}

// CallbackRequest carries normalized callback parameters (form/query/webhook).
type CallbackRequest struct {
	MethodCode string            `json:"method_code,omitempty"`
	Params     map[string]string `json:"params,omitempty"`
	Body       []byte            `json:"-"`
	Headers    map[string]string `json:"headers,omitempty"`
}

// CallbackResult is the verified, normalized callback outcome.
type CallbackResult struct {
	Provider         string          `json:"provider"`
	Status           string          `json:"status"`
	Reference        string          `json:"reference,omitempty"`
	GatewayReference string          `json:"gateway_reference,omitempty"`
	Amount           Money           `json:"amount"`
	ResponseCode     string          `json:"response_code,omitempty"`
	ResponseMessage  string          `json:"response_message,omitempty"`
	SignatureValid   bool            `json:"signature_valid"`
	Raw              json.RawMessage `json:"raw,omitempty"`
}

// RefundRequest is the provider-agnostic refund input.
type RefundRequest struct {
	Reference         string            `json:"reference"`
	OriginalReference string            `json:"original_reference"`
	GatewayReference  string            `json:"gateway_reference,omitempty"`
	Amount            Money             `json:"amount"`
	Reason            string            `json:"reason,omitempty"`
	Metadata          map[string]string `json:"metadata,omitempty"`
}

// RefundResult captures the refund outcome or signed request payload.
type RefundResult struct {
	Provider         string            `json:"provider"`
	Status           string            `json:"status"`
	Reference        string            `json:"reference"`
	GatewayReference string            `json:"gateway_reference,omitempty"`
	Amount           Money             `json:"amount"`
	RequestFields    map[string]string `json:"request_fields,omitempty"`
	ResponseCode     string            `json:"response_code,omitempty"`
	ResponseMessage  string            `json:"response_message,omitempty"`
	Raw              json.RawMessage   `json:"raw,omitempty"`
}

// ClearingRequest is the settlement/clearing reconciliation input.
type ClearingRequest struct {
	Reference       string            `json:"reference,omitempty"`
	BatchReference  string            `json:"batch_reference,omitempty"`
	DateFrom        time.Time         `json:"date_from,omitempty"`
	DateTo          time.Time         `json:"date_to,omitempty"`
	GrossMinor      int64             `json:"gross_minor,omitempty"`
	FeeMinor        int64             `json:"fee_minor,omitempty"`
	SettlementMinor int64             `json:"settlement_minor,omitempty"`
	Currency        string            `json:"currency,omitempty"`
	Metadata        map[string]string `json:"metadata,omitempty"`
}

// GLPosting is a single double-entry clearing leg keyed by semantic GL role.
type GLPosting struct {
	RoleKey     string `json:"role_key"`
	Side        string `json:"side"`
	AmountMinor int64  `json:"amount_minor"`
	Currency    string `json:"currency"`
}

// ClearingResult is the balanced clearing reconciliation payload.
type ClearingResult struct {
	Provider        string            `json:"provider"`
	Status          string            `json:"status"`
	BatchReference  string            `json:"batch_reference,omitempty"`
	Count           int               `json:"count"`
	GrossMinor      int64             `json:"gross_minor"`
	FeeMinor        int64             `json:"fee_minor"`
	SettlementMinor int64             `json:"settlement_minor"`
	Currency        string            `json:"currency"`
	ClearingRoleKey string            `json:"clearing_role_key"`
	Legs            []GLPosting       `json:"legs"`
	RequestFields   map[string]string `json:"request_fields,omitempty"`
	Raw             json.RawMessage   `json:"raw,omitempty"`
}

// GatewayAdapter is the unified payment gateway boundary implemented by every provider.
type GatewayAdapter interface {
	Provider() string
	CountryCode() string
	Initiate(ctx context.Context, req InitiateRequest) (*InitiateResult, error)
	VerifyCallback(ctx context.Context, req CallbackRequest) (*CallbackResult, error)
	Refund(ctx context.Context, req RefundRequest) (*RefundResult, error)
	ReconcileClearing(ctx context.Context, req ClearingRequest) (*ClearingResult, error)
}

// BuildClearingLegs builds balanced clearing reconciliation GL legs:
//
//	DR settlement role  = net settled amount (gross - fee)
//	DR gateway fee role = gateway fee
//	CR clearing role    = gross collected amount
//
// Debit total always equals credit total when 0 <= fee <= gross.
func BuildClearingLegs(clearingRole, settlementRole, feeRole string, grossMinor, feeMinor int64, currency string) ([]GLPosting, error) {
	if grossMinor < 0 || feeMinor < 0 || feeMinor > grossMinor {
		return nil, fmt.Errorf("%w: invalid clearing amounts gross=%d fee=%d", ErrInvalidRequest, grossMinor, feeMinor)
	}
	clearingRole = strings.TrimSpace(clearingRole)
	if clearingRole == "" {
		clearingRole = DefaultSettlementRole
	}
	settlementRole = strings.TrimSpace(settlementRole)
	if settlementRole == "" {
		settlementRole = DefaultSettlementRole
	}
	feeRole = strings.TrimSpace(feeRole)
	if feeRole == "" {
		feeRole = DefaultGatewayFeeRole
	}
	net := grossMinor - feeMinor
	legs := []GLPosting{
		{RoleKey: settlementRole, Side: SideDebit, AmountMinor: net, Currency: currency},
	}
	if feeMinor > 0 {
		legs = append(legs, GLPosting{RoleKey: feeRole, Side: SideDebit, AmountMinor: feeMinor, Currency: currency})
	}
	legs = append(legs, GLPosting{RoleKey: clearingRole, Side: SideCredit, AmountMinor: grossMinor, Currency: currency})
	return legs, nil
}

// DebitTotal sums all debit legs.
func DebitTotal(legs []GLPosting) int64 {
	var total int64
	for _, leg := range legs {
		if leg.Side == SideDebit {
			total += leg.AmountMinor
		}
	}
	return total
}

// CreditTotal sums all credit legs.
func CreditTotal(legs []GLPosting) int64 {
	var total int64
	for _, leg := range legs {
		if leg.Side == SideCredit {
			total += leg.AmountMinor
		}
	}
	return total
}

// Balanced reports whether total debits equal total credits.
func Balanced(legs []GLPosting) bool {
	if len(legs) == 0 {
		return false
	}
	return DebitTotal(legs) == CreditTotal(legs)
}
