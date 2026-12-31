package fbr

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"strings"
	"time"

	"github.com/NasTecSol/nembus-core/fiscal"
)

const (
	RegimeCode = fiscal.RegimeFBR

	defaultSandboxURL = "https://gw.fbr.gov.pk/di_data/v1/di/postinvoicedata_sb"
	defaultLiveURL    = "https://gw.fbr.gov.pk/di_data/v1/di/postinvoicedata"
)

// Config is the tenant-scoped FBR regime config carried in
// tenant_fiscal_config.regime_config. No secrets are logged or returned.
type Config struct {
	Enabled     bool   `json:"enabled"`
	Sandbox     bool   `json:"sandbox"`
	POSID       string `json:"pos_id"`
	NTN         string `json:"ntn"`
	STRN        string `json:"strn"`
	BranchCode  string `json:"branch_code"`
	BaseURL     string `json:"base_url,omitempty"`
	TokenRef    string `json:"token_ref,omitempty"`    // reference/id only; never plaintext secret
	InvoiceType string `json:"invoice_type,omitempty"` // Sale Invoice / Debit Note / Credit Note
}

func (c Config) normalized() Config {
	c.POSID = strings.TrimSpace(c.POSID)
	c.NTN = strings.TrimSpace(c.NTN)
	c.STRN = strings.TrimSpace(c.STRN)
	c.BranchCode = strings.TrimSpace(c.BranchCode)
	c.BaseURL = strings.TrimSpace(c.BaseURL)
	c.TokenRef = strings.TrimSpace(c.TokenRef)
	c.InvoiceType = strings.TrimSpace(c.InvoiceType)
	return c
}

func (c Config) endpoint() string {
	if c.BaseURL != "" {
		return c.BaseURL
	}
	if c.Sandbox {
		return defaultSandboxURL
	}
	return defaultLiveURL
}

func (c Config) validate() error {
	if !c.Enabled {
		return fmt.Errorf("fbr: regime is disabled: %w", fiscal.ErrRegimeInactive)
	}
	if c.POSID == "" {
		return fmt.Errorf("fbr: pos_id is required: %w", fiscal.ErrNotConfigured)
	}
	if c.NTN == "" && c.STRN == "" {
		return fmt.Errorf("fbr: ntn or strn is required: %w", fiscal.ErrNotConfigured)
	}
	return nil
}

// Sender submits a built FBR payload to the configured endpoint.
// It is injected for tests/sandbox transport; production wiring can provide
// an HTTP sender without changing the adapter boundary.
type Sender interface {
	SendFBR(ctx context.Context, endpoint string, cfg Config, payload Payload) (StatusResult, error)
	CheckFBRStatus(ctx context.Context, endpoint string, cfg Config, submissionID string) (StatusResult, error)
}

type StatusResult struct {
	Status      string         `json:"status"`
	ReferenceID string         `json:"reference_id,omitempty"`
	Message     string         `json:"message,omitempty"`
	Raw         map[string]any `json:"raw,omitempty"`
}

// Payload is the FBR Digital Invoicing JSON shape built from immutable
// tax_breakdown snapshots. Amounts are integer paisa/cents to avoid float drift.
type Payload struct {
	InvoiceNumber   string        `json:"InvoiceNumber"`
	POSID           string        `json:"POSID"`
	USIN            string        `json:"USIN"`
	DateTime        string        `json:"DateTime"`
	BuyerNTN        string        `json:"BuyerNTN,omitempty"`
	BuyerName       string        `json:"BuyerName,omitempty"`
	InvoiceType     string        `json:"InvoiceType"`
	PaymentMode     string        `json:"PaymentMode,omitempty"`
	TotalSaleValue  int64         `json:"TotalSaleValue"`
	TotalTaxCharged int64         `json:"TotalTaxCharged"`
	TotalBillAmount int64         `json:"TotalBillAmount"`
	TotalQuantity   float64       `json:"TotalQuantity"`
	Discount        int64         `json:"Discount"`
	FurtherTax      int64         `json:"FurtherTax"`
	TotalExtraTax   int64         `json:"TotalExtraTax"`
	Items           []PayloadItem `json:"Items"`
}

