package fiscal

import (
	"context"
	"errors"
	"fmt"
	"strings"
)

const (
	RegimeZATCA = "zatca"
	RegimeFBR   = "fbr"
	RegimeNoop  = "noop"
)

var (
	ErrUnknownRegime  = errors.New("fiscal: unknown fiscal regime")
	ErrMissingRegime  = errors.New("fiscal: fiscal regime is required")
	ErrInvalidContext = errors.New("fiscal: invalid invoice context")
	ErrNotConfigured  = errors.New("fiscal: fiscal regime is not configured for organization")
	ErrRegimeInactive = errors.New("fiscal: fiscal regime is inactive")
)

// RegimeAdapter is the thin fiscal regime interface driven strictly by
// tenant_fiscal_config.fiscal_regime. Concrete implementations (ZATCA, FBR)
// contain regime-specific logic; core invoicing dispatch uses only this
// interface and the Router (no country conditionals).
type RegimeAdapter interface {
	SubmitInvoice(ctx context.Context, invoice *InvoiceContext) error
	SubmitCreditNote(ctx context.Context, note *InvoiceContext) error
	CheckStatus(ctx context.Context, submissionID string) (StatusResponse, error)
	ValidateConfig(ctx context.Context, orgID int32) error
}

// InvoiceContext is the minimal, country-agnostic invoice data needed by
// regime adapters. It is sourced from the immutable ledger (tax_breakdown
// JSONB snapshots, system_role_key, chart_of_accounts) — never hardcoded
// account numbers or country branches.
type InvoiceContext struct {
	OrganizationID int32             `json:"organization_id"`
	InvoiceID      string            `json:"invoice_id"`
	InvoiceNumber  string            `json:"invoice_number,omitempty"`
	InvoiceType    string            `json:"invoice_type,omitempty"` // standard|simplified|credit_note|debit_note
	Date           string            `json:"date,omitempty"`
	Currency       string            `json:"currency,omitempty"`
	CountryCode    string            `json:"country_code,omitempty"`
	RegimeConfig   map[string]any    `json:"regime_config,omitempty"`
	Lines          []LineContext     `json:"lines,omitempty"`
	RoleKeys       map[string]string `json:"role_keys,omitempty"`
	Metadata       map[string]any    `json:"metadata,omitempty"`
}

func (c *InvoiceContext) Validate() error {
	if c == nil {
		return fmt.Errorf("%w: nil context", ErrInvalidContext)
	}
	if c.OrganizationID <= 0 {
		return fmt.Errorf("%w: organization_id is required", ErrInvalidContext)
	}
	if strings.TrimSpace(c.InvoiceID) == "" && strings.TrimSpace(c.InvoiceNumber) == "" {
		return fmt.Errorf("%w: invoice identity is required", ErrInvalidContext)
	}
	return nil
}

// LineContext is one invoice line built from immutable tax_breakdown snapshots.
type LineContext struct {
	LineID       string             `json:"line_id,omitempty"`
	Description  string             `json:"description,omitempty"`
	Quantity     string             `json:"quantity,omitempty"`
	UnitPrice    string             `json:"unit_price,omitempty"`
	NetBase      float64            `json:"net_base"`
	NetBaseCents int64              `json:"net_base_cents"`
	Components   []ComponentContext `json:"components,omitempty"`
}

type ComponentContext struct {
	Code         string  `json:"code"`
	Name         string  `json:"name,omitempty"`
	Rate         float64 `json:"rate"`
	TaxCents     int64   `json:"tax_cents"`
	TaxableCents int64   `json:"taxable_cents,omitempty"`
}

// StatusResponse is the canonical regime-agnostic submission status.
type StatusResponse struct {
	Regime      string         `json:"regime"`
	Status      string         `json:"status"` // submitted|cleared|reported|accepted|rejected|failed|pending|disabled|unknown
	ReferenceID string         `json:"reference_id,omitempty"`
	ReceivedAt  string         `json:"received_at,omitempty"`
	Message     string         `json:"message,omitempty"`
	Raw         map[string]any `json:"raw,omitempty"`
}

// NormalizedRegime normalizes a regime identifier.
func NormalizedRegime(regime string) string {
	return strings.ToLower(strings.TrimSpace(regime))
}