type PayloadItem struct {
	ItemCode    string `json:"ItemCode"`
	ItemName    string `json:"ItemName"`
	Quantity    string `json:"Quantity"`
	PCTCode     string `json:"PCTCode,omitempty"`
	TaxRate     string `json:"TaxRate"`
	SaleValue   int64  `json:"SaleValue"`
	TaxCharged  int64  `json:"TaxCharged"`
	TotalAmount int64  `json:"TotalAmount"`
	FurtherTax  int64  `json:"FurtherTax"`
	InvoiceType string `json:"InvoiceType,omitempty"`
	Discount    int64  `json:"Discount"`
}

// Adapter implements fiscal.RegimeAdapter for Pakistan FBR.
type Adapter struct {
	sender Sender
	// configLoader optionally loads config from a repo; when nil, config must
	// be passed in InvoiceContext.RegimeConfig.
	configLoader func(ctx context.Context, orgID int32) (Config, error)
}

var _ fiscal.RegimeAdapter = (*Adapter)(nil)

func NewAdapter(sender Sender) *Adapter { return &Adapter{sender: sender} }

func NewAdapterWithConfigLoader(sender Sender, loader func(ctx context.Context, orgID int32) (Config, error)) *Adapter {
	return &Adapter{sender: sender, configLoader: loader}
}

func (a *Adapter) SubmitInvoice(ctx context.Context, invoice *fiscal.InvoiceContext) error {
	return a.submit(ctx, invoice, "Sale Invoice")
}

func (a *Adapter) SubmitCreditNote(ctx context.Context, note *fiscal.InvoiceContext) error {
	return a.submit(ctx, note, "Credit Note")
}

func (a *Adapter) submit(ctx context.Context, inv *fiscal.InvoiceContext, defaultType string) error {
	if err := inv.Validate(); err != nil {
		return err
	}
	cfg, err := a.resolveConfig(ctx, inv)
	if err != nil {
		return err
	}
	if !cfg.Enabled {
		// Graceful disabled handling: configured but intentionally inactive.
		return nil
	}
	if err := cfg.validate(); err != nil {
		return err
	}
	payload, err := BuildPayload(inv, cfg, defaultType)
	if err != nil {
		return err
	}
	if a.sender == nil {
		// Sandbox/disabled-safe boundary: payload is validated/built but there
		// is no live sender wired in this environment.
		if cfg.Sandbox || cfg.BaseURL == "" {
			return nil
		}
		return fmt.Errorf("fbr: sender is not configured: %w", fiscal.ErrNotConfigured)
	}
	res, err := a.sender.SendFBR(ctx, cfg.endpoint(), cfg, payload)
	if err != nil {
		return err
	}
	if isFailureStatus(res.Status) {
		return fmt.Errorf("fbr: submission failed: %s", strings.TrimSpace(res.Message))
	}
	return nil
}

func (a *Adapter) CheckStatus(ctx context.Context, submissionID string) (fiscal.StatusResponse, error) {
	submissionID = strings.TrimSpace(submissionID)
	if submissionID == "" {
		return fiscal.StatusResponse{}, fmt.Errorf("%w: submission id is required", fiscal.ErrInvalidContext)
	}
	if a.sender == nil {
		return fiscal.StatusResponse{Regime: RegimeCode, Status: "unknown", ReferenceID: submissionID, Message: "fbr status sender is not wired"}, nil
	}
	// Without org context we cannot load config; return explicit unknown.
	return fiscal.StatusResponse{Regime: RegimeCode, Status: "unknown", ReferenceID: submissionID, Message: "organization context required for FBR status check"}, nil
}

// CheckStatusForOrg checks status when org config is available.
func (a *Adapter) CheckStatusForOrg(ctx context.Context, orgID int32, submissionID string) (fiscal.StatusResponse, error) {
	submissionID = strings.TrimSpace(submissionID)
	if submissionID == "" {
		return fiscal.StatusResponse{}, fmt.Errorf("%w: submission id is required", fiscal.ErrInvalidContext)
	}
	cfg, err := a.loadConfig(ctx, orgID, nil)
	if err != nil {
		return fiscal.StatusResponse{}, err
	}
	if !cfg.Enabled {
		return fiscal.StatusResponse{Regime: RegimeCode, Status: "disabled", ReferenceID: submissionID}, nil
	}
	if a.sender == nil {
		return fiscal.StatusResponse{Regime: RegimeCode, Status: "unknown", ReferenceID: submissionID, Message: "fbr status sender is not wired"}, nil
	}
	res, err := a.sender.CheckFBRStatus(ctx, cfg.endpoint(), cfg, submissionID)
	if err != nil {
		return fiscal.StatusResponse{}, err
	}
	return fiscal.StatusResponse{Regime: RegimeCode, Status: mapFBRStatus(res.Status), ReferenceID: firstNonEmpty(res.ReferenceID, submissionID), Message: res.Message, Raw: res.Raw}, nil
}

func (a *Adapter) ValidateConfig(ctx context.Context, orgID int32) error {
	cfg, err := a.loadConfig(ctx, orgID, nil)
	if err != nil {
		return err
	}
	if !cfg.Enabled {
		return fmt.Errorf("fbr: regime is disabled: %w", fiscal.ErrRegimeInactive)
	}
	return cfg.validate()
}

func (a *Adapter) resolveConfig(ctx context.Context, inv *fiscal.InvoiceContext) (Config, error) {
	return a.loadConfig(ctx, inv.OrganizationID, inv.RegimeConfig)
}

func (a *Adapter) loadConfig(ctx context.Context, orgID int32, inline map[string]any) (Config, error) {
	if len(inline) > 0 {
		return configFromMap(inline)
	}
	if a.configLoader != nil {
		return a.configLoader(ctx, orgID)
	}
	return Config{}, fmt.Errorf("fbr: regime config is required: %w", fiscal.ErrNotConfigured)
}

func configFromMap(m map[string]any) (Config, error) {
	b, err := json.Marshal(m)
	if err != nil {
		return Config{}, fmt.Errorf("fbr: encode regime config: %w", err)
	}
	var cfg Config
	if err := json.Unmarshal(b, &cfg); err != nil {
		return Config{}, fmt.Errorf("fbr: parse regime config: %w", err)
	}
	return cfg.normalized(), nil
}

func ConfigFromJSON(raw []byte) (Config, error) {
	if len(raw) == 0 || string(raw) == "null" {
		return Config{}, nil
	}
	var cfg Config
	if err := json.Unmarshal(raw, &cfg); err != nil {
		return Config{}, fmt.Errorf("fbr: parse regime config: %w", err)
	}
	return cfg.normalized(), nil
}

// BuildPayload builds an FBR digital invoice payload from immutable
// tax_breakdown components carried in LineContext. No hardcoded account numbers.
func BuildPayload(inv *fiscal.InvoiceContext, cfg Config, defaultType string) (Payload, error) {
	if err := inv.Validate(); err != nil {
		return Payload{}, err
	}
	cfg = cfg.normalized()
	invoiceType := firstNonEmpty(inv.InvoiceType, cfg.InvoiceType, defaultType)
	payload := Payload{
		InvoiceNumber: firstNonEmpty(inv.InvoiceNumber, inv.InvoiceID),
		POSID:         cfg.POSID,
		USIN:          buildUSIN(cfg.POSID, firstNonEmpty(inv.InvoiceNumber, inv.InvoiceID)),
		DateTime:      normalizeDateTime(inv.Date),
		InvoiceType:   invoiceType,
		PaymentMode:   "Cash",
	}
	var totalQty float64
	for i, line := range inv.Lines {
		qty := strings.TrimSpace(line.Quantity)
		if qty == "" {
			qty = "1"
		}
		totalQty += parseFloatDefault(qty, 1)
		taxCents, furtherTaxCents := splitTaxComponents(line.Components)
		lineNet := line.NetBaseCents
		if lineNet == 0 && line.NetBase != 0 {
			lineNet = int64(line.NetBase * 100)
		}
		// If only gross components are known, net is still the taxable base from context.
		total := lineNet + taxCents + furtherTaxCents
		item := PayloadItem{
			ItemCode:    firstNonEmpty(line.LineID, fmt.Sprintf("LINE-%d", i+1)),
			ItemName:    firstNonEmpty(line.Description, "Item"),
			Quantity:    qty,
			TaxRate:     taxRateLabel(line.Components),
			SaleValue:   lineNet,
			TaxCharged:  taxCents,
			TotalAmount: total,
			FurtherTax:  furtherTaxCents,
			InvoiceType: invoiceType,
		}
		payload.Items = append(payload.Items, item)
		payload.TotalSaleValue += lineNet
		payload.TotalTaxCharged += taxCents
		payload.TotalBillAmount += total
		payload.FurtherTax += furtherTaxCents
	}
	payload.TotalQuantity = totalQty
	if len(payload.Items) == 0 {
		// Header-only invoice: keep totals zero but valid shape.
		payload.TotalBillAmount = payload.TotalSaleValue + payload.TotalTaxCharged + payload.FurtherTax
	}
	return payload, nil
}

func splitTaxComponents(components []fiscal.ComponentContext) (taxCents int64, furtherTaxCents int64) {
	for _, c := range components {
		code := strings.ToUpper(strings.TrimSpace(c.Code))
		name := strings.ToUpper(strings.TrimSpace(c.Name))
		switch {
		case strings.Contains(code, "FURTHER") || strings.Contains(name, "FURTHER"):
			furtherTaxCents += c.TaxCents
		default:
			taxCents += c.TaxCents
		}
	}
	return
}

func taxRateLabel(components []fiscal.ComponentContext) string {
	if len(components) == 0 {
		return "0%"
	}
	parts := make([]string, 0, len(components))
	for _, c := range components {
		r := strings.TrimRight(strings.TrimRight(fmt.Sprintf("%.4f", c.Rate), "0"), ".")
		name := strings.TrimSpace(c.Code)
		if name == "" {
			name = strings.TrimSpace(c.Name)
		}
		if name == "" {
			name = "TAX"
		}
		parts = append(parts, fmt.Sprintf("%s@%s%%", name, r))
	}
	return strings.Join(parts, "+")
}

func mapFBRStatus(status string) string {
	switch strings.ToLower(strings.TrimSpace(status)) {
	case "ok", "success", "posted", "accepted", "verified":
		return "accepted"
	case "pending", "queued", "in_progress":
		return "pending"
	case "failed", "error", "invalid", "rejected":
		return "rejected"
	case "disabled":
		return "disabled"
	default:
		if strings.TrimSpace(status) == "" {
			return "unknown"
		}
		return strings.ToLower(strings.TrimSpace(status))
	}
}

func isFailureStatus(status string) bool {
	switch mapFBRStatus(status) {
	case "rejected", "failed", "error":
		return true
	default:
		return false
	}
}

func buildUSIN(posID, invoiceNumber string) string {
	raw := strings.TrimSpace(posID) + "|" + strings.TrimSpace(invoiceNumber)
	sum := sha256.Sum256([]byte(raw))
	return hex.EncodeToString(sum[:8])
}

func normalizeDateTime(v string) string {
	v = strings.TrimSpace(v)
	if v == "" {
		return time.Now().UTC().Format("2006-01-02 15:04:05")
	}
	if t, err := time.Parse(time.RFC3339, v); err == nil {
		return t.UTC().Format("2006-01-02 15:04:05")
	}
	if t, err := time.Parse("2006-01-02", v); err == nil {
		return t.Format("2006-01-02 15:04:05")
	}
	return v
}

func parseFloatDefault(v string, def float64) float64 {
	var n float64
	_, err := fmt.Sscanf(strings.TrimSpace(v), "%f", &n)
	if err != nil {
		return def
	}
	return n
}

func firstNonEmpty(values ...string) string {
	for _, v := range values {
		if strings.TrimSpace(v) != "" {
			return strings.TrimSpace(v)
		}
	}
	return ""
}
